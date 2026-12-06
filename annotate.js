// Dibujo en vivo: lápiz, flecha y óvalo sobre los dispositivos. Cada trazo se desvanece solo.
// El lienzo vive dentro del elemento que se graba, así sale en el video tal cual (y con el zoom).
import { $, $$ } from './ui.js';

const HOLD = 2200;   // ms visible después de soltar
const FADE = 450;    // ms de desvanecido
const WIDTH = 4.5;   // grosor en px CSS
const MAX_PX = 16e6; // tope de píxeles del lienzo (dispositivos muy grandes o varios a la vez)

const st = {
  on: false, tool: 'pen', color: '#ff3b30',
  host: null, cv: null, ctx: null, k: 1, w: 0, h: 0, ro: null,
  shapes: [], cur: null, raf: 0, wake: 0,
};
let hooks = { hostFor: () => document.body, onChange: () => {} };

export function initAnnotate(h) {
  hooks = { ...hooks, ...h };
  const bar = $('#drawbar');
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) { st.tool = b.dataset.tool; reflect(); }
    else if (b.dataset.color) { st.color = b.dataset.color; reflect(); }
    else if (b.dataset.a === 'clear') clearAll();
    else if (b.dataset.a === 'done') setDrawing(false);
  });
  // sin robar el foco: el teclado sigue llegando a la página
  bar.addEventListener('pointerdown', (e) => e.preventDefault());
  reflect();
}

export const isDrawing = () => st.on;

export function setDrawing(on) {
  on = !!on;
  if (on === st.on) return;
  st.on = on;
  if (on) mount(hooks.hostFor());
  if (st.cv) st.cv.classList.toggle('on', on);
  const bar = $('#drawbar');
  bar.hidden = !on;
  if (on) placeBar();
  hooks.onChange(on);
  if (!on) { st.cur = null; schedule(); }
}

export const toggleDrawing = () => setDrawing(!st.on);

// La grabación cambia el elemento que se captura: el lienzo se muda con lo que haya dibujado
export function rehost() {
  if (!st.cv && !st.on) return;
  const host = hooks.hostFor();
  if (host === st.host) return;
  unmount();
  st.shapes = [];
  if (st.on) mount(host);
}

export function undo() {
  if (!st.shapes.length) return false;
  st.shapes.pop();
  schedule();
  return true;
}

function clearAll() {
  st.shapes = [];
  st.cur = null;
  schedule();
}

export function placeBar() {
  const bar = $('#drawbar');
  if (bar.hidden) return;
  const s = $('#stage').getBoundingClientRect();
  const btn = $('#drawbtn').getBoundingClientRect();
  // bajo su botón, como Marcación en Vista Previa; en presentación (sin barra), arriba al centro
  const present = document.body.classList.contains('present') || !btn.width;
  const w = bar.offsetWidth;
  const rawX = present ? s.left + s.width / 2 : btn.left + btn.width / 2;
  const cx = Math.max(12 + w / 2, Math.min(innerWidth - 12 - w / 2, rawX));
  const y = present ? Math.max(12, s.top + 12) : btn.bottom + 8;
  bar.style.transform = `translate3d(${Math.round(cx - w / 2)}px, ${Math.round(y)}px, 0)`;
}

function reflect() {
  for (const b of $$('#drawbar [data-tool]')) b.classList.toggle('on', b.dataset.tool === st.tool);
  for (const b of $$('#drawbar [data-color]')) b.classList.toggle('on', b.dataset.color === st.color);
}

/* ---------- lienzo ---------- */

function mount(host) {
  if (st.cv && st.host === host) return;
  unmount();
  st.host = host;
  host.classList.add('annot-host');
  const cv = document.createElement('canvas');
  cv.className = st.on ? 'annot on' : 'annot';
  host.append(cv);
  st.cv = cv;
  st.ctx = cv.getContext('2d');
  st.ro = new ResizeObserver(() => size());
  st.ro.observe(host);
  size();
  cv.addEventListener('pointerdown', down);
}

function unmount() {
  cancelAnimationFrame(st.raf); st.raf = 0;
  clearTimeout(st.wake); st.wake = 0;
  st.ro?.disconnect(); st.ro = null;
  st.cv?.remove(); st.cv = null; st.ctx = null;
  st.host?.classList.remove('annot-host');
  st.host = null;
  st.w = 0; st.h = 0; st.k = 1;
}

function size() {
  const { cv, host } = st;
  if (!cv) return;
  const w = host.clientWidth, h = host.clientHeight;
  const k = Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PX / Math.max(1, w * h)));
  if (w === st.w && h === st.h && k === st.k) return;
  st.w = w; st.h = h; st.k = k;
  cv.width = Math.max(1, Math.round(w * k));
  cv.height = Math.max(1, Math.round(h * k));
  paint(performance.now());
}

/* ---------- gestos ---------- */

function point(e) {
  const r = st.cv.getBoundingClientRect();
  // el anfitrión puede estar escalado: se pasa a px CSS propios del lienzo
  return [((e.clientX - r.left) * st.w) / r.width, ((e.clientY - r.top) * st.h) / r.height];
}

function down(e) {
  if (!st.on || e.button !== 0) return;
  e.preventDefault();
  hooks.onActivity?.();
  const cv = st.cv;
  cv.setPointerCapture(e.pointerId);
  const p = point(e);
  st.cur = { tool: st.tool, color: st.color, pts: [p], a: p, b: p, circle: false, done: null };
  st.shapes.push(st.cur);
  const move = (ev) => {
    const s = st.cur;
    if (!s) return;
    hooks.onActivity?.();
    if (s.tool === 'pen') for (const c of ev.getCoalescedEvents?.() || [ev]) s.pts.push(point(c));
    else { s.b = point(ev); s.circle = ev.shiftKey; }
    schedule();
  };
  const up = () => {
    cv.removeEventListener('pointermove', move);
    cv.removeEventListener('pointerup', up);
    cv.removeEventListener('pointercancel', up);
    const s = st.cur;
    st.cur = null;
    if (!s) return;
    // un clic sin arrastre no deja nada (salvo un punto con el lápiz)
    const tiny = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) < 6;
    if (s.tool !== 'pen' && tiny) st.shapes.splice(st.shapes.indexOf(s), 1);
    else s.done = performance.now();
    schedule();
  };
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  schedule();
}

/* ---------- pintura: solo mientras algo cambia ---------- */

function schedule() {
  if (!st.ctx || st.raf) return;
  clearTimeout(st.wake); st.wake = 0;
  st.raf = requestAnimationFrame((t) => { st.raf = 0; paint(t); });
}

const alphaOf = (s, now) => {
  if (s.done == null) return 1;
  const t = now - s.done - HOLD;
  if (t <= 0) return 1;
  const x = Math.min(1, t / FADE);
  return 1 - x * x * (3 - 2 * x);
};

function paint(now) {
  const { ctx, cv, k } = st;
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  st.shapes = st.shapes.filter((s) => s.done == null || now - s.done < HOLD + FADE);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = WIDTH;
  ctx.shadowColor = 'rgba(0, 0, 0, .28)';
  ctx.shadowBlur = 4 * k;
  ctx.shadowOffsetY = 1 * k;
  let fading = false, nextFade = Infinity;
  for (const s of st.shapes) {
    const a = alphaOf(s, now);
    if (a < 1) fading = true;
    else if (s.done != null) nextFade = Math.min(nextFade, s.done + HOLD);
    ctx.globalAlpha = a;
    ctx.strokeStyle = ctx.fillStyle = s.color;
    draw(s);
  }
  ctx.globalAlpha = 1;
  if (fading) schedule();
  else if (nextFade < Infinity) st.wake = setTimeout(schedule, Math.max(0, nextFade - performance.now()));
  // apagado y sin nada que mostrar: el lienzo se retira
  else if (!st.on && !st.shapes.length) unmount();
}

function draw(s) {
  const { ctx } = st;
  ctx.beginPath();
  if (s.tool === 'pen') {
    const p = s.pts;
    if (p.length < 3) {
      ctx.arc(p[0][0], p[0][1], WIDTH / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    // curva por los puntos medios: trazo suave sin esquinas
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length - 1; i++) {
      ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    }
    ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
    ctx.stroke();
  } else if (s.tool === 'arrow') {
    const [x0, y0] = s.a, [x1, y1] = s.b;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return;
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const head = Math.min(26, Math.max(13, len * 0.28));
    const spread = 0.5;
    const back = head * Math.cos(spread) * 0.7;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 - back * Math.cos(ang), y1 - back * Math.sin(ang));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(ang - spread), y1 - head * Math.sin(ang - spread));
    ctx.lineTo(x1 - head * Math.cos(ang + spread), y1 - head * Math.sin(ang + spread));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    let rx = Math.abs(s.b[0] - s.a[0]) / 2, ry = Math.abs(s.b[1] - s.a[1]) / 2;
    if (s.circle) rx = ry = Math.max(rx, ry);
    const cx = s.a[0] + Math.sign(s.b[0] - s.a[0]) * rx, cy = s.a[1] + Math.sign(s.b[1] - s.a[1]) * ry;
    if (rx < 1 || ry < 1) return;
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}
