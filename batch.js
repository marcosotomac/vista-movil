// Grabación en lote multi-versión: ejecuta una Toma repetible sobre una matriz de dispositivos,
// temas e idiomas reutilizando una sola autorización de captura de pestaña.
import { $, $$, el, toast, closePopovers } from './ui.js';

let ctx = null;
let modalTake = null;
let running = null; // { cancelled, total, saved }
let batchStarting = false;
let prevFocus = null;

const QUICK_DEVICES = ['iphone-18-pro', 'iphone-se', 'pixel-11-pro', 'galaxy-s24', 'ipad-air'];
const THEMES = [
  { v: 'light', label: 'Claro' },
  { v: 'dark', label: 'Oscuro' },
];
const LANGS = [
  { v: '__keep__', label: 'Actual' },
  { v: 'es-PE', label: 'Español' },
  { v: 'en-US', label: 'Inglés' },
  { v: 'pt-BR', label: 'Portugués' },
];

export const isBatchRunning = () => !!running || batchStarting;

export function initBatch(c) {
  ctx = c;
  const modal = $('#batchmodal');
  modal.addEventListener('click', (e) => {
    if (e.target === modal) { closeBatch(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'close') { closeBatch(); return; }
    if (b.dataset.a === 'chip') {
      b.classList.toggle('on');
      // mantener al menos 1 seleccionado por grupo
      const grp = b.parentElement;
      if (!grp.querySelector('.bm-chip.on')) b.classList.add('on');
      updateSummary();
      return;
    }
    if (b.dataset.a === 'go') startBatch();
  });
  $('#batchstop').addEventListener('click', stopBatch);
}

export function openBatch(take) {
  if (running) { toast('Ya hay un lote en curso'); return; }
  const pane = ctx.activePane();
  if (!pane) { toast('No hay ningún dispositivo activo'); return; }
  closePopovers();
  modalTake = take;
  const modal = $('#batchmodal');
  $('.bm-sub', modal).textContent = `${take.name} · ${(take.dur / 1000).toFixed(1)} s`;

  // Dispositivos: el actual seleccionado + opciones populares disponibles
  const curId = pane.deviceId;
  const ids = [curId, ...QUICK_DEVICES.filter((id) => id !== curId && ctx.deviceById(id))];
  const devsEl = $('.bm-chips[data-g="dev"]', modal);
  devsEl.replaceChildren(...ids.map((id, i) => {
    const d = ctx.deviceById(id);
    if (!d) return null;
    const b = el('button', { className: 'bm-chip' + (i === 0 ? ' on' : ''), textContent: d.name.split(' / ')[0] });
    b.dataset.a = 'chip';
    b.dataset.v = id;
    return b;
  }).filter(Boolean));

  const curTheme = ctx.currentTheme();
  const themesEl = $('.bm-chips[data-g="theme"]', modal);
  themesEl.replaceChildren(...THEMES.map((t) => {
    const on = curTheme === 'dark' ? t.v === 'dark' : t.v === 'light';
    const b = el('button', { className: 'bm-chip' + (on ? ' on' : ''), textContent: t.label });
    b.dataset.a = 'chip';
    b.dataset.v = t.v;
    return b;
  }));

  const langsEl = $('.bm-chips[data-g="lang"]', modal);
  langsEl.replaceChildren(...LANGS.map((l) => {
    const on = l.v === '__keep__';
    const b = el('button', { className: 'bm-chip' + (on ? ' on' : ''), textContent: l.label });
    b.dataset.a = 'chip';
    b.dataset.v = l.v;
    return b;
  }));

  updateSummary();
  prevFocus = document.activeElement;
  modal.hidden = false;
  $('[data-a="go"]', modal)?.focus();
}

export function closeBatch() {
  const modal = $('#batchmodal');
  if (modal) modal.hidden = true;
  modalTake = null;
  prevFocus?.focus?.();
  prevFocus = null;
}

function selectedMatrix() {
  const modal = $('#batchmodal');
  const pick = (g) => [...$$(`.bm-chips[data-g="${g}"] .bm-chip.on`, modal)].map((b) => ({ v: b.dataset.v, label: b.textContent }));
  const devs = pick('dev'), themes = pick('theme'), langs = pick('lang');
  const combos = [];
  for (const d of devs) for (const th of themes) for (const lg of langs) combos.push({ dev: d, theme: th, lang: lg });
  return combos;
}

function updateSummary() {
  if (!modalTake) return;
  const modal = $('#batchmodal');
  const combos = selectedMatrix();
  const n = combos.length;
  const estSec = Math.round(n * (modalTake.dur / 1000 + 2));
  const tooMany = n > 12;
  $('.bm-info', modal).textContent = tooMany
    ? `${n} combinaciones (máximo 12 por lote)`
    : `${n} ${n === 1 ? 'video' : 'videos'} · ~${estSec} s · una sola autorización de captura`;
  const go = $('[data-a="go"]', modal);
  go.disabled = n < 1 || tooMany;
  go.textContent = `Iniciar lote (${n})`;
}

function updatePill(idx, total) {
  const pill = $('#batchpill');
  pill.hidden = !running;
  if (!running) return;
  $('.t', pill).textContent = `${idx}/${total}`;
}

export function stopBatch() {
  if (!running) return;
  running.cancelled = true;
  ctx.abortVariant();
}

function slug(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function startBatch() {
  if (running || batchStarting || !modalTake) return;
  if (ctx.isRecBusy?.()) { toast('Detén la grabación actual antes de iniciar un lote'); return; }
  const take = modalTake;
  const combos = selectedMatrix();
  if (!combos.length) return;
  const pane = ctx.activePane();
  if (!pane) return;
  closeBatch();
  batchStarting = true;

  // Pedimos la captura de pestaña UNA sola vez aprovechando el gesto del clic en "Iniciar lote"
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      // al tamaño exacto del dispositivo: sin reescalado, los iframes se maquetan a su ancho real
      video: { frameRate: { ideal: 60, max: 60 }, displaySurface: 'browser', ...ctx.captureSize(pane) },
      audio: { suppressLocalAudioPlayback: false },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude',
      monitorTypeSurfaces: 'exclude',
    });
  } catch (err) {
    batchStarting = false;
    toast(err?.name === 'NotAllowedError' ? 'Lote cancelado' : 'No se pudo iniciar la captura: ' + (err?.message || err));
    return;
  }

  const orig = { deviceId: pane.deviceId, theme: ctx.currentTheme(), lang: ctx.currentLang() };
  const state = { cancelled: false, total: combos.length, saved: 0, failed: 0 };
  running = state;
  batchStarting = false;
  const masterTrack = stream.getVideoTracks()[0];
  masterTrack.contentHint = 'motion';
  masterTrack.addEventListener('ended', () => { state.cancelled = true; ctx.abortVariant(); }, { once: true });

  // Restringir o recortar la pista maestra al contenedor del dispositivo activo antes de clonar
  let scoped = false;
  try {
    if (window.RestrictionTarget && masterTrack.restrictTo) {
      await masterTrack.restrictTo(await RestrictionTarget.fromElement(pane.sizer));
      scoped = true;
    }
  } catch {}
  if (!scoped) {
    try {
      if (window.CropTarget && masterTrack.cropTo) {
        await masterTrack.cropTo(await CropTarget.fromElement(pane.sizer));
        scoped = true;
      }
    } catch {}
  }
  if (!scoped) {
    stream.getTracks().forEach((t) => t.stop());
    running = null;
    updatePill(0, 0);
    toast('No se pudo aislar el dispositivo para el lote. Selecciona esta pestaña al capturar.');
    return;
  }

  try {
    for (let i = 0; i < combos.length; i++) {
      if (state.cancelled || masterTrack.readyState === 'ended') break;
      const c = combos[i];
      updatePill(i + 1, combos.length);
      const effLang = c.lang.v === '__keep__' ? orig.lang : c.lang.v;
      try {
        await ctx.applyVariant(pane, { deviceId: c.dev.v, theme: c.theme.v, lang: effLang });
        if (state.cancelled) break;
        const parts = [slug(take.name), slug(c.dev.label), slug(c.theme.label), effLang ? slug(effLang) : ''].filter(Boolean);
        const fname = `${parts.join('-')}.mp4`;
        const ok = await ctx.recordVariant({ stream, pane, take, fileName: fname, scoped });
        if (ok) state.saved++;
        else if (!state.cancelled) state.failed++;
      } catch {
        if (!state.cancelled) state.failed++;
      }
    }
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    await ctx.applyVariant(pane, orig).catch(() => {});
    running = null;
    updatePill(0, 0);
    const savedTxt = `${state.saved} ${state.saved === 1 ? 'video guardado' : 'videos guardados'}`;
    const errTxt = state.failed ? ` · ${state.failed} con error` : '';
    if (state.cancelled) toast(`Lote detenido · ${savedTxt}${errTxt}`);
    else toast(`Lote completado · ${savedTxt}${errTxt}`);
  }
}
