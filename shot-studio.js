// Estudio rápido de capturas (estilo CleanShot X / Xnapper): fondos de estudio, proporciones
// sociales, padding, esquinas, sombra y anotaciones vectoriales (pines ①②③, flechas, marcos y blur).
import { $, $$, toast } from './ui.js';
import { BG_PRESETS, presetCss, getBgImage, renderBackground } from './recbg.js';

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
  bg: 'oceano',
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
let lastImgRect = { x: 0, y: 0, w: 1, h: 1, cw: 1, ch: 1 };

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
    const r = cv.getBoundingClientRect();
    const cx = ((e.clientX - r.left) / Math.max(1, r.width)) * lastImgRect.cw;
    const cy = ((e.clientY - r.top) / Math.max(1, r.height)) * lastImgRect.ch;
    return {
      x: (cx - lastImgRect.x) / Math.max(1, lastImgRect.w),
      y: (cy - lastImgRect.y) / Math.max(1, lastImgRect.h),
    };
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
    if (state.tool === 'none') return;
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

export function openShotStudio({ bmp, name = 'captura.png', hasFrame = true, isFullPage = false }) {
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
    else if (v === 'image') { b.classList.toggle('has', !!bgThumb); b.style.setProperty('--sw', bgThumb ? `url("${bgThumb}")` : ''); }
    b.classList.toggle('on', v === state.bg);
  }
  for (const b of $$('[data-sratio]', modal)) b.classList.toggle('on', b.dataset.sratio === state.ratio);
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

function computeLayout(imgW, imgH, st = state) {
  // padding proporcional al lado menor para que funcione igual en 1x, 2x y página completa
  const unit = Math.min(imgW, imgH) / 600;
  const pad = Math.round(st.pad * Math.max(0.75, unit));
  let cw = imgW + pad * 2, ch = imgH + pad * 2;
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
  const w = Math.round(imgW * scale), h = Math.round(imgH * scale);
  const x = Math.round((cw - w) / 2), y = Math.round((ch - h) / 2);
  const rad = Math.round(st.rad * Math.max(0.75, unit) * scale);
  return { cw, ch, x, y, w, h, rad };
}

let renderSeq = 0;
async function renderTo(cv, { forExport = false } = {}) {
  if (!srcBmp) return false;
  const myBmp = srcBmp;
  const myCmp = cmpBmp;
  const mySeq = forExport ? renderSeq : ++renderSeq;
  const snap = { ...state, items: state.items.map((x) => ({ ...x })) };
  const L = computeLayout(myBmp.width, myBmp.height, snap);
  const prevScale = forExport ? 1 : Math.min(1, 1400 / Math.max(L.cw, L.ch));
  const W = Math.max(2, Math.round(L.cw * prevScale));
  const H = Math.max(2, Math.round(L.ch * prevScale));
  const rx = L.x * prevScale, ry = L.y * prevScale, rw = L.w * prevScale, rh = L.h * prevScale, rad = L.rad * prevScale;

  // Preparar fondo (async) antes de tocar el canvas para evitar estados intermedios si se cierra/reabre
  let bgBmp = null;
  if (BG_PRESETS[snap.bg] || snap.bg === 'image') {
    const key = `${snap.bg}:${W}x${H}`;
    if (bgCache && bgCache.key === key) {
      bgBmp = bgCache.bmp;
    } else {
      const art = await renderBackground(snap.bg, W, H).catch(() => null);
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

  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  if (!forExport) lastImgRect = { x: rx, y: ry, w: rw, h: rh, cw: W, ch: H };

  // 1) Fondo
  if (snap.bg === 'transparent') {
    if (!forExport) drawChecker(g, W, H);
  } else if (bgBmp) {
    g.drawImage(bgBmp, 0, 0, W, H);
  } else {
    g.fillStyle = snap.bg;
    g.fillRect(0, 0, W, H);
  }

  // 2) Sombra de estudio multicapa
  if (snap.shadow && snap.pad > 0) {
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, .34)';
    g.shadowBlur = Math.max(16, rw * 0.085);
    g.shadowOffsetY = Math.max(6, rw * 0.032);
    g.beginPath();
    g.roundRect(rx, ry, rw, rh, rad);
    g.fillStyle = '#000';
    g.fill();
    g.restore();
  }

  // 3) Imagen recortada con esquinas suaves + comparación Antes/Después + censuras internas (blur)
  g.save();
  g.beginPath();
  g.roundRect(rx, ry, rw, rh, rad);
  g.clip();
  g.drawImage(myBmp, rx, ry, rw, rh);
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
    g.shadowBlur = 8 * u;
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

  const all = !forExport && drag ? [...snap.items, drag] : snap.items;
  for (const it of all) {
    if (it.k !== 'blur') continue;
    const x0 = rx + Math.min(it.x0, it.x1) * rw, y0 = ry + Math.min(it.y0, it.y1) * rh;
    const bw = Math.abs(it.x1 - it.x0) * rw, bh = Math.abs(it.y1 - it.y0) * rh;
    if (bw < 2 || bh < 2) continue;
    g.save();
    g.beginPath();
    g.roundRect(x0, y0, bw, bh, Math.max(4, rw * 0.012));
    g.clip();
    g.filter = `blur(${Math.max(8, Math.round(rw * 0.022))}px)`;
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
      g.shadowBlur = 8 * unit;
      g.shadowOffsetY = 2 * unit;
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
      g.shadowBlur = 6 * unit;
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
      g.shadowBlur = 6 * unit;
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
  return true;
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
  a.download = srcName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(copy ? 'No se pudo copiar: se descargó PNG' : 'Captura guardada');
}
