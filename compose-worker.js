// Recomposición del editor: vuelve a componer el video desde la toma cruda (captura sin efectos +
// eventos con su reloj) con otro estilo. Mismo compositor que la grabación en vivo, ahora con el
// tiempo del fotograma de salida: fondo, formato, márgenes, 3D, dedo, zoom automático editado…
// La toma se carga una vez por sesión del editor; cada petición usa una instancia nueva del
// compositor (import con otra URL), así ningún estado se arrastra de una vista previa a otra.
import { writeMp4, avcStsd } from './mp4.js';

const FPS = 60;
const VTS = 90000;
const KEY_EVERY = 2;        // s entre fotogramas clave del video recompuesto

let take = null;
let gen = 0;                // cada petición nueva invalida la anterior (vista previa o render)

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'load') { take = m.take; return; }
  if (m.type === 'cancel') { gen++; return; }
  const id = ++gen;
  try {
    if (!take) throw new Error('Sin toma');
    if (m.type === 'still') {
      const bmp = await still(m, id);
      if (bmp) postMessage({ type: 'still', id: m.id, bmp }, [bmp]);
    } else if (m.type === 'render') {
      const r = await render(m, id);
      if (r) postMessage({ type: 'done', id: m.id, mp4: r.mp4, parsed: r.parsed }, [r.mp4, r.parsed.buffer]);
    }
  } catch (err) {
    if (id === gen) postMessage({ type: 'error', id: m.id, error: String(err?.message || err) });
  } finally {
    m.style?.bgImg?.close?.();
  }
};

let inst = 0;
async function compositor(style) {
  const K = await import(`./compositor.js?i=${++inst}`);
  K.configure(style);
  return K;
}

const codecOf = (avcC) => `avc1.${[...avcC.subarray(1, 4)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

// Fuente decodificada en orden: frameAt(t) entrega el último fotograma con marca ≤ t (en µs), o null
// si no cambió desde la llamada anterior. El fotograma entregado pasa a ser del compositor.
function source(track, fromUs = -Infinity) {
  if (!track) return null;
  const { chunks, avcC, w, h } = track;
  let i = 0;
  if (fromUs > -Infinity) {
    for (let k = 0; k < chunks.length && chunks[k].ts <= fromUs; k++) if (chunks[k].key) i = k;
  }
  const q = [];
  let failure = null, wake = null, flushed = false;
  const dec = new VideoDecoder({
    output: (f) => { q.push(f); wake?.(); },
    error: (err) => { failure = err; wake?.(); },
  });
  dec.configure({ codec: codecOf(avcC), description: avcC, codedWidth: w, codedHeight: h, optimizeForLatency: true });
  dec.addEventListener('dequeue', () => wake?.());
  const next = () => new Promise((r) => { wake = () => { wake = null; r(); }; });
  return {
    async frameAt(tUs) {
      let got = null;
      for (;;) {
        if (failure) throw failure;
        while (q.length && q[0].timestamp <= tUs) { got?.close(); got = q.shift(); }
        if (q.length || flushed) return got;
        if (i < chunks.length) {
          if (dec.decodeQueueSize > 2) { await next(); continue; }
          const c = chunks[i++];
          dec.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: c.ts, data: c.data }));
          if (dec.decodeQueueSize > 0) await Promise.race([next(), new Promise((r) => setTimeout(r, 30))]);
        } else {
          await dec.flush();
          flushed = true;
        }
      }
    },
    close() { for (const f of q) f.close(); q.length = 0; try { dec.close(); } catch {} },
  };
}

// Aplica los eventos con marca ≤ t (ms del reloj) en orden
function eventFeeder(K) {
  let j = 0;
  const ev = take.events;
  return (t) => {
    for (; j < ev.length && ev[j].t <= t; j++) {
      const e = ev[j];
      if (e.k === 'f') K.focus(e, e.t);
      else if (e.k === 'k') K.keyText(e.text, e.t);
      else if (e.k === 'b') K.setBubble(e.bubble);
      else if (e.k === 'c') K.setCrop(e.crop, e.round);
      else if (e.k === 'p') { K.pauseReset(); K.resumeReset(); }
    }
  };
}

const STEP = 1000 / FPS;

/* ---------- vista previa: un fotograma en el instante t (s del editor) ---------- */

async function still({ style, t }, id) {
  const K = await compositor(style);
  const tMs = take.t0 + t * 1000;
  // la escena (cámara, dedo, teclas) se simula desde el principio sin dibujar: es aritmética barata.
  // Solo se decodifica desde el fotograma clave anterior al instante pedido.
  const first = source(take.raw);
  const f0 = await first.frameAt(take.raw.chunks[0].ts);
  first.close();
  if (!f0) return null;
  K.setSource(f0);
  const feed = eventFeeder(K);
  const scr = source(take.raw, tMs * 1000);
  const cam = source(take.cam, tMs * 1000);
  let tt = Math.min(tMs, take.raw.chunks[0].ts / 1000);
  for (; tt < tMs; tt += STEP) {
    if (id !== gen) { scr.close(); cam?.close(); K.dispose(); return null; }
    feed(tt);
    K.step(tt);
  }
  feed(tMs);
  const f = await scr.frameAt(tMs * 1000);
  if (f) K.setSource(f);
  const c = await cam?.frameAt(tMs * 1000);
  if (c) K.setCam(c);
  K.step(tMs);
  K.draw(tMs);
  const bmp = await createImageBitmap(K.getCanvas());
  scr.close(); cam?.close(); K.dispose();
  return id === gen ? bmp : (bmp.close(), null);
}

/* ---------- render completo ---------- */

async function render({ style, dur, origin, audio, id: reqId }, id) {
  const K = await compositor(style);
  const feed = eventFeeder(K);
  const scr = source(take.raw);
  const cam = source(take.cam);
  const out = [];
  let avcC = null, failure = null;
  let enc = null, W = 0, H = 0;
  const total = Math.max(1, Math.round(dur * FPS));
  let lastP = 0;
  try {
    // escena hasta el segundo 0 (cuenta regresiva incluida): la cámara llega asentada
    const start = take.raw.chunks[0].ts / 1000;
    const f0 = await scr.frameAt(take.t0 * 1000);
    if (!f0) throw new Error('La toma no tiene video');
    K.setSource(f0);
    for (let tt = Math.min(start, take.t0); tt < take.t0; tt += STEP) { feed(tt); K.step(tt); }
    for (let k = 0; k < total; k++) {
      if (id !== gen) return null;
      if (failure) throw failure;
      const tMs = take.t0 + (k * 1000) / FPS;
      const f = await scr.frameAt(tMs * 1000);
      if (f) K.setSource(f);
      const c = await cam?.frameAt(tMs * 1000);
      if (c) K.setCam(c);
      feed(tMs);
      K.step(tMs);
      K.draw(tMs);
      const cv = K.getCanvas();
      if (!enc) {
        [W, H] = [cv.width, cv.height];
        enc = new VideoEncoder({
          output: (chunk, meta) => {
            if (meta?.decoderConfig?.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description);
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            out.push({ ts: chunk.timestamp, key: chunk.type === 'key', data });
          },
          error: (err) => { failure = err; },
        });
        // calidad de archivo, no de transmisión: ~0,2 bits por píxel (texto nítido sin bloques) y el
        // nivel H.264 que admite el tamaño a 60 fps (5.1 hasta 1440p, 5.2 para 4K)
        const mbps = Math.ceil(W / 16) * Math.ceil(H / 16) * FPS;
        const base = {
          width: W, height: H, framerate: FPS, avc: { format: 'avc' },
          bitrate: Math.round(Math.min(80e6, Math.max(12e6, W * H * FPS * 0.2))),
          bitrateMode: 'variable', latencyMode: 'quality',
        };
        let cfg = null;
        for (const codec of mbps > 983040 ? ['avc1.640034', 'avc1.640033'] : ['avc1.640033', 'avc1.640034']) {
          for (const hw of ['prefer-hardware', 'no-preference']) {
            const c = { ...base, codec, hardwareAcceleration: hw };
            if ((await VideoEncoder.isConfigSupported(c).catch(() => ({}))).supported) { cfg = c; break; }
          }
          if (cfg) break;
        }
        if (!cfg) throw new Error(`No se puede codificar ${W}×${H} a ${FPS} fps aquí`);
        enc.configure(cfg);
      }
      while (enc.encodeQueueSize > 4) await new Promise((r) => enc.addEventListener('dequeue', r, { once: true }));
      const vf = new VideoFrame(cv, { timestamp: Math.round((k / FPS) * 1e6), duration: Math.round(1e6 / FPS) });
      enc.encode(vf, { keyFrame: k % (KEY_EVERY * FPS) === 0 });
      vf.close();
      const p = k / total;
      if (p - lastP > 0.01) { lastP = p; postMessage({ type: 'progress', id: reqId, p }); }
    }
    await enc.flush();
    enc.close();
  } finally {
    scr.close(); cam?.close(); K.dispose();
  }
  if (id !== gen) return null;
  if (failure) throw failure;
  if (!out.length || !avcC) throw new Error('El codificador no devolvió video');

  // MP4 con el video nuevo en la rejilla exacta de 1/60 s y el audio original tal cual
  const step = VTS / FPS, o = Math.round(origin * VTS);
  const vSamples = out.map((c, k) => ({ dts: o + k * step, dur: step, key: c.key, data: c.data }));
  const tracks = [{ track: { id: 1, timescale: VTS, lang: 0x55c4, handler: 'vide', width: W, height: H, ...audio.video, stsd: avcStsd(avcC, W, H) }, samples: vSamples }];
  if (audio.track) {
    const src = new Uint8Array(audio.buffer);
    tracks.push({ track: { ...audio.track, id: 2 }, samples: audio.track.samples.map((s) => ({ dts: s.dts, dur: s.dur, key: true, data: src.subarray(s.offset, s.offset + s.size) })) });
  }
  const size = tracks.reduce((n, x) => n + x.samples.reduce((m2, s) => m2 + s.data.byteLength, 0), 0);
  const buf = new Uint8Array(size);
  let off = 0;
  const outTracks = tracks.map((x) => {
    const samples = x.samples.map((s) => {
      buf.set(s.data, off);
      const r = { offset: off, size: s.data.byteLength, dur: s.dur, dts: s.dts, cto: 0, key: s.key };
      off += s.data.byteLength;
      return r;
    });
    const { samples: _drop, ...meta } = x.track;
    return { ...meta, samples };
  });
  const parsed = { buffer: buf.buffer, tracks: outTracks };
  const mp4 = writeMp4(parsed);
  return { mp4: mp4.buffer, parsed };
}
