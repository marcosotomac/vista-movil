// Render con línea de tiempo: decodifica la grabación, quita los cortes, acelera los tramos
// marcados y vuelve a codificar (H.264 por hardware + AAC). Solo se usa cuando hay cortes o
// tramos acelerados; un recorte simple se remuxa sin recodificar (mp4.js).
import { writeMp4, decoderConfig, audioConfig, avcStsd, aacStsd } from './mp4.js';
import { zoomAt, zoomCrop } from './timeline.js';
import { MotionBlur, cameraBlur, cropCamera } from './motion.js';

const FPS = 60;
const VTS = 90000;          // escala de tiempo del video de salida
const KEY_EVERY = 2;        // s entre fotogramas clave
const AUDIO_BITRATE = 192000;

onmessage = async (e) => {
  try {
    const r = await render(e.data);
    postMessage({ done: r }, [r.mp4, r.parsed.buffer]);
  } catch (err) {
    postMessage({ error: String(err?.message || err) });
  }
};

// segments: [{ s0, s1, speed }] en segundos del editor (origen común), ordenados y sin solapes
function timeline(segments) {
  let out = 0;
  const segs = segments.map((s) => { const x = { ...s, o0: out }; out += (s.s1 - s.s0) / s.speed; return x; });
  const at = (t) => { for (const s of segs) if (t >= s.s0 && t < s.s1) return s.o0 + (t - s.s0) / s.speed; return null; };
  return { segs, total: out, at };
}

// Espera contrapresión sin filtrar listeners y despierta inmediatamente ante un error de códec
function waitQueue(a, b, registerWake) {
  return new Promise((resolve) => {
    const ac = new AbortController();
    const done = () => { ac.abort(); registerWake(null); resolve(); };
    registerWake(done);
    a.addEventListener('dequeue', done, { once: true, signal: ac.signal });
    b.addEventListener('dequeue', done, { once: true, signal: ac.signal });
  });
}

async function render({ buffer, tracks, origin, segments, zooms = [], mblur = false }) {
  const tl = timeline(segments);
  if (tl.total <= 0) throw new Error('No queda nada que exportar');
  const vt = tracks.find((t) => t.handler === 'vide');
  const at = tracks.find((t) => t.handler === 'soun');
  let done = 0;
  const progress = (part, f) => {
    const p = part === 'v' ? f * (at ? 0.85 : 1) : 0.85 + f * 0.15;
    if (p - done > 0.01) { done = p; postMessage({ progress: Math.min(1, p) }); }
  };
  const video = await renderVideo(buffer, vt, origin, tl, zooms, mblur, (f) => progress('v', f));
  let audio = null, audioDropped = false;
  if (at) {
    try {
      audio = await renderAudio(buffer, at, origin, tl, (f) => progress('a', f));
      if (!audio) audioDropped = true;
    } catch {
      audioDropped = true;
    }
  }

  // un solo búfer con las muestras de ambas pistas; writeMp4 lo trata como la grabación original
  const all = [video, audio].filter(Boolean);
  const size = all.reduce((n, x) => n + x.samples.reduce((m, s) => m + s.data.byteLength, 0), 0);
  const buf = new Uint8Array(size);
  let o = 0;
  const outTracks = all.map((x) => {
    const samples = x.samples.map((s) => {
      buf.set(s.data, o);
      const r = { offset: o, size: s.data.byteLength, dur: s.dur, dts: s.dts, cto: 0, key: s.key };
      o += s.data.byteLength;
      return r;
    });
    return { ...x.track, samples };
  });
  const parsed = { buffer: buf.buffer, tracks: outTracks };
  const mp4 = writeMp4(parsed);
  return { mp4: mp4.buffer, parsed, duration: tl.total, audioDropped };
}

/* ---------- video ---------- */

async function renderVideo(buffer, vt, origin, tl, zooms, mblur, progress) {
  const hasZoom = zooms?.length > 0;
  const zCv = hasZoom ? new OffscreenCanvas(vt.width, vt.height) : null;
  const zCtx = zCv ? zCv.getContext('2d') : null;
  if (zCtx) zCtx.imageSmoothingQuality = 'high';
  // desenfoque de movimiento en las rampas de zoom, igual que la cámara virtual de la grabación
  const blur = hasZoom && mblur ? new MotionBlur(vt.width, vt.height) : null;
  const fullCrop = { sx: 0, sy: 0, sw: vt.width, sh: vt.height };
  let prevCrop = null;
  const dcfg = decoderConfig(vt);
  if (!dcfg) throw new Error('Códec de video no compatible');
  const t0 = origin * vt.timescale;
  const first = tl.segs[0].s0, last = tl.segs.at(-1).s1;
  // la recodificación no debe notarse: al menos el promedio del original y, como el zoom mueve todo
  // el cuadro, el mismo techo por resolución que la grabación (el modo variable no lo gasta en lo quieto)
  const bytes = vt.samples.reduce((n, s) => n + s.size, 0);
  const srcDur = (vt.samples.at(-1).dts + vt.samples.at(-1).dur - vt.samples[0].dts) / vt.timescale;
  const bySrc = ((bytes * 8) / Math.max(0.5, srcDur)) * 1.15;
  const byRes = vt.width * vt.height * FPS * 0.16;
  const bitrate = Math.round(Math.min(40e6, Math.max(10e6, bySrc, byRes)));
  const ecfg = {
    codec: dcfg.codec, width: vt.width, height: vt.height, bitrate, framerate: FPS,
    avc: { format: 'avc' }, latencyMode: 'realtime', bitrateMode: 'variable',
  };
  if (!(await VideoEncoder.isConfigSupported(ecfg).catch(() => ({}))).supported) {
    ecfg.codec = 'avc1.640033';
    if (!(await VideoEncoder.isConfigSupported(ecfg).catch(() => ({}))).supported) throw new Error('No se puede codificar H.264 aquí');
  }

  const out = [];
  let avcC = null;
  let failure = null, wake = null;
  const fail = (e) => { failure = e; wake?.(); };
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.push({ ts: chunk.timestamp, key: chunk.type === 'key', data });
    },
    error: fail,
  });
  encoder.configure(ecfg);

  let held = null;          // último fotograma decodificado (lo que se ve en pantalla en ese instante)
  let heldT = -Infinity;
  let lastOut = -Infinity, lastKey = -Infinity;
  let seg = 0;              // primer tramo que todavía no empezó en la salida
  const emit = (frame, tOut, srcT, force = false) => {
    // Toda la salida vive en la rejilla exacta de 1/60 s (1500 ticks a 90 kHz). Con tiempos sueltos
    // los reproductores y ffmpeg deducen una cadencia de 90000 fps y duplican o descartan frames.
    const q = Math.round(tOut * FPS), lastQ = Math.round(lastOut * FPS);
    if (q > lastQ) tOut = q / FPS;
    else if (force) tOut = (lastQ + 1) / FPS; // empalme: el siguiente hueco libre, como mucho 1/60 s después
    else return; // a 4× sobran fotogramas: como máximo 60 por segundo de salida
    const key = tOut - lastKey >= KEY_EVERY;
    let f;
    if (hasZoom) {
      const z = zoomAt(zooms, srcT);
      const crop = z.scale > 1.001 ? zoomCrop(z, vt.width, vt.height) : fullCrop;
      // solo entre frames consecutivos de salida: un empalme de corte no es un movimiento de cámara
      const dt = tOut - lastOut;
      const field = blur && prevCrop && !force && crop !== fullCrop
        ? cameraBlur(cropCamera(prevCrop, vt.width), cropCamera(crop, vt.width), dt, vt.width, vt.height, FPS)
        : null;
      prevCrop = crop;
      if (crop !== fullCrop) {
        zCtx.drawImage(frame, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, vt.width, vt.height);
        const out = field ? blur.apply(zCv, field) : null;
        f = new VideoFrame(out || zCv, { timestamp: Math.round(tOut * 1e6) });
      } else {
        f = new VideoFrame(frame, { timestamp: Math.round(tOut * 1e6) });
      }
    } else {
      f = new VideoFrame(frame, { timestamp: Math.round(tOut * 1e6) });
    }
    encoder.encode(f, { keyFrame: key });
    f.close();
    lastOut = tOut;
    if (key) lastKey = tOut;
  };
  // En video de tasa variable (pantalla estática), interpola el zoom a 60 fps estrictamente dentro de cada tramo en orden.
  // La rejilla sigue al último frame emitido: si un frame de origen llegó demasiado pronto y se descartó,
  // el siguiente sale a 1/60 s del anterior y no a 1/60 s del descartado (eso dejaba huecos de 26–33 ms).
  const fillSegZoom = (frame, s, tA, tB) => {
    if (!hasZoom || !frame || !(tB > tA)) return;
    if (!zooms.some((z) => z.b > tA && z.a < tB)) return;
    const oA = s.o0 + (tA - s.s0) / s.speed, oB = s.o0 + (tB - s.s0) / s.speed;
    let to = lastOut + 1 / FPS;
    if (!(to > oA)) to = oA + 1 / FPS;
    for (; to < oB - 0.002 / s.speed; to += 1 / FPS) {
      emit(frame, to, s.s0 + (to - s.o0) * s.speed);
    }
  };
  const advanceHeldUntil = (limitT, fallbackFrame = null) => {
    const srcFrame = held || fallbackFrame;
    if (!srcFrame) return;
    const baseT = held ? heldT : first;
    // primero completa cualquier tramo ya iniciado que solape [baseT, limitT]
    if (seg > 0) {
      const prev = tl.segs[seg - 1];
      const a = Math.max(baseT, prev.s0), b = Math.min(limitT, prev.s1);
      if (b > a) fillSegZoom(srcFrame, prev, a, b);
    }
    // luego avanza los tramos nuevos que comienzan antes de limitT, respetando cortes y orden temporal
    while (seg < tl.segs.length && tl.segs[seg].s0 < limitT - 0.0005) {
      const s = tl.segs[seg];
      const jumped = seg > 0 && s.s0 > tl.segs[seg - 1].s1 + 0.001;
      emit(srcFrame, s.o0, s.s0, jumped || !held);
      const b = Math.min(limitT, s.s1);
      if (b > s.s0) fillSegZoom(srcFrame, s, s.s0, b);
      seg++;
    }
  };
  const decoder = new VideoDecoder({
    output: (frame) => {
      const t = frame.timestamp / 1e6;
      advanceHeldUntil(t, frame);
      let startsSeg = false;
      while (seg < tl.segs.length && tl.segs[seg].s0 <= t + 0.0005) { startsSeg = true; seg++; }
      const tOut = tl.at(t);
      if (tOut != null) emit(frame, tOut, t, startsSeg);
      held?.close();
      held = frame;
      heldT = t;
      progress(Math.min(1, (t - first) / Math.max(0.001, last - first)));
    },
    error: fail,
  });
  decoder.configure(dcfg);

  const s = vt.samples;
  const a = t0 + first * vt.timescale, b = t0 + last * vt.timescale;
  let i = 0;
  for (let k = 0; k < s.length; k++) { if (s[k].dts <= a && s[k].key) i = k; if (s[k].dts > a) break; }
  const src = new Uint8Array(buffer);
  for (let k = i; k < s.length && s[k].dts < b; k++) {
    if (failure) throw failure;
    while (!failure && (decoder.decodeQueueSize > 6 || encoder.encodeQueueSize > 6)) {
      await waitQueue(decoder, encoder, (fn) => { wake = fn; });
    }
    if (failure) throw failure;
    const x = s[k];
    decoder.decode(new EncodedVideoChunk({
      type: x.key ? 'key' : 'delta',
      timestamp: Math.round(((x.dts - t0 + x.cto) / vt.timescale) * 1e6),
      duration: Math.round((x.dur / vt.timescale) * 1e6),
      data: src.subarray(x.offset, x.offset + x.size),
    }));
  }
  await decoder.flush();
  advanceHeldUntil(last);
  // tramos finales sin cambios en pantalla: se sostiene el último fotograma
  for (; seg < tl.segs.length; seg++) if (held) emit(held, tl.segs[seg].o0, tl.segs[seg].s0, true);
  held?.close();
  await encoder.flush();
  decoder.close();
  encoder.close();
  blur?.dispose();
  if (failure) throw failure;
  if (!out.length || !avcC) throw new Error('El codificador no devolvió video');

  // Sin fotogramas B (latencyMode: 'realtime'), el orden de salida es el orden de decodificación;
  // garantizamos dts estrictamente creciente sin desplazar empalmes ni exceder la duración del editor.
  const end = Math.round(tl.total * VTS);
  const minTicks = 90; // 1 ms en 90 kHz
  const dtsList = [];
  let prevDts = -minTicks;
  for (const c of out) {
    let dts = Math.max(0, Math.round((c.ts / 1e6) * VTS));
    if (dts < prevDts + minTicks) dts = prevDts + minTicks;
    prevDts = dts;
    dtsList.push(dts);
  }
  const samples = out.map((c, k) => {
    const dts = dtsList[k];
    const next = k + 1 < out.length ? dtsList[k + 1] : Math.max(end, dts + minTicks);
    return { dts, dur: Math.max(minTicks, next - dts), key: c.key, data: c.data };
  });
  return {
    track: {
      id: 1, timescale: VTS, lang: vt.lang, handler: 'vide', width: vt.width, height: vt.height,
      hdlr: vt.hdlr, mediaHeader: vt.mediaHeader, dinf: vt.dinf, stsd: avcStsd(avcC, vt.width, vt.height),
    },
    samples,
  };
}

/* ---------- audio: los tramos acelerados quedan en silencio ---------- */

async function renderAudio(buffer, at, origin, tl, progress) {
  const dcfg = audioConfig(at);
  if (!dcfg || !(await AudioDecoder.isConfigSupported(dcfg).catch(() => ({}))).supported) return null;
  const sr = dcfg.sampleRate, ch = dcfg.numberOfChannels;
  const ecfg = { codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: ch, bitrate: AUDIO_BITRATE };
  if (!(await AudioEncoder.isConfigSupported(ecfg).catch(() => ({}))).supported) return null;

  const out = [];
  let asc = null, failure = null, wake = null;
  const fail = (e) => { failure = e; wake?.(); };
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !asc) asc = new Uint8Array(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.push({ ts: chunk.timestamp, dur: chunk.duration, data });
    },
    error: fail,
  });
  encoder.configure(ecfg);

  let pos = 0; // muestras ya entregadas al codificador (eje de salida)
  const total = Math.round(tl.total * sr);
  const push = (planes, n) => {
    const data = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) data.set(planes[c].subarray(0, n), c * n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round((pos / sr) * 1e6), data });
    encoder.encode(ad);
    ad.close();
    pos += n;
  };
  const silence = (until) => {
    const z = new Float32Array(4096);
    while (pos < until) push(Array.from({ length: ch }, () => z), Math.min(4096, until - pos));
  };

  const decoder = new AudioDecoder({
    output: (d) => {
      const t = d.timestamp / 1e6, n = d.numberOfFrames;
      const planes = [];
      for (let c = 0; c < ch; c++) { const p = new Float32Array(n); d.copyTo(p, { planeIndex: Math.min(c, d.numberOfChannels - 1), format: 'f32-planar' }); planes.push(p); }
      d.close();
      for (const s of tl.segs) {
        if (s.speed !== 1) continue;
        const a = Math.max(t, s.s0), b = Math.min(t + n / sr, s.s1);
        if (b <= a) continue;
        let from = Math.round((a - t) * sr);
        const to = Math.round((b - t) * sr);
        let dst = Math.round((s.o0 + (a - s.s0)) * sr);
        if (dst > pos) silence(dst);                       // hueco (tramo acelerado o sin audio)
        if (dst < pos) { from += pos - dst; dst = pos; }   // solape por redondeo
        if (to > from) push(planes.map((p) => p.subarray(from, to)), to - from);
      }
      progress(Math.min(1, pos / Math.max(1, total)));
    },
    error: fail,
  });
  decoder.configure(dcfg);

  const s = at.samples;
  const t0 = origin * at.timescale;
  const first = tl.segs[0].s0, last = tl.segs.at(-1).s1;
  const src = new Uint8Array(buffer);
  for (const x of s) {
    const t = (x.dts - t0) / at.timescale;
    if (t + x.dur / at.timescale < first - 0.1 || t > last + 0.1) continue;
    if (failure) throw failure;
    while (!failure && (decoder.decodeQueueSize > 16 || encoder.encodeQueueSize > 16)) await waitQueue(decoder, encoder, (fn) => { wake = fn; });
    if (failure) throw failure;
    decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(t * 1e6), duration: Math.round((x.dur / at.timescale) * 1e6), data: src.subarray(x.offset, x.offset + x.size) }));
  }
  await decoder.flush();
  silence(total);
  await encoder.flush();
  decoder.close();
  encoder.close();
  if (failure) throw failure;
  if (!out.length || !asc) return null;

  let dts = 0;
  const samples = out.sort((p, q) => p.ts - q.ts).map((c) => {
    const dur = Math.max(1, Math.round(((c.dur || (1024 / sr) * 1e6) / 1e6) * sr));
    const r = { dts, dur, key: true, data: c.data };
    dts += dur;
    return r;
  });
  return {
    track: {
      id: 2, timescale: sr, lang: at.lang, handler: 'soun', width: 0, height: 0,
      hdlr: at.hdlr, mediaHeader: at.mediaHeader, dinf: at.dinf, stsd: aacStsd(asc, ch, sr, AUDIO_BITRATE),
    },
    samples,
  };
}
