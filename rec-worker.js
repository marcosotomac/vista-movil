// Compositor de grabación. Corre en un worker para que la interfaz no pierda ni un frame.
// Recibe los frames del dispositivo capturado y dibuja el lienzo final: fondo, formato,
// cámara virtual con zoom automático y burbuja de webcam. Entrega frames a una pista de video.
'use strict';

let W = 0, H = 0;           // tamaño del lienzo (0 = el de la captura)
let round = 0;              // radio de las esquinas (fracción del ancho) cuando se graba solo la pantalla
let bg = '#e8e8eb';
let zoomLevel = 1.5;
let margin = 0.9;           // cuánto del lienzo ocupa el dispositivo en los formatos fijos
let canvas = null, ctx = null;
let writer = null;
let src = null;             // último frame del dispositivo
let cam = null;             // último frame de la webcam
let bubble = { x: 0.84, y: 0.86, d: 0.24, on: false };
let dirty = true;
let writing = false;
let stopped = false;

// cámara virtual: centro (cx, cy) y zoom z, con resortes críticamente amortiguados
const C = { z: 1, cx: 0, cy: 0, vz: 0, vcx: 0, vcy: 0, tz: 1, tcx: 0, tcy: 0 };
let pressed = false;
let lastAct = 0;
const HOLD = 1900;          // ms sin actividad antes de volver a la vista completa
const W_ZOOM = 6.5, W_PAN = 6;

function layout() {
  const sw = src.displayWidth, sh = src.displayHeight;
  const s = Math.min((W * margin) / sw, (H * margin) / sh);
  const w = sw * s, h = sh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

function ensureCanvas() {
  if (canvas) return;
  if (!W || !H) { W = src.displayWidth & ~1; H = src.displayHeight & ~1; }
  canvas = new OffscreenCanvas(W, H);
  ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  ctx.imageSmoothingQuality = 'high';
  C.cx = C.tcx = W / 2;
  C.cy = C.tcy = H / 2;
  postMessage({ type: 'size', W, H });
}

const clampView = (z, x, y) => {
  const hw = W / (2 * z), hh = H / (2 * z);
  return [Math.min(W - hw, Math.max(hw, x)), Math.min(H - hh, Math.max(hh, y))];
};

// Punto del lienzo a partir de coordenadas normalizadas de la captura
function toCanvas(nx, ny) {
  const r = layout();
  return [r.x + nx * r.w, r.y + ny * r.h];
}

function focus(m) {
  if (!src || !canvas || zoomLevel <= 1) return;
  const [x, y] = toCanvas(m.x, m.y);
  const now = performance.now();
  if (m.phase === 'down') {
    pressed = true;
    lastAct = now;
    const zoomedOut = C.tz <= 1.001;
    C.tz = zoomLevel;
    // ya con zoom: solo se mueve si el toque cae fuera de la zona central de la vista
    const hw = W / (2 * C.tz) * 0.62, hh = H / (2 * C.tz) * 0.62;
    if (zoomedOut || Math.abs(x - C.tcx) > hw || Math.abs(y - C.tcy) > hh) { C.tcx = x; C.tcy = y; }
  } else if (m.phase === 'move' && pressed) {
    lastAct = now;
    const hw = W / (2 * C.tz) * 0.7, hh = H / (2 * C.tz) * 0.7;
    if (Math.abs(x - C.tcx) > hw) C.tcx += (x - C.tcx) - Math.sign(x - C.tcx) * hw;
    if (Math.abs(y - C.tcy) > hh) C.tcy += (y - C.tcy) - Math.sign(y - C.tcy) * hh;
  } else if (m.phase === 'up') {
    pressed = false;
    lastAct = now;
  }
  [C.tcx, C.tcy] = clampView(C.tz, C.tcx, C.tcy);
  dirty = true;
}

function spring(x, v, t, w, dt) {
  const a = w * w * (t - x) - 2 * w * v;
  v += a * dt;
  return [x + v * dt, v];
}

let lastT = 0;
function step(now) {
  const dt = Math.min(1 / 30, lastT ? (now - lastT) / 1000 : 1 / 60);
  lastT = now;
  if (!pressed && C.tz > 1 && now - lastAct > HOLD) { C.tz = 1; C.tcx = W / 2; C.tcy = H / 2; }
  const before = C.z + C.cx + C.cy;
  [C.z, C.vz] = spring(C.z, C.vz, C.tz, W_ZOOM, dt);
  [C.cx, C.vcx] = spring(C.cx, C.vcx, C.tcx, W_PAN, dt);
  [C.cy, C.vcy] = spring(C.cy, C.vcy, C.tcy, W_PAN, dt);
  if (Math.abs(C.z - C.tz) < 0.0005 && Math.abs(C.vz) < 0.001) { C.z = C.tz; C.vz = 0; }
  if (Math.abs(C.cx - C.tcx) < 0.05 && Math.abs(C.vcx) < 0.05) { C.cx = C.tcx; C.vcx = 0; }
  if (Math.abs(C.cy - C.tcy) < 0.05 && Math.abs(C.vcy) < 0.05) { C.cy = C.tcy; C.vcy = 0; }
  C.z = Math.max(1, C.z);
  [C.cx, C.cy] = clampView(C.z, C.cx, C.cy);
  if (C.z + C.cx + C.cy !== before) dirty = true;
}

function draw() {
  const r = layout();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const z = C.z;
  ctx.setTransform(z, 0, 0, z, W / 2 - C.cx * z, H / 2 - C.cy * z);
  if (round) {
    const rad = r.w * round;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, .28)';
    ctx.shadowBlur = r.w * 0.08;
    ctx.shadowOffsetY = r.w * 0.03;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, rad);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, rad);
    ctx.clip();
    ctx.drawImage(src, r.x, r.y, r.w, r.h);
    ctx.restore();
  } else {
    ctx.drawImage(src, r.x, r.y, r.w, r.h);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (bubble.on && cam) drawBubble();
}

function drawBubble() {
  const D = bubble.d * Math.min(W, H);
  const x = bubble.x * W, y = bubble.y * H, rad = D / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, .32)';
  ctx.shadowBlur = D * 0.14;
  ctx.shadowOffsetY = D * 0.045;
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, Math.PI * 2);
  ctx.fillStyle = '#1c1c1e';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, Math.PI * 2);
  ctx.clip();
  // recorte cuadrado al centro y en espejo, como la cámara frontal
  const cw = cam.displayWidth, ch = cam.displayHeight, s = Math.min(cw, ch);
  ctx.translate(x + rad, y - rad);
  ctx.scale(-1, 1);
  ctx.drawImage(cam, (cw - s) / 2, (ch - s) / 2, s, s, 0, 0, D, D);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, rad - 0.75, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
  ctx.stroke();
}

let lastEmit = 0;
const FRAME_MS = 1000 / 60;
async function emit(now) {
  if (writing || !dirty || !src || stopped) return;
  // 60 fps exactos aunque la pantalla vaya a 120 Hz: menos trabajo para el codificador y tiempos limpios
  if (now - lastEmit < FRAME_MS - 1.5) return;
  lastEmit = now;
  writing = true;
  dirty = false;
  try {
    draw();
    const f = new VideoFrame(canvas, { timestamp: Math.round(performance.now() * 1000) });
    try { await writer.write(f); } finally { f.close(); }
  } catch {}
  writing = false;
}

const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(() => fn(performance.now()), 16);
function loop(now) {
  if (stopped) return;
  if (canvas) step(now);
  emit(now);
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

onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    W = m.W & ~1; H = m.H & ~1;
    round = m.round || 0;
    bg = m.bg || bg;
    zoomLevel = m.zoom || 1;
    margin = m.margin || margin;
    if (m.bubble) bubble = { ...bubble, ...m.bubble };
    writer = m.out.getWriter();
    pump(m.src, (f) => { src?.close(); src = f; ensureCanvas(); dirty = true; });
    if (m.cam) pump(m.cam, (f) => { cam?.close(); cam = f; if (bubble.on) dirty = true; });
    raf(loop);
  } else if (m.type === 'focus') {
    focus(m);
  } else if (m.type === 'bubble') {
    bubble = { ...bubble, ...m.bubble };
    dirty = true;
  } else if (m.type === 'stop') {
    stopped = true;
    src?.close(); cam?.close();
    try { writer?.close(); } catch {}
    close();
  }
};
