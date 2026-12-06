// Volumen normalizado del audio grabado (al abrir el editor). Dos pasadas por WebCodecs: la primera
// mide la sonoridad integrada (BS.1770) y el pico; si hace falta, la segunda aplica la ganancia con
// el limitador y vuelve a codificar AAC. Si el audio ya está en su punto, no se toca (sin pérdida).
import { audioConfig, aacStsd } from './mp4.js';
import { LoudnessMeter, Limiter, normalizeGain } from './loudness.js';

const BITRATE = 192000;

onmessage = async (e) => {
  try {
    postMessage({ done: await normalize(e.data) });
  } catch (err) {
    postMessage({ error: String(err?.message || err) });
  }
};

// Decodifica la pista en orden y entrega a onPlanes(planes, n, µs) cada bloque (f32 planar)
async function decodeAll(track, bytes, cfg, onPlanes) {
  let failure = null;
  const ch = cfg.numberOfChannels;
  const dec = new AudioDecoder({
    output: (d) => {
      const n = d.numberOfFrames, planes = [], ts = d.timestamp;
      for (let c = 0; c < ch; c++) {
        const p = new Float32Array(n);
        d.copyTo(p, { planeIndex: Math.min(c, d.numberOfChannels - 1), format: 'f32-planar' });
        planes.push(p);
      }
      d.close();
      onPlanes(planes, n, ts);
    },
    error: (err) => { failure = err; },
  });
  dec.configure(cfg);
  const src = new Uint8Array(bytes);
  for (const x of track.samples) {
    if (failure) throw failure;
    if (dec.decodeQueueSize > 32) await new Promise((r) => dec.addEventListener('dequeue', r, { once: true }));
    dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((x.dts / track.timescale) * 1e6), data: src.subarray(x.offset, x.offset + x.size) }));
  }
  await dec.flush();
  dec.close();
  if (failure) throw failure;
}

// Retardo del codificador AAC (muestras de cebado): depende de la plataforma, así que se mide
// codificando y decodificando un impulso. Sin compensarlo, el audio saldría ~30 ms tarde.
async function encoderDelay(ecfg) {
  const sr = ecfg.sampleRate, ch = ecfg.numberOfChannels, at = 4800, n = 14400;
  const chunks = [];
  let asc = null;
  const enc = new AudioEncoder({
    output: (c, meta) => { if (meta?.decoderConfig?.description && !asc) asc = new Uint8Array(meta.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ ts: c.timestamp, d }); },
    error: () => {},
  });
  enc.configure(ecfg);
  const data = new Float32Array(n * ch);
  for (let c = 0; c < ch; c++) data[c * n + at] = 0.5;
  const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: 0, data });
  enc.encode(ad);
  ad.close();
  await enc.flush();
  enc.close();
  if (!asc || !chunks.length) return 0;
  const pcm = [];
  const dec = new AudioDecoder({ output: (d) => { const p = new Float32Array(d.numberOfFrames); d.copyTo(p, { planeIndex: 0, format: 'f32-planar' }); d.close(); pcm.push(p); }, error: () => {} });
  dec.configure({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: ch, description: asc });
  for (const c of chunks) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: c.ts, data: c.d }));
  await dec.flush();
  dec.close();
  let best = 0, idx = at, i = 0;
  for (const p of pcm) for (const v of p) { if (Math.abs(v) > best) { best = Math.abs(v); idx = i; } i++; }
  const delay = idx - at;
  return delay > 0 && delay < sr * 0.2 ? delay : 0;
}

async function normalize({ track, bytes }) {
  const cfg = audioConfig(track);
  if (!cfg || !(await AudioDecoder.isConfigSupported(cfg).catch(() => ({}))).supported) return { skipped: 'codec' };
  const sr = cfg.sampleRate, ch = cfg.numberOfChannels;

  const meter = new LoudnessMeter(sr, ch);
  await decodeAll(track, bytes, cfg, (p, n) => meter.push(p, n));
  const lufs = meter.integrated();
  const gain = normalizeGain(lufs, meter.peak);
  if (!gain) return { skipped: 'ok', lufs, peak: meter.peak };

  const ecfg = { codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: ch, bitrate: BITRATE };
  if (!(await AudioEncoder.isConfigSupported(ecfg).catch(() => ({}))).supported) return { skipped: 'encoder', lufs };
  const out = [];
  let asc = null, failure = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !asc) asc = new Uint8Array(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.push({ ts: chunk.timestamp, dur: chunk.duration, data });
    },
    error: (err) => { failure = err; },
  });
  enc.configure(ecfg);
  // el audio empieza donde empezaba el original (mismo origen respecto al video)
  const start = Math.round((track.samples[0].dts / track.timescale) * sr);
  let pos = 0;
  const lim = new Limiter(sr, ch, gain);
  // se descartan tantas muestras iniciales como retrasa el codificador: la salida queda en fase
  let skip = await encoderDelay(ecfg);
  const push = ({ planes, n }) => {
    if (skip > 0) {
      const k = Math.min(skip, n);
      skip -= k;
      planes = planes.map((p) => p.subarray(k));
      n -= k;
    }
    if (!n) return;
    const data = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) data.set(planes[c].subarray(0, n), c * n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round(((start + pos) / sr) * 1e6), data });
    enc.encode(ad);
    ad.close();
    pos += n;
  };
  // un hueco en la pista original (pausa) se rellena con silencio: el audio no se adelanta al video
  let fed = 0;
  await decodeAll(track, bytes, cfg, (p, n, ts) => {
    const at = Math.round((ts / 1e6) * sr) - start;
    if (at > fed + 2) {
      for (let k = at - fed; k > 0;) { const m = Math.min(4096, k); push(lim.process(Array.from({ length: ch }, () => new Float32Array(m)), m)); k -= m; }
      fed = at;
    }
    push(lim.process(p, n));
    fed += n;
  });
  push(lim.flush());
  await enc.flush();
  enc.close();
  if (failure) throw failure;
  if (!out.length || !asc) return { skipped: 'encoder', lufs };

  // muestras contiguas desde el inicio original; el total no pasa de lo que había
  const end = Math.round(((track.samples.at(-1).dts + track.samples.at(-1).dur) / track.timescale) * sr);
  const size = out.reduce((s, c) => s + c.data.byteLength, 0);
  const buf = new Uint8Array(size);
  let off = 0, dts = start;
  const samples = [];
  for (const c of out.sort((p, q) => p.ts - q.ts)) {
    if (dts >= end) break;
    const dur = Math.min(end - dts, Math.max(1, Math.round(((c.dur || (1024 / sr) * 1e6) / 1e6) * sr)));
    buf.set(c.data, off);
    samples.push({ offset: off, size: c.data.byteLength, dur, dts, cto: 0, key: true });
    off += c.data.byteLength;
    dts += dur;
  }
  const t = {
    ...track, timescale: sr, samples,
    stsd: aacStsd(asc, ch, sr, BITRATE),
  };
  return { lufs, gain, peak: meter.peak, track: t, bytes: buf.buffer.slice(0, off) };
}
