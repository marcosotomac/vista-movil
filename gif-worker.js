// Exporta un tramo del video a GIF animado. Decodifica con WebCodecs, cuantiza cada fotograma
// a su propia paleta (corte por la mediana) y solo codifica la región que cambió respecto al
// anterior, con píxeles transparentes donde nada cambió: GIF nítidos y livianos.
'use strict';

const TRANSPARENT = 255; // índice reservado; la paleta usa 0..254

/* ---------- paleta por corte de la mediana sobre un histograma de 5 bits ---------- */
function palette(rgba) {
  const hist = new Uint32Array(32768);
  for (let i = 0; i < rgba.length; i += 4) hist[((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)]++;
  const colors = [];
  for (let k = 0; k < 32768; k++) if (hist[k]) colors.push(k);
  // Se divide siempre la caja con más error cuadrático (no la más poblada): así unos pocos
  // píxeles de texto o de un enlace no terminan fundidos con un fondo enorme casi blanco.
  const box = (cols) => {
    let n = 0, s0 = 0, s1 = 0, s2 = 0, q0 = 0, q1 = 0, q2 = 0;
    for (const c of cols) {
      const w = hist[c], r = c >> 10, g = (c >> 5) & 31, b = c & 31;
      n += w; s0 += r * w; s1 += g * w; s2 += b * w; q0 += r * r * w; q1 += g * g * w; q2 += b * b * w;
    }
    const v0 = q0 - (s0 * s0) / n, v1 = q1 - (s1 * s1) / n, v2 = q2 - (s2 * s2) / n;
    const axis = v0 >= v1 && v0 >= v2 ? 0 : v1 >= v2 ? 1 : 2;
    return { cols, sse: cols.length > 1 ? v0 + v1 + v2 : 0, axis, mean: [s0, s1, s2][axis] / n };
  };
  const ch = (c, a) => (a === 0 ? c >> 10 : a === 1 ? (c >> 5) & 31 : c & 31);
  const boxes = [box(colors)];
  while (boxes.length < 255) {
    let pick = -1, best = 0;
    for (let i = 0; i < boxes.length; i++) if (boxes[i].sse > best) { best = boxes[i].sse; pick = i; }
    if (pick < 0) break;
    const { cols, axis, mean } = boxes[pick];
    const lo = [], hi = [];
    for (const c of cols) (ch(c, axis) <= mean ? lo : hi).push(c);
    if (!lo.length || !hi.length) { // todos al mismo lado de la media: partir por la mitad
      cols.sort((x, y) => ch(x, axis) - ch(y, axis));
      const m = cols.length >> 1;
      boxes.splice(pick, 1, box(cols.slice(0, m)), box(cols.slice(m)));
    } else boxes.splice(pick, 1, box(lo), box(hi));
  }
  const pal = new Uint8Array(256 * 3);
  const lut = new Uint8Array(32768);
  boxes.forEach((b, i) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const c of b.cols) { const w = hist[c]; r += (c >> 10) * w; g += ((c >> 5) & 31) * w; bl += (c & 31) * w; n += w; lut[c] = i; }
    pal[i * 3] = Math.round((r / n) * 8.2258); // 0..31 → 0..255
    pal[i * 3 + 1] = Math.round((g / n) * 8.2258);
    pal[i * 3 + 2] = Math.round((bl / n) * 8.2258);
  });
  return { pal, lut };
}

/* ---------- LZW de GIF ---------- */
function lzw(indices, minCode, out) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1;
  let dict = new Map();
  let bits = 0, nbits = 0;
  const block = [];
  const flushBlock = () => { if (block.length) { out.push(block.length, ...block); block.length = 0; } };
  const emit = (code) => {
    bits |= code << nbits;
    nbits += size;
    while (nbits >= 8) { block.push(bits & 255); bits >>>= 8; nbits -= 8; if (block.length === 255) flushBlock(); }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map();
      size = minCode + 1;
      next = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (nbits > 0) { block.push(bits & 255); if (block.length === 255) flushBlock(); }
  flushBlock();
  out.push(0);
}

class GifWriter {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.parts = [];
    const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0];
    // NETSCAPE2.0: repetir siempre
    head.push(0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 0x03, 0x01, 0, 0, 0);
    this.parts.push(new Uint8Array(head));
    this.prev = new Uint8Array(w * h * 3); // lo que se ve en pantalla tras el último fotograma
    this.first = true;
    this.pending = null;
  }
  frame(rgba, delayCs) {
    const { w, h, prev } = this;
    const { pal, lut } = palette(rgba);
    const idx = new Uint8Array(w * h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      const c = lut[((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)];
      const r = pal[c * 3], g = pal[c * 3 + 1], b = pal[c * 3 + 2];
      const q = p * 3;
      if (!this.first && Math.abs(prev[q] - r) < 3 && Math.abs(prev[q + 1] - g) < 3 && Math.abs(prev[q + 2] - b) < 3) { idx[p] = TRANSPARENT; continue; }
      idx[p] = c;
      prev[q] = r; prev[q + 1] = g; prev[q + 2] = b;
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    this.first = false;
    if (x1 < 0) { // nada cambió: se alarga el fotograma anterior
      if (this.pending) this.pending.delay += delayCs;
      return;
    }
    this.flush();
    const cw = x1 - x0 + 1, chh = y1 - y0 + 1;
    const sub = new Uint8Array(cw * chh);
    for (let y = 0; y < chh; y++) sub.set(idx.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + cw), y * cw);
    const body = [0x2c, x0 & 255, x0 >> 8, y0 & 255, y0 >> 8, cw & 255, cw >> 8, chh & 255, chh >> 8, 0x87, ...pal, 8];
    lzw(sub, 8, body);
    this.pending = { delay: delayCs, body };
  }
  flush() {
    if (!this.pending) return;
    let rem = Math.max(2, Math.round(this.pending.delay));
    let first = true;
    while (rem > 0) {
      const d = Math.min(65535, rem);
      rem -= d;
      if (first) {
        // control gráfico: no desechar, transparencia en el índice 255
        this.parts.push(new Uint8Array([0x21, 0xf9, 0x04, 0x05, d & 255, d >> 8, TRANSPARENT, 0]));
        this.parts.push(new Uint8Array(this.pending.body));
        first = false;
      } else {
        // fotograma 1×1 transparente (índice 1 en tabla local de 2 entradas) para pausas > 655 s sin desbordar uint16
        this.parts.push(new Uint8Array([0x21, 0xf9, 0x04, 0x05, d & 255, d >> 8, 1, 0]));
        const pad = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0, 2];
        lzw(new Uint8Array([1]), 2, pad);
        this.parts.push(new Uint8Array(pad));
      }
    }
    this.pending = null;
  }
  finish() {
    this.flush();
    this.parts.push(new Uint8Array([0x3b]));
    return new Blob(this.parts, { type: 'image/gif' });
  }
}

onmessage = async (e) => {
  const { config, samples, start, end, outW, outH, fps } = e.data;
  try {
    const cv = new OffscreenCanvas(outW, outH);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    const gif = new GifWriter(outW, outH);
    const step = 1e6 / fps;
    const delay = 100 / fps;
    const t0 = start * 1e6, t1 = end * 1e6;
    let nextT = t0;
    const total = Math.max(1, Math.ceil((t1 - t0) / step));
    let made = 0;
    let last = null;
    const queue = [];
    let failed = null;
    let wake = null;
    const decoder = new VideoDecoder({
      output: (f) => queue.push(f),
      error: (err) => { failed = err; wake?.(); },
    });
    const waitDequeue = () => new Promise((resolve) => {
      if (failed || decoder.decodeQueueSize <= 6 || decoder.state === 'closed') { resolve(); return; }
      const ac = new AbortController();
      const done = () => { ac.abort(); wake = null; resolve(); };
      wake = done;
      decoder.addEventListener('dequeue', done, { once: true, signal: ac.signal });
    });
    decoder.configure({ codec: config.codec, description: config.description, optimizeForLatency: false });
    // En cada instante del GIF se muestra el último fotograma del video anterior a ese instante
    // (la captura es de tasa variable: sin cambios en pantalla no llegan fotogramas nuevos).
    const emitUntil = (limit) => {
      while (last && nextT < t1 && nextT < limit) {
        ctx.drawImage(last, 0, 0, outW, outH);
        gif.frame(ctx.getImageData(0, 0, outW, outH).data, delay);
        nextT += step;
        made++;
        if (made % 4 === 0) postMessage({ progress: Math.min(1, made / total) });
      }
    };
    const drain = () => {
      while (queue.length) {
        const f = queue.shift();
        emitUntil(f.timestamp);
        last?.close();
        last = f;
      }
    };
    for (const s of samples) {
      if (failed) throw failed;
      decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: s.ts, duration: s.dur, data: s.data }));
      if (decoder.decodeQueueSize > 6) await waitDequeue();
      if (failed) throw failed;
      drain();
    }
    await decoder.flush();
    if (failed) throw failed;
    drain();
    emitUntil(Infinity);
    last?.close();
    if (decoder.state !== 'closed') decoder.close();
    postMessage({ done: gif.finish() });
  } catch (err) {
    postMessage({ error: String(err?.message || err) });
  }
};
