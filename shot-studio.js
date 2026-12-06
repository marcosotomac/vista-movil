// Estudio rápido de capturas (estilo CleanShot X / Xnapper): fondos de estudio, proporciones
// sociales, padding, esquinas, sombra y anotaciones vectoriales (pines ①②③, flechas, marcos y blur).
import { $, $$, toast } from './ui.js';
import { BG_PRESETS, presetCss, presetThumb, getBgImage, renderBackground } from './recbg.js';

const RATIOS = { auto: null, '16:9': [16, 9], '4:5': [4, 5], '1:1': [1, 1] };

let open = false;
let srcBmp = null;
let cmpBmp = null;
let cmpSeq = 0;
let srcName = 'captura.png';
let bgCache = null; // { key, bmp }
let bgThumb = null;
let prevFocus = null;
let state = {
  bg: 'web',
  frame: 'window',
  tilt: 'flat',
  ratio: 'auto',
  pad: 56,
  rad: 24,
  shadow: true,
  tool: 'pin',
  color: '#ff3b30',
  split: 0.5,
  items: [], // { k: 'pin'|'arrow'|'rect'|'blur', x0, y0, x1, y1, color, n } (coords normalizadas 0..1 sobre la imagen)
};
let drag = null;
let draggingSplit = false;
let lastMap = null; // { inv: homografía inversa lienzo → captura normalizada, cw, ch }
let deskInfo = null; // captura de escritorio: { host, k, bar, barDark } para dibujar la ventana o la MacBook
let srcHasFrame = false;
let webBg = 'cintas';

export const isShotStudioOpen = () => open;

export function refreshShotBg() {
  return getBgImage().then((b) => {
    if (bgThumb) { URL.revokeObjectURL(bgThumb); bgThumb = null; }
    if (b) bgThumb = URL.createObjectURL(b);
    if (open) { invalidateBg(); reflectUi(); redraw(); }
  }).catch(() => {});
}

export function initShotStudio() {
  const modal = $('#shotstudio');
  const cv = $('#shotcanvas');
  const cmpFile = $('#shotcmpfile');

  refreshShotBg();

  cmpFile?.addEventListener('change', async () => {
    const f = cmpFile.files[0];
    cmpFile.value = '';
    if (!f || !open) return;
    const seq = ++cmpSeq;
    try {
      const bmp = await createImageBitmap(f);
      if (!open || seq !== cmpSeq) { bmp.close(); return; }
      cmpBmp?.close();
      cmpBmp = bmp;
      state.split = 0.5;
      reflectUi();
      redraw();
      toast('Comparación Antes / Después activa · arrastra o usa ← →');
    } catch {
      if (open && seq === cmpSeq) toast('No se pudo abrir la imagen de comparación');
    }
  });

  modal.addEventListener('keydown', (e) => {
    if (!open || !cmpBmp || e.target.closest('input, select, textarea')) return;
    const step = e.shiftKey ? 0.01 : 0.04;
    if (e.key === 'ArrowLeft') { e.preventDefault(); state.split = Math.max(0.04, state.split - step); redraw(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); state.split = Math.min(0.96, state.split + step); redraw(); }
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) { closeShotStudio(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') { closeShotStudio(); return; }
    if (a === 'copy') { exportShot(true); return; }
    if (a === 'save') { exportShot(false); return; }
    if (a === 'undo') { undoShotAnn(); return; }
    if (a === 'clear') { state.items = []; redraw(); reflectUi(); return; }
    if (a === 'compare') {
      cmpSeq++;
      if (cmpBmp) { cmpBmp.close(); cmpBmp = null; reflectUi(); redraw(); }
      else cmpFile?.click();
      return;
    }
    if (b.dataset.sbg) {
      if (b.dataset.sbg === 'image' && !bgThumb) { toast('Elige primero una imagen en el panel de grabación'); return; }
      state.bg = b.dataset.sbg;
      invalidateBg();
      reflectUi();
      redraw();
      return;
    }
    if (b.dataset.sratio) { state.ratio = b.dataset.sratio; invalidateBg(); reflectUi(); redraw(); return; }
    if (b.dataset.sframe) { state.frame = b.dataset.sframe; frameChosen = true; reflectUi(); redraw(); return; }
    if (b.dataset.stilt) { state.tilt = b.dataset.stilt; reflectUi(); redraw(); return; }
    if (b.dataset.stool) { state.tool = b.dataset.stool; reflectUi(); return; }
    if (b.dataset.scol) { state.color = b.dataset.scol; reflectUi(); return; }
  });

  modal.addEventListener('input', (e) => {
    const k = e.target.dataset.sk;
    if (!k) return;
    if (k === 'pad' || k === 'rad') {
      state[k] = +e.target.value;
      invalidateBg();
      reflectUi();
      redraw();
    }
  });

  modal.addEventListener('change', (e) => {
    const k = e.target.dataset.sk;
    if (k === 'shadow') { state.shadow = e.target.checked; redraw(); }
  });

  const toNorm = (e) => {
    if (!lastMap) return { x: -1, y: -1 };
    const r = cv.getBoundingClientRect();
    const cx = ((e.clientX - r.left) / Math.max(1, r.width)) * lastMap.cw;
    const cy = ((e.clientY - r.top) / Math.max(1, r.height)) * lastMap.ch;
    const m = lastMap.inv, w = m[6] * cx + m[7] * cy + m[8];
    return { x: (m[0] * cx + m[1] * cy + m[2]) / w, y: (m[3] * cx + m[4] * cy + m[5]) / w };
  };

  cv.addEventListener('pointerdown', (e) => {
    if (!open || e.button !== 0) return;
    const p = toNorm(e);
    if (cmpBmp && p.y >= -0.02 && p.y <= 1.02 && Math.abs(p.x - state.split) < 0.08) {
      e.preventDefault();
      cv.setPointerCapture(e.pointerId);
      draggingSplit = true;
      state.split = Math.min(0.96, Math.max(0.04, p.x));
      redraw();
      return;
    }
    if (state.tool === 'blur' && (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05)) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    if (state.tool === 'pin') {
      const n = state.items.filter((x) => x.k === 'pin').length + 1;
      state.items.push({ k: 'pin', x0: p.x, y0: p.y, color: state.color, n });
      reflectUi();
      redraw();
      return;
    }
    drag = { k: state.tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y, color: state.color };
    redraw();
  });

  cv.addEventListener('pointermove', (e) => {
    const p = toNorm(e);
    if (draggingSplit) {
      state.split = Math.min(0.96, Math.max(0.04, p.x));
      redraw();
      return;
    }
    if (!drag) {
      cv.style.cursor = cmpBmp && p.y >= 0 && p.y <= 1 && Math.abs(p.x - state.split) < 0.08 ? 'ew-resize' : '';
      return;
    }
    drag.x1 = p.x; drag.y1 = p.y;
    redraw();
  });

  const endDrag = () => {
    if (draggingSplit) { draggingSplit = false; return; }
    if (!drag) return;
    const d = drag;
    drag = null;
    if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) > 0.015) {
      state.items.push(d);
      reflectUi();
    }
    redraw();
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
}

function invalidateBg() {
  if (bgCache?.bmp) bgCache.bmp.close();
  bgCache = null;
}

let frameChosen = false;
export function openShotStudio({ bmp, name = 'captura.png', hasFrame = true, isFullPage = false, desk = null }) {
  cmpSeq++;
  srcBmp?.close();
  srcBmp = bmp;
  cmpBmp?.close();
  cmpBmp = null;
  srcName = name;
  state.items = [];
  state.ratio = 'auto';
  state.pad = isFullPage ? 40 : 56;
  state.rad = hasFrame ? 0 : 28;
  state.shadow = true;
  srcHasFrame = hasFrame;
  // la captura de escritorio llega sin el bisel del simulador: el marco se dibuja aquí
  const info = analyzeShot(bmp);
  webBg = webPreset(info.picks);
  deskInfo = desk ? { ...desk, bar: info.bar, barDark: info.barDark } : null;
  if (desk && !frameChosen) state.frame = desk.mac ? 'macbook' : 'window';
  if (isFullPage && desk && state.frame === 'macbook') state.frame = 'window';
  lastMap = null;
  if (typeof webBg === 'object') presetThumb(webBg).then(() => { if (open) reflectUi(); });
  state.tool = 'pin';
  state.split = 0.5;
  invalidateBg();
  open = true;
  prevFocus = document.activeElement;
  const modal = $('#shotstudio');
  $('.ss-title', modal).textContent = isFullPage ? 'Estudio · Página completa' : 'Estudio de captura';
  $('.ss-dim', modal).textContent = `${bmp.width} × ${bmp.height}`;
  reflectUi();
  modal.hidden = false;
  refreshShotBg();
  $('[data-a="copy"]', modal)?.focus();
  requestAnimationFrame(() => redraw());
}

export function closeShotStudio() {
  if (!open) return;
  open = false;
  cmpSeq++;
  drag = null;
  draggingSplit = false;
  $('#shotstudio').hidden = true;
  srcBmp?.close();
  srcBmp = null;
  cmpBmp?.close();
  cmpBmp = null;
  invalidateBg();
  prevFocus?.focus?.();
  prevFocus = null;
}

export function undoShotAnn() {
  if (!open || !state.items.length) return;
  state.items.pop();
  reflectUi();
  redraw();
}

export function copyShotFromKey() {
  if (open) exportShot(true);
}

function reflectUi() {
  const modal = $('#shotstudio');
  for (const b of $$('[data-sbg]', modal)) {
    const v = b.dataset.sbg;
    if (BG_PRESETS[v]) b.style.setProperty('--sw', presetCss(v));
    else if (v === 'web') b.style.setProperty('--sw', presetCss(webBg));
    else if (v === 'image') { b.classList.toggle('has', !!bgThumb); b.style.setProperty('--sw', bgThumb ? `url("${bgThumb}")` : ''); }
    b.classList.toggle('on', v === state.bg);
  }
  for (const b of $$('[data-sratio]', modal)) b.classList.toggle('on', b.dataset.sratio === state.ratio);
  for (const b of $$('[data-sframe]', modal)) b.classList.toggle('on', b.dataset.sframe === state.frame);
  for (const b of $$('[data-stilt]', modal)) b.classList.toggle('on', b.dataset.stilt === state.tilt);
  $('.ss-frame', modal).hidden = !deskInfo;
  // las esquinas solo aplican a la captura sin marco
  $('[data-sk="rad"]', modal).closest('label').hidden = !!deskInfo && state.frame !== 'none';
  for (const b of $$('[data-stool]', modal)) b.classList.toggle('on', b.dataset.stool === state.tool);
  for (const b of $$('[data-scol]', modal)) b.classList.toggle('on', b.dataset.scol === state.color);
  $('[data-sk="pad"]', modal).value = state.pad;
  $('[data-sk="rad"]', modal).value = state.rad;
  $('[data-sk="shadow"]', modal).checked = state.shadow;
  $('[data-a="undo"]', modal).disabled = !state.items.length;
  $('[data-a="clear"]', modal).disabled = !state.items.length;
  $('[data-a="compare"]', modal)?.classList.toggle('on', !!cmpBmp);
  $('#shotcanvas').style.cursor = state.tool === 'none' ? 'default' : 'crosshair';
}

/* ---------- paleta de la propia web (fondo «Web») y color de la barra de la ventana ---------- */
const hsl2hex = (h, s, l) => {
  const f = (n) => {
    const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return '#' + f(0) + f(8) + f(4);
};
const rgb2hsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
};

// Lee la captura en pequeño: tonos dominantes con saturación (los grises no cuentan) y el color
// de la franja superior, que Safari usa para teñir su barra
function analyzeShot(bmp) {
  const n = 72, k = Math.min(1, n / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  c.drawImage(bmp, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h).data;
  const bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const [H, S, L] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
    if (S < 0.3 || L < 0.16 || L > 0.88) continue;
    const bi = bins[Math.floor(H * 18) % 18], wt = S * S;
    bi.w += wt; bi.r += d[i] * wt; bi.g += d[i + 1] * wt; bi.b += d[i + 2] * wt;
  }
  const picks = bins.filter((b) => b.w > w * h * 0.0015).sort((a, b) => b.w - a.w).slice(0, 3)
    .map((b) => rgb2hsl(b.r / b.w, b.g / b.w, b.b / b.w));
  // franja superior: si es pareja, la barra toma ese color
  const fh = Math.max(1, Math.round(h * 0.012));
  const top = c.getImageData(0, 0, w, fh).data;
  let r = 0, g = 0, b = 0, q = 0, varc = 0;
  for (let i = 0; i < top.length; i += 4) { r += top[i]; g += top[i + 1]; b += top[i + 2]; q++; }
  r /= q; g /= q; b /= q;
  for (let i = 0; i < top.length; i += 4) varc += Math.abs(top[i] - r) + Math.abs(top[i + 1] - g) + Math.abs(top[i + 2] - b);
  const even = varc / q < 24;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const bar = even ? `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})` : (lum < 0.5 ? '#2a2a2d' : '#f4f4f6');
  return { picks, bar, barDark: lum < 0.5 };
}

// Fondo «Web»: cintas de luz con los colores de la página (completa con tonos vecinos si hay pocos)
function webPreset(picks) {
  if (!picks.length) return 'cintas';
  const p = picks.map(([h, s]) => [h, Math.min(0.92, Math.max(0.6, s * 1.15))]);
  while (p.length < 3) p.push([(p[0][0] + (p.length === 1 ? 0.08 : 0.92)) % 1, p[0][1]]);
  const tone = ([h, s], l) => hsl2hex(h, s, l);
  const [a, b, c] = p;
  return {
    name: 'Web', kind: 'waves', base: [hsl2hex(a[0], 0.5, 0.09), hsl2hex(c[0], 0.45, 0.13)],
    cols: [[tone(a, 0.42), tone(b, 0.55)], [tone(b, 0.5), tone(a, 0.62)], [tone(c, 0.48), tone(a, 0.4)], [tone(a, 0.66), tone(c, 0.56)], [tone(b, 0.62), tone(c, 0.7)]],
  };
}

/* ---------- marcos: ventana de macOS y MacBook ---------- */
// Geometría en píxeles de la captura (k = píxeles por píxel CSS del dispositivo)
function frameGeo(w, h, frame, k) {
  if (frame === 'window') {
    const T = Math.round(52 * k);
    return { ow: w, oh: h + T, sx: 0, sy: T, sr: [0, 0, 14 * k, 14 * k] };
  }
  if (frame === 'macbook') {
    const rim = 3 * k, side = 17 * k, top = 19 * k, chin = 24 * k, hinge = 10 * k, base = 24 * k;
    const MB = Math.round(37 * k), T = Math.round(52 * k);
    const lidW = w + 2 * (rim + side), lidH = h + 2 * rim + top + chin, baseW = lidW * 1.085;
    const lidX = (baseW - lidW) / 2, sx = lidX + rim + side, sy = rim + top;
    // la web queda bajo la barra de menús y la de Safari; lo que no cabe se recorta abajo
    const page = { x: sx, y: sy + MB + T, clipH: h - MB - T };
    return { ow: baseW, oh: lidH + hinge + base, sx, sy, sr: [10 * k, 10 * k, 0, 0], lidX, lidW, lidH, rim, top, hinge, base, MB, T, page };
  }
  return { ow: w, oh: h, sx: 0, sy: 0, sr: null };
}

// Barra de Safari (semáforo, atrás/adelante y dirección con candado), en coordenadas locales
function drawToolbar(c, w, T, k, desk) {
  const dark = desk.barDark;
  c.fillStyle = desk.bar;
  c.fillRect(0, 0, w, T);
  c.fillStyle = dark ? 'rgba(0, 0, 0, .5)' : 'rgba(0, 0, 0, .11)';
  c.fillRect(0, T - k, w, k);
  [['#ff5f57', '#e0443e'], ['#febc2e', '#dea123'], ['#28c840', '#1aab29']].forEach(([f, s], i) => {
    c.beginPath();
    c.arc((20 + i * 20) * k, T / 2, 6 * k, 0, Math.PI * 2);
    c.fillStyle = f;
    c.fill();
    c.lineWidth = 0.5 * k;
    c.strokeStyle = s;
    c.stroke();
  });
  c.strokeStyle = dark ? 'rgba(255, 255, 255, .55)' : 'rgba(0, 0, 0, .45)';
  c.lineWidth = 1.6 * k;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [x, dir] of [[96, -1], [122, 1]]) {
    c.beginPath();
    c.moveTo((x - dir * 3) * k, T / 2 - 6 * k);
    c.lineTo((x + dir * 3) * k, T / 2);
    c.lineTo((x - dir * 3) * k, T / 2 + 6 * k);
    c.stroke();
  }
  const pw = Math.min(w * 0.44, 560 * k), ph = 30 * k, px = (w - pw) / 2, py = (T - ph) / 2;
  c.beginPath();
  c.roundRect(px, py, pw, ph, 9 * k);
  c.fillStyle = dark ? 'rgba(255, 255, 255, .1)' : 'rgba(0, 0, 0, .055)';
  c.fill();
  c.font = `500 ${13 * k}px -apple-system, "SF Pro Text", system-ui, sans-serif`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const host = desk.host || '';
  const tw = c.measureText(host).width, lw = 9 * k, gap = 6 * k;
  const x0 = w / 2 - (tw + lw + gap) / 2, cy = T / 2;
  c.fillStyle = dark ? 'rgba(255, 255, 255, .62)' : 'rgba(0, 0, 0, .5)';
  c.beginPath();
  c.roundRect(x0, cy - 1.5 * k, lw, 7 * k, 1.6 * k);
  c.fill();
  c.beginPath();
  c.lineWidth = 1.4 * k;
  c.strokeStyle = c.fillStyle;
  c.arc(x0 + lw / 2, cy - 1.5 * k, 2.9 * k, Math.PI, 0);
  c.stroke();
  c.fillStyle = dark ? 'rgba(255, 255, 255, .88)' : 'rgba(0, 0, 0, .82)';
  c.fillText(host, x0 + lw + gap, cy + 0.5 * k);
}

function drawWindow(c, geo, bmp, k, desk) {
  const { ow: w, oh, sy: T } = geo, R = 14 * k;
  c.save();
  c.beginPath();
  c.roundRect(0, 0, w, oh, R);
  c.clip();
  c.drawImage(bmp, 0, T);
  drawToolbar(c, w, T, k, desk);
  c.restore();
  // filo exterior, como el de las ventanas de macOS
  c.beginPath();
  c.roundRect(k / 2, k / 2, w - k, oh - k, R);
  c.lineWidth = k;
  c.strokeStyle = desk.barDark ? 'rgba(255, 255, 255, .16)' : 'rgba(0, 0, 0, .16)';
  c.stroke();
}

// Barra de menús de macOS con el notch de la cámara al centro (MacBook Pro / Air recientes)
function drawMenubar(c, w, MB, k) {
  c.fillStyle = '#151517';
  c.fillRect(0, 0, w, MB);
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const cy = MB / 2 + 0.5 * k;
  let x = 22 * k;
  ['Safari', 'Archivo', 'Edición', 'Visualización', 'Historial', 'Marcadores', 'Ventana', 'Ayuda'].forEach((t, i) => {
    c.font = `${i ? 500 : 700} ${13.5 * k}px -apple-system, "SF Pro Text", system-ui, sans-serif`;
    c.fillStyle = 'rgba(255, 255, 255, .92)';
    c.fillText(t, x, cy);
    x += c.measureText(t).width + 20 * k;
  });
  // derecha: Wi-Fi, batería y la hora
  c.font = `500 ${13.5 * k}px -apple-system, "SF Pro Text", system-ui, sans-serif`;
  c.textAlign = 'right';
  const clock = 'sáb 6 dic  9:41';
  const xr = w - 18 * k;
  c.fillText(clock, xr, cy);
  let xi = xr - c.measureText(clock).width - 18 * k;
  // batería
  c.lineWidth = 1.1 * k;
  c.strokeStyle = 'rgba(255, 255, 255, .55)';
  c.beginPath();
  c.roundRect(xi - 25 * k, MB / 2 - 5.5 * k, 23 * k, 11 * k, 3.2 * k);
  c.stroke();
  c.fillStyle = 'rgba(255, 255, 255, .92)';
  c.beginPath();
  c.roundRect(xi - 23.3 * k, MB / 2 - 3.8 * k, 16 * k, 7.6 * k, 1.8 * k);
  c.fill();
  c.fillStyle = 'rgba(255, 255, 255, .55)';
  c.beginPath();
  c.roundRect(xi - 1.2 * k, MB / 2 - 2 * k, 1.6 * k, 4 * k, 0.8 * k);
  c.fill();
  // Wi-Fi: tres arcos y un punto
  xi -= 48 * k;
  const wy = MB / 2 + 5 * k;
  c.strokeStyle = 'rgba(255, 255, 255, .92)';
  c.lineWidth = 1.7 * k;
  c.lineCap = 'round';
  for (const r of [10.5, 6.8, 3.2]) {
    c.beginPath();
    c.arc(xi, wy, r * k, Math.PI * 1.25, Math.PI * 1.75);
    c.stroke();
  }
  // notch con la cámara
  const nw = w * 0.125, nr = 9 * k;
  c.fillStyle = '#000';
  c.beginPath();
  c.roundRect(w / 2 - nw / 2, -1, nw, MB + 1, [0, 0, nr, nr]);
  c.fill();
  c.beginPath();
  c.arc(w / 2, MB * 0.42, 3 * k, 0, Math.PI * 2);
  c.fillStyle = '#16171b';
  c.fill();
  c.beginPath();
  c.arc(w / 2, MB * 0.42, 1.3 * k, 0, Math.PI * 2);
  c.fillStyle = '#25304c';
  c.fill();
}

function drawMacbook(c, geo, bmp, k, desk) {
  const { lidX: lx, lidW, lidH, rim, hinge, base, ow, MB, T } = geo;
  const W = bmp.width, H = bmp.height;
  // base de aluminio con la ranura para el dedo
  const y0 = lidH + hinge;
  c.beginPath();
  c.roundRect(0, y0, ow, base, [2 * k, 2 * k, base * 0.7, base * 0.7]);
  c.fillStyle = linearG(c, 0, y0, 0, y0 + base, [[0, '#eceef0'], [0.28, '#d3d5d8'], [0.8, '#a4a6aa'], [1, '#7c7e82']]);
  c.fill();
  c.fillStyle = 'rgba(255, 255, 255, .9)';
  c.fillRect(base * 0.2, y0, ow - base * 0.4, Math.max(1, 0.8 * k));
  const nw = lidW * 0.15, nh = base * 0.42;
  c.beginPath();
  c.roundRect(ow / 2 - nw / 2, y0, nw, nh, [0, 0, nh, nh]);
  c.fillStyle = linearG(c, 0, y0, 0, y0 + nh, [[0, '#8e9094'], [1, '#c3c5c8']]);
  c.fill();
  // bisagra
  c.beginPath();
  c.roundRect(lx + lidW * 0.03, lidH - 2 * k, lidW * 0.94, hinge + 2 * k, [0, 0, 3 * k, 3 * k]);
  c.fillStyle = linearG(c, 0, lidH, 0, lidH + hinge, [[0, '#3b3c40'], [1, '#121214']]);
  c.fill();
  // tapa: canto de aluminio + vidrio negro
  c.beginPath();
  c.roundRect(lx, 0, lidW, lidH, [22 * k, 22 * k, 8 * k, 8 * k]);
  c.fillStyle = linearG(c, 0, 0, 0, lidH, [[0, '#c4c6ca'], [1, '#8a8c90']]);
  c.fill();
  c.beginPath();
  c.roundRect(lx + rim, rim, lidW - 2 * rim, lidH - 2 * rim, [19 * k, 19 * k, 6 * k, 6 * k]);
  c.fillStyle = '#0b0b0c';
  c.fill();
  // pantalla: barra de menús, Safari maximizado y la web (se recorta abajo lo que no cabe, como en la Mac real)
  c.save();
  c.beginPath();
  c.roundRect(geo.sx, geo.sy, W, H, geo.sr);
  c.clip();
  c.translate(geo.sx, geo.sy);
  c.drawImage(bmp, 0, 0, W, H - MB - T, 0, MB + T, W, H - MB - T);
  c.save();
  c.translate(0, MB);
  drawToolbar(c, W, T, k, desk);
  c.restore();
  drawMenubar(c, W, MB, k);
  c.restore();
  // brillo del vidrio
  c.save();
  c.beginPath();
  c.roundRect(lx + rim, rim, lidW - 2 * rim, lidH - 2 * rim, [19 * k, 19 * k, 6 * k, 6 * k]);
  c.clip();
  c.fillStyle = linearG(c, lx, 0, lx + lidW * 0.55, lidH, [[0, 'rgba(255,255,255,.07)'], [0.5, 'rgba(255,255,255,.02)'], [0.5001, 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,0)']]);
  c.fillRect(lx, 0, lidW, lidH);
  c.restore();
}

const linearG = (c, x0, y0, x1, y1, stops) => {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  for (const [t, col] of stops) g.addColorStop(t, col);
  return g;
};

/* ---------- perspectiva ---------- */
const TILTS = {
  flat: null,
  left: { rx: 7, ry: 20, rz: -1.5 },
  right: { rx: 7, ry: -20, rz: 1.5 },
  top: { rx: 34, ry: 0, rz: -9 },
  // la MacBook va de pie: con mucha inclinación la base quedaría en el mismo plano que la tapa
  topMac: { rx: 16, ry: -6, rz: -5 },
};

// Proyecta las esquinas del objeto (centrado en el origen) con una cámara a distancia D
function projector(tilt, ow, oh) {
  const t = TILTS[tilt];
  const D = 2.6 * Math.max(ow, oh);
  const rad = Math.PI / 180;
  const [ax, ay, az] = t ? [t.rx * rad, t.ry * rad, t.rz * rad] : [0, 0, 0];
  const P = (x, y) => {
    let X = x - ow / 2, Y = y - oh / 2, Z = 0;
    // giro en el plano, luego inclinación hacia atrás y por último el giro lateral
    [X, Y] = [X * Math.cos(az) - Y * Math.sin(az), X * Math.sin(az) + Y * Math.cos(az)];
    [Y, Z] = [Y * Math.cos(ax) - Z * Math.sin(ax), Y * Math.sin(ax) + Z * Math.cos(ax)];
    [X, Z] = [X * Math.cos(ay) + Z * Math.sin(ay), -X * Math.sin(ay) + Z * Math.cos(ay)];
    const s = D / (D - Z);
    return [X * s, Y * s, (D - Z) / D];
  };
  const cs = [P(0, 0), P(ow, 0), P(ow, oh), P(0, oh)];
  const minX = Math.min(...cs.map((q) => q[0])), minY = Math.min(...cs.map((q) => q[1]));
  const maxX = Math.max(...cs.map((q) => q[0])), maxY = Math.max(...cs.map((q) => q[1]));
  return {
    flat: !t, bw: maxX - minX, bh: maxY - minY,
    // punto del objeto → bbox proyectado (misma unidad que el objeto) y su w de recorte
    map: (x, y) => { const q = P(x, y); return [q[0] - minX, q[1] - minY, q[2]]; },
  };
}

// Homografía del cuadrado unidad a un cuadrilátero (Heckbert) y su inversa: para llevar el puntero
// del lienzo a coordenadas normalizadas de la captura, con o sin perspectiva
function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

// WebGL2: dibuja el objeto con perspectiva real (texturizado correcto, mipmaps y anisotropía)
let gl3 = null;
function glProject(src, outW, outH, quad, sheen) {
  if (!gl3) {
    const cv = new OffscreenCanvas(2, 2);
    const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: true, alpha: true });
    if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, `#version 300 es
in vec2 p; in float w; in vec2 uv; uniform vec2 sz; out vec2 v;
void main(){ v = uv; gl_Position = vec4((p.x / sz.x * 2.0 - 1.0) * w, (1.0 - p.y / sz.y * 2.0) * w, 0.0, w); }`));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; in vec2 v; uniform sampler2D t; uniform float sheen; out vec4 o;
void main(){ vec4 c = texture(t, v);
  float s = sheen * smoothstep(0.75, 0.0, v.x * 0.7 + v.y * 0.9);
  o = vec4(c.rgb + (c.a - c.rgb) * s, c.a); }`));
    gl.linkProgram(pr);
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    gl3 = { cv, gl, pr, an, buf: gl.createBuffer(), tex: gl.createTexture() };
  }
  const { cv, gl, pr, an, buf, tex } = gl3;
  cv.width = outW; cv.height = outH;
  gl.viewport(0, 0, outW, outH);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(pr);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const order = [0, 1, 2, 0, 2, 3];
  const data = new Float32Array(order.flatMap((i) => [quad[i][0], quad[i][1], quad[i][2], ...uv[i]]));
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
  const at = (n, size, off) => { const l = gl.getAttribLocation(pr, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 20, off); };
  at('p', 2, 0); at('w', 1, 8); at('uv', 2, 12);
  gl.uniform2f(gl.getUniformLocation(pr, 'sz'), outW, outH);
  gl.uniform1f(gl.getUniformLocation(pr, 'sheen'), sheen);
  gl.uniform1i(gl.getUniformLocation(pr, 't'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  return cv.transferToImageBitmap();
}

// Sombra realista en tres capas (ambiente, principal y de contacto) que sigue la silueta del objeto:
// se dibuja el objeto fuera del lienzo y solo cae su sombra dentro
function castShadow(g, img, x, y, w, h, lift) {
  const off = g.canvas.width + w + 100;
  const layers = [[0.075, 0.05 * lift, 0.3], [0.024, 0.016 * lift, 0.22], [0.006, 0.003 * lift, 0.3]];
  for (const [b, oy, a] of layers) {
    g.save();
    g.shadowColor = `rgba(0, 0, 0, ${a})`;
    g.shadowBlur = Math.max(2, b * w);
    g.shadowOffsetX = off;
    g.shadowOffsetY = oy * w;
    g.drawImage(img, x - off, y, w, h);
    g.restore();
  }
}

function computeLayout(objW, objH, st = state) {
  // margen proporcional al lado menor para que funcione igual en 1x, 2x y página completa
  const unit = Math.min(objW, objH) / 600;
  const pad = Math.round(st.pad * Math.max(0.75, unit));
  let cw = objW + pad * 2, ch = objH + pad * 2;
  const rat = RATIOS[st.ratio];
  if (rat) {
    const want = rat[0] / rat[1];
    if (cw / ch < want) cw = Math.round(ch * want);
    else ch = Math.round(cw / want);
  }
  const maxSide = 3600;
  const scale = Math.min(1, maxSide / Math.max(cw, ch));
  cw = Math.max(2, Math.round(cw * scale));
  ch = Math.max(2, Math.round(ch * scale));
  const w = objW * scale, h = objH * scale;
  return { cw, ch, x: (cw - w) / 2, y: (ch - h) / 2, w, h, scale };
}

let renderSeq = 0;
async function renderTo(cv, { forExport = false } = {}) {
  if (!srcBmp) return false;
  const myBmp = srcBmp;
  const myCmp = cmpBmp;
  const mySeq = forExport ? renderSeq : ++renderSeq;
  const snap = { ...state, items: state.items.map((x) => ({ ...x })), drag: !forExport && drag ? { ...drag } : null };
  const desk = deskInfo;
  const frame = desk ? snap.frame : (srcHasFrame ? 'device' : 'none');
  const k = desk?.k || Math.max(1, myBmp.width / 1000);
  const geo = frameGeo(myBmp.width, myBmp.height, frame, k);
  const pj = projector(frame === 'macbook' && snap.tilt === 'top' ? 'topMac' : snap.tilt, geo.ow, geo.oh);
  const L = computeLayout(pj.bw, pj.bh, snap);
  const prevScale = forExport ? 1 : Math.min(1, 1400 / Math.max(L.cw, L.ch));
  const W = Math.max(2, Math.round(L.cw * prevScale));
  const H = Math.max(2, Math.round(L.ch * prevScale));
  const sc = L.scale * prevScale; // píxeles de la captura → píxeles del lienzo
  const bx = L.x * prevScale, by = L.y * prevScale;

  // Preparar fondo (async) antes de tocar el canvas para evitar estados intermedios si se cierra/reabre
  let bgBmp = null;
  const bgKind = snap.bg === 'web' ? webBg : snap.bg;
  if (snap.bg === 'web' || BG_PRESETS[snap.bg] || snap.bg === 'image') {
    const key = `${snap.bg}:${W}x${H}:${forExport ? 'g' : ''}`;
    if (bgCache && bgCache.key === key) {
      bgBmp = bgCache.bmp;
    } else {
      const art = await renderBackground(bgKind, W, H, { grain: forExport }).catch(() => null);
      if (!open || srcBmp !== myBmp || (!forExport && mySeq !== renderSeq)) {
        if (art) { URL.revokeObjectURL(art.url); art.bitmap.close(); }
        return false;
      }
      if (art) {
        URL.revokeObjectURL(art.url);
        invalidateBg();
        bgCache = { key, bmp: art.bitmap };
        bgBmp = art.bitmap;
      }
    }
  }
  if (!open || srcBmp !== myBmp || cmpBmp !== myCmp || (!forExport && mySeq !== renderSeq)) return false;

  // 1) Objeto plano (marco + captura + anotaciones) en su propio lienzo; con perspectiva se
  //    pinta un 30 % más grande para que el borde cercano no pierda nitidez al proyectarse
  const ss = pj.flat ? 1 : Math.min(1.3, 8192 / Math.max(geo.ow * sc, geo.oh * sc));
  const os = sc * ss;
  const obj = new OffscreenCanvas(Math.max(2, Math.ceil(geo.ow * os)), Math.max(2, Math.ceil(geo.oh * os)));
  const c = obj.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.scale(os, os);
  const unitSrc = Math.min(pj.bw, pj.bh) / 600;
  const radSrc = frame === 'none' ? snap.rad * Math.max(0.75, unitSrc) : 0;
  if (frame === 'window') drawWindow(c, geo, myBmp, k, desk);
  else if (frame === 'macbook') drawMacbook(c, geo, myBmp, k, desk);
  else {
    c.save();
    c.beginPath();
    c.roundRect(0, 0, geo.ow, geo.oh, radSrc);
    c.clip();
    c.drawImage(myBmp, 0, 0);
    c.restore();
    if (frame === 'none') {
      c.beginPath();
      c.roundRect(k / 2, k / 2, geo.ow - k, geo.oh - k, Math.max(0, radSrc - k / 2));
      c.lineWidth = k;
      c.strokeStyle = 'rgba(255, 255, 255, .14)';
      c.stroke();
    }
  }
  const rx = geo.page?.x ?? geo.sx, ry = geo.page?.y ?? geo.sy, rw = myBmp.width, rh = myBmp.height;
  const clip = geo.page ? [rx, ry, rw, geo.page.clipH, 0] : [rx, ry, rw, rh, geo.sr || radSrc];
  paintOverlays(c, snap, myBmp, myCmp, rx, ry, rw, rh, clip, os);

  // 2) Lienzo final
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  if (snap.bg === 'transparent') {
    if (!forExport) drawChecker(g, W, H);
  } else if (bgBmp) {
    g.drawImage(bgBmp, 0, 0, W, H);
  } else {
    g.fillStyle = snap.bg;
    g.fillRect(0, 0, W, H);
  }

  let img = obj, ix = bx, iy = by, iw = geo.ow * sc, ih = geo.oh * sc;
  const toCanvas = (x, y) => { const q = pj.map(x, y); return [bx + q[0] * sc, by + q[1] * sc, q[2]]; };
  if (!pj.flat) {
    const pw = Math.ceil(pj.bw * sc), ph = Math.ceil(pj.bh * sc);
    const quad = [[0, 0], [geo.ow, 0], [geo.ow, geo.oh], [0, geo.oh]].map(([x, y]) => { const q = pj.map(x, y); return [q[0] * sc, q[1] * sc, q[2]]; });
    const proj = glProject(obj, pw, ph, quad, 0.07);
    if (proj) { img = proj; iw = pw; ih = ph; }
  }
  if (snap.shadow && snap.pad > 0 && snap.bg !== 'transparent') castShadow(g, img, ix, iy, iw, ih, snap.tilt === 'top' ? 1.8 : 1);
  else if (snap.shadow && snap.pad > 0) castShadow(g, img, ix, iy, iw, ih, 1);
  g.drawImage(img, ix, iy, iw, ih);
  if (img !== obj) img.close?.();

  if (!forExport) {
    const quad = [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]].map(([x, y]) => toCanvas(x, y));
    lastMap = { inv: invert3(squareToQuad(quad)), cw: W, ch: H };
  }
  return true;
}

// Comparación, censuras y anotaciones: se pintan sobre la captura en el objeto plano, así con
// perspectiva quedan pegadas a la pantalla
function paintOverlays(g, snap, myBmp, myCmp, rx, ry, rw, rh, clip, os) {
  g.save();
  g.beginPath();
  g.roundRect(...clip);
  g.clip();
  if (myCmp) {
    const sx = rx + rw * snap.split;
    g.save();
    g.beginPath();
    g.rect(rx, ry, rw * snap.split, rh);
    g.clip();
    // Cover-fit proporcional de la imagen "Antes" dentro del mismo encuadre
    const cAr = myCmp.width / Math.max(1, myCmp.height), tAr = rw / Math.max(1, rh);
    let dw = rw, dh = rh, dx = rx, dy = ry;
    if (cAr > tAr) { dw = rh * cAr; dx = rx + (rw - dw) / 2; }
    else { dh = rw / cAr; dy = ry + (rh - dh) / 2; }
    g.drawImage(myCmp, dx, dy, dw, dh);
    g.restore();

    // Divisor cristalino + etiquetas Antes / Después
    const u = Math.max(1, Math.min(rw, rh) / 360);
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, .4)';
    g.shadowBlur = (8 * u) * os;
    g.fillStyle = 'rgba(255, 255, 255, .96)';
    g.fillRect(sx - 1.25 * u, ry, 2.5 * u, rh);
    const kr = 15 * u;
    g.beginPath();
    g.arc(sx, ry + rh / 2, kr, 0, Math.PI * 2);
    g.fillStyle = 'rgba(24, 24, 28, .82)';
    g.fill();
    g.lineWidth = 1.6 * u;
    g.strokeStyle = 'rgba(255, 255, 255, .85)';
    g.stroke();
    g.shadowColor = 'transparent';
    g.fillStyle = '#fff';
    g.font = `700 ${Math.round(12 * u)}px system-ui, -apple-system, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('‹›', sx, ry + rh / 2 + 0.5 * u);

    const drawPill = (label, alignRight) => {
      g.font = `600 ${Math.round(11 * u)}px system-ui, -apple-system, sans-serif`;
      const tw = g.measureText(label).width;
      const pw = tw + 16 * u, ph = 22 * u, m = 12 * u;
      const px = alignRight ? rx + rw - m - pw : rx + m;
      const py = ry + m;
      g.fillStyle = 'rgba(20, 20, 24, .72)';
      g.beginPath();
      g.roundRect(px, py, pw, ph, ph / 2);
      g.fill();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, px + pw / 2, py + ph / 2 + 0.5 * u);
    };
    if (snap.split > 0.22) drawPill('Antes', false);
    if (snap.split < 0.78) drawPill('Después', true);
    g.restore();
  }

  const all = snap.drag ? [...snap.items, snap.drag] : snap.items;
  for (const it of all) {
    if (it.k !== 'blur') continue;
    const x0 = rx + Math.min(it.x0, it.x1) * rw, y0 = ry + Math.min(it.y0, it.y1) * rh;
    const bw = Math.abs(it.x1 - it.x0) * rw, bh = Math.abs(it.y1 - it.y0) * rh;
    if (bw < 2 || bh < 2) continue;
    g.save();
    g.beginPath();
    g.roundRect(x0, y0, bw, bh, Math.max(4, rw * 0.012));
    g.clip();
    g.filter = `blur(${(Math.max(8, rw * 0.022) * os).toFixed(1)}px)`;
    g.drawImage(myBmp, rx, ry, rw, rh);
    g.filter = 'none';
    g.fillStyle = 'rgba(255, 255, 255, .12)';
    g.fillRect(x0, y0, bw, bh);
    g.restore();
  }
  g.restore();

  // 4) Anotaciones vectoriales nítidas (pines numerados, flechas, marcos)
  const unit = Math.max(1, Math.min(rw, rh) / 360);
  for (const it of all) {
    if (it.k === 'blur') continue;
    if (it.k === 'pin') {
      const px = rx + it.x0 * rw, py = ry + it.y0 * rh;
      const pr = 15 * unit;
      g.save();
      g.shadowColor = 'rgba(0, 0, 0, .35)';
      g.shadowBlur = (8 * unit) * os;
      g.shadowOffsetY = (2 * unit) * os;
      g.beginPath();
      g.arc(px, py, pr, 0, Math.PI * 2);
      g.fillStyle = it.color;
      g.fill();
      g.lineWidth = 2.2 * unit;
      g.strokeStyle = '#fff';
      g.stroke();
      g.shadowColor = 'transparent';
      g.fillStyle = it.color === '#ffcc00' ? '#111' : '#fff';
      g.font = `700 ${Math.round(14 * unit)}px system-ui, -apple-system, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(it.n), px, py + 0.5 * unit);
      g.restore();
    } else if (it.k === 'rect') {
      const x0 = rx + Math.min(it.x0, it.x1) * rw, y0 = ry + Math.min(it.y0, it.y1) * rh;
      const bw = Math.abs(it.x1 - it.x0) * rw, bh = Math.abs(it.y1 - it.y0) * rh;
      g.save();
      g.strokeStyle = it.color;
      g.lineWidth = 3 * unit;
      g.shadowColor = 'rgba(0, 0, 0, .24)';
      g.shadowBlur = (6 * unit) * os;
      g.beginPath();
      g.roundRect(x0, y0, bw, bh, 8 * unit);
      g.stroke();
      g.restore();
    } else if (it.k === 'arrow') {
      const x0 = rx + it.x0 * rw, y0 = ry + it.y0 * rh;
      const x1 = rx + it.x1 * rw, y1 = ry + it.y1 * rh;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const head = 16 * unit;
      g.save();
      g.strokeStyle = it.color;
      g.fillStyle = it.color;
      g.lineWidth = 3.5 * unit;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.shadowColor = 'rgba(0, 0, 0, .28)';
      g.shadowBlur = (6 * unit) * os;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1 - Math.cos(ang) * head * 0.55, y1 - Math.sin(ang) * head * 0.55);
      g.stroke();
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 - head * Math.cos(ang - 0.48), y1 - head * Math.sin(ang - 0.48));
      g.lineTo(x1 - head * Math.cos(ang + 0.48), y1 - head * Math.sin(ang + 0.48));
      g.closePath();
      g.fill();
      g.restore();
    }
  }
}

function drawChecker(g, W, H) {
  const dark = document.documentElement.dataset.theme === 'dark'
    || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const s = 16;
  g.fillStyle = dark ? '#1f1f22' : '#e5e7eb';
  g.fillRect(0, 0, W, H);
  g.fillStyle = dark ? '#2a2a2e' : '#f8fafc';
  for (let y = 0; y < H; y += s) for (let x = ((y / s) & 1) * s; x < W; x += s * 2) g.fillRect(x, y, s, s);
}

let drawQueued = 0;
function redraw() {
  if (!open || drawQueued) return;
  drawQueued = requestAnimationFrame(() => { drawQueued = 0; renderTo($('#shotcanvas'), { forExport: false }); });
}

async function exportShot(copy) {
  if (!srcBmp) return;
  const outName = srcName;
  const off = new OffscreenCanvas(2, 2);
  const ok = await renderTo(off, { forExport: true });
  if (!ok) return;
  const blob = await off.convertToBlob({ type: 'image/png' });
  if (copy) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('Captura copiada al portapapeles');
      return;
    } catch {}
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = outName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(copy ? 'No se pudo copiar: se descargó PNG' : 'Captura guardada');
}
