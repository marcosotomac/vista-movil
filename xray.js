// Rayos X de UX móvil y Modo Privacidad: coordinación entre barra/popover y los iframes.
import { $, toast, openPopover, closePopovers } from './ui.js';

let ctx = null;
const xray = { touch: false, overflow: false, contrast: false, thumb: false };
const xrayStatsMap = new WeakMap();
const statsOf = (p) => (p && xrayStatsMap.get(p)) || { touch: 0, overflow: 0, contrast: 0 };

let privPick = false;
let inspOn = false;
let privAutoOn = false;
const privCounts = new WeakMap();
const privManualSels = new WeakMap();

export const isPrivPicking = () => privPick;
export const isInspecting = () => inspOn;
const xrayConfig = () => ({ ...xray });
const anyXray = () => xray.touch || xray.overflow || xray.contrast || xray.thumb;

export function initQaTools(c) {
  ctx = c;

  /* ---- Rayos X de UX móvil ---- */
  const xpop = $('#xray');
  const xbtn = $('#xraybtn');
  xbtn.addEventListener('click', () => {
    reflectXray();
    openPopover(xpop, xbtn);
  });
  xpop.addEventListener('change', (e) => {
    const k = e.target.dataset.xk;
    if (!k || !(k in xray)) return;
    xray[k] = e.target.checked;
    broadcastXray();
    reflectXray();
  });
  xpop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'rescan') {
      broadcastXray();
      toast('Auditoría actualizada');
    } else if (b.dataset.a === 'clear') {
      xray.touch = xray.overflow = xray.contrast = xray.thumb = false;
      broadcastXray();
      reflectXray();
    }
  });

  /* ---- Modo Privacidad (censura en 1 clic) ---- */
  const pbtn = $('#privbtn');
  const pbar = $('#privbar');
  pbtn.addEventListener('click', () => setPrivPick(!privPick));
  pbar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const p = ctx.activePane();
    if (b.dataset.a === 'done') setPrivPick(false);
    else if (b.dataset.a === 'auto') {
      privAutoOn = true;
      for (const q of ctx.panes()) q.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-auto' }, '*');
    } else if (b.dataset.a === 'undo') {
      p?.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-undo' }, '*');
    } else if (b.dataset.a === 'clear') {
      privAutoOn = false;
      for (const q of ctx.panes()) {
        privManualSels.delete(q);
        q.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-clear' }, '*');
      }
    }
  });
  addEventListener('resize', placePrivBar);

  /* ---- Inspector de medidas tipo Figma Dev Mode ---- */
  $('#inspectbtn')?.addEventListener('click', () => setInspectMode(!inspOn));
}

export function toggleInspect() {
  setInspectMode(!inspOn);
}

export function setInspectMode(on) {
  if (inspOn === on) return;
  inspOn = on;
  if (on) { closePopovers(); ctx.onToolOpen?.(); if (privPick) setPrivPick(false); }
  $('#inspectbtn')?.classList.toggle('on', on);
  $('#inspectbtn')?.setAttribute('aria-pressed', String(on));
  for (const p of ctx.panes()) {
    const ins = ctx.inspInsets?.(p) || { top: 8, bot: 72 };
    p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'insp', on, top: ins.top, bot: ins.bot }, '*');
  }
  if (on) toast('Inspector activo · clic para fijar · C copiar CSS · Esc salir');
}

export function inspectCopy() {
  if (!inspOn) return;
  ctx.activePane()?.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'insp-copy' }, '*');
}

export function toggleXrayPopover() {
  const xpop = $('#xray');
  if (!xpop.hidden) { closePopovers(); return; }
  reflectXray();
  openPopover(xpop, $('#xraybtn'));
}

export function togglePrivacy() {
  setPrivPick(!privPick);
}

export function setPrivPick(on) {
  if (privPick === on) return;
  privPick = on;
  if (on) { closePopovers(); ctx.onToolOpen?.(); if (inspOn) setInspectMode(false); }
  const bar = $('#privbar');
  bar.hidden = !on;
  $('#privbtn').classList.toggle('on', on);
  $('#privbtn').setAttribute('aria-pressed', String(on));
  if (on) placePrivBar();
  for (const p of ctx.panes()) p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-pick', on }, '*');
  reflectPriv();
}

export function placePrivBar() {
  const bar = $('#privbar');
  if (!bar || bar.hidden) return;
  const r = $('#privbtn').getBoundingClientRect();
  const present = document.body.classList.contains('present') || !r.width || r.bottom <= 0;
  const w = bar.offsetWidth;
  const left = present
    ? Math.max(8, Math.round((innerWidth - w) / 2))
    : Math.max(8, Math.min(innerWidth - w - 8, Math.round(r.left + r.width / 2 - w / 2)));
  const top = present ? 12 : Math.round(r.bottom + 8);
  bar.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

export function onPrivCount(pane, n, sels) {
  privCounts.set(pane, n || 0);
  if (Array.isArray(sels)) privManualSels.set(pane, sels);
  if (!n) privManualSels.delete(pane);
  reflectPriv();
}

export function privUndo() {
  if (!privPick) return;
  ctx.activePane()?.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-undo' }, '*');
}

function reflectPriv() {
  let total = 0;
  for (const p of ctx.panes()) total += privCounts.get(p) || 0;
  $('#privbtn').classList.toggle('has', total > 0);
  const bar = $('#privbar');
  if (!bar) return;
  const cnt = $('.pb-cnt', bar);
  cnt.textContent = total ? `${total} ${total === 1 ? 'oculto' : 'ocultos'}` : 'Clic en un dato para censurar';
  $('[data-a="undo"]', bar).disabled = total === 0;
  $('[data-a="clear"]', bar).hidden = total === 0;
  if (!bar.hidden) placePrivBar();
}

function broadcastXray() {
  const cfg = xrayConfig();
  for (const p of ctx.panes()) {
    p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'xray', cfg }, '*');
  }
  $('#xraybtn').classList.toggle('has', anyXray());
}

export function qaFrameReady(pane) {
  if (anyXray()) pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'xray', cfg: xrayConfig() }, '*');
  if (privPick) pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-pick', on: true }, '*');
  if (inspOn) {
    const ins = ctx.inspInsets?.(pane) || { top: 8, bot: 72 };
    pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'insp', on: true, top: ins.top, bot: ins.bot }, '*');
  }
  const sels = privManualSels.get(pane) || [];
  privCounts.set(pane, 0);
  if (privAutoOn || sels.length) {
    pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'priv-restore', auto: privAutoOn, sels }, '*');
  }
  reflectPriv();
}

export function onXrayStats(pane, stats) {
  xrayStatsMap.set(pane, { touch: stats.touch || 0, overflow: stats.overflow || 0, contrast: stats.contrast || 0 });
  if (pane === ctx.activePane()) reflectXray();
}

export function onActivePaneChange() {
  reflectXray();
}

function reflectXray() {
  const pop = $('#xray');
  if (!pop) return;
  const lastStats = statsOf(ctx?.activePane?.());
  for (const k of ['touch', 'overflow', 'contrast', 'thumb']) {
    const cb = $(`[data-xk="${k}"]`, pop);
    if (cb) cb.checked = xray[k];
  }
  const setBadge = (k, n) => {
    const b = $(`[data-xb="${k}"]`, pop);
    if (!b) return;
    b.hidden = !xray[k];
    b.textContent = n;
    b.classList.toggle('ok', n === 0);
  };
  setBadge('touch', lastStats.touch);
  setBadge('overflow', lastStats.overflow);
  setBadge('contrast', lastStats.contrast);
  const sum = $('.xr-sum', pop);
  const on = anyXray();
  $('#xraybtn').classList.toggle('has', on);
  $('[data-a="rescan"]', pop).disabled = !on;
  $('[data-a="clear"]', pop).hidden = !on;
  if (!on) {
    sum.textContent = 'Activa una capa para auditar la pantalla.';
    sum.classList.remove('ok');
  } else {
    const parts = [];
    if (xray.touch && lastStats.touch) parts.push(`${lastStats.touch} táctiles`);
    if (xray.overflow && lastStats.overflow) parts.push(`${lastStats.overflow} overflow`);
    if (xray.contrast && lastStats.contrast) parts.push(`${lastStats.contrast} contraste`);
    const issues = parts.length > 0;
    sum.textContent = issues ? parts.join(' · ') : (xray.touch || xray.overflow || xray.contrast ? 'Sin alertas en las capas activas' : 'Guía de alcance y áreas seguras activa');
    sum.classList.toggle('ok', !issues);
  }
}
