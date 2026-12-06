// Capa de diseño: una imagen (export de Figma, Sketch…) encima de la pantalla para comparar
// píxel a píxel. Se ajusta al ancho, sigue el scroll de la página y tiene modo diferencia.
// Se guarda por dispositivo en IndexedDB (las imágenes pueden pesar varios MB).
import { $, el, openPopover, toast, idbStore } from './ui.js';

const idb = idbStore('vm-overlays'); // una imagen por dispositivo

let ctx = null;  // { panes, frameOf(p), modeFull() }
let current = null; // dispositivo con el popover abierto

const DEFAULT = { opacity: 0.5, blend: 'normal', follow: true, align: 'page', visible: true, split: 0.5 };

export function initOverlay(c) {
  ctx = c;
  const box = $('#overlay');
  const file = $('input[type="file"]', box);
  for (const b of box.querySelectorAll('[data-a="pick"]')) b.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { if (file.files[0] && current) setImage(current, file.files[0]); file.value = ''; });
  $('[data-a="remove"]', box).addEventListener('click', () => { if (current) { removeOverlay(current); renderPanel(); } });
  $('[data-a="toggle"]', box).addEventListener('click', () => { if (current) toggleOverlay(current); });
  box.addEventListener('input', (e) => {
    if (!current?.ovl || e.target.dataset.o !== 'opacity') return;
    current.ovl.opacity = +e.target.value / 100;
    apply(current);
    $('output', box).textContent = `${e.target.value} %`;
  });
  box.addEventListener('change', (e) => { if (current?.ovl && e.target.dataset.o) persist(current); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.seg button');
    if (!b || !current?.ovl) return;
    current.ovl[b.parentElement.dataset.o] = b.dataset.v;
    apply(current);
    renderPanel();
    persist(current);
  });
  const follow = $('[data-o="follow"]', box);
  follow.addEventListener('change', () => { if (!current?.ovl) return; current.ovl.follow = follow.checked; apply(current); trackScroll(current); persist(current); });
  initDrop();
}

export function attachOverlay(p, node, index) {
  p.ovlBtn = $('.ovl', node);
  p.ovlLayer = el('div', { className: 'ovl-layer' }, el('img', { alt: '', draggable: false }));
  p.ovlLayer.hidden = true;
  p.ovlSplit = el('div', { className: 'ovl-split', title: 'Arrastra o usa ← → para comparar Antes / Después' }, el('i', { textContent: '‹›' }));
  p.ovlSplit.tabIndex = 0;
  p.ovlSplit.setAttribute('role', 'slider');
  p.ovlSplit.setAttribute('aria-label', 'Divisor Antes y Después');
  p.ovlSplit.setAttribute('aria-valuemin', '2');
  p.ovlSplit.setAttribute('aria-valuemax', '98');
  p.ovlSplit.hidden = true;
  p.screen.append(p.ovlLayer, p.ovlSplit);
  p.ovlSplit.addEventListener('keydown', (e) => {
    if (!p.ovl || p.ovl.blend !== 'curtain') return;
    const step = e.shiftKey ? 0.01 : 0.05;
    let next = null;
    if (e.key === 'ArrowLeft') next = (p.ovl.split ?? 0.5) - step;
    else if (e.key === 'ArrowRight') next = (p.ovl.split ?? 0.5) + step;
    else if (e.key === 'Home') next = 0.02;
    else if (e.key === 'End') next = 0.98;
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation();
    p.ovl.split = Math.min(0.98, Math.max(0.02, next));
    place(p);
    persist(p);
  });
  p.ovlSplit.addEventListener('pointerdown', (e) => {
    if (!p.ovl || p.ovl.blend !== 'curtain' || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    p.ovlSplit.focus({ preventScroll: true });
    p.ovlSplit.setPointerCapture(e.pointerId);
    p.ovlSplit.classList.add('drag');
    const move = (ev) => {
      const r = p.ovlLayer.getBoundingClientRect();
      p.ovl.split = Math.min(0.98, Math.max(0.02, (ev.clientX - r.left) / Math.max(1, r.width)));
      place(p);
    };
    const up = () => {
      p.ovlSplit.classList.remove('drag');
      p.ovlSplit.onpointermove = p.ovlSplit.onpointerup = p.ovlSplit.onpointercancel = null;
      persist(p);
    };
    p.ovlSplit.onpointermove = move;
    p.ovlSplit.onpointerup = p.ovlSplit.onpointercancel = up;
  });
  p.ovlScroll = { x: 0, y: 0 };
  p.ovlBtn.addEventListener('click', () => { current = p; renderPanel(); openPopover($('#overlay'), p.ovlBtn); });
  // recupera la capa guardada para este dispositivo
  p.ovlKey = 'pane-' + index;
  idb('readonly', (s) => s.get(p.ovlKey)).then((saved) => {
    if (!p.removed && saved?.blob) show(p, saved.blob, { ...DEFAULT, ...saved });
  }).catch(() => {});
}

export function destroyOverlay(p) {
  p.removed = true;
  p.ovlSeq = (p.ovlSeq || 0) + 1;
  if (p.ovl?.url) URL.revokeObjectURL(p.ovl.url);
  p.ovl = null;
  if (current === p) current = null;
}

export function overlayScroll(p, m) {
  p.ovlScroll = { x: m.x, y: m.y };
  if (p.ovl?.follow) place(p);
}

// Tras recargar el iframe, la página vuelve a reportar su scroll si hay capa
export function overlayFrameReady(p) { trackScroll(p); }

export function toggleOverlay(p) {
  if (!p?.ovl) return false;
  p.ovl.visible = !p.ovl.visible;
  apply(p);
  if (current === p) renderPanel();
  persist(p);
  return true;
}

function removeOverlay(p) {
  p.ovlSeq = (p.ovlSeq || 0) + 1;
  if (!p.ovl) return;
  URL.revokeObjectURL(p.ovl.url);
  p.ovl = null;
  p.ovlLayer.hidden = true;
  if (p.ovlSplit) p.ovlSplit.hidden = true;
  $('img', p.ovlLayer).removeAttribute('src');
  p.ovlBtn.classList.remove('has');
  trackScroll(p);
  idb('readwrite', (s) => s.delete(p.ovlKey)).catch(() => {});
}

async function setImage(p, blob) {
  if (!/^image\//.test(blob.type)) { toast('Elige una imagen (PNG, JPG, WebP o SVG)'); return; }
  const opts = p.ovl ? { ...p.ovl } : { ...DEFAULT, align: ctx.modeFull() ? 'screen' : 'page' };
  await show(p, blob, opts);
  persist(p);
  if (current === p) renderPanel();
}

async function show(p, blob, opts) {
  const seq = (p.ovlSeq = (p.ovlSeq || 0) + 1);
  const prevUrl = p.ovl?.url || null;
  const url = URL.createObjectURL(blob);
  const img = $('img', p.ovlLayer);
  img.src = url;
  try { await img.decode(); } catch {
    URL.revokeObjectURL(url);
    if (p.ovlSeq !== seq) return;
    toast('No se pudo abrir la imagen');
    if (prevUrl) img.src = prevUrl;
    else img.removeAttribute('src');
    return;
  }
  if (p.ovlSeq !== seq || p.removed) { URL.revokeObjectURL(url); return; }
  if (prevUrl) URL.revokeObjectURL(prevUrl);
  p.ovl = { ...opts, blob, url, name: blob.name || 'Diseño', w: img.naturalWidth, h: img.naturalHeight };
  p.ovlBtn.classList.add('has');
  apply(p);
  trackScroll(p);
}

function persist(p) {
  if (!p.ovl) return;
  const { blob, opacity, blend, follow, align, visible, name, split } = p.ovl;
  idb('readwrite', (s) => s.put({ blob, opacity, blend, follow, align, visible, name, split }, p.ovlKey)).catch(() => {});
}

function trackScroll(p) {
  try { ctx.frameOf(p)?.postMessage({ __vm: 1, t: 'sy', on: !!(p.ovl && p.ovl.follow) }, '*'); } catch {}
}

// Geometría: la imagen ocupa el ancho de la pantalla o de la página (según la alineación)
function apply(p) {
  const o = p.ovl;
  const layer = p.ovlLayer;
  layer.hidden = !o || !o.visible;
  const curtain = !!(o && o.visible && o.blend === 'curtain');
  if (p.ovlSplit) p.ovlSplit.hidden = !curtain;
  if (!o) return;
  layer.style.opacity = o.blend === 'difference' || o.blend === 'curtain' ? 1 : o.opacity;
  layer.style.mixBlendMode = o.blend === 'difference' ? 'difference' : 'normal';
  // Página: sobre el contenido, bajo las barras del sistema/navegador. Pantalla: sobre las barras, bajo el teclado y la isla
  layer.style.zIndex = o.align === 'page' ? 2 : 6;
  if (p.ovlSplit) p.ovlSplit.style.zIndex = o.align === 'page' ? 3 : 6;
  place(p);
}

function place(p) {
  const o = p.ovl, L = p.L;
  if (!o || !L) return;
  const page = o.align === 'page';
  const left = page ? L.left : 0, top = page ? L.top : 0;
  const w = page ? L.vw : L.sw;
  const h = page ? L.vh : L.sh;
  const k = w / o.w;
  const dy = o.follow ? p.ovlScroll.y : 0;
  const dx = o.follow ? p.ovlScroll.x : 0;
  const layer = p.ovlLayer;
  Object.assign(layer.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
  const img = $('img', layer);
  img.style.width = `${o.w * k}px`;
  img.style.transform = `translate3d(${-dx}px, ${-dy}px, 0)`;
  if (o.blend === 'curtain') {
    const sp = Math.min(0.98, Math.max(0.02, o.split ?? 0.5));
    layer.style.clipPath = `inset(0 ${((1 - sp) * 100).toFixed(2)}% 0 0)`;
    if (p.ovlSplit) {
      p.ovlSplit.style.height = `${h}px`;
      p.ovlSplit.style.transform = `translate3d(${(left + w * sp).toFixed(1)}px, ${top}px, 0)`;
      p.ovlSplit.setAttribute('aria-valuenow', String(Math.round(sp * 100)));
    }
  } else {
    layer.style.clipPath = '';
  }
}

// Al cambiar de dispositivo o rotar, la capa se recoloca
export function overlayRelayout(p) { if (p.ovl) place(p); }

function renderPanel() {
  const box = $('#overlay');
  const p = current;
  const o = p?.ovl;
  box.classList.toggle('empty', !o);
  if (!o) return;
  $('.ov-name', box).textContent = o.name;
  $('.ov-size', box).textContent = `${o.w} × ${o.h}`;
  $('img', box).src = o.url;
  const r = $('[data-o="opacity"]', box);
  r.value = Math.round(o.opacity * 100);
  const noOp = o.blend === 'difference' || o.blend === 'curtain';
  r.disabled = noOp;
  $('output', box).textContent = noOp ? '—' : `${r.value} %`;
  for (const seg of box.querySelectorAll('.seg[data-o]')) for (const b of seg.children) b.classList.toggle('on', b.dataset.v === String(o[seg.dataset.o]));
  $('[data-o="follow"]', box).checked = o.follow;
  $('[data-a="toggle"]', box).textContent = o.visible ? 'Ocultar' : 'Mostrar';
}

// Soltar una imagen sobre cualquier dispositivo. Los iframes se tragan los eventos de arrastre,
// así que mientras se arrastra un archivo se muestra una zona de destino encima de cada pantalla.
function initDrop() {
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const end = () => { depth = 0; document.body.classList.remove('dropping'); for (const p of ctx.panes()) p.screen.classList.remove('drop-over'); };
  addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    if (depth === 1) {
      document.body.classList.add('dropping');
      for (const p of ctx.panes()) if (!p.dropZone) {
        p.dropZone = el('div', { className: 'drop-zone' }, el('span', { textContent: 'Soltar diseño aquí' }));
        p.screen.append(p.dropZone);
        p.dropZone.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; p.screen.classList.add('drop-over'); });
        p.dropZone.addEventListener('dragleave', () => p.screen.classList.remove('drop-over'));
        p.dropZone.addEventListener('drop', (ev) => {
          ev.preventDefault();
          const f = [...ev.dataTransfer.files].find((x) => x.type.startsWith('image/'));
          end();
          if (f) setImage(p, f); else toast('Solo imágenes');
        });
      }
    }
  });
  addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) end(); });
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', (e) => { if (hasFiles(e)) { e.preventDefault(); end(); } });
}
