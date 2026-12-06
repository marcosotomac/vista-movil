// Grabación en vivo. Corre en un worker para que la interfaz no pierda ni un frame.
// Recibe los frames del dispositivo capturado, los compone con compositor.js y los entrega a una
// pista de video a 60 fps. En paralelo guarda la «toma» para el editor: la captura cruda
// codificada por software (para no competir con MediaRecorder) y un registro de eventos (toques, teclas, burbuja) con el mismo reloj,
// así el editor puede recomponer el video con otro estilo sin volver a grabar.
import * as K from './compositor.js';
import { MAX_PX } from './compositor.js';

let writer = null;
let inflight = 0;            // frames entregados al codificador y aún sin confirmar
const MAX_INFLIGHT = 2;     // dos en vuelo: se dibuja el siguiente mientras la GPU termina el anterior
let stopped = false;
let paused = false, pausedAt = 0, pausedTotal = 0;
const clockNow = (now = performance.now()) => (paused ? pausedAt : now) - pausedTotal;

/* ---------- toma: captura cruda + eventos ---------- */

const KEY_EVERY = 2000;     // ms entre fotogramas clave de la captura cruda
const events = [];          // { t, k, ... } en ms del reloj de grabación
let t0 = null;              // reloj al arrancar MediaRecorder: el segundo 0 del video
let base = null;            // parámetros con los que se grabó

// Codificador de una fuente (pantalla o cámara). Si un fotograma llega con otro tamaño (la ventana
// cambió), se escala al primero: la toma tiene un solo formato y el editor la decodifica de corrido.
function rawTrack(fps, bpp) {
  const t = { enc: null, w: 0, h: 0, avcC: null, chunks: [], lastKey: -1e9, lastTs: -1e9, failed: false, cv: null };
  t.push = (f, now) => {
    if (t.failed || stopped) return;
    try {
      if (!t.enc) {
        // mismo tope que el video en vivo. Se codifica por software: un segundo codificador por
        // hardware compite con el de MediaRecorder y este pierde fotogramas durante segundos.
        const k = Math.min(1, Math.sqrt(MAX_PX / (f.displayWidth * f.displayHeight)));
        t.w = Math.round(f.displayWidth * k) & ~1; t.h = Math.round(f.displayHeight * k) & ~1;
        if (t.w < 2 || t.h < 2) return;
        t.enc = new VideoEncoder({
          output: (chunk, meta) => {
            if (meta?.decoderConfig?.description && !t.avcC) t.avcC = new Uint8Array(meta.decoderConfig.description);
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            t.chunks.push({ ts: chunk.timestamp, key: chunk.type === 'key', data });
          },
          error: () => { t.failed = true; },
        });
        t.enc.configure({
          codec: 'avc1.640033', width: t.w, height: t.h, framerate: fps, avc: { format: 'avc' },
          bitrate: Math.round(Math.min(40e6, Math.max(6e6, t.w * t.h * fps * bpp))),
          bitrateMode: 'variable', latencyMode: 'realtime', hardwareAcceleration: 'prefer-software',
        });
      }
      // nunca frena la grabación en vivo: si el codificador va atrasado, este fotograma se omite
      if (t.enc.encodeQueueSize > 3) return;
      if (now - t.lastTs < 1000 / fps - 3) return;
      t.lastTs = now;
      const ts = Math.round(now * 1000);
      const key = now - t.lastKey >= KEY_EVERY;
      if (key) t.lastKey = now;
      let frame = f;
      if (f.displayWidth !== t.w || f.displayHeight !== t.h) {
        if (!t.cv) {
          t.cv = new OffscreenCanvas(t.w, t.h);
          t.cx = t.cv.getContext('2d', { alpha: false, desynchronized: true });
          t.cx.imageSmoothingQuality = 'high';
        }
        t.cx.drawImage(f, 0, 0, t.w, t.h);
        frame = new VideoFrame(t.cv, { timestamp: ts });
      } else {
        frame = new VideoFrame(f, { timestamp: ts });
      }
      t.enc.encode(frame, { keyFrame: key });
      frame.close();
    } catch { t.failed = true; }
  };
  t.finish = async () => {
    try { await t.enc?.flush(); } catch { t.failed = true; }
    try { t.enc?.close(); } catch {}
    if (t.failed || !t.avcC || !t.chunks.length) return null;
    return { w: t.w, h: t.h, avcC: t.avcC, chunks: t.chunks };
  };
  return t;
}
const raw = rawTrack(60, 0.16);
const camRaw = rawTrack(30, 0.12);
const log = (e) => { if (!paused && !stopped) events.push({ t: clockNow(), ...e }); };

/* ---------- salida en vivo a 60 fps ---------- */

let nextEmit = 0, lastRaf = 0, rafStep = 1000 / 60, lastFrameTs = -1000;
const FRAME_MS = 1000 / 60;
async function emit(now, vNow) {
  if (inflight >= MAX_INFLIGHT || !K.wantsFrame(vNow) || !K.hasSource() || stopped || paused) return;
  // cadencia fija de 60 fps bloqueada en fase para pantallas de 60, 75, 90, 120, 144 y 240 Hz
  const tol = Math.min(FRAME_MS * 0.45, rafStep * 0.48);
  if (nextEmit && now + tol < nextEmit) return;
  nextEmit = (!nextEmit || now - nextEmit > FRAME_MS * 2) ? now + FRAME_MS : nextEmit + FRAME_MS;
  inflight++;
  K.clearDirty();
  try {
    K.draw(vNow);
    const ts = Math.max(lastFrameTs + 1000, Math.round(clockNow() * 1000));
    lastFrameTs = ts;
    const f = new VideoFrame(K.getCanvas(), { timestamp: ts });
    try { await writer.write(f); } finally { f.close(); }
  } catch {}
  inflight--;
}

const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(() => fn(performance.now()), 16);
function loop(now) {
  if (stopped) return;
  if (lastRaf) {
    const dt = now - lastRaf;
    if (dt > 1 && dt < 100) rafStep = rafStep * 0.8 + dt * 0.2;
  }
  lastRaf = now;
  if (!paused) {
    const vNow = clockNow(now);
    if (K.getCanvas()) K.step(vNow);
    emit(now, vNow);
  }
  raf(loop);
}

async function pump(readable, onFrame) {
  const reader = readable.getReader();
  for (;;) {
    let r;
    try { r = await reader.read(); } catch { break; }
    if (r.done || stopped) { r.value?.close(); break; }
    onFrame(r.value);
  }
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    K.configure(m);
    base = { W: m.W, H: m.H, round: m.round || 0, crop: m.crop || null, margin: m.margin, zoom: m.zoom, tilt: m.tilt, bubble: m.bubble, cursor: !!m.cursor, mblur: !!m.mblur };
    writer = m.out.getWriter();
    pump(m.src, (f) => {
      if (!paused) raw.push(f, clockNow());
      if (K.setSource(f)) { const [W, H] = K.size(); postMessage({ type: 'size', W, H }); }
    });
    if (m.cam) pump(m.cam, (f) => { if (!paused) camRaw.push(f, clockNow()); K.setCam(f); });
    raf(loop);
  } else if (m.type === 'focus') {
    if (paused) return;
    log({ k: 'f', phase: m.phase, x: m.x, y: m.y, r: m.r, src: m.src, touch: m.touch });
    K.focus(m, clockNow());
  } else if (m.type === 'keys') {
    if (paused) return;
    log({ k: 'k', text: m.text });
    K.keyText(m.text, clockNow());
  } else if (m.type === 'bubble') {
    log({ k: 'b', bubble: m.bubble });
    K.setBubble(m.bubble);
  } else if (m.type === 'crop') {
    log({ k: 'c', crop: m.crop || null, round: m.round });
    K.setCrop(m.crop, m.round);
  } else if (m.type === 'start') {
    t0 = clockNow();
  } else if (m.type === 'pause') {
    if (!paused) {
      paused = true;
      pausedAt = performance.now();
      K.pauseReset();
    }
  } else if (m.type === 'resume') {
    if (paused) {
      pausedTotal += performance.now() - pausedAt;
      paused = false;
      events.push({ t: clockNow(), k: 'p' });
      K.resumeReset();
      nextEmit = 0;
    }
  } else if (m.type === 'finish') {
    // la toma para el editor: se entrega antes de cerrar (los búferes se transfieren, sin copias)
    const [video, camera] = await Promise.all([raw.finish(), camRaw.finish()]);
    const take = video && t0 != null ? { raw: video, cam: camera, events, t0, base } : null;
    const bufs = take ? [video, camera].filter(Boolean).flatMap((t) => t.chunks.map((c) => c.data.buffer)) : [];
    postMessage({ type: 'take', take }, bufs);
  } else if (m.type === 'stop') {
    stopped = true;
    K.dispose();
    writer?.close().catch(() => {});
    close();
  }
};
