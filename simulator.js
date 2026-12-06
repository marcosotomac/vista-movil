import { DEVICES, ALIASES, PRESETS, GEO, FRAMES, byId, bezelFor, cornersFor, layout, chromeMajor, identity, withPosture } from './devices.js';
import { $, $$, el, debounce, nextFrame, wait, toast, openPopover, closePopovers, showMenu } from './ui.js';
import { attachConsole, addLog, logNav, initConsole } from './console-panel.js';
import { initOverlay, attachOverlay, destroyOverlay, overlayScroll, overlayRelayout, overlayFrameReady, toggleOverlay } from './overlay.js';
import { createKeyHud, KEY_HOLD } from './keyhud.js';
import { initAnnotate, setDrawing, toggleDrawing, isDrawing, rehost, undo as undoDrawing, placeBar } from './annotate.js';
import { BG_PRESETS, presetCss, getBgImage, setBgImage, renderBackground, warmThumbs } from './recbg.js';
import { parseFmp4, writeMp4, originOf, durationOf, videoTrackOf, decoderConfig, videoSamples } from './mp4.js';
import { SPEED, detectIdle, segmentsOf, outDuration, needsRender, cutAround, addCut, zoomAt, zoomCrop } from './timeline.js';
import { initTakes, toggleTakes, onTakeEvent, takeFrameReady, isTakeRecording, isTakePlaying, stopTakeRec, stopTakePlay, runTakeForBatch, getTakes, playTake } from './takes.js';
import { initQaTools, toggleXrayPopover, togglePrivacy, setPrivPick, isPrivPicking, placePrivBar, privUndo, onPrivCount, onXrayStats, qaFrameReady, toggleInspect, setInspectMode, isInspecting, inspectCopy, onActivePaneChange } from './xray.js';
import { initBatch, openBatch, closeBatch, isBatchRunning, stopBatch } from './batch.js';
import { initPalette, togglePalette, isPaletteOpen, closePalette } from './palette.js';
import { initShotStudio, openShotStudio, closeShotStudio, isShotStudioOpen, undoShotAnn, copyShotFromKey, refreshShotBg } from './shot-studio.js';
import { initPushSim, openPushPopover, triggerPush, cleanupPushPane, repositionPush, PUSH_PRESETS } from './push-sim.js';

const ext = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const MAJOR = chromeMajor();
// Sin allow-top-navigation: la página del teléfono no puede sacar al simulador de la pestaña.
// Chromium avisa de allow-scripts + allow-same-origin, pero aquí el iframe es de otro origen y no puede quitarse el sandbox.
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock allow-storage-access-by-user-activation';
const ALLOW = 'autoplay; clipboard-read; clipboard-write; fullscreen; geolocation; camera; microphone; encrypted-media; picture-in-picture; web-share; screen-wake-lock';

const DEFAULTS = {
  url: '',
  panes: [{ deviceId: 'iphone-18-pro', land: false }],
  zoom: 'fit',
  mode: 'browser',
  frame: true,
  color: 'negro',
  bg: '',
  theme: 'auto',
  touch: true,
  keyboard: true,
  hideScrollbars: true,
  syncNav: true,
  syncScroll: false,
  syncInput: false,
  clock: 'fixed',
  battery: 100,
  lang: '',
  tz: '',
  vision: 'none',
  geo: 'none',
  lat: '',
  lng: '',
  net: 'none',
  cpu: '1',
  scheme: 'auto',
  recent: [],
  myDevices: [],
};

let S = { ...DEFAULTS };
let panes = [];
let active = null;
let uid = 0;
let paneSeq = 0;
let ready = false;
let myMap = new Map();

const stage = $('#stage');
const panesEl = $('#panes');
const urlInput = $('#url');
const tpl = $('#tpl-pane');

/* ---------- utilidades ---------- */

const send = (msg) => (ext ? chrome.runtime.sendMessage(msg) : Promise.resolve({ ok: true }));

const save = debounce(() => {
  const data = { ...S, panes: panes.map((p) => ({ deviceId: p.deviceId, land: p.land, cw: p.cw, ch: p.ch, posture: p.posture })) };
  try {
    if (ext) chrome.storage.local.set({ state: data });
    else localStorage.setItem('vm-state', JSON.stringify(data));
  } catch {}
}, 250);

async function load() {
  try {
    if (ext) return (await chrome.storage.local.get('state')).state || null;
    return JSON.parse(localStorage.getItem('vm-state') || 'null');
  } catch { return null; }
}

function normalizeUrl(input) {
  const v = input.trim();
  if (!v) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
  if (/^(localhost|127\.0\.0\.1|\[::1\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(v)) return 'http://' + v;
  if (!/\s/.test(v) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(v)) return 'https://' + v;
  return 'https://www.google.com/search?q=' + encodeURIComponent(v);
}
const sameUrl = (a, b) => (a || '').replace(/\/$/, '') === (b || '').replace(/\/$/, '');
const hostOf = (u) => { try { return new URL(u).host || u; } catch { return u || ''; } };

// Convierte cualquier color CSS a [r, g, b] mezclado sobre blanco
const colorCtx = new OffscreenCanvas(1, 1).getContext('2d');
function rgbOf(color) {
  colorCtx.fillStyle = '#fff';
  colorCtx.fillStyle = color;
  const v = colorCtx.fillStyle;
  let r, g, b, a = 1;
  if (v[0] === '#') { r = parseInt(v.slice(1, 3), 16); g = parseInt(v.slice(3, 5), 16); b = parseInt(v.slice(5, 7), 16); }
  else [r, g, b, a = 1] = v.match(/[\d.]+/g).map(Number);
  return [r * a + 255 * (1 - a), g * a + 255 * (1 - a), b * a + 255 * (1 - a)];
}
const isDark = (rgb) => (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 < 0.56;
const css = ([r, g, b]) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

/* ---------- dispositivos ---------- */

function rebuildMyDevices() {
  myMap = new Map(S.myDevices.map((m) => [m.id, {
    id: m.id, name: m.name, group: 'Mis dispositivos', w: m.w, h: m.h,
    dpr: m.os === 'ios' ? 3 : 2.625, os: m.os, frame: 'generic', model: '',
  }]));
}
const baseOf = (p) => byId.get(ALIASES[p.deviceId] || p.deviceId) || myMap.get(p.deviceId) || byId.get('iphone-18-pro');
const deviceOf = (p) => withPosture(baseOf(p), p.posture);
const POSTURES = { closed: 'Cerrado', open: 'Abierto', half: 'A medio abrir' };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const knownId = (id) => byId.has(ALIASES[id] || id) || myMap.has(id);

function fillDeviceSelect(select, value) {
  const groups = new Map();
  for (const d of [...DEVICES, ...myMap.values()]) {
    if (!groups.has(d.group)) groups.set(d.group, []);
    groups.get(d.group).push(d);
  }
  const frag = document.createDocumentFragment();
  for (const [g, list] of groups) {
    const og = el('optgroup', { label: g });
    for (const d of list) og.append(el('option', { value: d.id, textContent: d.name }));
    frag.append(og);
  }
  select.replaceChildren(frag);
  select.value = value;
}

const geoValue = () => {
  if (S.geo === 'custom') {
    const lat = parseFloat(S.lat), lng = parseFloat(S.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  return GEO[S.geo] ? { lat: GEO[S.geo].lat, lng: GEO[S.geo].lng } : null;
};

function frameConfig(p) {
  const d = deviceOf(p);
  const id = identity(d, MAJOR);
  const touchDevice = d.os !== 'desktop';
  const L = p.L;
  return {
    ua: id.ua, platform: id.platform, vendor: id.vendor, uaData: id.uaData,
    sw: p.land ? L.sh : L.sw, sh: p.land ? L.sw : L.sh, dpr: d.dpr,
    touchDevice, touch: S.touch && touchDevice,
    hideSb: S.hideScrollbars && touchDevice, syncScroll: S.syncScroll, syncInput: S.syncInput,
    lang: S.lang || null, tz: S.tz || null, vision: S.vision !== 'none' ? S.vision : null, geo: geoValue(), ptr: touchesVisible(), sy: !!p.ovl?.follow,
    env: envOf(p),
  };
}

// Pantalla, orientación y postura tal como las ve la página (cambian al rotar o plegar sin recargar)
function envOf(p) {
  const L = p.L;
  const d = deviceOf(p);
  const base = baseOf(p);
  const env = { sw: L.sw, sh: L.sh, land: L.sw > L.sh, angle: p.land ? 90 : 0, fold: !!base.fold, posture: 'continuous', segs: null };
  if (base.fold && p.posture === 'half') {
    // El pliegue divide el viewport en dos segmentos (Viewport Segments API)
    env.posture = 'folded';
    if (!p.land) {
      const x = Math.round(L.sw / 2 - L.left);
      env.segs = [[0, 0, x, L.vh], [x, 0, L.vw - x, L.vh]];
    } else {
      const y = Math.round(L.sh / 2 - L.top);
      env.segs = [[0, 0, L.vw, y], [0, y, L.vw, L.vh - y]];
    }
  }
  env.tablet = d.frame === 'duo-open';
  return env;
}
function postEnv(p) {
  try { p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'env', env: envOf(p) }, '*'); } catch {}
}

/* hardware: [lado, posición, tamaño] para los botones (y la bisagra del plegable cerrado) */
const HW = {
  island: [['L', '17%', 30], ['L', '25%', 58], ['L', '34%', 58], ['R', '28%', 92]],
  notch: [['L', '17%', 30], ['L', '25%', 58], ['L', '34%', 58], ['R', '28%', 92]],
  home: [['L', '13%', 26], ['L', '21%', 50], ['L', '30%', 50], ['R', '19%', 50]],
  punch: [null, ['R', '20%', 90], null, ['R', '38%', 52]],
  tablet: [null, ['R', '7%', 44], ['R', '12%', 44], ['T', '7%', 52]],
  // iPhone Duo: dos de volumen en el borde superior (hacia la derecha) y un botón lateral largo a la
  // derecha; cerrado se ve además la bisagra (H) a la izquierda. Medidas tomadas de los renders
  duo: [['T', '25%', 61], ['T', '41%', 61], ['R', '28.8%', 108], null, ['H']],
  'duo-open': [['T', '12.8%', 57], ['T', '21%', 57], ['R', '28.7%', 100]],
};

/* ---------- panel de cada dispositivo ---------- */

function createPane(cfg, { animate = true } = {}) {
  const node = tpl.content.firstElementChild.cloneNode(true);
  const id0 = knownId(cfg.deviceId) ? (ALIASES[cfg.deviceId] || cfg.deviceId) : 'iphone-18-pro';
  const p = {
    uid: ++uid,
    deviceId: id0,
    land: !!cfg.land,
    posture: POSTURES[cfg.posture] ? cfg.posture : 'open',
    cw: cfg.cw || 400,
    ch: cfg.ch || 800,
    el: node,
    sizer: $('.sizer', node),
    scaler: $('.scaler', node),
    device: $('.device', node),
    screen: $('.screen', node),
    select: $('.dev', node),
    kb: $('.kb', node),
    tdot: $('.tdot', node),
    hw: $$('.hw', node),
    parts: {
      sysTop: $('.sys-top', node), brTop: $('.br-top', node), sysBottom: $('.sys-bottom', node),
      floatBar: $('.float-bar', node), homeOv: $('.home-ov', node), progress: $('.progress', node),
      hosts: $$('.host', node), lvl: $('.lvl', node), clock: $('.clock', node),
    },
    iframe: null,
    url: '',
    expectUntil: 0,
    scale: 1,
    frozenScale: 0,
    kbOpen: false,
    kbShift: false,
  };
  if (!animate) node.style.animation = 'none';
  fillDeviceSelect(p.select, p.deviceId);

  p.select.addEventListener('change', () => changeDevice(p, p.select.value));
  $('.rot', node).addEventListener('click', () => rotate(p));
  const foldBtn = $('.fold', node);
  foldBtn.addEventListener('click', () => setPosture(p, p.posture === 'closed' ? 'open' : 'closed'));
  foldBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); postureMenu(p, foldBtn); });
  $('.close', node).addEventListener('click', () => removePane(p));
  $('.shot', node).addEventListener('click', (e) => shotMenu(p, e.currentTarget));
  $('.precise', node).addEventListener('click', () => openPrecise(p));
  // tocar la cápsula minimizada de Safari vuelve a mostrar la barra completa
  p.parts.floatBar.addEventListener('click', () => setBarMin(p, false));
  $('.savedev', node).addEventListener('click', (e) => saveDevicePrompt(p, e.currentTarget));
  for (const [cls, key] of [['.cw', 'cw'], ['.ch', 'ch']]) {
    const input = $(cls, node);
    input.addEventListener('change', () => {
      p[key] = Math.max(200, Math.min(4000, Math.round(+input.value) || p[key]));
      render(p);
      mountFrame(p);
      save();
    });
  }
  node.addEventListener('pointerdown', () => setActive(p));
  attachConsole(p, node, () => deviceOf(p).name);
  attachOverlay(p, node, paneSeq++);
  initGrip(p, $('.grip', node));
  initKeyboard(p);
  for (const t of ['pointermove', 'pointerdown', 'pointerup', 'pointerleave']) p.screen.addEventListener(t, (e) => screenPointer(p, e), { passive: true });

  panes.push(p);
  panesEl.append(node);
  render(p);
  mountFrame(p);
  updatePaneFlags();
  return p;
}

function render(p) {
  const d = deviceOf(p);
  const framed = S.frame && !p.bare;
  const f = FRAMES[d.frame];
  const L = layout(d, p.land, S.mode, p.cw, p.ch);
  const bz = framed ? bezelFor(d.frame, p.land) : [0, 0, 0, 0];
  const W = L.sw + bz[1] + bz[3];
  const H = L.sh + bz[0] + bz[2];
  p.L = L; p.W = W; p.H = H; p.radius = framed ? f.radius : 0; p.os = d.os;
  const foldable = !!baseOf(p).fold;
  p.el.classList.toggle('foldable', foldable);
  p.el.dataset.posture = foldable ? p.posture : '';
  if (foldable) $('.fold', p.el).title = (p.posture === 'closed' ? 'Abrir' : 'Cerrar') + ' (D) · clic derecho: postura';

  if (p.kbOpen) hideKb(p, true);
  p.el.classList.toggle('is-custom', d.id === 'custom');
  p.device.className = `device f-${d.frame} os-${d.os}${p.land ? ' land' : ''}${framed ? '' : ' noframe'}${foldable && p.posture === 'half' ? ' half' : ''}`;
  p.device.dataset.color = S.color;
  const rads = (screen) => (framed ? cornersFor(d.frame, p.land, screen) : [0, 0, 0, 0]).map((v) => v + 'px').join(' ');
  p.device.style.cssText = `width:${W}px;height:${H}px;padding:${bz[0]}px ${bz[1]}px ${bz[2]}px ${bz[3]}px;border-radius:${rads(false)}`;
  p.scaler.style.width = W + 'px';
  p.scaler.style.height = H + 'px';
  p.screen.style.width = L.sw + 'px';
  p.screen.style.height = L.sh + 'px';
  p.screen.style.borderRadius = rads(true);

  const hw = HW[d.frame] || [];
  p.hw.forEach((b, i) => {
    const spec = hw[i];
    b.className = spec ? `hw ${spec[0]}` : 'hw';
    if (spec) b.style.cssText = `--p:${spec[1]};--s:${spec[2]}px`;
  });

  const { sysTop, brTop, sysBottom, floatBar, homeOv, progress } = p.parts;
  show(sysTop, L.status, `top:0;height:${L.status}px`);
  show(brTop, L.topBar, `top:${L.status}px;height:${L.topBar}px`);
  show(sysBottom, L.home, `height:${L.home}px`);
  floatBar.style.display = L.floatBar ? 'flex' : 'none';
  p.barMin = false;
  p.screen.classList.remove('fb-min', 'tb-min');
  p.screen.classList.toggle('fb', !!L.floatBar);
  homeOv.style.display = L.homeOverlay ? 'block' : 'none';
  progress.style.top = L.top + 'px';
  if (p.iframe) {
    p.iframe.style.cssText = iframeCss(L);
    p.iframe.name = '__vm__' + JSON.stringify(frameConfig(p)); // la próxima página carga ya con la postura actual
    postEnv(p);
  }
  paintStatus(p);
  overlayRelayout(p);

  $('.size', p.el).textContent = `${L.vw} × ${L.vh}`;
  $('.cw', p.el).value = p.cw;
  $('.ch', p.el).value = p.ch;
  // con escala compartida, un cambio de tamaño reajusta a todos
  if (S.zoom === 'fit' && panes.length > 1) panes.forEach((q) => q.W && applyScale(q));
  else applyScale(p);
  repositionPush(p);
}

// Radios de las cuatro esquinas del marco (px sin escala). Pueden ser distintos: el Duo cerrado
// tiene casi rectas las del lado de la bisagra
function cornersOf(el) {
  const cs = getComputedStyle(el);
  return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map((k) => parseFloat(cs[k]) || 0);
}
// Lo mismo como fracción del ancho, para el compositor: un número si son iguales, si no las cuatro
function devRadOf(el) {
  const w = Math.max(1, el.offsetWidth);
  const c = cornersOf(el).map((x) => x / w);
  if (!c.some(Boolean)) return 44 / w;
  return c.every((x) => x === c[0]) ? c[0] : c;
}

function show(node, size, cssText) {
  node.style.cssText = size ? `display:flex;${cssText}` : 'display:none';
}
const iframeCss = (L) => `left:${L.left}px;top:${L.top}px;width:${L.vw}px;height:${L.vh}px`;

function clockText() {
  if (S.clock !== 'real') return '9:41';
  const d = new Date();
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function paintStatus(p) {
  const pct = Math.max(1, Math.min(100, +S.battery || 100));
  p.parts.lvl.setAttribute('width', (19 * pct / 100).toFixed(2));
  p.parts.lvl.setAttribute('fill', pct <= 20 ? '#ff3b30' : 'currentColor');
  p.parts.clock.textContent = clockText();
}

let clockTimer = 0;
function syncClockTimer() {
  clearInterval(clockTimer);
  if (S.clock === 'real') clockTimer = setInterval(() => { for (const p of panes) p.parts.clock.textContent = clockText(); }, 10000);
}

// Tiñe la barra de estado y la de direcciones con el color de la página, como Safari y Chrome
function applyTheme(p, color, meta, bottom) {
  const page = rgbOf(color);
  const pageDark = isDark(page);
  const bar = p.os === 'android' && !meta ? [255, 255, 255] : page;
  const barDark = isDark(bar);
  const s = p.screen.style;
  s.setProperty('--page-bg', css(page));
  s.setProperty('--bar-bg', css(bar));
  s.setProperty('--bar-fg', barDark ? '#fff' : '#000');
  s.setProperty('--home', pageDark ? '#fff' : '#000');
  // Safari tiñe la franja de la barra inferior con el color del pie de la página
  s.setProperty('--page-bottom', css(rgbOf(bottom || color)));
  p.screen.classList.toggle('dark-page', pageDark);
}
function resetTheme(p) {
  for (const k of ['--page-bg', '--bar-bg', '--bar-fg', '--home', '--page-bottom']) p.screen.style.removeProperty(k);
  p.screen.classList.remove('dark-page');
}

function fitScale(p) {
  const bar = document.body.classList.contains('present') ? 0 : 44;
  const availH = stage.clientHeight - 22 - 44 - bar;
  const availW = stage.clientWidth - 64;
  // Varios dispositivos: una sola escala para todos, en una fila y con su tamaño relativo real.
  // Si quedarían demasiado chicos, cada uno se ajusta por su cuenta y bajan de línea.
  const row = soloPane ? [] : panes.filter((q) => q.W);
  if (row.length > 1 && row.includes(p)) {
    const gaps = 56 * (row.length - 1);
    const shared = Math.min(1, (availW - gaps) / row.reduce((t, q) => t + q.W, 0), ...row.map((q) => availH / q.H));
    if (shared >= 0.42) return shared;
  }
  return Math.min(1, availH / p.H, availW / p.W);
}

// Enfoque de grabación: con varios paneles, el que se graba ocupa el escenario (más píxeles de origen, video
// más nítido) y los demás se apartan sin desmontarse: sus iframes conservan el tamaño y el estado de la página.
let soloPane = null;
function setSolo(p) {
  if (soloPane === p) return;
  const moving = p || soloPane;
  const from = moving?.sizer.getBoundingClientRect();
  soloPane?.el.classList.remove('rec-solo');
  soloPane = p;
  p?.el.classList.add('rec-solo');
  document.body.classList.toggle('rec-solo', !!p);
  for (const q of panes) applyScale(q);
  if (!from || !moving.el.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // FLIP: el dispositivo se desliza y crece desde donde estaba
  const to = moving.sizer.getBoundingClientRect();
  if (!to.width) return;
  const k = from.width / to.width;
  moving.sizer.animate([
    { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${k})` },
    { transformOrigin: '0 0', transform: 'none' },
  ], { duration: 340, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

function applyScale(p) {
  const s = p.frozenScale || (S.zoom === 'fit' ? fitScale(p) : +S.zoom / 100);
  p.scale = s;
  p.scaler.style.transform = s === 1 ? '' : `scale(${s})`;
  p.sizer.style.width = Math.round(p.W * s) + 'px';
  p.sizer.style.height = Math.round(p.H * s) + 'px';
}

function mountFrame(p) {
  const f = document.createElement('iframe');
  f.name = '__vm__' + JSON.stringify(frameConfig(p));
  f.setAttribute('sandbox', SANDBOX);
  f.allow = ALLOW;
  f.style.cssText = iframeCss(p.L);
  f.addEventListener('load', () => { if (f === p.iframe) endProgress(p); });
  if (p.kbOpen) hideKb(p, true);
  if (p.iframe) p.iframe.replaceWith(f);
  else p.screen.insertBefore(f, p.parts.floatBar);
  p.iframe = f;
  resetTheme(p);
  const url = p.url || S.url;
  if (url && ready) go(p, url, true);
}

function go(p, url, fresh = false) {
  p.url = url;
  p.expectUntil = Date.now() + 4000;
  p.el.classList.add('has-url');
  setHost(p, url);
  startProgress(p);
  if (fresh || !p.iframe.src) p.iframe.src = url;
  else {
    try { p.iframe.contentWindow.location.href = url; } catch { p.iframe.src = url; }
  }
}

function setHost(p, url) {
  const h = hostOf(url).replace(/^www\./, '');
  for (const n of p.parts.hosts) n.textContent = h;
}

function startProgress(p) {
  const bar = p.parts.progress;
  p.progressAnim?.cancel();
  if (reduceMotion.matches) { bar.style.opacity = '0'; return; }
  p.progressAnim = bar.animate(
    [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(.3)', opacity: 1, offset: .1 }, { transform: 'scaleX(.88)', opacity: 1 }],
    { duration: 9000, easing: 'cubic-bezier(.1,.7,.2,1)', fill: 'forwards' },
  );
}
function endProgress(p) {
  const bar = p.parts.progress;
  if (!p.progressAnim) return;
  const from = getComputedStyle(bar).transform;
  p.progressAnim.cancel();
  if (reduceMotion.matches) { p.progressAnim = null; return; }
  p.progressAnim = bar.animate(
    [{ transform: from, opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: .6 }, { transform: 'scaleX(1)', opacity: 0 }],
    { duration: 380, easing: 'ease-out', fill: 'forwards' },
  );
  p.progressAnim.onfinish = () => { p.progressAnim = null; };
}

async function changeDevice(p, id) {
  const prev = deviceOf(p);
  if (id === 'custom' && prev.id !== 'custom') {
    p.cw = p.L.sw; p.ch = p.L.sh; p.land = false;
  }
  p.deviceId = id;
  if (p.select && p.select.value !== id) p.select.value = id;
  if (baseOf(p).fold && !prev.fold) p.posture = 'open';
  render(p);
  if (p === (active || panes[0])) await syncRules(p.deviceId);
  mountFrame(p);
  save();
}

function rotate(p) {
  const before = p.scale;
  p.land = !p.land;
  render(p);
  // La animación usa solo transform (compositor): sin reflow mientras gira
  if (!reduceMotion.matches) {
    const k = (before / p.scale).toFixed(4);
    p.device.animate(
      [{ transform: `rotate(${p.land ? 90 : -90}deg) scale(${k})` }, { transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.3,.9,.25,1)' },
    );
  }
  save();
}

/* ---------- plegables ---------- */

function postureMenu(p, anchor) {
  showMenu(anchor, [{ label: 'Postura' }, ...Object.entries(POSTURES).map(([k, text]) => {
    const b = el('button', { textContent: text, className: p.posture === k ? 'on' : '' });
    b.addEventListener('click', () => { closePopovers(); setPosture(p, k); });
    return { node: b };
  })]);
}

// Foto instantánea de la pantalla para que el contenido viaje en las hojas 3D mientras se pliega.
// captureVisibleTab admite ~2 llamadas por segundo: si falla, la animación sigue con la pantalla apagada.
async function snapScreen() {
  if (!ext || document.hidden) return null;
  try {
    // sin decodificar ni recortar: la foto completa de la pestaña se encuadra con background-position
    return await chrome.tabs.captureVisibleTab(chrome.windows.WINDOW_ID_CURRENT, { format: 'jpeg', quality: 90 });
  } catch { return null; }
}

// Pliega o despliega con una animación 3D: una hoja gira sobre la bisagra llevando el contenido,
// la pantalla que queda debajo se apaga y la que aparece se enciende. Solo transform y opacity.
async function setPosture(p, posture) {
  if (!baseOf(p).fold || p.posture === posture || p.folding) return;
  const flips = (p.posture === 'closed') !== (posture === 'closed');
  if (rec && rec.spec.kind === 'screen' && rec.spec.pane === p && flips) stopRecording();
  if (!flips || reduceMotion.matches || !S.frame || !p.el.isConnected) {
    p.posture = posture;
    render(p);
    save();
    return;
  }
  p.folding = true;
  const closing = posture === 'closed';
  if (p.kbOpen) hideKb(p, true);
  const shot = await snapScreen();
  if (!shot) {
    p.screen.classList.add('lcd');
    await p.screen.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-in', pseudoElement: '::after' }).finished.catch(() => {});
  }

  const rA = p.device.getBoundingClientRect();
  const sA = p.screen.getBoundingClientRect();
  const cs = getComputedStyle(p.device);
  const vars = { frame: cs.getPropertyValue('--frame'), edge: cs.getPropertyValue('--edge') };
  const vertical = !p.land; // bisagra vertical en la orientación de fábrica
  p.screen.classList.add('lcd');
  p.sizer.classList.add('folding');
  p.posture = posture;
  render(p);
  save();
  const rB = p.device.getBoundingClientRect();
  const open = closing ? rA : rB; // el dispositivo abierto define la geometría de las hojas
  const shut = closing ? rB : rA;

  const fx = buildFold(open, p.scale, vars, vertical, shot, closing, sA);
  document.body.append(fx.root);
  // la hoja fija termina exactamente donde queda el dispositivo cerrado
  const half = vertical
    ? { x: open.left + open.width / 2, y: open.top, w: open.width / 2, h: open.height }
    : { x: open.left, y: open.top, w: open.width, h: open.height / 2 };
  const sx = shut.width / half.w, sy = shut.height / half.h;
  const tx = shut.left - open.left - (half.x - open.left) * sx;
  const ty = shut.top - open.top - (half.y - open.top) * sy;
  const folded = `translate(${tx}px, ${ty}px) scale(${sx}, ${sy})`;
  const turned = vertical ? 'rotateY(180deg)' : 'rotateX(180deg)';
  // bisagra física: arranca suave, acelera y se asienta sin rebote
  const ease = 'cubic-bezier(.45, .05, .2, 1)';
  const T = 640;
  const o = { duration: T, easing: ease, fill: 'both' };
  const kf = (a, b) => (closing ? [a, b] : [b, a]);
  const anims = [
    fx.root.animate(kf({ transform: 'none' }, { transform: folded }), o),
    fx.flap.animate(kf({ transform: 'none' }, { transform: turned }), o),
    // la cara interior se oscurece al cerrarse; la exterior aclara al quedar de frente
    fx.shadeFront.animate(kf({ opacity: 0 }, { opacity: 0.7 }), o),
    fx.shadeBack.animate(kf({ opacity: 0.55 }, { opacity: 0 }), o),
    fx.shadeStay.animate(kf({ opacity: 0 }, { opacity: 0.45 }), o),
  ];
  await Promise.all(anims.map((a) => a.finished.catch(() => {})));

  p.sizer.classList.remove('folding');
  await nextFrame();
  fx.root.remove();
  p.folding = false;
  // la pantalla nueva se enciende
  p.screen.classList.remove('lcd');
  p.screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, easing: 'cubic-bezier(.2, .7, .2, 1)', pseudoElement: '::after' });
}

function buildFold(r, scale, vars, vertical, shot, closing, sr) {
  const div = (cls, style = '') => { const n = document.createElement('div'); n.className = cls; n.style.cssText = style; return n; };
  const fo = FRAMES['duo-open'];
  const R = fo.radius * scale, bz = fo.bezel[0] * scale, scr = fo.screenRadius * scale;
  const [cs, cl] = FRAMES.duo.corners, [ss, sl] = FRAMES.duo.screenCorners; // cara exterior (cerrado)
  const root = div('fold-fx ' + (vertical ? 'v' : 'h'), `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--frame:${vars.frame};--edge:${vars.edge};--r:${R}px;--bz:${bz}px;--sr:${scr}px;--rs:${cs * scale}px;--rl:${cl * scale}px;--ss:${ss * scale}px;--sl:${sl * scale}px;--s:${scale};--persp:${Math.round(2600 * scale)}px`);
  const glass = (part) => {
    const g = div('glass');
    if (!shot) return g;
    // abierto: cada hoja muestra su mitad de la pantalla interior; cerrado: la exterior completa
    // la foto es de toda la pestaña: se desplaza para que la pantalla caiga justo en el cristal
    const at = (x, y) => `background:#000 url("${shot}") ${x}px ${y}px / ${innerWidth}px ${innerHeight}px no-repeat`;
    if (part === 'cover' && !closing) {
      // esta cara está escalada hasta el tamaño del dispositivo cerrado: la foto compensa esa escala
      const gw = (vertical ? r.width / 2 : r.width) - 2 * bz, gh = (vertical ? r.height : r.height / 2) - 2 * bz;
      const kx = gw / sr.width, ky = gh / sr.height;
      g.style.cssText = `background:#000 url("${shot}") ${-sr.left * kx}px ${-sr.top * ky}px / ${innerWidth * kx}px ${innerHeight * ky}px no-repeat`;
    }
    if (part !== 'cover' && closing) {
      const dx = part === 'stay' && vertical ? sr.width / 2 : 0;
      const dy = part === 'front' && !vertical ? sr.height / 2 : 0;
      g.style.cssText = at(-(sr.left + dx), -(sr.top + dy));
    }
    return g;
  };
  const stay = div('leaf stay');
  const flap = div('leaf flap');
  const front = div('face front');
  const back = div('face back');
  const shadeFront = div('shade');
  const shadeBack = div('shade');
  const shadeStay = div('shade');
  front.append(glass('front'), shadeFront);
  back.append(glass('cover'), ...(shot && !closing ? [] : [div('cam')]), shadeBack); // la foto ya trae la cámara
  stay.append(glass('stay'), shadeStay);
  flap.append(front, back);
  root.append(stay, flap);
  return { root, flap, shadeFront, shadeBack, shadeStay };
}

function removePane(p) {
  if (panes.length === 1) return;
  if (rec && rec.spec.pane === p) stopRecording();
  destroyOverlay(p);
  cleanupPushPane(p);
  if (p.dot?.raf) { cancelAnimationFrame(p.dot.raf); p.dot.raf = 0; }
  const wasActive = active === p;
  panes = panes.filter((x) => x !== p);
  if (S.zoom === 'fit') panes.forEach(applyScale);
  p.el.classList.add('leaving');
  p.el.addEventListener('animationend', () => p.el.remove(), { once: true });
  if (wasActive) setActive(panes[0]);
  updatePaneFlags();
  syncRules();
  save();
}

function updatePaneFlags() {
  for (const p of panes) p.el.classList.toggle('only', panes.length === 1);
}

function setActive(p) {
  if (active === p) return;
  active?.el.classList.remove('active');
  active = p;
  if (panes.length > 1) p.el.classList.add('active');
  if (p.url && document.activeElement !== urlInput) urlInput.value = p.url;
  onActivePaneChange();
  if (ready && panes.length > 1) syncRules(p.deviceId);
}

/* ---------- redimensionar arrastrando ---------- */

function initGrip(p, grip) {
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    if (p.deviceId !== 'custom') {
      p.cw = p.L.sw; p.ch = p.L.sh; p.land = false;
      p.deviceId = 'custom';
      p.select.value = 'custom';
      render(p);
    }
    p.frozenScale = p.scale;
    const x0 = e.clientX, y0 = e.clientY, w0 = p.cw, h0 = p.ch;
    let raf = 0;
    document.body.classList.add('resizing');
    const move = (ev) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        p.cw = Math.max(200, Math.round(w0 + (ev.clientX - x0) / p.scale));
        p.ch = Math.max(200, Math.round(h0 + (ev.clientY - y0) / p.scale));
        render(p);
      });
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      document.body.classList.remove('resizing');
      p.frozenScale = 0;
      render(p);
      if (p === panes[0]) syncRules();
      mountFrame(p);
      save();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', up, { once: true });
  });
}

/* ---------- teclado en pantalla ---------- */

const KB_LAYERS = {
  letters: ['qwertyuiop', 'asdfghjklñ', 'zxcvbnm'],
  nums: ['1234567890', '-/:;()$&@"', ".,?!'"],
  syms: ['[]{}#%^*+=', '_\\|~<>€£¥•', ".,?!'"],
};
const ENTER_LABEL = { go: 'ir', search: 'buscar', send: 'enviar', next: 'siguiente', done: 'OK', previous: 'anterior' };

function key(cls, attrs, content) {
  const b = el('button', { className: 'k ' + cls, tabIndex: -1 });
  for (const [k, v] of Object.entries(attrs)) b.dataset[k] = v;
  if (typeof content === 'string') b.textContent = content;
  else b.append(content);
  return b;
}
const icon = (id) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.innerHTML = `<use href="#${id}"/>`; return s; };

function buildKb(p, layer) {
  const ios = p.os !== 'android';
  const rows = KB_LAYERS[layer];
  const kb = p.kb;
  kb.replaceChildren();
  kb.classList.toggle('upper', p.kbShift && layer === 'letters');
  const row = (...keys) => { const r = el('div', { className: 'kr' }); r.append(...keys); kb.append(r); return r; };
  // barra de formularios de Safari en iOS: ‹ › para pasar de campo y ✓ para cerrar el teclado
  if (ios) {
    const b = (a, label, ico, on = true) => {
      const x = el('button', { className: 'acc-b', title: label, ariaLabel: label, disabled: !on });
      x.dataset.acc = a;
      x.append(icon(ico));
      return x;
    };
    const nav = el('div', { className: 'acc-nav' });
    nav.append(b('prev', 'Campo anterior', 'i-acc-up', !!p.kbPrev), b('next', 'Campo siguiente', 'i-acc-down', !!p.kbNext));
    const acc = el('div', { className: 'kb-acc' });
    acc.append(nav, b('done', 'OK', 'i-acc-done'));
    kb.append(acc);
  }
  row(...[...rows[0]].map((c) => key('ch', { k: c }, c)));
  row(...[...rows[1]].map((c) => key('ch', { k: c }, c)));
  const left = layer === 'letters'
    ? key('sp wide shift' + (p.kbShift ? ' on' : ''), { a: 'shift' }, icon('i-shift'))
    : key('sp wide', { a: 'mode', to: layer === 'nums' ? 'syms' : 'nums' }, layer === 'nums' ? '#+=' : '123');
  row(left, ...[...rows[2]].map((c) => key('ch', { k: c }, c)), key('sp wide', { a: 'bksp' }, icon('i-bksp')));
  const modeKey = key('sp mode', { a: 'mode', to: layer === 'letters' ? 'nums' : 'letters' }, layer === 'letters' ? (ios ? '123' : '?123') : 'ABC');
  const label = ENTER_LABEL[p.kbEnter] || (ios ? 'intro' : '↵');
  const enter = key('sp enter' + (ENTER_LABEL[p.kbEnter] && p.kbEnter !== 'next' ? ' go' : ''), { a: 'enter' }, label);
  if (ios) row(modeKey, key('space', { k: ' ' }, 'espacio'), enter);
  else row(modeKey, key('ch', { k: ',' }, ','), key('space', { k: ' ' }, 'Español'), key('ch', { k: '.' }, '.'), enter);
  // franja bajo las teclas: la del indicador de inicio; los iPhone con botón no la tienen
  const footH = ios ? (p.land ? 22 : deviceOf(p).frame === 'home' ? 4 : 48) : 6;
  kb.append(el('div', { className: 'foot', style: `height:${footH}px` }));
  p.kbLayer = layer;
}

function sendKey(p, k) {
  p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'key', k }, '*');
}

function initKeyboard(p) {
  const kb = p.kb;
  let repeat = 0;
  const stop = () => {
    clearTimeout(repeat); clearInterval(repeat); repeat = 0;
    for (const k of kb.querySelectorAll('.down')) k.classList.remove('down');
  };
  kb.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // mantiene el foco dentro de la página del teléfono
    const acc = e.target.closest('[data-acc]');
    if (acc) {
      if (acc.disabled) return;
      const a = acc.dataset.acc;
      p.iframe?.contentWindow?.postMessage(a === 'done' ? { __vm: 1, t: 'kbdone' } : { __vm: 1, t: 'kbnav', d: a === 'prev' ? -1 : 1 }, '*');
      return;
    }
    const k = e.target.closest('.k');
    if (!k) return;
    k.classList.add('down');
    const a = k.dataset.a;
    if (k.dataset.k != null) {
      let ch = k.dataset.k;
      if (p.kbShift && p.kbLayer === 'letters') ch = ch.toUpperCase();
      sendKey(p, ch);
      if (p.kbShift && p.kbLayer === 'letters') { p.kbShift = false; kb.classList.remove('upper'); kb.querySelector('.shift')?.classList.remove('on'); }
    } else if (a === 'bksp') {
      sendKey(p, '\b');
      repeat = setTimeout(() => { repeat = setInterval(() => sendKey(p, '\b'), 70); }, 420);
    } else if (a === 'enter') {
      sendKey(p, '\n');
    } else if (a === 'shift') {
      p.kbShift = !p.kbShift;
      kb.classList.toggle('upper', p.kbShift);
      k.classList.toggle('on', p.kbShift);
    } else if (a === 'mode') {
      buildKb(p, k.dataset.to);
    }
  });
  kb.addEventListener('pointerup', stop);
  kb.addEventListener('pointerleave', stop);
  kb.addEventListener('pointercancel', stop);
}

const ACC_H = 52;
function showKb(p, info) {
  if (!S.keyboard || p.os === 'desktop') return;
  p.kbEnter = info.enter || '';
  p.kbPrev = !!info.prev;
  p.kbNext = !!info.next;
  p.kbShift = false;
  buildKb(p, info.numeric ? 'nums' : 'letters');
  const L = p.L;
  const android = p.os === 'android';
  p.kb.style.bottom = android ? L.home + 'px' : '0px';
  p.kb.classList.add('open');
  p.screen.classList.add('kb-open');
  p.kbOpen = true;
  // en iOS la barra de formularios flota sobre el teclado y también tapa la página
  const h = p.kb.offsetHeight + (android ? 0 : ACC_H);
  const kbTop = L.sh - (android ? L.home : 0) - h;
  const overlap = Math.max(0, viewTop(p) + viewH(p) - kbTop);
  if (android && info.resizes) {
    // la página pidió interactive-widget=resizes-content: Chrome achica el viewport
    p.iframe.style.height = Math.max(120, viewH(p) - overlap) + 'px';
    requestAnimationFrame(() => p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'kbh', h: 1 }, '*'));
  } else {
    // iOS y Chrome por defecto (desde la versión 108): el teclado tapa la página sin cambiar
    // innerHeight; se desplaza el documento y, si no alcanza, toda la vista
    p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'kbh', h: overlap }, '*');
  }
}

// Viewport real según la barra del navegador: Safari en iPhone minimiza su cápsula inferior y
// Chrome en Android esconde la barra superior; en ambos la web gana ese alto (cambia innerHeight)
const barGain = (p) => (!p.barMin ? 0 : p.L.floatBar ? p.L.bottomBar - p.L.floatMin : p.L.hideTop ? p.L.topBar : 0);
const viewH = (p) => p.L.vh + barGain(p);
const viewTop = (p) => p.L.top - (p.barMin && !p.L.floatBar && p.L.hideTop ? p.L.topBar : 0);

function setBarMin(p, min) {
  // con teclado la barra está oculta, pero el estado sigue a la página
  if (!(p.L.floatBar || p.L.hideTop) || p.barMin === min || captureBusy) return;
  p.barMin = min;
  p.screen.classList.toggle(p.L.floatBar ? 'fb-min' : 'tb-min', min);
  if (p.iframe) { p.iframe.style.height = viewH(p) + 'px'; p.iframe.style.top = viewTop(p) + 'px'; }
  p.parts.progress.style.top = viewTop(p) + 'px';
}

function hideKb(p, instant = false) {
  if (!p.kbOpen) return;
  p.kbOpen = false;
  if (instant) {
    p.kb.style.transition = 'none';
    p.kb.classList.remove('open');
    p.kb.offsetHeight;
    p.kb.style.transition = '';
  } else p.kb.classList.remove('open');
  p.screen.classList.remove('kb-open');
  p.panY = 0;
  if (p.iframe) { p.iframe.style.height = viewH(p) + 'px'; p.iframe.style.transform = ''; }
}

/* ---------- navegación ---------- */

function navigate(raw) {
  const url = normalizeUrl(raw);
  if (!url) return;
  S.url = url;
  urlInput.value = url;
  S.recent = [url, ...S.recent.filter((u) => u !== url)].slice(0, 20);
  renderRecent();
  for (const p of panes) go(p, url);
  save();
}

function renderRecent() {
  $('#recent').replaceChildren(...S.recent.map((u) => el('option', { value: u })));
}

function reloadAll() {
  for (const p of panes) {
    const url = p.url || S.url;
    if (!url) continue;
    startProgress(p);
    try { p.iframe.contentWindow.location.replace(url); } catch { p.iframe.src = url; }
  }
}

function sameOrigin(a, b) {
  try { return !!a && !!b && new URL(a).origin === new URL(b).origin; } catch { return false; }
}

addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.__vm !== 1) return;
  const p = panes.find((x) => x.iframe && x.iframe.contentWindow === e.source);
  if (!p) return;
  switch (m.t) {
    case 'nav': onNav(p, m); overlayFrameReady(p); takeFrameReady(p, m.url, m.ready); if (m.ready) qaFrameReady(p); break;
    case 'focus': setActive(p); break;
    case 'theme': applyTheme(p, m.color, m.meta, m.bottom); break;
    case 'bar': setBarMin(p, !!m.min); break;
    case 'pan':
      if (!p.kbOpen || !p.iframe) break;
      p.panY = Math.max(0, m.y);
      p.iframe.style.transform = p.panY ? `translateY(${-p.panY}px)` : '';
      break;
    case 'ptr':
      if (!touchesVisible()) break;
      if (m.out) hideDot(p);
      else moveDot(p, p.L.left + m.x, p.L.top + m.y - (p.panY || 0), m.d);
      break;
    case 'kb': if (m.show) showKb(p, m); else hideKb(p); break;
    case 'log': addLog(p, m); break;
    case 'act': logAct(); break;
    case 'mark': addRecMark(); break;
    case 'take-ev': onTakeEvent(p, m.ev); break;
    case 'sync-ev':
      if (S.syncInput && !m.ev?.sec) {
        for (const q of panes) if (q !== p && sameOrigin(p.url, q.url)) q.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'sync-run', step: m.ev }, '*');
      }
      break;
    case 'priv-n': onPrivCount(p, m.n, m.sels); break;
    case 'xray-stats': onXrayStats(p, m.stats); break;
    case 'insp-css':
      if (isInspecting() && p === (active || panes[0]) && typeof m.css === 'string' && m.css.length > 0 && m.css.length <= 2500) {
        navigator.clipboard?.writeText(m.css).then(() => toast('CSS copiado al portapapeles')).catch(() => toast('No se pudo copiar el CSS'));
      }
      break;
    case 'insp-off': setInspectMode(false); break;
    case 'fullshot-info':
    case 'fullshot-ready':
      if (fsWaiter && fsWaiter.pane === p && fsWaiter.type === m.t) { const fn = fsWaiter.resolve; fsWaiter = null; fn(m); }
      break;
    case 'kd': logAct(); if (rec?.worker && rec.opts.keys && (rec.spec.kind === 'all' || p === rec.spec.pane)) keyHud.push(m.kind, m.k); break;
    case 'sy': overlayScroll(p, m); break;
    case 'scroll':
      if (S.syncScroll) for (const q of panes) if (q !== p) q.iframe.contentWindow?.postMessage({ __vm: 1, t: 'scroll', x: m.x, y: m.y }, '*');
      break;
  }
});

function onNav(p, m) {
  const changed = !sameUrl(p.url, m.url);
  p.url = m.url;
  setHost(p, m.url);
  if (p === active || panes.length === 1) {
    if (document.activeElement !== urlInput) urlInput.value = m.url;
    if (m.title) document.title = `${m.title} · Vista Móvil`;
  }
  if (!changed) return;
  setBarMin(p, false); // una página nueva abre con la barra completa
  logNav(p, m.url);
  if (p.kbOpen) hideKb(p);
  if (S.syncNav && panes.length > 1 && Date.now() > p.expectUntil && !sameUrl(m.url, S.url)) {
    S.url = m.url;
    for (const q of panes) if (q !== p && !sameUrl(q.url, m.url)) go(q, m.url);
  }
  if (p === active || panes.length === 1) { S.url = m.url; save(); }
}

async function syncRules(deviceId = (active || panes[0])?.deviceId) {
  if (!ext || !deviceId) return;
  const id = identity(deviceOf({ deviceId }), MAJOR);
  await send({ type: 'rules', ua: id.ua || null, os: id.os, lang: S.lang || null });
}

/* ---------- capturas ---------- */

let captureBusy = false;

async function ensureSimTabVisible() {
  if (document.hidden) throw new Error('Mantén esta pestaña activa durante la captura');
  if (!ext || !chrome.tabs?.getCurrent) return chrome.windows.WINDOW_ID_CURRENT;
  const self = await chrome.tabs.getCurrent().catch(() => null);
  if (!self) return chrome.windows.WINDOW_ID_CURRENT;
  const [cur] = await chrome.tabs.query({ active: true, windowId: self.windowId }).catch(() => []);
  if (cur && cur.id !== self.id) throw new Error('Mantén esta pestaña activa durante la captura');
  return self.windowId;
}

// Captura nativa: con el depurador, Chromium vuelve a rasterizar la pestaña a la densidad pedida solo para
// la foto. La ventana no cambia de tamaño ni de aspecto y los iframes salen a la resolución del dispositivo
// real (un iPhone 18 Pro a 1206 × 2622). Si no se puede adjuntar (DevTools abierto en la pestaña), null.
const MAX_SIDE = 8192;
async function nativeShooter() {
  if (!ext || !chrome.debugger || !chrome.tabs?.getCurrent) return null;
  const self = await chrome.tabs.getCurrent().catch(() => null);
  if (!self) return null;
  const T = { tabId: self.id };
  try { await chrome.debugger.attach(T, '1.3'); } catch { return null; }
  const send = (m, prm) => chrome.debugger.sendCommand(T, m, prm);
  let dsf = 0;
  return {
    // r: rectángulo en px CSS del simulador; k: píxeles de salida por px CSS del simulador
    async shot(r, k) {
      k = Math.min(k, MAX_SIDE / Math.max(1, r.width), MAX_SIDE / Math.max(1, r.height));
      if (Math.abs(k - dsf) > 1e-4) {
        await send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: k, mobile: false });
        dsf = k;
        // el raster nuevo (también el de los iframes) tarda un par de cuadros en completarse
        await nextFrame(); await nextFrame(); await wait(180);
      }
      const { data } = await send('Page.captureScreenshot', {
        format: 'png', fromSurface: true,
        clip: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 1 },
      });
      return createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    },
    async close() {
      if (dsf) await send('Emulation.clearDeviceMetricsOverride').catch(() => {});
      await chrome.debugger.detach(T).catch(() => {});
    },
  };
}

// Píxeles de salida por px CSS del simulador para que la web salga a `density` px por px CSS del dispositivo
const nativeK = (p, density = deviceOf(p).dpr) => density * p.L.vw / Math.max(1, p.iframe.getBoundingClientRect().width);

// Recorte visible (dentro del escenario) del elemento
function visibleRect(el) {
  const r = el.getBoundingClientRect();
  const sr = stage.getBoundingClientRect();
  const x = Math.max(r.left, sr.left), y = Math.max(r.top, sr.top);
  const w = Math.min(r.right, sr.right) - x, h = Math.min(r.bottom, sr.bottom) - y;
  return { r, v: { left: x, top: y, width: w, height: h } };
}

async function capturePane(p, withFrame, { shooter = null, density } = {}) {
  if (!ext) { toast('Las capturas funcionan dentro de la extensión'); return null; }
  if (captureBusy) return null;
  captureBusy = true;
  closePopovers();
  const own = !shooter;
  if (own) shooter = await nativeShooter();
  const target = withFrame && S.frame ? p.device : p.screen;
  // Sin captura nativa, la resolución depende de la escala en pantalla: se sube a la mayor que quepa.
  // Con captura nativa solo se reduce si el dispositivo no cabe entero.
  const maxS = Math.min(1, (stage.clientHeight - 24) / p.H, (stage.clientWidth - 24) / p.W);
  const boosted = shooter ? maxS < p.scale - 0.01 : maxS > p.scale + 0.01;
  if (boosted) { p.frozenScale = maxS; applyScale(p); }
  document.body.classList.add('capturing'); // la capa de diseño es una referencia, no sale en la foto
  target.scrollIntoView({ block: 'center', inline: 'center' });
  await nextFrame();
  if (boosted) await wait(120);
  let blob = null;
  try {
    let img, r, v;
    if (shooter) {
      ({ r, v } = visibleRect(target));
      img = await shooter.shot(v, nativeK(p, density));
    } else {
      const winId = await ensureSimTabVisible();
      const dataUrl = await chrome.tabs.captureVisibleTab(winId, { format: 'png' });
      if (document.hidden) throw new Error('Mantén esta pestaña activa durante la captura');
      const full = await createImageBitmap(await (await fetch(dataUrl)).blob());
      const kk = full.width / innerWidth;
      ({ r, v } = visibleRect(target));
      img = await createImageBitmap(full, Math.round(v.left * kk), Math.round(v.top * kk), Math.round(v.width * kk), Math.round(v.height * kk));
      full.close();
    }
    try {
      const k = img.width / v.width;
      const cv = new OffscreenCanvas(img.width, img.height);
      const ctx = cv.getContext('2d');
      if (target === p.device && p.radius) {
        const rad = cornersOf(p.device).map((x) => x * p.scale * k);
        ctx.beginPath(); ctx.roundRect(0, 0, cv.width, cv.height, rad); ctx.clip();
      }
      ctx.drawImage(img, 0, 0);
      blob = await cv.convertToBlob({ type: 'image/png' });
      if (v.width < r.width - 1 || v.height < r.height - 1) toast('El dispositivo no cabe completo: baja el zoom para capturarlo entero');
    } finally { img.close(); }
  } catch (err) {
    toast('No se pudo capturar: ' + (err?.message || err));
  } finally {
    if (own) await shooter?.close();
    document.body.classList.remove('capturing');
    if (boosted) { p.frozenScale = 0; applyScale(p); }
    captureBusy = false;
  }
  return blob;
}

function fileName(suffix, ext = 'png') {
  const host = hostOf(S.url).replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '') || 'vista-movil';
  const d = new Date();
  const ts = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return `${host}-${suffix}-${ts}.${ext}`;
}

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function shoot(p, withFrame, copy) {
  const blob = await capturePane(p, withFrame);
  if (!blob) return;
  if (copy) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('Captura copiada');
    } catch { download(blob, fileName(p.deviceId)); toast('No se pudo copiar, se descargó'); }
  } else {
    download(blob, fileName(p.deviceId));
  }
}

// En escritorio el bisel del simulador no aporta: se captura solo la pantalla y el estudio dibuja
// una ventana de macOS o una MacBook a la densidad real de la captura
const deskOf = (p, bmp) => p.os === 'desktop'
  ? { host: hostOf(p.url || S.url).replace(/^www\./, ''), mac: /macbook/.test(p.deviceId), k: bmp.width / Math.max(1, p.L.vw) }
  : null;

async function openCaptureStudio(p, withFrame = true) {
  const desk = p.os === 'desktop';
  const blob = await capturePane(p, withFrame && !desk);
  if (!blob) return;
  const bmp = await createImageBitmap(blob);
  openShotStudio({ bmp, name: fileName(p.deviceId + '-estudio'), hasFrame: withFrame && S.frame && !desk, isFullPage: false, desk: deskOf(p, bmp) });
}

let fsWaiter = null;
function waitFsMsg(pane, type, ms = 3500) {
  return new Promise((resolve, reject) => {
    const tid = setTimeout(() => { if (fsWaiter?.pane === pane) fsWaiter = null; reject(new Error('Tiempo agotado')); }, ms);
    fsWaiter = { pane, type, resolve: (m) => { clearTimeout(tid); resolve(m); } };
  });
}

async function captureFullPage(p) {
  if (!ext) { toast('Las capturas funcionan dentro de la extensión'); return; }
  if (!p?.url || captureBusy) return;
  captureBusy = true;
  closePopovers();
  const shooter = await nativeShooter();
  const maxS = Math.min(1, (stage.clientHeight - 24) / p.H, (stage.clientWidth - 24) / p.W);
  // con captura nativa la escala en pantalla no cambia la resolución: solo se reduce si no cabe
  const adjusted = shooter ? maxS < p.scale - 0.01 : Math.abs(maxS - p.scale) > 0.01;
  if (adjusted) { p.frozenScale = maxS; applyScale(p); }
  document.body.classList.add('capturing', 'fullshot');
  p.screen.scrollIntoView({ block: 'center', inline: 'center' });
  await nextFrame();
  if (adjusted) await wait(120);

  const captureSlice = async () => {
    const { v } = visibleRect(p.iframe);
    const r = p.iframe.getBoundingClientRect();
    let img;
    if (shooter) img = await shooter.shot(v, nativeK(p));
    else {
      const winId = await ensureSimTabVisible();
      const dataUrl = await chrome.tabs.captureVisibleTab(winId, { format: 'png' });
      if (document.hidden) throw new Error('Mantén esta pestaña activa durante la captura');
      const full = await createImageBitmap(await (await fetch(dataUrl)).blob());
      const kk = full.width / innerWidth;
      img = await createImageBitmap(full, Math.round(v.left * kk), Math.round(v.top * kk), Math.max(2, Math.round(v.width * kk)), Math.max(2, Math.round(v.height * kk)));
      full.close();
    }
    const k = img.width / v.width;
    const h = v.height;
    const cv = new OffscreenCanvas(img.width, img.height);
    cv.getContext('2d').drawImage(img, 0, 0);
    img.close();
    const pxPerCss = (r.width * k) / Math.max(1, p.L.vw);
    const visCssH = Math.max(80, Math.floor((h * k) / pxPerCss));
    return { cv, pxPerCss, visCssH };
  };

  let prepped = false;
  try {
    const infoP = waitFsMsg(p, 'fullshot-info');
    p.iframe.contentWindow.postMessage({ __vm: 1, t: 'fullshot-prep' }, '*');
    const info = await infoP;
    prepped = true;
    const ih = Math.max(1, info.ih);
    const totalH = Math.min(info.sh, ih * 10, 9000);

    const ready0 = waitFsMsg(p, 'fullshot-ready');
    p.iframe.contentWindow.postMessage({ __vm: 1, t: 'fullshot-step', y: 0, hideFixed: false }, '*');
    await ready0;
    const first = await captureSlice();
    const pxPerCss = first.pxPerCss;
    const stepCss = Math.min(ih, first.visCssH);
    const steps = Math.max(1, Math.ceil(totalH / stepCss));
    const outW = first.cv.width;
    const outH = Math.max(first.cv.height, Math.round(totalH * pxPerCss));
    const stitched = new OffscreenCanvas(outW, outH);
    const g = stitched.getContext('2d');
    g.drawImage(first.cv, 0, 0);
    let covered = stepCss;

    for (let i = 1; i < steps && covered < totalH; i++) {
      toast(`Capturando página ${i + 1}/${steps}…`, 1500);
      if (!shooter) await wait(560); // respeta el límite de captureVisibleTab (2/s)
      const readyN = waitFsMsg(p, 'fullshot-ready');
      p.iframe.contentWindow.postMessage({ __vm: 1, t: 'fullshot-step', y: covered, hideFixed: true }, '*');
      const { sy } = await readyN;
      const sl = await captureSlice();
      const overlapCss = Math.max(0, covered - sy);
      const srcY = Math.round(overlapCss * pxPerCss);
      const srcH = Math.min(sl.cv.height - srcY, outH - Math.round(covered * pxPerCss));
      if (srcH > 0) g.drawImage(sl.cv, 0, srcY, sl.cv.width, srcH, 0, Math.round(covered * pxPerCss), outW, srcH);
      covered = sy + stepCss;
      if (sy + ih >= info.sh - 1) break;
    }

    const bmp = stitched.transferToImageBitmap();
    openShotStudio({ bmp, name: fileName(p.deviceId + '-completa'), hasFrame: false, isFullPage: true, desk: deskOf(p, bmp) });
  } catch (err) {
    toast('No se pudo capturar la página completa: ' + (err?.message || err));
  } finally {
    await shooter?.close();
    if (prepped) p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'fullshot-end' }, '*');
    document.body.classList.remove('capturing', 'fullshot');
    if (adjusted) { p.frozenScale = 0; applyScale(p); }
    captureBusy = false;
  }
}

// Primer fondo opaco subiendo por el DOM (el escenario suele ser transparente)
function opaqueBg(node) {
  for (let n = node; n; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    const m = c.match(/rgba?\(([^)]+)\)/);
    const a = m ? Number(m[1].split(/[ ,/]+/)[3] ?? 1) : 1;
    if (a > 0.98) return c;
  }
  const dt = document.documentElement.dataset.theme;
  const dark = dt === 'dark' || (!dt && matchMedia('(prefers-color-scheme: dark)').matches);
  return dark ? '#1c1c1e' : '#f2f2f7';
}

// Lámina con todos los dispositivos: fondo, aire alrededor y el nombre de cada uno
async function shootAll(copy = false) {
  if (panes.length === 1) return shoot(panes[0], true, copy);
  const shots = [];
  const shooter = await nativeShooter();
  // misma densidad para todos: la lámina conserva las proporciones reales entre dispositivos
  const density = Math.max(...panes.map((p) => deviceOf(p).dpr));
  try {
    for (const [i, p] of panes.entries()) {
      if (i && !shooter) await wait(550); // Chromium permite 2 capturas por segundo
      const b = await capturePane(p, true, { shooter, density });
      if (b) shots.push({ bmp: await createImageBitmap(b), p });
    }
  } finally { await shooter?.close(); }
  if (!shots.length) return;
  const H0 = Math.max(...shots.map((s) => s.bmp.height));
  const gap = Math.round(H0 * 0.07);
  const pad = Math.round(H0 * 0.09);
  const fs = Math.max(14, Math.round(H0 * 0.022));
  const label = Math.round(fs * 3.2);
  const W = shots.reduce((s, x) => s + x.bmp.width, 0) + gap * (shots.length - 1) + pad * 2;
  const H = H0 + pad * 2 + label;
  const cv = new OffscreenCanvas(W, H);
  const ctx = cv.getContext('2d');
  const bg = S.bg || opaqueBg(stage);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const dark = isDark(rgbOf(bg));
  const font = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let x = pad;
  for (const { bmp, p } of shots) {
    const y = pad + H0 - bmp.height; // alineados por la base, como sobre una mesa
    ctx.drawImage(bmp, x, y);
    const cx = x + bmp.width / 2;
    ctx.font = `600 ${fs}px ${font}`;
    ctx.fillStyle = dark ? 'rgba(255,255,255,.92)' : 'rgba(0,0,0,.85)';
    ctx.fillText(deviceOf(p).name, cx, pad + H0 + fs * 1.9);
    ctx.font = `400 ${Math.round(fs * 0.82)}px ${font}`;
    ctx.fillStyle = dark ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.45)';
    ctx.fillText(`${p.L.vw} × ${p.L.vh}`, cx, pad + H0 + fs * 3.05);
    x += bmp.width + gap;
    bmp.close();
  }
  const blob = await cv.convertToBlob({ type: 'image/png' });
  if (copy) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Lámina copiada'); }
    catch { download(blob, fileName('todos')); toast('No se pudo copiar: se descargó'); }
  } else download(blob, fileName('todos'));
}

/* ---------- grabación de video ---------- */

let rec = null;
const touchesVisible = () => !!rec || document.body.classList.contains('present') || isTakePlaying();

function setPointerTracking() {
  const on = touchesVisible();
  for (const p of panes) {
    p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'ptr', on }, '*');
    if (!on) hideDot(p);
  }
}

function hideDot(p) {
  if (p.dot) { cancelAnimationFrame(p.dot.raf); p.dot.raf = 0; p.dot.on = false; p.dot.down = false; }
  p.tdot.classList.remove('show', 'down');
  if (rec?.cursorFx) rec.worker.postMessage({ type: 'focus', phase: 'out', src: p.uid });
}

// El compositor dibuja el dedo suavizado: el indicador de la interfaz no debe salir en el video
function setCursorFx(on) {
  rec.cursorFx = on;
  document.body.classList.toggle('rec-cursor', on);
}

function spawnRipple(p, x, y) {
  const r = document.createElement('i');
  r.className = 'tripple';
  r.style.setProperty('--rx', `${x.toFixed(1)}px`);
  r.style.setProperty('--ry', `${y.toFixed(1)}px`);
  p.screen.appendChild(r);
  const done = () => r.remove();
  r.addEventListener('animationend', done, { once: true });
  setTimeout(done, 520);
}

// Punto táctil suavizado con resorte críticamente amortiguado + onda expansiva al tocar
function moveDot(p, x, y, down) {
  if (rec) { feedFocus(p, x, y, down); logAct(); }
  const d = (p.dot ||= { x, y, vx: 0, vy: 0, tx: x, ty: y, on: false, down: false, raf: 0, t: 0 });
  if (!d.on || reduceMotion.matches) {
    if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
    d.x = d.tx = x; d.y = d.ty = y; d.vx = d.vy = 0; d.on = true;
    p.tdot.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
  } else {
    d.tx = x; d.ty = y;
    if (!d.raf) {
      d.t = performance.now();
      const tick = (now) => {
        if (!d.on) { d.raf = 0; return; }
        const dt = Math.min(1 / 30, Math.max(0.001, (now - d.t) / 1000));
        d.t = now;
        const w = 32; // resorte ágil: elimina temblor del mouse sin lag perceptible
        const ax = w * w * (d.tx - d.x) - 2 * w * d.vx;
        const ay = w * w * (d.ty - d.y) - 2 * w * d.vy;
        d.vx += ax * dt; d.vy += ay * dt;
        d.x += d.vx * dt; d.y += d.vy * dt;
        const settled = Math.hypot(d.tx - d.x, d.ty - d.y) < 0.25 && Math.hypot(d.vx, d.vy) < 2;
        if (settled) { d.x = d.tx; d.y = d.ty; d.vx = d.vy = 0; d.raf = 0; }
        else d.raf = requestAnimationFrame(tick);
        p.tdot.style.transform = `translate3d(${d.x.toFixed(1)}px,${d.y.toFixed(1)}px,0)`;
      };
      d.raf = requestAnimationFrame(tick);
    }
  }
  if (down && !d.down) spawnRipple(p, x, y);
  d.down = !!down;
  p.tdot.classList.add('show');
  p.tdot.classList.toggle('down', !!down);
}

// Toques sobre el teclado en pantalla (fuera del iframe)
function screenPointer(p, e) {
  if (!touchesVisible() || e.target === p.iframe) return;
  if (e.type === 'pointerleave') { hideDot(p); return; }
  const r = p.screen.getBoundingClientRect();
  moveDot(p, (e.clientX - r.left) / p.scale, (e.clientY - r.top) / p.scale, (e.buttons & 1) === 1);
}

/* Opciones de grabación: qué se graba, formato del lienzo, zoom automático, micrófono y cámara */
const FORMATS = { original: null, '9:16': [1080, 1920], '1:1': [1440, 1440], '16:9': [1920, 1080] };
const REC_DEFAULTS = { kind: 'device', format: 'original', zoom: '1.5', tilt: '0', mic: false, cam: false, keys: false, cursor: true, mblur: true, bg: 'auto' };
let bgThumb = null; // URL de la imagen de fondo guardada (o null)

// Fondo que de verdad se usa: sin formato fijo no hay margen; el desenfoque necesita «Solo pantalla»
function effectiveBg(o, kind) {
  if (!FORMATS[o.format]) return 'auto';
  if (o.bg === 'blur') return kind === 'screen' ? 'blur' : 'auto';
  if (o.bg === 'image') return bgThumb ? 'image' : 'auto';
  return BG_PRESETS[o.bg] ? o.bg : 'auto';
}
const recOpts = () => ({ ...REC_DEFAULTS, ...(S.rec || {}) });
const canCompose = 'MediaStreamTrackProcessor' in window && 'MediaStreamTrackGenerator' in window;

function recMenu(anchor) {
  if (rec) return stopRecording();
  if (ed.open && !ed.saved) { toast('Guarda o descarta el video anterior'); return; }
  reflectRecSetup();
  openPopover($('#recsetup'), anchor);
}

function reflectRecSetup() {
  const o = recOpts();
  if (o.kind === 'all' && panes.length < 2) o.kind = 'device';
  for (const seg of $$('#recsetup .seg')) {
    for (const b of seg.children) b.classList.toggle('on', b.dataset.v === String(o[seg.dataset.rk]));
  }
  $('#recsetup [data-v="all"]').disabled = panes.length < 2;
  $('#recsetup [data-rk="mic"]').checked = o.mic;
  $('#recsetup [data-rk="cam"]').checked = o.cam;
  $('#recsetup [data-rk="keys"]').checked = o.keys;
  $('#recsetup [data-rk="cursor"]').checked = o.cursor;
  $('#recsetup [data-rk="mblur"]').checked = o.mblur;
  // sin compositor (navegador sin Insertable Streams) el video lleva el indicador de la interfaz tal cual
  for (const r of $$('#recsetup .recfx')) r.classList.toggle('off', !canCompose);
  const kind = o.kind === 'all' && panes.length < 2 ? 'device' : o.kind;
  const eff = effectiveBg(o, kind);
  $('#recsetup .recbg').classList.toggle('off', !FORMATS[o.format]);
  $('#recsetup .rectilt').classList.toggle('off', !FORMATS[o.format]);
  for (const b of $$('#recsetup .bgsw button')) {
    const v = b.dataset.v;
    if (BG_PRESETS[v]) b.style.setProperty('--sw', presetCss(v));
    else if (v === 'auto') b.style.setProperty('--sw', S.bg || opaqueBg(stage));
    else if (v === 'image') { b.classList.toggle('has', !!bgThumb); b.style.setProperty('--sw', bgThumb ? `url("${bgThumb}")` : ''); }
    b.disabled = v === 'blur' && kind !== 'screen';
    b.classList.toggle('on', v === eff);
  }
  const f = FORMATS[o.format];
  $('#recres').textContent = f ? `${f[0]} × ${f[1]} · 60 fps · centrado sobre tu fondo` : 'Tamaño real de la captura · 60 fps';
}

// Muestras de fondo generadas desde BG_PRESETS (grabación, editor y estudio de fotos): un solo catálogo
function fillBgSwatches() {
  for (const box of $$('.bgsw')) {
    const attr = box.classList.contains('ss-bg') ? 'sbg' : 'v';
    const before = box.querySelector('[data-v="blur"], [data-v="image"], [data-sbg="image"]');
    for (const [id, p] of Object.entries(BG_PRESETS)) {
      const b = document.createElement('button');
      b.dataset[attr] = id;
      b.title = p.name;
      b.setAttribute('aria-label', `Fondo ${p.name}`);
      b.style.setProperty('--sw', presetCss(id));
      box.insertBefore(b, before);
    }
  }
  // muestras exactas (pintadas con el mismo generador) en cuanto están listas
  warmThumbs().then(() => {
    for (const b of $$('.bgsw button')) {
      const id = b.dataset.v || b.dataset.sbg;
      if (BG_PRESETS[id]) b.style.setProperty('--sw', presetCss(id));
    }
  });
}

function initRecSetup() {
  const pop = $('#recsetup');
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('.seg button');
    if (!b || b.disabled) return;
    S.rec = { ...recOpts(), [b.parentElement.dataset.rk]: b.dataset.v };
    save();
    reflectRecSetup();
  });
  for (const k of ['mic', 'cam', 'keys', 'cursor', 'mblur']) {
    $(`[data-rk="${k}"]`, pop).addEventListener('change', (e) => { S.rec = { ...recOpts(), [k]: e.target.checked }; save(); });
  }
  const file = $('#recbgfile');
  $('.bgsw', pop).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    // la imagen: elegir archivo si no hay ninguna o si ya estaba elegida (para cambiarla)
    if (b.dataset.v === 'image' && (!bgThumb || recOpts().bg === 'image')) { file.click(); return; }
    S.rec = { ...recOpts(), bg: b.dataset.v };
    save();
    reflectRecSetup();
  });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try { const bmp = await createImageBitmap(f); bmp.close(); } catch { toast('Esa imagen no se puede abrir'); return; }
    await setBgImage(f).catch(() => {});
    refreshShotBg();
    if (bgThumb) URL.revokeObjectURL(bgThumb);
    bgThumb = URL.createObjectURL(f);
    S.rec = { ...recOpts(), bg: 'image' };
    save();
    reflectRecSetup();
  });
  getBgImage().then((b) => { if (b) { bgThumb = URL.createObjectURL(b); reflectRecSetup(); } });
  $('#recgo').addEventListener('click', () => {
    const o = recOpts();
    startRecording({ kind: o.kind === 'all' && panes.length < 2 ? 'device' : o.kind, pane: active || panes[0], opts: o });
  });
  initBubble();
}

// Techo de bitrate generoso para texto fino y scroll rápido; el modo variable gasta poco en escenas quietas
const recBitrate = (px) => Math.round(Math.min(40e6, Math.max(10e6, px * 60 * 0.16)));

function recTarget(spec) {
  return spec.kind === 'all' ? panesEl : spec.pane.sizer;
}

// Restricciones de video para pedir la captura al tamaño exacto del recorte, en píxeles físicos.
// Si Chromium tuviera que ampliar el recorte para llenar un cuadro más grande, renderizaría la pestaña
// a más densidad y los iframes de otro origen se maquetarían más anchos (402 → 618 px con dos paneles).
// A tamaño exacto no hay reescalado: el video es píxel a píxel y la web se ve como en el dispositivo.
function captureSize(target, { tight = false, all = false } = {}) {
  const cls = tight ? ['rec-target', 'rec-tight'] : ['rec-target'];
  const had = cls.filter((c) => target.classList.contains(c));
  const hadAll = document.body.classList.contains('rec-all');
  target.classList.add(...cls);
  if (all) document.body.classList.add('rec-all');
  // tamaño de maquetación: ignora la animación FLIP que pueda estar en curso
  const br = target.getBoundingClientRect();
  const r = target.getAnimations().length ? { width: target.offsetWidth, height: target.offsetHeight } : br;
  target.classList.remove(...cls.filter((c) => !had.includes(c)));
  if (all && !hadAll) document.body.classList.remove('rec-all');
  // hacia abajo: un píxel de más bastaría para que Chromium reescale toda la pestaña
  const w = Math.max(2, Math.floor(r.width * devicePixelRatio));
  const h = Math.max(2, Math.floor(r.height * devicePixelRatio));
  return { width: { ideal: w }, height: { ideal: h } };
}

// Un solo inicio a la vez: mientras el selector de captura está abierto, otro clic o la V no abren otro
let recStarting = false;
async function startRecording(spec) {
  if (rec || recStarting || isBatchRunning()) { spec.onCancelled?.(); return; }
  recStarting = true;
  try { await beginRecording(spec); }
  catch (err) {
    cleanupRecording();
    setSolo(null);
    spec.onCancelled?.();
    toast('No se pudo grabar: ' + (err?.message || err));
  } finally { recStarting = false; }
}

async function beginRecording(spec) {
  const o = spec.opts || recOpts();
  closePopovers();
  if (spec.kind !== 'all' && panes.length > 1 && spec.pane) setSolo(spec.pane);
  // Solo pantalla: con compositor recortamos directamente a .screen sin tocar dimensiones ni el marco
  // (evita que Chromium desescale los iframes de otro origen). Sin compositor, ocultamos el marco antes.
  const cropScreen = spec.kind === 'screen' && canCompose;
  const bare = spec.kind === 'screen' && !cropScreen ? spec.pane : null;
  const prevFrozen = bare?.frozenScale || 0;
  if (cropScreen) spec.pane.device.classList.add('rec-screen-only');
  if (bare) { bare.frozenScale = bare.scale; bare.bare = true; render(bare); }
  const unbare = () => {
    setSolo(null);
    if (cropScreen) spec.pane.device.classList.remove('rec-screen-only');
    if (bare) { bare.bare = false; bare.frozenScale = prevFrozen; render(bare); }
  };
  const size = captureSize(recTarget(spec), { tight: !!bare, all: spec.kind === 'all' });
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 60, max: 60 }, displaySurface: 'browser', ...size },
      audio: { suppressLocalAudioPlayback: false },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude',
      monitorTypeSurfaces: 'exclude',
    });
  } catch (err) {
    unbare();
    spec.onCancelled?.();
    toast(err?.name === 'NotAllowedError' ? 'Grabación cancelada' : 'No se pudo grabar: ' + (err?.message || err));
    return;
  }
  // micrófono y cámara después de la captura: getDisplayMedia necesita el gesto del clic intacto
  let media = null;
  if (o.mic || (o.cam && canCompose)) {
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: o.mic ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
        video: o.cam && canCompose ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' } : false,
      });
    } catch {
      toast(o.mic && o.cam ? 'Sin acceso al micrófono o la cámara: se graba sin ellos' : o.cam ? 'Sin acceso a la cámara: se graba sin ella' : 'Sin acceso al micrófono: se graba sin narración');
    }
  }
  const target = recTarget(spec);
  const [track] = stream.getVideoTracks();
  // si el usuario dejó de compartir mientras se pedía micrófono o cámara, no se sigue
  if (track.readyState === 'ended') {
    unbare();
    stream.getTracks().forEach((t) => t.stop());
    media?.getTracks().forEach((t) => t.stop());
    spec.onCancelled?.();
    toast('Grabación cancelada');
    return;
  }
  track.contentHint = 'motion';
  const fmt = canCompose ? FORMATS[o.format] : null;
  const tilt = fmt ? (+o.tilt || 0) : 0;
  rec = {
    spec, opts: o, target, stream, track, media, prevFrozen, fmt, size: null, box: null,
    margin: fmt ? (tilt ? 0.84 : spec.kind === 'all' ? 0.94 : 0.9) : 1,
    worker: null, gen: null, audioCtx: null,
    bubble: { ...(S.recBubble || { x: 0, y: 0, d: 0.24 }), on: !!media?.getVideoTracks().length },
    mr: null, elapsed: 0, t0: 0, paused: false, timer: 0, cancelCountdown: null,
    marks: [], acts: [],
  };
  const recBg = S.bg || getComputedStyle(document.body).backgroundColor;
  rec.bgColor = recBg;
  target.style.setProperty('--rec-bg', recBg);
  target.classList.add('rec-target');
  rehost(); // el dibujo en vivo pasa al elemento grabado
  // Solo pantalla con compositor: se captura con margen (como el dispositivo) y el worker recorta
  // la pantalla sin cambiar dimensiones del DOM (evita que Chromium maquete iframes más anchos: 402 → 503 px).
  const cropDevice = tilt > 0 && spec.kind === 'device' && canCompose;
  if (bare) target.classList.add('rec-tight');
  rec.view = cropScreen ? spec.pane.screen : cropDevice ? spec.pane.device : target;
  if (spec.kind === 'all') document.body.classList.add('rec-all');
  track.addEventListener('ended', stopRecording);

  // Element Capture graba solo el dispositivo: menús o avisos encima no salen en el video
  // el recorte se fija sobre el layout ya asentado
  await nextFrame();
  let captured = false;
  try {
    if (window.RestrictionTarget && track.restrictTo) { await track.restrictTo(await RestrictionTarget.fromElement(target)); captured = true; }
  } catch {}
  if (!captured) {
    try {
      if (window.CropTarget && track.cropTo) { await track.cropTo(await CropTarget.fromElement(target)); captured = true; }
    } catch {}
  }
  if (!captured) {
    cleanupRecording();
    spec.onCancelled?.();
    toast('No se pudo aislar el dispositivo. Selecciona esta pestaña al capturar.');
    return;
  }

  // Compositor en un worker: lienzo, zoom automático y burbuja de cámara salen en el video
  let videoTrack = track;
  if (canCompose) {
    const camTrack = media?.getVideoTracks()[0];
    const proc = new MediaStreamTrackProcessor({ track });
    const gen = new MediaStreamTrackGenerator({ kind: 'video' });
    const camReadable = camTrack ? new MediaStreamTrackProcessor({ track: camTrack }).readable : null;
    const bgKind = effectiveBg(o, spec.kind);
    if (fmt && bgKind !== 'auto' && bgKind !== 'blur') rec.bgArt = await renderBackground(bgKind, fmt[0], fmt[1]).catch(() => null);
    if (!rec) return;
    const worker = new Worker('rec-worker.js', { type: 'module' });
    rec.worker = worker;
    rec.gen = gen;
    placeRecUi(true);
    worker.onmessage = (e) => {
      if (e.data.type === 'size' && rec) { rec.size = [e.data.W, e.data.H]; placeRecUi(); }
      else if (e.data.type === 'take') worker.onTake?.(e.data.take);
    };
    const crop = computeRecCrop();
    rec.crop = crop;
    rec.geo = captureGeo(spec, target);
    const devRad = cropDevice ? rec.geo.devRad : 0;
    worker.postMessage({
      type: 'init', src: proc.readable, crop, out: gen.writable, cam: camReadable,
      W: fmt?.[0] || 0, H: fmt?.[1] || 0, bg: recBg, zoom: +o.zoom, tilt, margin: rec.margin,
      round: fmt && spec.kind === 'screen' ? 0.085 : cropDevice ? devRad : 0, bubble: rec.bubble,
      bgImg: rec.bgArt?.bitmap || null, blur: bgKind === 'blur', cursor: !!o.cursor, mblur: !!o.mblur,
    }, [proc.readable, gen.writable, ...(camReadable ? [camReadable] : []), ...(rec.bgArt ? [rec.bgArt.bitmap] : [])]);
    setCursorFx(!!o.cursor);
    if (camTrack) $('video', $('#cambubble')).srcObject = new MediaStream([camTrack]);
    videoTrack = gen;
  }
  setPointerTracking();
  updateRecUi();

  const go = await countdown(target);
  if (!rec || !go || rec.stopRequested || track.readyState === 'ended') { cleanupRecording(); spec.onCancelled?.(); toast('Grabación cancelada'); return; }

  // con lienzo de tamaño fijo, avc1 (el más compatible); sin compositor, avc3 tolera cambios de tamaño
  const types = canCompose
    ? ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640033', 'video/webm;codecs=vp9,opus', 'video/webm']
    : ['video/mp4;codecs=avc3.640033,mp4a.40.2', 'video/mp4;codecs=avc3.640033', 'video/webm;codecs=vp9,opus', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const r = target.getBoundingClientRect();
  const px = fmt ? fmt[0] * fmt[1] : Math.min(3.3e6, r.width * r.height * devicePixelRatio * devicePixelRatio);
  const videoBitsPerSecond = recBitrate(px);
  const audio = mixAudio(stream.getAudioTracks()[0], media?.getAudioTracks()[0]);
  const mr = new MediaRecorder(new MediaStream([videoTrack, ...audio]), { mimeType, videoBitsPerSecond, audioBitsPerSecond: 192000 });
  const chunks = [];
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const r0 = rec;
  mr.onstop = async () => {
    const take = await requestTake(r0);
    finishRecording(chunks, mr.mimeType || mimeType || 'video/webm', { marks: r0.marks, acts: r0.acts, take });
  };
  mr.start(500); // un fotograma clave por fragmento: recortes rápidos y precisos
  rec.worker?.postMessage({ type: 'start' }); // el segundo 0 del video en el reloj del compositor
  rec.mr = mr;
  rec.t0 = performance.now();
  rec.timer = setInterval(() => { sampleMicActivity(); updateRecUi(); }, 250);
  updateRecUi();
  spec.onStarted?.();
}

// Audio de la página + micrófono con limitador suave para evitar saturación; además monitorea voz del mic
function mixAudio(tab, mic) {
  if (!mic) return tab ? [tab] : [];
  let ctx = null;
  let tracks = [];
  if (tab) {
    ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    const dest = ctx.createMediaStreamDestination();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    limiter.connect(dest);
    ctx.createMediaStreamSource(new MediaStream([tab])).connect(limiter);
    const micSrc = ctx.createMediaStreamSource(new MediaStream([mic]));
    micSrc.connect(limiter);
    attachMicAnalyser(ctx, micSrc);
    tracks = dest.stream.getAudioTracks();
    rec.mixedTracks = tracks;
  } else {
    try {
      ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
      attachMicAnalyser(ctx, ctx.createMediaStreamSource(new MediaStream([mic])));
    } catch {}
    tracks = [mic];
  }
  rec.audioCtx = ctx;
  return tracks;
}

function attachMicAnalyser(ctx, srcNode) {
  try {
    const an = ctx.createAnalyser();
    an.fftSize = 256;
    srcNode.connect(an);
    rec.micAnalyser = an;
    rec.micBuf = new Float32Array(an.fftSize);
  } catch {}
}

// Detecta narración en el micrófono para que el modo 4× no acelere ni silencie explicaciones habladas
function sampleMicActivity() {
  if (!rec?.mr || rec.paused || !rec.micAnalyser || !rec.micBuf) return;
  rec.micAnalyser.getFloatTimeDomainData(rec.micBuf);
  let sum = 0;
  for (let i = 0; i < rec.micBuf.length; i++) sum += rec.micBuf[i] * rec.micBuf[i];
  const rms = Math.sqrt(sum / rec.micBuf.length);
  if (rms > 0.012) logAct();
}

// Geometría de la captura para recomponer en el editor: dónde están la pantalla, el dispositivo y
// sus botones dentro del recorte grabado (fracciones), y el radio de las esquinas del marco
function captureGeo(spec, target) {
  const tr = target.getBoundingClientRect();
  if (spec.kind === 'all' || !spec.pane || !tr.width) return { kind: spec.kind };
  const rel = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - tr.left) / tr.width, y: (r.top - tr.top) / tr.height, w: r.width / tr.width, h: r.height / tr.height }; };
  const dev = spec.pane.device;
  const hw = [...dev.querySelectorAll('.hw')].filter((el) => el.offsetWidth && getComputedStyle(el).display !== 'none').map((el) => {
    const cs = getComputedStyle(el);
    return { ...rel(el), r: (parseFloat(cs.borderRadius) || 2) / Math.max(1, el.offsetWidth), color: cs.backgroundColor };
  });
  return {
    kind: spec.kind, screen: rel(spec.pane.screen), device: rel(dev), hw,
    devRad: devRadOf(dev),
  };
}

// Pide al worker la toma cruda antes de cerrarlo (sin esperar más de 4 s)
function requestTake(r) {
  const w = r?.worker;
  if (!w) return Promise.resolve(null);
  return new Promise((resolve) => {
    const tid = setTimeout(() => { w.onTake = null; resolve(null); }, 4000);
    w.onTake = (take) => { clearTimeout(tid); w.onTake = null; resolve(take ? { ...take, geo: r.geo, kind: r.spec.kind, opts: { ...r.opts }, bgColor: r.bgColor, bgThumb } : null); };
    w.postMessage({ type: 'finish' });
  });
}

function computeRecCrop() {
  if (!rec || rec.view === rec.target) return null;
  const tr = rec.target.getBoundingClientRect(), vr = rec.view.getBoundingClientRect();
  if (!tr.width || !tr.height) return null;
  return { x: (vr.left - tr.left) / tr.width, y: (vr.top - tr.top) / tr.height, w: vr.width / tr.width, h: vr.height / tr.height };
}

function cropChanged(a, b) {
  if (!a && !b) return false;
  if (!a || !b) return true;
  return Math.abs(a.x - b.x) > 0.0005 || Math.abs(a.y - b.y) > 0.0005 || Math.abs(a.w - b.w) > 0.0005 || Math.abs(a.h - b.h) > 0.0005;
}

// Toques → cámara virtual del compositor (coordenadas normalizadas de la captura)
function feedFocus(p, x, y, down) {
  const was = !!p.ptrDown;
  p.ptrDown = down;
  // solo el dispositivo que se graba mueve la cámara (en «Todos», cualquiera); en pausa se ignora
  if (!rec?.worker || rec.paused || (rec.spec.kind !== 'all' && p !== rec.spec.pane)) return;
  const phase = down && !was ? 'down' : down ? 'move' : was ? 'up' : (rec.cursorFx || (rec.fmt && +rec.opts.tilt > 0)) ? 'hover' : null;
  if (!phase) return;
  // el dedo suavizado necesita cada movimiento; solo la inclinación 3D se conforma con ~30 Hz
  if (phase === 'hover' && !rec.cursorFx) {
    const now = performance.now();
    if (now - (p.hoverT || 0) < 32) return;
    p.hoverT = now;
  }
  // geometría medida una vez por gesto: nada de lecturas de layout en cada pointermove
  if (phase === 'down' || !p.focusGeo) {
    const r = p.screen.getBoundingClientRect();
    const t = rec.view.getBoundingClientRect();
    p.focusGeo = { x0: (r.left - t.left) / t.width, y0: (r.top - t.top) / t.height, kx: p.scale / t.width, ky: p.scale / t.height };
  }
  const g = p.focusGeo;
  if (phase === 'up') p.focusGeo = null;
  const nx = g.x0 + x * g.kx, ny = g.y0 + y * g.ky;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) {
    if (rec.cursorFx) rec.worker.postMessage({ type: 'focus', phase: 'out', src: p.uid });
    return;
  }
  // r: radio del indicador (19 px de la interfaz) en unidades normalizadas de la captura
  rec.worker.postMessage({ type: 'focus', phase, x: nx, y: ny, r: 19 * g.kx, src: p.uid, touch: p.os !== 'desktop' });
}

/* Teclas en pantalla: el compositor las dibuja en el video; aquí, la misma píldora sobre la guía */
let keyTimer = 0;
const keyHud = createKeyHud((text) => {
  if (!rec?.worker || rec.paused) return;
  rec.worker.postMessage({ type: 'keys', text });
  const k = $('#keyhud');
  k.textContent = text;
  k.classList.add('on');
  clearTimeout(keyTimer);
  keyTimer = setTimeout(() => k.classList.remove('on'), KEY_HOLD);
});

/* Guía del lienzo y burbuja de cámara: lo que se ve aquí es exactamente lo que sale en el video */
function recCanvasBox() {
  const t = rec.view.getBoundingClientRect();
  if (!rec.fmt) {
    const [W, H] = rec.size || [Math.round(t.width * devicePixelRatio) & ~1, Math.round(t.height * devicePixelRatio) & ~1];
    return { left: t.left, top: t.top, width: t.width, height: t.height, W, H };
  }
  const [W, H] = rec.fmt;
  const k = Math.min((W * rec.margin) / t.width, (H * rec.margin) / t.height); // px del lienzo por px de pantalla
  return { left: t.left - (W - t.width * k) / 2 / k, top: t.top - (H - t.height * k) / 2 / k, width: W / k, height: H / k, W, H };
}

function placeRecUi(first = false) {
  if (!rec?.worker) return;
  const b = recCanvasBox();
  rec.box = b;
  const g = $('#recframe');
  // la guía no tapa la barra de herramientas: se recorta al escenario y la etiqueta sigue la parte visible
  const st = stage.getBoundingClientRect();
  const it = Math.max(0, st.top - b.top), il = Math.max(0, st.left - b.left);
  const ib = Math.max(0, b.top + b.height - st.bottom), ir = Math.max(0, b.left + b.width - st.right);
  g.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;clip-path:inset(${it}px ${ir}px ${ib}px ${il}px round 6px)`;
  const label = $('span', g);
  label.textContent = `${rec.fmt ? rec.opts.format : 'Original'} · ${b.W} × ${b.H}`;
  label.style.transform = `translate(${il}px, ${it}px)`;
  // misma geometría que la píldora del compositor, en px de pantalla
  const k = b.width / b.W, m = Math.min(b.W, b.H);
  g.style.setProperty('--kfs', `${Math.round(m * 0.034) * k}px`);
  g.style.setProperty('--kb', `${m * 0.06 * k}px`);
  g.hidden = false;
  // el margen capturado alrededor del dispositivo muestra justo su trozo del fondo del video
  if (rec.bgArt) {
    const t = rec.target.getBoundingClientRect();
    rec.target.style.setProperty('--rec-bg', `url("${rec.bgArt.url}") ${b.left - t.left}px ${b.top - t.top}px / ${b.width}px ${b.height}px no-repeat ${rec.bgColor}`);
  }
  if (first && rec.bubble.on && !S.recBubble) {
    // por defecto abajo a la derecha, dentro de la parte visible del lienzo
    const st = stage.getBoundingClientRect();
    const vr = Math.min(b.left + b.width, st.right), vb = Math.min(b.top + b.height, st.bottom);
    const D = rec.bubble.d * Math.min(b.width, b.height);
    const m = 0.045 * Math.min(b.width, b.height);
    rec.bubble.x = (vr - m - D / 2 - b.left) / b.width;
    rec.bubble.y = (vb - m - D / 2 - b.top) / b.height;
  }
  placeBubble();
  syncBubble(); // el ajuste a los bordes también llega al video
  // si cambió la geometría del contenedor durante la grabación, resincronizar el recorte del compositor
  if (!first) {
    const crop = computeRecCrop();
    if (cropChanged(rec.crop, crop)) {
      rec.crop = crop;
      rec.worker.postMessage({ type: 'crop', crop });
      for (const p of panes) p.focusGeo = null;
    }
  }
}

function clampBubble() {
  const b = rec.box, bb = rec.bubble;
  const D = bb.d * Math.min(b.width, b.height);
  const hx = D / 2 / b.width, hy = D / 2 / b.height;
  bb.x = Math.min(1 - hx, Math.max(hx, bb.x));
  bb.y = Math.min(1 - hy, Math.max(hy, bb.y));
}

function placeBubble() {
  const el = $('#cambubble');
  if (!rec?.bubble.on || !rec.box) { el.hidden = true; return; }
  clampBubble();
  const b = rec.box, bb = rec.bubble;
  const D = bb.d * Math.min(b.width, b.height);
  el.style.width = el.style.height = D + 'px';
  el.style.transform = `translate3d(${b.left + bb.x * b.width - D / 2}px, ${b.top + bb.y * b.height - D / 2}px, 0)`;
  el.hidden = false;
}

// La burbuja del video sigue a la de la vista previa; se guarda solo al soltar (no en cada frame)
function syncBubble(persist = false) {
  if (!rec?.worker) return;
  const { x, y, d, on } = rec.bubble;
  rec.worker.postMessage({ type: 'bubble', bubble: { x, y, d, on } });
  if (persist) { S.recBubble = { x, y, d }; save(); }
}

function initBubble() {
  const el = $('#cambubble');
  el.addEventListener('pointerdown', (e) => {
    if (!rec?.box) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const b0 = rec.box;
    const ox = e.clientX - (b0.left + rec.bubble.x * b0.width), oy = e.clientY - (b0.top + rec.bubble.y * b0.height);
    let raf = 0;
    el.onpointermove = (ev) => {
      if (!rec?.box) return;
      const b = rec.box;
      rec.bubble.x = (ev.clientX - ox - b.left) / b.width;
      rec.bubble.y = (ev.clientY - oy - b.top) / b.height;
      placeBubble();
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncBubble(); });
    };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; cancelAnimationFrame(raf); raf = 0; el.classList.remove('drag'); syncBubble(true); };
  });
  el.addEventListener('wheel', (e) => {
    if (!rec?.box) return;
    e.preventDefault();
    rec.bubble.d = Math.min(0.45, Math.max(0.12, rec.bubble.d * Math.exp(-e.deltaY * 0.0025)));
    placeBubble();
    syncBubble();
    clearTimeout(rec.wheelT);
    rec.wheelT = setTimeout(() => syncBubble(true), 300);
  }, { passive: false });
}

const replaceRecUi = () => { if (rec?.worker) placeRecUi(); };
addEventListener('resize', replaceRecUi);
addEventListener('resize', placeBar);
stage.addEventListener('scroll', replaceRecUi, { passive: true });

function countdown(target) {
  return new Promise((resolve) => {
    const box = $('#countdown');
    const num = $('span', box);
    const r = target.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const cx = (Math.max(r.left, sr.left) + Math.min(r.right, sr.right)) / 2;
    const cy = (Math.max(r.top, sr.top) + Math.min(r.bottom, sr.bottom)) / 2;
    box.style.left = cx + 'px';
    box.style.top = cy + 'px';
    box.hidden = false;
    let n = 3;
    let timer = 0;
    const done = (ok) => {
      clearTimeout(timer);
      box.hidden = true;
      box.onclick = null;
      if (rec) rec.cancelCountdown = null;
      resolve(ok);
    };
    const tick = () => {
      if (!rec || rec.stopRequested) return done(false);
      if (n === 0) return done(true);
      num.textContent = n--;
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = '';
      timer = setTimeout(tick, 1000);
    };
    box.onclick = () => done(true); // clic para empezar ya
    rec.cancelCountdown = () => done(false);
    tick();
  });
}

// Tiempo del video en curso (s): sin las pausas, igual que el archivo final
const recNow = () => (rec.elapsed + (rec.paused ? 0 : performance.now() - rec.t0)) / 1000;

// Actividad (toques, teclas, desplazamiento, dibujo): lo que no la tiene se puede acelerar
function logAct() {
  if (!rec?.mr || rec.paused) return;
  const t = recNow();
  if (t - (rec.acts.at(-1) ?? -1) > 0.1) rec.acts.push(t);
}

// M durante la grabación: marcador para cortar o saltar después
function addRecMark() {
  if (!rec?.mr || rec.paused) return;
  const t = recNow();
  if (Math.abs(t - (rec.marks.at(-1) ?? -1)) < 0.05) return;
  rec.marks.push(t);
  const pill = $('#recpill');
  pill.classList.remove('marked');
  void pill.offsetWidth;
  pill.classList.add('marked');
  toast(`Marcador ${rec.marks.length}`);
}

function stopRecording() {
  if (!rec) return;
  // antes de que empiece a grabar (preparación o cuenta regresiva) detener equivale a cancelar
  if (!rec.mr) { rec.stopRequested = true; rec.cancelCountdown?.(); return; }
  if (rec.mr.state !== 'inactive') rec.mr.stop();
}

function togglePause() {
  if (!rec?.mr || rec.mr.state === 'inactive') return;
  if (rec.paused) {
    rec.paused = false;
    rec.t0 = performance.now();
    rec.worker?.postMessage({ type: 'resume' });
    rec.audioCtx?.resume().catch(() => {});
    rec.mr.resume();
  } else {
    rec.mr.pause();
    rec.elapsed += performance.now() - rec.t0;
    rec.paused = true;
    rec.worker?.postMessage({ type: 'pause' });
    rec.audioCtx?.suspend().catch(() => {});
    clearTimeout(keyTimer);
    $('#keyhud').classList.remove('on');
    keyHud.reset();
  }
  updateRecUi();
}

function cleanupRecording() {
  if (!rec) return;
  clearInterval(rec.timer);
  clearTimeout(rec.wheelT);
  rec.stream.getTracks().forEach((t) => t.stop());
  rec.media?.getTracks().forEach((t) => t.stop());
  rec.mixedTracks?.forEach((t) => t.stop());
  rec.gen?.stop();
  const w = rec.worker;
  if (w) { w.postMessage({ type: 'stop' }); setTimeout(() => w.terminate(), 500); }
  rec.audioCtx?.close().catch(() => {});
  $('#recframe').hidden = true;
  clearTimeout(keyTimer);
  $('#keyhud').classList.remove('on');
  keyHud.reset();
  const bubble = $('#cambubble');
  bubble.hidden = true;
  $('video', bubble).srcObject = null;
  rec.target.classList.remove('rec-target', 'rec-tight');
  rec.spec.pane?.device?.classList.remove('rec-screen-only');
  const bare = rec.spec.pane?.bare;
  if (bare) { rec.spec.pane.bare = false; rec.spec.pane.frozenScale = rec.prevFrozen || 0; }
  rec.target.style.removeProperty('--rec-bg');
  if (rec.bgArt) URL.revokeObjectURL(rec.bgArt.url);
  document.body.classList.remove('rec-all', 'rec-cursor');
  const pane = rec.spec.pane;
  rec = null;
  setSolo(null);
  if (isTakePlaying()) stopTakePlay();
  rehost();
  for (const p of panes) p.ptrDown = false;
  if (bare && pane.el.isConnected) render(pane);
  setPointerTracking();
  updateRecUi();
}

async function finishRecording(chunks, type, meta = {}) {
  cleanupRecording();
  if (!chunks.length) { toast('No se grabó nada'); return; }
  const raw = new Blob(chunks, { type });
  const name = fileName('video', type.includes('mp4') ? 'mp4' : 'webm');
  if (!type.includes('mp4')) { download(raw, name); toast('Video guardado'); return; }
  try {
    const parsed = parseFmp4(await raw.arrayBuffer());
    // MP4 normal (no fragmentado): duración exacta, se adelanta bien y abre en cualquier reproductor
    const full = new Blob([writeMp4(parsed)], { type: 'video/mp4' });
    openEditor({ parsed, full, name, marks: meta.marks || [], acts: meta.acts || [], take: meta.take || null });
  } catch {
    download(raw, name);
    toast('Video guardado');
  }
}

// Graba una variante del lote reutilizando la pista maestra (clonada) sin abrir el editor
async function recordBatchVariant({ stream, pane, take, fileName: outName, scoped = false }) {
  if (rec || recStarting) return false;
  const o = recOpts();
  const kind = o.kind === 'screen' ? 'screen' : 'device';
  const spec = { kind, pane, opts: o };
  const cropScreen = kind === 'screen' && canCompose;
  const bare = kind === 'screen' && !cropScreen ? pane : null;
  const prevFrozen = bare?.frozenScale || 0;
  const target = recTarget(spec);
  const track = stream.getVideoTracks()[0].clone();
  const audioTrack = stream.getAudioTracks()[0]?.clone() || null;
  try {
    if (cropScreen) pane.device.classList.add('rec-screen-only');
    if (bare) { bare.frozenScale = bare.scale; bare.bare = true; render(bare); }
    const wrapStream = new MediaStream([track, ...(audioTrack ? [audioTrack] : [])]);
    const fmt = canCompose ? FORMATS[o.format] : null;
    const tilt = fmt ? (+o.tilt || 0) : 0;
    rec = {
      spec, opts: o, target, stream: wrapStream, track, media: null, prevFrozen, fmt, size: null, box: null,
      margin: fmt ? (tilt ? 0.84 : 0.9) : 1,
      worker: null, gen: null, audioCtx: null,
      bubble: { x: 0.84, y: 0.86, d: 0.24, on: false },
      mr: null, elapsed: 0, t0: 0, paused: false, timer: 0, cancelCountdown: null,
      marks: [], acts: [],
    };
    const recBg = S.bg || getComputedStyle(document.body).backgroundColor;
    rec.bgColor = recBg;
    target.style.setProperty('--rec-bg', recBg);
    target.classList.add('rec-target');
    const cropDevice = tilt > 0 && kind === 'device' && canCompose;
    if (bare) target.classList.add('rec-tight');
    rec.view = cropScreen ? pane.screen : cropDevice ? pane.device : target;

    await nextFrame();
    let captured = !!scoped;
    if (!captured) {
      try { if (window.RestrictionTarget && track.restrictTo) { await track.restrictTo(await RestrictionTarget.fromElement(target)); captured = true; } } catch {}
    }
    if (!captured) {
      try { if (window.CropTarget && track.cropTo) { await track.cropTo(await CropTarget.fromElement(target)); captured = true; } } catch {}
    }
    if (!captured) return false;

    let videoTrack = track;
    if (canCompose) {
      const proc = new MediaStreamTrackProcessor({ track });
      const gen = new MediaStreamTrackGenerator({ kind: 'video' });
      const bgKind = effectiveBg(o, kind);
      if (fmt && bgKind !== 'auto' && bgKind !== 'blur') rec.bgArt = await renderBackground(bgKind, fmt[0], fmt[1]).catch(() => null);
      if (!rec || rec.stopRequested) return false;
      const worker = new Worker('rec-worker.js', { type: 'module' });
      rec.worker = worker;
      rec.gen = gen;
      placeRecUi(true);
      worker.onmessage = (e) => { if (e.data.type === 'size' && rec) { rec.size = [e.data.W, e.data.H]; placeRecUi(); } };
      const crop = computeRecCrop();
      rec.crop = crop;
      const devRad = cropDevice ? devRadOf(pane.device) : 0;
      worker.postMessage({
        type: 'init', src: proc.readable, crop, out: gen.writable, cam: null,
        W: fmt?.[0] || 0, H: fmt?.[1] || 0, bg: recBg, zoom: +o.zoom, tilt, margin: rec.margin,
        round: fmt && kind === 'screen' ? 0.085 : cropDevice ? devRad : 0, bubble: rec.bubble,
        bgImg: rec.bgArt?.bitmap || null, blur: bgKind === 'blur', cursor: !!o.cursor, mblur: !!o.mblur,
      }, [proc.readable, gen.writable, ...(rec.bgArt ? [rec.bgArt.bitmap] : [])]);
      setCursorFx(!!o.cursor);
      videoTrack = gen;
    }
    setPointerTracking();
    await wait(250);
    if (!rec || rec.stopRequested) return false;

    const types = canCompose
      ? ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640033', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/mp4;codecs=avc3.640033,mp4a.40.2', 'video/mp4;codecs=avc3.640033', 'video/webm;codecs=vp9,opus', 'video/webm'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const r = target.getBoundingClientRect();
    const px = fmt ? fmt[0] * fmt[1] : Math.min(3.3e6, r.width * r.height * devicePixelRatio * devicePixelRatio);
    const videoBitsPerSecond = recBitrate(px);
    const mr = new MediaRecorder(new MediaStream([videoTrack, ...(audioTrack ? [audioTrack] : [])]), { mimeType, videoBitsPerSecond });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stoppedP = new Promise((res) => { mr.onstop = res; });
    mr.start(500);
    rec.mr = mr;
    rec.t0 = performance.now();

    const ok = await runTakeForBatch(take, pane, { reset: true });
    if (mr.state !== 'inactive') mr.stop();
    await stoppedP;
    cleanupRecording();
    if (!ok || !chunks.length) return false;

    const type = mr.mimeType || mimeType || 'video/webm';
    const raw = new Blob(chunks, { type });
    if (!type.includes('mp4')) { download(raw, outName.replace(/\.mp4$/, '.webm')); return true; }
    try {
      const parsed = parseFmp4(await raw.arrayBuffer());
      download(new Blob([writeMp4(parsed)], { type: 'video/mp4' }), outName);
    } catch {
      download(raw, outName);
    }
    return true;
  } finally {
    if (rec) cleanupRecording();
    else { track.stop(); audioTrack?.stop(); }
  }
}

function updateRecUi() {
  const pill = $('#recpill');
  $('#recbtn').hidden = !!rec;
  pill.hidden = !rec?.mr;
  if (!rec?.mr) return;
  const ms = rec.elapsed + (rec.paused ? 0 : performance.now() - rec.t0);
  const sec = Math.floor(ms / 1000);
  const text = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const t = $('.t', pill);
  if (t.textContent !== text) t.textContent = text;
  pill.classList.toggle('paused', rec.paused);
  const pb = $('#recpause');
  pb.title = rec.paused ? 'Reanudar' : 'Pausar';
  $('use', pb).setAttribute('href', rec.paused ? '#i-play' : '#i-pause');
}

/* ---------- editor: recorte, cortes, pausas 4×, GIF y guardado ---------- */

const ed = { open: false, saved: false };
const fmtT = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const edSegs = () => (ed.parsed ? segmentsOf({ A: ed.a * ed.dur, B: ed.b * ed.dur, cuts: ed.cuts, idle: ed.idle, speedOn: ed.speedOn }) : []);
const edKey = () => JSON.stringify([ed.comp || 0, ed.a, ed.b, ed.cuts, ed.speedOn, ed.idle?.map((r) => r.on), mz(), !!recOpts().mblur]);

function openEditor({ parsed, full, name, marks = [], acts = [], take = null }) {
  const card = $('#recdone');
  const v = $('video', card);
  stopGif();
  stopRender();
  clearTimeout(ed.thumbsT);
  ed.pendingSeek = null;
  if (ed.url) URL.revokeObjectURL(ed.url);
  if (ed.cut?.url) URL.revokeObjectURL(ed.cut.url);
  if (ed.rendered?.url) URL.revokeObjectURL(ed.rendered.url);
  const dur = durationOf(parsed);
  const url = URL.createObjectURL(full);
  const cleanMarks = marks.filter((m) => m > 0.05 && m < dur - 0.05).sort((a, b) => a - b);
  const idle = detectIdle(acts, dur);
  Object.assign(ed, {
    open: true, saved: false, rev: 0, parsed, full, name, dur, url, a: 0, b: 1,
    marks: cleanMarks, cuts: [], selCut: -1, zooms: [], selZoom: -1, idle, speedOn: false,
    token: (ed.token || 0) + 1, gifBusy: false, renderBusy: false,
    cut: null, rendered: null, gif: null,
    orig: parsed, take: null, style: null, comp: 0, compAuto: '', qualityPinned: false,
  });
  // motor no destructivo: la toma cruda pasa al worker de recomposición (sin copias) y aquí quedan
  // solo los eventos y la geometría; los zooms automáticos se vuelven bloques editables
  ed.cw?.terminate();
  ed.cw = null;
  ed.cwReq = new Map();
  showStill(null);
  setBusy(null);
  if (take?.raw && take.events) {
    ed.cw = composeWorker(take);
    ed.take = { ...take, raw: { w: take.raw.w, h: take.raw.h }, cam: null, hasCam: !!take.cam };
    ed.style = defaultStyle(ed.take);
    if (+ed.style.zoom > 1) ed.zooms = autoZooms(ed.take, +ed.style.zoom, dur);
    ed.compAuto = autoKey();
  }
  $('[data-a="style"]', card).hidden = !ed.take;
  ed.aw?.terminate();
  ed.aw = null;
  ed.audioNorm = null;
  normalizeEditorAudio(ed.token);
  v.style.transform = '';
  $('.rd-zdot', card).hidden = true;
  $('.rd-preview', card).classList.remove('pick-focus');
  $('[data-a="zoom"]', card)?.classList.remove('on');
  const t = videoTrackOf(parsed);
  card.style.setProperty('--arn', (t.width / t.height).toFixed(4));
  // las bandas de la vista previa toman el fondo del propio video: se ve continuo, sin barras negras
  card.style.setProperty('--vbg', S.bg || getComputedStyle(document.body).backgroundColor);
  // …y después el color real de la esquina del video: el códec lo desplaza un poco y se notaría el borde
  v.addEventListener('loadeddata', () => {
    try {
      const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const px = (x, y) => { c.drawImage(v, x, y, 6, 6, 0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data; };
      const [r, g, b] = px(2, 2);
      const [r2, g2, b2] = px(v.videoWidth - 8, v.videoHeight - 8);
      // fondo liso: bandas del mismo color (continuo); degradado o imagen: bandas neutras
      const flat = Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2) < 12;
      card.style.setProperty('--vbg', flat ? `rgb(${r} ${g} ${b})` : 'var(--field)');
    } catch {}
  }, { once: true });
  v.src = url;
  v.playbackRate = 1;
  v.muted = false;
  v.currentTime = 0;
  v.play().catch(() => {});
  for (const b of $$('.rd-btn', card)) { b.disabled = false; b.classList.remove('danger'); }
  $('[data-a="discard"]', card).textContent = 'Descartar';
  $('[data-a="gif"]', card).textContent = 'GIF';
  $('[data-a="save"]', card).textContent = 'Guardar video';
  const sp = $('[data-a="speed"]', card);
  sp.hidden = !idle.length;
  sp.classList.remove('on');
  sp.title = `Acelerar ${SPEED}× las pausas sin actividad (${idle.length})`;
  card.classList.remove('out');
  card.hidden = false;
  $('[data-a="save"]', card).focus({ preventScroll: true });
  setRange();
  renderTimeline();
  requestAnimationFrame(() => { renderTimeline(); thumbs(ed.token); });
  edLoop();
}

function closeEditor() {
  const card = $('#recdone');
  if (!ed.open) return;
  ed.open = false;
  ed.token++;
  clearTimeout(ed.thumbsT);
  cancelAnimationFrame(ed.raf);
  stopGif();
  stopRender();
  if (card.contains(document.activeElement)) $('#recbtn').focus({ preventScroll: true });
  card.classList.add('out');
  card.addEventListener('animationend', () => {
    if (ed.open) return;
    card.hidden = true;
    const v = $('video', card);
    v.pause();
    v.playbackRate = 1;
    v.muted = false;
    v.removeAttribute('src');
    v.load();
    if (ed.url) { URL.revokeObjectURL(ed.url); ed.url = null; }
    if (ed.cut?.url) URL.revokeObjectURL(ed.cut.url);
    if (ed.rendered?.url) URL.revokeObjectURL(ed.rendered.url);
    ed.parsed = ed.full = ed.cut = ed.rendered = ed.gif = ed.orig = null;
  }, { once: true });
  clearTimeout(ed.compT);
  ed.aw?.terminate();
  ed.aw = null;
  ed.cw?.terminate();
  ed.cw = null;
  for (const r of ed.cwReq?.values() || []) r.reject(new Error('superseded'));
  ed.cwReq?.clear();
  ed.compRev = (ed.compRev || 0) + 1;
  const w = ed.compWait;
  ed.compWait = null;
  w?.done();
  setBusy(null);
  ed.take = ed.style = null;
}

/* ---------- editor: estilo no destructivo (recompone desde la toma cruda) ---------- */

const mz = () => (ed.zooms || []).filter((z) => !z.auto);

// Solo los bytes de la pista de audio, con sus muestras reubicadas (para enviarla a un worker)
function audioBytes(parsed) {
  const at = parsed.tracks.find((t) => t.handler === 'soun');
  if (!at) return null;
  const src = new Uint8Array(parsed.buffer);
  const buf = new Uint8Array(at.samples.reduce((a, x) => a + x.size, 0));
  let off = 0;
  const samples = at.samples.map((x) => { buf.set(src.subarray(x.offset, x.offset + x.size), off); const r = { ...x, offset: off }; off += x.size; return r; });
  return { track: { ...at, samples }, buffer: buf.buffer };
}

// Mismo video con otra pista de audio (los bytes nuevos se añaden al final del búfer)
function withAudio(parsed, norm) {
  const old = new Uint8Array(parsed.buffer);
  const buf = new Uint8Array(old.length + norm.bytes.byteLength);
  buf.set(old);
  buf.set(new Uint8Array(norm.bytes), old.length);
  const t = { ...norm.track, samples: norm.track.samples.map((x) => ({ ...x, offset: x.offset + old.length })) };
  return { buffer: buf.buffer, tracks: parsed.tracks.map((x) => (x.handler === 'soun' ? t : x)) };
}

// Cambia el medio del editor (recomposición o audio normalizado) sin perder el instante ni el estado
function setMedia(parsed, full, extra = {}) {
  const v = $('#recdone video');
  const t = v.currentTime, playing = !v.paused;
  stopRender();
  if (ed.url) URL.revokeObjectURL(ed.url);
  if (ed.cut?.url) URL.revokeObjectURL(ed.cut.url);
  if (ed.rendered?.url) URL.revokeObjectURL(ed.rendered.url);
  full ||= new Blob([writeMp4(parsed)], { type: 'video/mp4' });
  Object.assign(ed, { parsed, full, url: URL.createObjectURL(full), cut: null, rendered: null, gif: null, comp: (ed.comp || 0) + 1, ...extra });
  const vt = videoTrackOf(parsed);
  $('#recdone').style.setProperty('--arn', (vt.width / vt.height).toFixed(4));
  v.src = ed.url;
  v.currentTime = t;
  if (playing) v.play().catch(() => {});
  markDirty();
}

// Volumen normalizado (−16 LUFS, picos ≤ −1 dBFS) en segundo plano al abrir el editor
function normalizeEditorAudio(token) {
  const a = audioBytes(ed.parsed);
  if (!a) return;
  const w = new Worker('audio-worker.js', { type: 'module' });
  ed.aw = w;
  w.onmessage = (e) => {
    w.terminate();
    if (ed.aw === w) ed.aw = null;
    const r = e.data.done;
    if (token !== ed.token || !ed.open || !r?.track) return;
    ed.audioNorm = { track: r.track, bytes: r.bytes, lufs: r.lufs, gain: r.gain };
    const same = ed.parsed === ed.orig;
    ed.orig = withAudio(ed.orig, ed.audioNorm);
    // si el video ya se recompuso, su audio es el original: también se sustituye
    setMedia(same ? ed.orig : withAudio(ed.parsed, ed.audioNorm), null);
  };
  w.onerror = (e) => { e.preventDefault(); w.terminate(); };
  w.postMessage({ track: a.track, bytes: a.buffer }, [a.buffer]);
}
const AUTO_HOLD = 1.9;       // s: igual que el compositor en vivo (HOLD)
const QUALITIES = [720, 1080, 1440, 2160];

// Bloques de zoom automático a partir de los toques grabados (misma regla que en vivo: entra con el
// toque, sigue mientras hay actividad y vuelve a la vista completa tras 1,9 s sin tocar)
function autoZooms(take, scale, dur) {
  const out = [];
  let cur = null, pressed = false, last = -1e9;
  const close = () => { if (cur) { cur.b = Math.min(dur, last + AUTO_HOLD); if (cur.b - cur.a > 0.2) out.push(cur); cur = null; } };
  for (const e of take.events) {
    if (e.k !== 'f' || !['down', 'move', 'up'].includes(e.phase)) continue;
    if (e.phase === 'move' && !pressed) continue;
    const t = (e.t - take.t0) / 1000;
    if (cur && !pressed && t - last > AUTO_HOLD) close();
    if (e.phase === 'down') {
      pressed = true;
      if (!cur) cur = { a: Math.max(0, t), b: 0, scale, x: e.x, y: e.y, auto: true };
    } else if (e.phase === 'up') pressed = false;
    last = t;
  }
  close();
  return out.filter((z) => z.a < dur);
}
const autoKey = () => JSON.stringify((ed.zooms || []).filter((z) => z.auto).map((z) => [z.a, z.b, z.scale]));

// Resolución a la que el contenido sale 1:1 (sin reescalar): la opción por defecto
function nativeQuality(take, style) {
  const fmt = FORMATS[style.format];
  if (!fmt) return 1080;
  const c = take.kind === 'device' && take.geo?.device ? take.geo.device : take.base.crop, m = +style.margin || 1;
  const cw = (c ? c.w : 1) * take.raw.w, ch = (c ? c.h : 1) * take.raw.h;
  const need = Math.min(fmt[0], fmt[1]) * Math.max(cw / (fmt[0] * m), ch / (fmt[1] * m));
  return QUALITIES.find((q) => q >= need * 0.97 && q >= 1080) || 2160;
}

function defaultStyle(take) {
  const o = take.opts, b = take.base;
  const st = {
    format: FORMATS[o.format] ? o.format : 'original', bg: o.bg || 'auto',
    // el dispositivo se compone sin el margen capturado: un poco menos de margen da el mismo tamaño
    margin: take.kind === 'device' && !b.crop ? 0.86 : b.margin && b.margin < 1 ? b.margin : take.kind === 'all' ? 0.94 : 0.9,
    radius: take.kind === 'screen' ? 0.085 : 0, shadow: 1,
    zoom: String(+b.zoom > 1 ? b.zoom : 1), tilt: String(b.tilt || 0), mblur: !!b.mblur,
    cursor: !!b.cursor, cursorSize: '1', idleHide: false, keys: true,
    cam: !!b.bubble?.on, camSize: String(b.bubble?.d || 0.24),
  };
  st.quality = String(nativeQuality(take, st));
  return st;
}

// Parámetros del compositor para este estilo (lo que en vivo enviaba beginRecording)
async function composeConfig(style, withBg = true) {
  const take = ed.take, b = take.base, kind = take.kind;
  const fmt = FORMATS[style.format];
  let W = 0, H = 0;
  if (fmt) {
    const k = +style.quality / Math.min(fmt[0], fmt[1]);
    W = Math.round((fmt[0] * k) / 2) * 2; H = Math.round((fmt[1] * k) / 2) * 2;
  }
  const tilt = fmt ? +style.tilt || 0 : 0;
  let crop = b.crop, round = b.round || 0, hw = null;
  // el margen capturado alrededor del dispositivo lleva pintado el fondo de la grabación: con formato
  // se recorta al contorno del dispositivo y el compositor pone fondo, sombra y botones laterales nuevos
  if (kind === 'device' && fmt && take.geo?.device) {
    crop = take.geo.device; round = take.geo.devRad;
    if (!tilt) hw = take.geo.hw;
  }
  const roundLock = kind === 'screen' && fmt ? +style.radius : null;
  const bgKind = effectiveBg({ format: style.format, bg: style.bg }, kind);
  const art = withBg && fmt && bgKind !== 'auto' && bgKind !== 'blur' ? await renderBackground(bgKind, W, H).catch(() => null) : null;
  const zoom = +style.zoom || 1;
  const plan = zoom > 1 ? ed.zooms.filter((z) => z.auto).map((z) => ({ t0: take.t0 + z.a * 1000, t1: take.t0 + z.b * 1000, scale: z.scale, fx: z.x, fy: z.y })) : null;
  return {
    W, H, crop, round, roundLock, hw, bg: take.bgColor, bgImg: art?.bitmap || null, blur: bgKind === 'blur',
    zoom, plan, tilt, margin: fmt ? +style.margin : 1, cursor: !!style.cursor, mblur: !!style.mblur,
    shadow: +style.shadow, cursorSize: +style.cursorSize, idleHide: !!style.idleHide, keys: !!style.keys,
    bubble: b.bubble, bubbleLock: take.hasCam ? { on: !!style.cam, d: +style.camSize } : null,
  };
}

function composeWorker(take) {
  const w = new Worker('compose-worker.js', { type: 'module' });
  const bufs = [take.raw, take.cam].filter(Boolean).flatMap((t) => t.chunks.map((c) => c.data.buffer));
  w.postMessage({ type: 'load', take: { raw: take.raw, cam: take.cam, events: take.events, t0: take.t0 } }, bufs);
  w.onmessage = (e) => {
    const m = e.data;
    const req = ed.cwReq?.get(m.id);
    if (!req) { if (m.bmp) m.bmp.close(); return; }
    if (m.type === 'progress') { req.onProgress?.(m.p); return; }
    ed.cwReq.delete(m.id);
    if (m.type === 'error') req.reject(new Error(m.error));
    else req.resolve(m);
  };
  w.onerror = (e) => { e.preventDefault(); for (const r of ed.cwReq.values()) r.reject(new Error(e.message || 'error interno')); ed.cwReq.clear(); };
  return w;
}

// Cada petición nueva deja obsoletas las anteriores (el worker ya no las contesta)
function cwCall(msg, transfer = [], onProgress) {
  for (const r of ed.cwReq.values()) r.reject(new Error('superseded'));
  ed.cwReq.clear();
  const id = (ed.cwId = (ed.cwId || 0) + 1);
  return new Promise((resolve, reject) => {
    ed.cwReq.set(id, { resolve, reject, onProgress });
    ed.cw.postMessage({ ...msg, id }, transfer);
  });
}

function setBusy(p) {
  const i = $('#recdone .rd-busy');
  i.hidden = p == null;
  if (p != null) i.style.setProperty('--p', p.toFixed(3));
}

function showStill(bmp) {
  const cv = $('#recdone .rd-still');
  if (!bmp) { cv.hidden = true; return; }
  cv.width = bmp.width; cv.height = bmp.height;
  const c = cv.getContext('bitmaprenderer');
  c.transferFromImageBitmap(bmp);
  cv.hidden = false;
}

// Recomposición diferida: la vista previa (un fotograma) llega al instante; el video completo, después
function scheduleRecompose() {
  if (!ed.take) return;
  const v = $('#recdone video');
  v.pause();
  clearTimeout(ed.compT);
  if (!ed.compWait) {
    let done;
    ed.compWait = new Promise((r) => { done = r; });
    ed.compWait.done = done;
  }
  setBusy(0);
  const rev = (ed.compRev = (ed.compRev || 0) + 1);
  ed.compT = setTimeout(() => recompose(rev), 60);
}

function endCompose(rev) {
  if (rev !== ed.compRev) return;
  setBusy(null);
  const w = ed.compWait;
  ed.compWait = null;
  w?.done();
}

async function recompose(rev) {
  const token = ed.token;
  const stale = () => token !== ed.token || rev !== ed.compRev || !ed.open;
  const v = $('#recdone video');
  const style = { ...ed.style };
  const keyA = autoKey();
  try {
    const sc = await composeConfig(style);
    if (stale()) { sc.bgImg?.close(); return; }
    const s = await cwCall({ type: 'still', style: sc, t: Math.min(v.currentTime, ed.dur - 0.02) }, sc.bgImg ? [sc.bgImg] : []);
    if (stale()) { s.bmp?.close(); return; }
    showStill(s.bmp);
    // el video completo espera a que se dejen de mover los controles
    await wait(280);
    if (stale()) return;
    const rc = await composeConfig(style);
    if (stale()) { rc.bgImg?.close(); return; }
    const o = ed.orig;
    const vt = videoTrackOf(o);
    const norm = ed.audioNorm;
    // solo los bytes del audio viajan al worker (el original queda intacto para la próxima vez)
    const audio = { video: { hdlr: vt.hdlr, mediaHeader: vt.mediaHeader, dinf: vt.dinf, lang: vt.lang }, track: null, buffer: null, ...audioBytes(o) };
    const tr = [rc.bgImg, audio.buffer].filter(Boolean);
    const r = await cwCall({ type: 'render', style: rc, dur: durationOf(o), origin: originOf(o), audio }, tr, (p) => { if (!stale()) setBusy(p); });
    if (stale()) return;
    let parsed = { buffer: r.parsed.buffer, tracks: r.parsed.tracks };
    let full = new Blob([r.mp4], { type: 'video/mp4' });
    if (ed.audioNorm && ed.audioNorm !== norm) { parsed = withAudio(parsed, ed.audioNorm); full = null; }
    v.addEventListener('loadeddata', () => { if (!stale()) showStill(null); }, { once: true });
    setMedia(parsed, full, { compAuto: keyA });
    thumbs(ed.token);
  } catch (err) {
    if (err?.message === 'superseded' || stale()) return;
    showStill(null);
    toast('No se pudo recomponer: ' + (err?.message || err), 4200);
  } finally {
    endCompose(rev);
  }
}

// Guardar, GIF y compartir esperan a la recomposición en curso; false si el editor se cerró
async function composed() {
  while (ed.compWait) await ed.compWait;
  return ed.open;
}

/* panel «Estilo» */
function reflectStyle() {
  const pop = $('#edstyle');
  const st = ed.style, take = ed.take;
  if (!st) return;
  const fmt = !!FORMATS[st.format];
  for (const seg of $$('.seg[data-sk]', pop)) {
    for (const b of $$('button', seg)) b.classList.toggle('on', String(st[seg.dataset.sk]) === b.dataset.v);
  }
  for (const r of $$('input[type="range"][data-sk]', pop)) r.value = st[r.dataset.sk];
  for (const c of $$('input.switch[data-sk]', pop)) c.checked = !!st[c.dataset.sk];
  for (const b of $$('.bgsw button', pop)) {
    const v = b.dataset.v;
    if (BG_PRESETS[v]) b.style.setProperty('--sw', presetCss(v));
    else if (v === 'auto') b.style.setProperty('--sw', take.bgColor);
    else if (v === 'image') { b.classList.toggle('has', !!bgThumb); b.style.setProperty('--sw', bgThumb ? `url("${bgThumb}")` : ''); }
    b.classList.toggle('on', st.bg === v);
    // «Todos»: el fondo quedó pintado alrededor de cada panel en la captura; no se puede cambiar
    b.disabled = (v === 'blur' && take.kind !== 'screen') || (v === 'image' && !bgThumb) || (take.kind === 'all' && v !== st.bg);
  }
  for (const b of $$('[data-sk="format"] button', pop)) b.disabled = take.kind === 'all' && b.dataset.v !== 'original' && b.dataset.v !== take.opts.format;
  const nat = nativeQuality(take, st);
  for (const b of $$('[data-sk="quality"] button', pop)) b.title = +b.dataset.v === nat ? 'Nitidez 1:1 con la captura' : +b.dataset.v > nat ? 'Más píxeles que la captura: archivo mayor' : 'Reduce la captura';
  const show = (sel, on) => { for (const x of $$(sel, pop)) x.classList.toggle('off', !on); };
  show('.es-fmt', fmt);
  show('.es-radius', fmt && take.kind === 'screen');
  if (take.kind === 'all') $('[data-sk="margin"]', pop).closest('.row').classList.add('off');
  show('.es-cur', !!st.cursor);
  show('.es-keys', take.events.some((e) => e.k === 'k'));
  show('.es-cam', take.hasCam);
  if (!st.cam) show('.es-cam:not(label)', false);
}

function setStyle(k, v) {
  const st = ed.style;
  if (String(st[k]) === String(v)) return;
  const prevNat = nativeQuality(ed.take, st);
  st[k] = v;
  // la resolución sigue a la nitidez 1:1 mientras no se haya elegido a mano
  if (k === 'quality') ed.qualityPinned = true;
  else if (!ed.qualityPinned && (k === 'format' || k === 'margin') && +st.quality === prevNat) st.quality = String(nativeQuality(ed.take, st));
  if (k === 'tilt' && +v > 0 && +st.margin > 0.86) st.margin = 0.84;
  if (k === 'zoom') {
    const others = ed.zooms.filter((z) => !z.auto);
    const auto = ed.zooms.filter((z) => z.auto);
    if (+v <= 1) ed.zooms = others;
    else if (!auto.length) ed.zooms = [...others, ...autoZooms(ed.take, +v, ed.dur)];
    else { for (const z of auto) z.scale = +v; }
    ed.selZoom = -1;
    renderTimeline();
  }
  reflectStyle();
  scheduleRecompose();
}

function initStylePanel() {
  const pop = $('#edstyle');
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('.seg[data-sk] button, .bgsw button');
    if (!b || b.disabled || !ed.style) return;
    setStyle(b.closest('[data-sk]').dataset.sk, b.dataset.v);
  });
  pop.addEventListener('change', (e) => {
    const x = e.target.closest('[data-sk]');
    if (!x || !ed.style) return;
    setStyle(x.dataset.sk, x.type === 'checkbox' ? x.checked : x.value);
  });
}


function markDirty() {
  const card = $('#recdone');
  ed.saved = false;
  ed.rev = (ed.rev || 0) + 1;
  const d = $('[data-a="discard"]', card);
  d.textContent = 'Descartar';
  d.classList.remove('danger');
  if (ed.rendered && ed.rendered.key !== edKey()) {
    if (ed.rendered.url) URL.revokeObjectURL(ed.rendered.url);
    ed.rendered = null;
  }
  if (ed.take && autoKey() !== ed.compAuto) scheduleRecompose();
  setRange();
  renderTimeline();
}

function setRange() {
  const card = $('#recdone');
  card.style.setProperty('--a', ed.a);
  card.style.setProperty('--b', ed.b);
  const a = ed.a * ed.dur, b = ed.b * ed.dur;
  const segs = edSegs();
  const out = outDuration(segs);
  $('.rd-time', card).textContent = `${fmtT(a)}–${fmtT(b)} · ${out.toFixed(1)} s`;
  const empty = out < 0.05;
  if (!ed.renderBusy) $('[data-a="save"]', card).disabled = empty;
  if (!ed.gifBusy) $('[data-a="gif"]', card).disabled = empty;
  $('[data-a="share"]', card).disabled = empty;
}

function renderTimeline() {
  const card = $('#recdone');
  const layer = $('.rd-layer', card);
  if (!layer || !ed.open || !ed.dur) return;
  const w = ed.trimW || $('.rd-trim', card).clientWidth || 500;
  const parts = [];
  if (ed.speedOn) {
    ed.idle.forEach((r, i) => {
      const l = (r.a / ed.dur) * 100, wd = ((r.b - r.a) / ed.dur) * 100;
      const narrow = (wd / 100) * w < 34;
      const tip = r.on ? 'Dejar a velocidad normal' : `Acelerar ${SPEED}×`;
      parts.push(`<div class="rd-idle${r.on ? '' : ' off'}${narrow ? ' narrow' : ''}" data-idle="${i}" style="left:${l}%;width:${wd}%"><span title="${tip}">${SPEED}×</span></div>`);
    });
  }
  ed.cuts.forEach((c, i) => {
    const l = (c.a / ed.dur) * 100, wd = ((c.b - c.a) / ed.dur) * 100;
    parts.push(`<div class="rd-cut${i === ed.selCut ? ' sel' : ''}" data-cut="${i}" style="left:${l}%;width:${wd}%"><i class="rd-ch l"></i><i class="rd-ch r"></i><button class="rd-cx" title="Quitar corte">×</button></div>`);
  });
  (ed.zooms || []).forEach((z, i) => {
    const l = (z.a / ed.dur) * 100, wd = ((z.b - z.a) / ed.dur) * 100;
    const narrow = (wd / 100) * w < 42;
    parts.push(`<div class="rd-zm${z.auto ? ' auto' : ''}${i === ed.selZoom ? ' sel' : ''}${narrow ? ' narrow' : ''}" data-zm="${i}" style="left:${l}%;width:${wd}%"><i class="rd-zh l"></i><i class="rd-zh r"></i><button class="rd-zsc" title="Cambiar intensidad de zoom">${z.scale.toFixed(2).replace(/\.?0+$/, '')}×</button><button class="rd-zx" title="Quitar zoom">×</button></div>`);
  });
  ed.marks.forEach((m, i) => {
    parts.push(`<i class="rd-mk" data-mk="${i}" title="Marcador ${i + 1} (${fmtT(m)})" style="left:${(m / ed.dur) * 100}%"></i>`);
  });
  layer.innerHTML = parts.join('');
  syncZoomUi();
}

function syncZoomUi() {
  const card = $('#recdone');
  const prev = $('.rd-preview', card);
  const stageEl = $('.rd-stage', card);
  const dot = $('.rd-zdot', card);
  const btn = $('[data-a="zoom"]', card);
  if (btn) btn.classList.toggle('on', mz().length > 0);
  const z = ed.selZoom >= 0 && !ed.zooms?.[ed.selZoom]?.auto ? ed.zooms?.[ed.selZoom] : null;
  prev.classList.toggle('pick-focus', !!z);
  if (!z) { dot.hidden = true; return; }
  const v = $('video', card);
  const vw = v.videoWidth || 100, vh = v.videoHeight || 100;
  const az = zoomAt(mz(), v.currentTime);
  const { sx, sy, sw, sh } = zoomCrop(az, vw, vh);
  // Proyecta el foco fuente (z.x, z.y) al punto exacto visible dentro de .rd-stage
  const vx = Math.min(1, Math.max(0, (z.x * vw - sx) / Math.max(1, sw)));
  const vy = Math.min(1, Math.max(0, (z.y * vh - sy) / Math.max(1, sh)));
  dot.hidden = false;
  dot.style.transform = `translate3d(${(vx * stageEl.clientWidth).toFixed(1)}px, ${(vy * stageEl.clientHeight).toFixed(1)}px, 0)`;
}

function addEditorZoom() {
  if (!ed.open || !ed.dur) return;
  const v = $('#recdone video');
  const A = ed.a * ed.dur, B = ed.b * ed.dur;
  const span = Math.min(1.8, Math.max(0.4, (B - A) * 0.45));
  const mid = Math.min(B, Math.max(A, v.currentTime));
  const a = Math.max(A, Math.min(mid - span * 0.35, B - span));
  const b = Math.min(B, a + span);
  if (b - a < 0.25) return;
  ed.zooms.push({ a, b, scale: 1.65, x: 0.5, y: 0.5 });
  ed.selCut = -1;
  ed.selZoom = ed.zooms.length - 1;
  markDirty();
  seekTo(v, a + (b - a) * 0.45);
  if (mz().length === 1) toast('Zoom añadido · clic en el video para fijar el foco');
}

function removeZoom(i) {
  if (!ed.zooms || i < 0 || i >= ed.zooms.length) return;
  ed.zooms.splice(i, 1);
  ed.selZoom = -1;
  markDirty();
}

const ZOOM_STEPS = [1.5, 1.75, 2.2];
function cycleZoomScale(i) {
  const z = ed.zooms?.[i];
  if (!z) return;
  const next = ZOOM_STEPS.find((s) => s > z.scale + 0.05) || ZOOM_STEPS[0];
  z.scale = next;
  ed.selZoom = i;
  markDirty();
}

function mergeCuts(selObj = null) {
  const sorted = ed.cuts.map((c) => ({ a: c.a, b: c.b, sel: c === selObj })).sort((p, q) => p.a - q.a);
  const out = [];
  for (const x of sorted) {
    const l = out.at(-1);
    if (l && x.a <= l.b + 0.01) { l.b = Math.max(l.b, x.b); l.sel ||= x.sel; } else out.push(x);
  }
  const idx = out.findIndex((x) => x.sel);
  ed.cuts = out.map(({ a, b }) => ({ a, b }));
  ed.selCut = selObj ? idx : -1;
}

function removeCut(i) {
  if (i < 0 || i >= ed.cuts.length) return;
  ed.cuts.splice(i, 1);
  ed.selCut = -1;
  markDirty();
}

function addEditorCut() {
  if (!ed.open) return;
  const v = $('#recdone video');
  const A = ed.a * ed.dur, B = ed.b * ed.dur;
  let c = cutAround(v.currentTime, ed.marks, ed.dur);
  c = { a: Math.max(A, c.a), b: Math.min(B, c.b) };
  if (c.b - c.a < 0.1) {
    const mid = Math.min(B, Math.max(A, v.currentTime));
    const a = Math.max(A, Math.min(mid - 0.5, B - Math.min(1, (B - A) * 0.5)));
    c = { a, b: Math.min(B, a + Math.min(1, (B - A) * 0.5)) };
  }
  if (c.b - c.a < 0.08) return;
  const res = addCut(ed.cuts, c);
  ed.cuts = res.cuts;
  ed.selCut = res.index;
  markDirty();
  const segs = edSegs();
  if (segs.length && !segs.some((s) => v.currentTime >= s.s0 && v.currentTime < s.s1)) {
    const next = segs.find((s) => s.s0 >= v.currentTime) || segs[0];
    seekTo(v, next.s0);
  }
}

function toggleSpeed() {
  if (!ed.open || !ed.idle.length) return;
  if (!ed.speedOn && ed.idle.every((r) => !r.on)) for (const r of ed.idle) r.on = true;
  ed.speedOn = !ed.speedOn;
  $('#recdone [data-a="speed"]').classList.toggle('on', ed.speedOn);
  markDirty();
}

// Miniaturas de la tira: se dibujan una a una sin bloquear y cubren el ancho exacto sin recortes
async function thumbs(token) {
  const cv = $('#recdone .rd-strip');
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  ed.thumbsW = r.width;
  const k = devicePixelRatio || 1;
  cv.width = Math.max(1, Math.round(r.width * k));
  cv.height = Math.max(1, Math.round(r.height * k));
  const g = cv.getContext('2d');
  const t = videoTrackOf(ed.parsed);
  const tw = (r.height * t.width) / t.height;
  const n = Math.max(1, Math.round(r.width / tw));
  const cellW = cv.width / n;
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = ed.url;
  await new Promise((res) => { v.onloadeddata = res; v.onerror = res; });
  for (let i = 0; i < n; i++) {
    if (token !== ed.token) break;
    v.currentTime = Math.min(ed.dur - 0.05, ((i + 0.5) * ed.dur) / n);
    await new Promise((res) => { v.onseeked = res; setTimeout(res, 800); });
    if (token !== ed.token) break;
    const x0 = Math.round(i * cellW);
    const x1 = Math.round((i + 1) * cellW);
    g.drawImage(v, x0, 0, Math.max(1, x1 - x0), cv.height);
  }
  v.removeAttribute('src');
  v.load();
}

function edLoop() {
  cancelAnimationFrame(ed.raf);
  const card = $('#recdone');
  const v = $('video', card);
  const head = $('.rd-head', card);
  const trim = $('.rd-trim', card);
  const play = $('.rd-play use', card);
  // ancho de la tira medido fuera del bucle: el rAF solo escribe, nunca fuerza layout
  if (!ed.ro) {
    ed.trimW = trim.clientWidth;
    ed.ro = new ResizeObserver(([e]) => {
      ed.trimW = e.contentRect.width;
      if (!ed.open) return;
      renderTimeline();
      if (Math.abs(ed.trimW - (ed.thumbsW || 0)) > 12) {
        clearTimeout(ed.thumbsT);
        const tok = ed.token;
        ed.thumbsT = setTimeout(() => { if (ed.open && tok === ed.token) thumbs(tok); }, 140);
      }
    });
    ed.ro.observe(trim);
  }
  let wasPaused = null;
  const tick = () => {
    if (!ed.open) return;
    if (!v.paused && !ed.scrub) {
      const segs = edSegs();
      if (!segs.length) {
        v.pause();
      } else {
        const t = v.currentTime;
        const cur = segs.find((s) => t >= s.s0 - 0.02 && t < s.s1 - 0.015);
        if (!cur) {
          const next = segs.find((s) => s.s0 >= t - 0.015) || segs[0];
          v.currentTime = next.s0;
          if (v.playbackRate !== next.speed) v.playbackRate = next.speed;
          v.muted = next.speed !== 1;
        } else {
          if (v.playbackRate !== cur.speed) v.playbackRate = cur.speed;
          v.muted = cur.speed !== 1;
        }
      }
    }
    head.style.transform = `translate3d(${(v.currentTime / ed.dur) * ed.trimW}px, 0, 0)`;
    if (ed.zooms?.length) {
      const z = zoomAt(mz(), v.currentTime);
      if (z.scale > 1.001) {
        const vw = v.videoWidth || 100, vh = v.videoHeight || 100;
        const { sx, sy, sw, sh } = zoomCrop(z, vw, vh);
        const cx = (sx + sw / 2) / vw, cy = (sy + sh / 2) / vh;
        v.style.transform = `scale(${z.scale.toFixed(4)}) translate3d(${((0.5 - cx) * 100).toFixed(3)}%, ${((0.5 - cy) * 100).toFixed(3)}%, 0)`;
      } else if (v.style.transform) {
        v.style.transform = '';
      }
      if (ed.selZoom >= 0) syncZoomUi();
    } else if (v.style.transform) {
      v.style.transform = '';
    }
    if (wasPaused !== v.paused) { wasPaused = v.paused; play.setAttribute('href', v.paused ? '#i-play' : '#i-pause'); }
    ed.raf = requestAnimationFrame(tick);
  };
  ed.raf = requestAnimationFrame(tick);
}

// Busca sin atascar: si ya hay una búsqueda en curso, se guarda solo la última posición pedida
function seekTo(v, t) {
  if (v.seeking) { ed.pendingSeek = t; return; }
  v.currentTime = t;
  v.onseeked = () => { if (ed.pendingSeek != null) { const n = ed.pendingSeek; ed.pendingSeek = null; v.currentTime = n; } };
}

function togglePlay() {
  const v = $('#recdone video');
  if (v.paused) {
    const segs = edSegs();
    if (!segs.length) return;
    const t = v.currentTime;
    let cur = segs.find((s) => t >= s.s0 - 0.02 && t < s.s1 - 0.04);
    if (!cur) { cur = segs.find((s) => s.s0 >= t) || segs[0]; v.currentTime = cur.s0; }
    v.playbackRate = cur.speed;
    v.muted = cur.speed !== 1;
    v.play().catch(() => {});
  } else v.pause();
}

// El video con el recorte simple (incluidos cortes pegados a A o B: instantáneo y sin recodificar)
function editedBlob() {
  const segs = edSegs();
  const s0 = segs[0]?.s0 ?? ed.a * ed.dur;
  const s1 = segs[0]?.s1 ?? ed.b * ed.dur;
  if (s0 <= ed.dur * 0.0005 && s1 >= ed.dur * 0.9995) return ed.full;
  const key = `${s0.toFixed(4)}:${s1.toFixed(4)}`;
  if (ed.cut?.key === key) return ed.cut.blob;
  const blob = new Blob([writeMp4(ed.parsed, s0, s1)], { type: 'video/mp4' });
  if (ed.cut?.url) URL.revokeObjectURL(ed.cut.url);
  ed.cut = { key, blob, url: null };
  return blob;
}

function editedUrl() {
  const segs = edSegs();
  if (needsRender(segs, mz())) return ed.rendered?.key === edKey() ? (ed.rendered.url ||= URL.createObjectURL(ed.rendered.blob)) : null;
  const blob = editedBlob();
  if (blob === ed.full) return ed.url;
  return (ed.cut.url ||= URL.createObjectURL(blob));
}

function stopRender() {
  const cancel = ed.renderJob?.cancel;
  ed.renderWorker?.terminate();
  ed.renderWorker = null;
  ed.renderJob = null;
  ed.renderBusy = false;
  cancel?.();
}

function ensureRendered(onProgress) {
  const key = edKey();
  if (ed.rendered?.key === key) return Promise.resolve(ed.rendered);
  if (ed.renderJob?.key === key) {
    if (onProgress) ed.renderJob.listeners.push(onProgress);
    return ed.renderJob.promise;
  }
  stopRender();
  const segs = edSegs();
  const token = ed.token;
  const listeners = onProgress ? [onProgress] : [];
  const w = new Worker('render-worker.js', { type: 'module' });
  ed.renderWorker = w;
  ed.renderBusy = true;
  let cancelFn = null;
  const promise = new Promise((resolve, reject) => {
    let settled = false;
    cancelFn = () => { if (!settled) { settled = true; reject(new Error('Cancelado')); } };
    const finish = (err, done) => {
      if (settled) return;
      settled = true;
      if (ed.renderWorker === w) {
        ed.renderWorker = null;
        ed.renderJob = null;
        ed.renderBusy = false;
      }
      w.terminate();
      if (err || token !== ed.token) { reject(new Error(err || 'Cancelado')); return; }
      const blob = new Blob([done.mp4], { type: 'video/mp4' });
      if (ed.rendered?.url) URL.revokeObjectURL(ed.rendered.url);
      ed.rendered = { key, blob, parsed: done.parsed, duration: done.duration, audioDropped: !!done.audioDropped, url: null };
      resolve(ed.rendered);
    };
    w.onerror = (e) => { e.preventDefault(); finish(e.message || 'error interno'); };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.progress != null) { for (const fn of listeners) fn(m.progress); return; }
      finish(m.error, m.done);
    };
    const copy = ed.parsed.buffer.slice(0);
    w.postMessage({ buffer: copy, tracks: ed.parsed.tracks, origin: originOf(ed.parsed), segments: segs, zooms: mz(), mblur: !!recOpts().mblur }, [copy]);
  });
  ed.renderJob = { key, promise, listeners, cancel: cancelFn };
  return promise;
}

async function saveVideo() {
  const card = $('#recdone');
  const saveBtn = $('[data-a="save"]', card);
  if (ed.compWait) {
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Componiendo…';
    const ok = await composed();
    saveBtn.disabled = false;
    saveBtn.textContent = 'Guardar video';
    if (!ok) return;
  }
  const segs = edSegs();
  if (!segs.length) return;
  let blob, audioDropped = false;
  const rev = ed.rev || 0;
  if (needsRender(segs, mz())) {
    const token = ed.token;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Procesando 0 %';
    try {
      const r = await ensureRendered((p) => { if (token === ed.token && rev === ed.rev && ed.open) saveBtn.textContent = `Procesando ${Math.round(p * 100)} %`; });
      if (token !== ed.token || !ed.open) return;
      if (rev !== ed.rev) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar video';
        return;
      }
      blob = r.blob;
      audioDropped = !!r.audioDropped;
    } catch (err) {
      if (token === ed.token && ed.open) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar video';
        toast('No se pudo procesar: ' + (err?.message || err));
      }
      return;
    }
    saveBtn.disabled = false;
  } else {
    try { blob = editedBlob(); }
    catch (err) { toast('No se pudo recortar: ' + (err?.message || err)); return; }
  }
  download(blob, ed.name);
  ed.saved = true;
  if (audioDropped) toast('Video guardado sin audio (el códec de audio no se pudo recodificar)', 4200);
  saveBtn.textContent = 'Guardado';
  $('[data-a="discard"]', card).textContent = 'Cerrar';
  $('[data-a="discard"]', card).classList.remove('danger');
  setTimeout(() => { if (ed.open && !ed.renderBusy) saveBtn.textContent = 'Guardar video'; }, 1600);
}

/* Compartir: hoja de macOS (Mensajes, AirDrop, Mail…), fotograma al portapapeles o arrastrar */
async function shareMenu(anchor) {
  if (ed.compWait) { anchor.disabled = true; const ok = await composed(); anchor.disabled = false; if (!ok) return; }
  const v = $('#recdone video');
  const items = [];
  const segs = edSegs();
  const key = edKey();
  const shareVideo = async () => {
    if (!needsRender(segs, mz())) { shareFiles([new File([editedBlob()], ed.name, { type: 'video/mp4' })]); return; }
    if (ed.rendered?.key === key) {
      if (ed.rendered.audioDropped) toast('Video sin audio (el códec de audio no se pudo recodificar)', 4200);
      shareFiles([new File([ed.rendered.blob], ed.name, { type: 'video/mp4' })]);
      return;
    }
    const saveBtn = $('#recdone [data-a="save"]');
    const token = ed.token;
    const rev = ed.rev || 0;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Procesando 0 %';
    try {
      const r = await ensureRendered((p) => { if (token === ed.token && rev === ed.rev && ed.open) saveBtn.textContent = `Procesando ${Math.round(p * 100)} %`; });
      if (token !== ed.token || !ed.open) return;
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar video';
      if (rev !== ed.rev) return;
      if (r.audioDropped) toast('Video sin audio (el códec de audio no se pudo recodificar)', 4200);
      try { await navigator.share({ files: [new File([r.blob], ed.name, { type: 'video/mp4' })] }); }
      catch (err) {
        if (err?.name === 'NotAllowedError') toast('Video listo: pulsa Compartir de nuevo');
        else if (err?.name !== 'AbortError') toast('No se pudo compartir: ' + (err?.message || err));
      }
    } catch (err) {
      if (token === ed.token && ed.open) { saveBtn.disabled = false; saveBtn.textContent = 'Guardar video'; toast('No se pudo procesar: ' + (err?.message || err)); }
    }
  };
  if (navigator.canShare?.({ files: [new File([''], 'x.mp4', { type: 'video/mp4' })] })) {
    items.push({ text: 'Compartir video…', run: shareVideo });
    if (ed.gif && ed.gif.key === key) {
      items.push({ text: 'Compartir GIF…', run: () => shareFiles([new File([ed.gif.blob], ed.gif.name, { type: 'image/gif' })]) });
    }
    items.push('-');
  }
  items.push({ text: 'Copiar fotograma', run: () => frameShot(v, true) });
  items.push({ text: 'Guardar fotograma', run: () => frameShot(v, false) });
  showMenu(anchor, items);
}

async function shareFiles(files) {
  try { await navigator.share({ files }); }
  catch (err) { if (err?.name !== 'AbortError') toast('No se pudo compartir: ' + (err?.message || err)); }
}

// El fotograma que se ve en la vista previa, a resolución completa del video
async function frameShot(v, copy) {
  const t = videoTrackOf(ed.parsed);
  const shotTime = v.currentTime;
  const shotName = ed.name.replace(/\.mp4$/, `-${shotTime.toFixed(1).replace('.', '_')}s.png`);
  const cv = new OffscreenCanvas(t.width, t.height);
  const g = cv.getContext('2d');
  const z = zoomAt(mz(), shotTime);
  if (z.scale > 1.001) {
    const { sx, sy, sw, sh } = zoomCrop(z, t.width, t.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(v, sx, sy, sw, sh, 0, 0, t.width, t.height);
  } else {
    g.drawImage(v, 0, 0, t.width, t.height);
  }
  const blob = await cv.convertToBlob({ type: 'image/png' });
  if (!copy) { download(blob, shotName); return; }
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Fotograma copiado'); }
  catch { download(blob, shotName); toast('No se pudo copiar: se descargó'); }
}

function stopGif() {
  ed.gifWorker?.terminate();
  ed.gifWorker = null;
  ed.gifBusy = false;
}

async function exportGif(btn) {
  if (ed.gifBusy) return;
  if (ed.compWait) {
    ed.gifBusy = true;
    btn.disabled = true;
    const ok = await composed();
    ed.gifBusy = false;
    btn.disabled = false;
    if (!ok) return;
  }
  const segs = edSegs();
  if (!segs.length) return;
  ed.gifBusy = true; // antes de cualquier await: un doble clic no lanza dos exportaciones
  const token = ed.token;
  const rev = ed.rev || 0;
  const key = edKey();
  const name = ed.name ? ed.name.replace(/\.mp4$/, '.gif') : fileName('video', 'gif');
  btn.disabled = true;
  btn.textContent = 'GIF 0 %';
  let srcParsed = ed.parsed;
  let a = segs[0].s0, b = segs[0].s1;
  let pBase = 0, pSpan = 1;
  if (needsRender(segs, mz())) {
    pBase = 0.4; pSpan = 0.6;
    try {
      const r = await ensureRendered((p) => { if (token === ed.token && rev === ed.rev && ed.open) btn.textContent = `GIF ${Math.round(p * 40)} %`; });
      if (token !== ed.token || !ed.open) return;
      if (rev !== ed.rev) { ed.gifBusy = false; btn.disabled = false; btn.textContent = 'GIF'; return; }
      srcParsed = r.parsed;
      a = 0;
      b = r.duration;
    } catch (err) {
      if (token === ed.token && ed.open) { ed.gifBusy = false; btn.disabled = false; btn.textContent = 'GIF'; toast('No se pudo crear el GIF: ' + (err?.message || err)); }
      return;
    }
  }
  const t = videoTrackOf(srcParsed);
  const config = decoderConfig(t);
  if (!config || !window.VideoDecoder || !(await VideoDecoder.isConfigSupported(config).catch(() => ({}))).supported) {
    if (token === ed.token) {
      ed.gifBusy = false;
      btn.disabled = false;
      btn.textContent = 'GIF';
      toast('Este navegador no puede generar GIF');
    }
    return;
  }
  if (token !== ed.token || !ed.open) return;
  if (rev !== ed.rev) { ed.gifBusy = false; btn.disabled = false; btn.textContent = 'GIF'; return; }
  const k = Math.min(1, 720 / Math.max(t.width, t.height));
  const outW = Math.max(2, Math.round((t.width * k) / 2) * 2);
  const outH = Math.max(2, Math.round((t.height * k) / 2) * 2);
  const samples = videoSamples(srcParsed, a, b);
  const w = new Worker('gif-worker.js');
  ed.gifWorker = w;
  const finish = (err, blob) => {
    if (ed.gifWorker !== w) return; // se canceló (editor cerrado o nueva grabación)
    stopGif();
    btn.disabled = false;
    btn.textContent = 'GIF';
    if (token !== ed.token || !ed.open) return;
    if (rev !== ed.rev) { toast('La edición cambió: pulsa GIF de nuevo'); return; }
    if (err) { toast('No se pudo crear el GIF: ' + err); return; }
    download(blob, name);
    ed.gif = { blob, name, key };
    toast(`GIF guardado · ${(blob.size / 1048576).toFixed(1)} MB`);
  };
  w.onerror = (e) => { e.preventDefault(); finish(e.message || 'error interno'); };
  w.onmessage = (e) => {
    const m = e.data;
    if (m.progress != null) { if (ed.gifWorker === w) btn.textContent = `GIF ${Math.round((pBase + m.progress * pSpan) * 100)} %`; return; }
    finish(m.error, m.done);
  };
  w.postMessage({ config, samples, start: a, end: b, outW, outH, fps: 20 }, samples.map((s) => s.data));
}

function initEditor() {
  const card = $('#recdone');
  const v = $('video', card);
  const trim = $('.rd-trim', card);
  trim.addEventListener('pointerdown', (e) => {
    if (!ed.open) return;
    const cx = e.target.closest('.rd-cx');
    if (cx) { e.preventDefault(); removeCut(+cx.parentElement.dataset.cut); return; }
    const zx = e.target.closest('.rd-zx');
    if (zx) { e.preventDefault(); removeZoom(+zx.parentElement.dataset.zm); return; }
    const zsc = e.target.closest('.rd-zsc');
    if (zsc) { e.preventDefault(); cycleZoomScale(+zsc.parentElement.dataset.zm); return; }
    const idSp = e.target.closest('.rd-idle span');
    if (idSp) {
      e.preventDefault();
      const idx = +idSp.parentElement.dataset.idle;
      ed.idle[idx].on = !ed.idle[idx].on;
      markDirty();
      return;
    }
    const mk = e.target.closest('.rd-mk');
    if (mk) {
      e.preventDefault();
      const t = Math.min(ed.b * ed.dur, Math.max(ed.a * ed.dur, ed.marks[+mk.dataset.mk]));
      v.pause();
      seekTo(v, t);
      return;
    }
    e.preventDefault();
    trim.setPointerCapture(e.pointerId);
    const cutEl = e.target.closest('.rd-cut');
    const zmEl = e.target.closest('.rd-zm');
    const h = e.target.closest('.rd-h');
    let mode = 'seek';
    let cutObj = null, zmObj = null, startT = 0, origA = 0, origB = 0;
    const r = trim.getBoundingClientRect();
    if (h) {
      mode = h.classList.contains('l') ? 'a' : 'b';
      ed.selCut = -1; ed.selZoom = -1;
    } else if (zmEl) {
      const idx = +zmEl.dataset.zm;
      ed.selZoom = idx; ed.selCut = -1;
      zmObj = ed.zooms[idx];
      origA = zmObj.a; origB = zmObj.b;
      startT = ((e.clientX - r.left) / r.width) * ed.dur;
      const zh = e.target.closest('.rd-zh');
      mode = zh ? (zh.classList.contains('l') ? 'zm-l' : 'zm-r') : 'zm-move';
      renderTimeline();
    } else if (cutEl) {
      const idx = +cutEl.dataset.cut;
      ed.selCut = idx; ed.selZoom = -1;
      cutObj = ed.cuts[idx];
      origA = cutObj.a; origB = cutObj.b;
      startT = ((e.clientX - r.left) / r.width) * ed.dur;
      const ch = e.target.closest('.rd-ch');
      mode = ch ? (ch.classList.contains('l') ? 'cut-l' : 'cut-r') : 'cut-move';
      renderTimeline();
    } else {
      ed.selCut = -1; ed.selZoom = -1;
      renderTimeline();
    }
    const gap = Math.min(0.5, ed.dur / 2) / ed.dur;
    const resume = !v.paused;
    ed.scrub = true;
    v.pause();
    card.classList.toggle('trimming', mode === 'a' || mode === 'b');
    const move = (ev) => {
      const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const t = f * ed.dur;
      let at = t;
      if (mode !== 'seek') ed.rev = (ed.rev || 0) + 1;
      if (mode === 'a') { ed.a = Math.min(f, ed.b - gap); at = ed.a * ed.dur; setRange(); }
      else if (mode === 'b') { ed.b = Math.max(f, ed.a + gap); at = ed.b * ed.dur; setRange(); }
      else if (mode === 'cut-l') { cutObj.a = Math.min(cutObj.b - 0.1, Math.max(0, t)); at = cutObj.a; setRange(); renderTimeline(); }
      else if (mode === 'cut-r') { cutObj.b = Math.max(cutObj.a + 0.1, Math.min(ed.dur, t)); at = cutObj.b; setRange(); renderTimeline(); }
      else if (mode === 'cut-move') {
        const w = origB - origA;
        const na = Math.min(ed.dur - w, Math.max(0, origA + (t - startT)));
        cutObj.a = na; cutObj.b = na + w;
        at = na;
        setRange(); renderTimeline();
      } else if (mode === 'zm-l') {
        zmObj.a = Math.min(zmObj.b - 0.25, Math.max(0, t));
        at = zmObj.a + (zmObj.b - zmObj.a) * 0.35;
        renderTimeline();
      } else if (mode === 'zm-r') {
        zmObj.b = Math.max(zmObj.a + 0.25, Math.min(ed.dur, t));
        at = zmObj.a + (zmObj.b - zmObj.a) * 0.65;
        renderTimeline();
      } else if (mode === 'zm-move') {
        const w = origB - origA;
        const na = Math.min(ed.dur - w, Math.max(0, origA + (t - startT)));
        zmObj.a = na; zmObj.b = na + w;
        at = na + w * 0.5;
        renderTimeline();
      } else {
        at = Math.min(ed.b * ed.dur, Math.max(ed.a * ed.dur, t));
      }
      seekTo(v, at);
    };
    if (mode !== 'cut-move' && mode !== 'zm-move') move(e);
    trim.onpointermove = move;
    trim.onpointerup = trim.onpointercancel = () => {
      trim.onpointermove = null;
      ed.scrub = false;
      card.classList.remove('trimming');
      if (mode.startsWith('cut')) { mergeCuts(cutObj); markDirty(); }
      else if (mode !== 'seek') markDirty();
      ed.pendingSeek = null; // que un seek en vuelo no devuelva el cabezal al final tras recortar
      v.onseeked = null;
      if (mode === 'b') v.currentTime = ed.a * ed.dur;
      if (resume && !mode.startsWith('cut') && !mode.startsWith('zm')) v.play().catch(() => {});
      else if (mode === 'a' || mode === 'b') v.play().catch(() => {});
    };
  });
  // Si el navegador alcanza el final antes del siguiente rAF, reiniciar bucle desde el primer tramo
  v.addEventListener('ended', () => {
    if (!ed.open || ed.scrub) return;
    const segs = edSegs();
    if (!segs.length) return;
    v.currentTime = segs[0].s0;
    v.playbackRate = segs[0].speed;
    v.muted = segs[0].speed !== 1;
    v.play().catch(() => {});
  });
  // arrastrar el video (con su recorte o edición) a Finder, Mensajes, Slack…
  v.addEventListener('dragstart', (e) => {
    if (!ed.open) { e.preventDefault(); return; }
    const u = editedUrl();
    if (!u) {
      e.preventDefault();
      toast('Preparando video editado…');
      ensureRendered().then((r) => {
        if (!ed.open) return;
        toast(r.audioDropped ? 'Video listo sin audio (códec no compatible) · arrastra de nuevo' : 'Video editado listo para arrastrar', r.audioDropped ? 4200 : 2200);
      }).catch(() => {});
      return;
    }
    if (ed.rendered?.key === edKey() && ed.rendered.audioDropped) {
      toast('Video sin audio (el códec de audio no se pudo recodificar)', 4200);
    }
    try {
      e.dataTransfer.setData('DownloadURL', `video/mp4:${ed.name}:${new URL(u, location.href).href}`);
      e.dataTransfer.effectAllowed = 'copy';
    } catch { e.preventDefault(); }
  });
  $('.rd-play', card).addEventListener('click', togglePlay);
  v.addEventListener('click', (e) => {
    if (ed.open && ed.selZoom >= 0 && ed.zooms?.[ed.selZoom] && !ed.zooms[ed.selZoom].auto) {
      const r = $('.rd-stage', card).getBoundingClientRect();
      const ux = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)));
      const uy = Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)));
      // Mapea el punto visible clicado (incluso con zoom activo) a la coordenada fuente exacta
      const vw = v.videoWidth || 100, vh = v.videoHeight || 100;
      const az = zoomAt(mz(), v.currentTime);
      const { sx, sy, sw, sh } = zoomCrop(az, vw, vh);
      const z = ed.zooms[ed.selZoom];
      z.x = Math.min(1, Math.max(0, (sx + ux * sw) / vw));
      z.y = Math.min(1, Math.max(0, (sy + uy * sh) / vh));
      markDirty();
      return;
    }
    togglePlay();
  });
  trim.addEventListener('click', (e) => {
    if (!ed.open || e.detail !== 0) return; // activación por teclado (Enter / Espacio)
    const zx = e.target.closest('.rd-zx');
    if (zx) { removeZoom(+zx.parentElement.dataset.zm); return; }
    const zsc = e.target.closest('.rd-zsc');
    if (zsc) {
      const idx = +zsc.parentElement.dataset.zm;
      cycleZoomScale(idx);
      trim.querySelector(`.rd-zm[data-zm="${idx}"] .rd-zsc`)?.focus();
      return;
    }
    const cx = e.target.closest('.rd-cx');
    if (cx) { removeCut(+cx.parentElement.dataset.cut); }
  });
  card.addEventListener('click', (e) => {
    const tool = e.target.closest('.rd-tool');
    if (tool && ed.open) {
      if (tool.dataset.a === 'cut') addEditorCut();
      else if (tool.dataset.a === 'zoom') addEditorZoom();
      else if (tool.dataset.a === 'speed') toggleSpeed();
      else if (tool.dataset.a === 'style' && ed.style) { reflectStyle(); openPopover($('#edstyle'), tool); }
      return;
    }
    const b = e.target.closest('.rd-btn');
    if (!b || !ed.open) return;
    if (b.dataset.a === 'save') saveVideo();
    else if (b.dataset.a === 'gif') exportGif(b);
    else if (b.dataset.a === 'share') shareMenu(b);
    else if (b.dataset.a === 'discard') {
      if (ed.saved || b.classList.contains('danger')) { closeEditor(); return; }
      b.classList.add('danger');
      b.textContent = '¿Descartar?';
      clearTimeout(ed.confirmT);
      const token = ed.token;
      ed.confirmT = setTimeout(() => { if (ed.open && !ed.saved && token === ed.token) { b.classList.remove('danger'); b.textContent = 'Descartar'; } }, 2600);
    }
  });
}

/* ---------- modo preciso ---------- */

async function openPrecise(p) {
  if (!ext) return toast('El modo preciso funciona dentro de la extensión');
  const url = p.url || S.url;
  if (!url) return toast('Primero abre una dirección');
  const d = deviceOf(p);
  const id = identity(d, MAJOR);
  const cfg = frameConfig(p);
  const r = await send({
    type: 'precise',
    p: {
      url, vw: p.L.vw, vh: p.L.vh, sw: cfg.sw, sh: cfg.sh, dpr: d.dpr, land: p.land,
      ua: id.ua, platform: id.platform, uaData: id.uaData,
      mobile: d.os === 'ios' || d.os === 'android', touchDevice: cfg.touchDevice,
      touch: S.touch, net: S.net, cpu: +S.cpu, scheme: S.scheme,
      lang: S.lang || null, tz: S.tz || null, vision: S.vision, geo: cfg.geo, env: cfg.env,
      availW: screen.availWidth, availH: screen.availHeight,
    },
  });
  if (r?.error) toast('Modo preciso: ' + r.error);
}

/* ---------- popovers y menús ---------- */


function shotMenu(p, anchor) {
  setActive(p);
  showMenu(anchor, [
    { text: 'Editar en Estudio…', run: () => openCaptureStudio(p, true) },
    { text: 'Página completa (scroll)…', run: () => captureFullPage(p) },
    '-',
    { text: 'Descargar con marco', run: () => shoot(p, true, false) },
    { text: 'Descargar solo pantalla', run: () => shoot(p, false, false) },
    '-',
    { text: 'Copiar con marco', run: () => shoot(p, true, true) },
    { text: 'Copiar solo pantalla', run: () => shoot(p, false, true) },
  ]);
}

function saveDevicePrompt(p, anchor) {
  const name = el('input', { type: 'text', value: `Mi dispositivo ${p.cw}×${p.ch}`, maxLength: 40 });
  const os = el('select');
  os.append(el('option', { value: 'android', textContent: 'Android' }), el('option', { value: 'ios', textContent: 'iOS' }));
  const cancel = el('button', { type: 'button', textContent: 'Cancelar' });
  const ok = el('button', { type: 'submit', className: 'primary', textContent: 'Guardar' });
  const form = el('form', {},
    el('div', { className: 'label', textContent: `Guardar ${p.cw} × ${p.ch}` }), name,
    el('div', { className: 'row' }, el('span', { textContent: 'Sistema' }), os),
    el('div', { className: 'actions' }, cancel, ok));
  cancel.addEventListener('click', closePopovers);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const dev = { id: 'my-' + Date.now().toString(36), name: name.value.trim() || 'Mi dispositivo', w: p.cw, h: p.ch, os: os.value };
    S.myDevices = [...S.myDevices, dev];
    rebuildMyDevices();
    for (const q of panes) fillDeviceSelect(q.select, q.deviceId);
    closePopovers();
    changeDevice(p, dev.id);
    p.select.value = dev.id;
    renderMyDevices();
    toast('Dispositivo guardado');
  });
  showMenu(anchor, [{ node: form }]);
  name.focus();
  name.select();
}

function renderMyDevices() {
  const box = $('#mydevs');
  box.replaceChildren(...S.myDevices.map((m) => {
    const del = el('button', { className: 'ib sm', title: 'Eliminar' }, icon('i-x'));
    del.addEventListener('click', () => {
      S.myDevices = S.myDevices.filter((x) => x.id !== m.id);
      rebuildMyDevices();
      for (const p of panes) {
        if (p.deviceId === m.id) { p.deviceId = 'custom'; p.cw = m.w; p.ch = m.h; render(p); }
        fillDeviceSelect(p.select, p.deviceId);
      }
      renderMyDevices();
      save();
    });
    return el('div', { className: 'mydev' }, el('span', { textContent: m.name }), el('span', { textContent: `${m.w} × ${m.h}` }), del);
  }));
  $('#mydevs-empty').hidden = S.myDevices.length > 0;
}

document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.popover') && !e.target.closest('.on')) closePopovers();
});
addEventListener('blur', () => {
  const a = document.activeElement;
  if (!a?.closest?.('.popover')) closePopovers();
});

/* ---------- ajustes ---------- */

const LAYOUT_KEYS = new Set(['mode', 'frame', 'color', 'battery', 'clock']);
const RELOAD_KEYS = new Set(['touch', 'hideScrollbars', 'syncScroll', 'lang', 'tz', 'geo', 'lat', 'lng']);

async function setSetting(key, value) {
  if (S[key] === value) return;
  S[key] = value;
  reflectSettings();
  if (LAYOUT_KEYS.has(key)) panes.forEach(render);
  if (key === 'lang') await syncRules();
  if (RELOAD_KEYS.has(key)) {
    if ((key === 'lat' || key === 'lng') && S.geo !== 'custom') { save(); return; }
    panes.forEach(mountFrame);
  }
  if (key === 'keyboard' && !value) panes.forEach((p) => hideKb(p));
  if (key === 'syncInput') for (const p of panes) p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'sync-in', on: !!value }, '*');
  save();
}

function reflectSettings() {
  for (const node of $$('#settings [data-key]')) {
    const k = node.dataset.key;
    if (node.classList.contains('seg') || node.classList.contains('swatches')) {
      for (const b of node.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === String(S[k]));
    } else if (node.type === 'checkbox') node.checked = !!S[k];
    else if (document.activeElement !== node) node.value = String(S[k] ?? '');
  }
  $('#zoom').value = String(S.zoom);
  $('#battout').textContent = `${S.battery} %`;
  $('.geo-custom').hidden = S.geo !== 'custom';
  if (S.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = S.theme;
  stage.style.background = S.bg || '';
  if (panesEl.dataset.vision !== (S.vision || 'none')) {
    panesEl.dataset.vision = S.vision || 'none';
    for (const p of panes) { try { p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'vision', v: S.vision }, '*'); } catch {} }
  }
  if (S.bg) $('#bgpick').value = S.bg;
  syncClockTimer();
}

function initSettings() {
  const geo = $('#geosel');
  geo.append(el('option', { value: 'none', textContent: 'Real (sin simular)' }));
  for (const [k, v] of Object.entries(GEO)) if (v) geo.append(el('option', { value: k, textContent: v.name }));
  geo.append(el('option', { value: 'custom', textContent: 'Personalizada…' }));

  const box = $('#settings');
  box.addEventListener('change', (e) => {
    const n = e.target;
    if (n.id === 'bgpick') { setSetting('bg', n.value); return; }
    if (!n.dataset.key) return;
    const v = n.type === 'checkbox' ? n.checked : n.type === 'range' ? +n.value : n.value;
    setSetting(n.dataset.key, v);
  });
  box.addEventListener('input', (e) => {
    const n = e.target;
    if (n.type === 'range' && n.dataset.key) setSetting(n.dataset.key, +n.value);
    if (n.id === 'bgpick') { S.bg = n.value; stage.style.background = n.value; }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (b) setSetting(b.parentElement.dataset.key, b.dataset.v);
    const t = e.target.closest('#settabs button');
    if (t) {
      for (const x of $$('#settabs button')) x.classList.toggle('on', x === t);
      for (const pane of $$('#settings .tab')) pane.hidden = pane.dataset.tab !== t.dataset.tab;
    }
  });
}

/* ---------- barra superior ---------- */

$('#urlform').addEventListener('submit', (e) => { e.preventDefault(); navigate(urlInput.value); urlInput.blur(); });
urlInput.addEventListener('focus', () => urlInput.select());
urlInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { urlInput.value = active?.url || S.url; urlInput.blur(); } });
$('#back').addEventListener('click', () => history.back());
$('#fwd').addEventListener('click', () => history.forward());
$('#reload').addEventListener('click', reloadAll);
$('#opentab').addEventListener('click', () => {
  const url = active?.url || S.url;
  if (url) window.open(url, '_blank');
});
$('#add').addEventListener('click', addDevice);
$('#presets').addEventListener('click', (e) => {
  showMenu(e.currentTarget, [
    { label: 'Combinaciones' },
    ...PRESETS.map((pr) => ({ text: pr.name, run: () => applyPreset(pr.devices) })),
  ]);
});
$('#zoom').addEventListener('change', (e) => { S.zoom = e.target.value; panes.forEach(applyScale); save(); });
$('#shotall').addEventListener('click', (e) => {
  if (panes.length === 1) { shotMenu(panes[0], e.currentTarget); return; }
  showMenu(e.currentTarget, [
    { label: `Lámina con ${panes.length} dispositivos` },
    { text: 'Descargar lámina', run: () => shootAll(false) },
    { text: 'Copiar lámina', run: () => shootAll(true) },
  ]);
});
$('#recbtn').addEventListener('click', (e) => recMenu(e.currentTarget));
$('#recmark').addEventListener('click', addRecMark);
$('#recstop').addEventListener('click', stopRecording);
$('#recpause').addEventListener('click', togglePause);
$('#presentbtn').addEventListener('click', togglePresent);
$('#settingsbtn').addEventListener('click', (e) => { renderMyDevices(); openPopover($('#settings'), e.currentTarget); });

function addDevice() {
  const used = new Set(panes.map((p) => p.deviceId));
  const next = ['pixel-9', 'ipad-air', 'galaxy-s24', 'iphone-se', 'laptop-hd', 'iphone-18-pro'].find((id) => !used.has(id)) || 'iphone-18-pro';
  const p = createPane({ deviceId: next });
  setActive(p);
  requestAnimationFrame(() => p.el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }));
  save();
}

function togglePresent() {
  const on = document.body.classList.toggle('present');
  $('#presentbtn')?.setAttribute('aria-pressed', String(on));
  closePopovers();
  if (on) toast('Modo presentación · P o Esc para salir');
  setPointerTracking();
  setTimeout(() => { panes.forEach(applyScale); placeBar(); placePrivBar(); }, 320);
}

let presetSeq = 0;
async function applyPreset(ids) {
  const seq = ++presetSeq;
  if (rec) stopRecording();
  const cfgs = ids.map((x) => (typeof x === 'string' ? { deviceId: x } : { deviceId: x.id, posture: x.posture }));
  await syncRules(cfgs[0].deviceId);
  if (seq !== presetSeq) return;
  for (const p of panes) { destroyOverlay(p); cleanupPushPane(p); p.el.remove(); }
  panes = [];
  active = null;
  cfgs.forEach((cfg) => createPane(cfg));
  setActive(panes[0]);
  save();
}

/* ---------- teclado físico ---------- */

addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); togglePalette(); return; }
  if (isPaletteOpen()) {
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    return;
  }
  if (isShotStudioOpen()) {
    if (e.key === 'Escape') { e.preventDefault(); closeShotStudio(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undoShotAnn(); return; }
    if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copyShotFromKey(); return; }
    return;
  }
  if (mod && e.key.toLowerCase() === 'l') { e.preventDefault(); urlInput.focus(); return; }
  if ((mod && e.key.toLowerCase() === 'r') || e.key === 'F5') { e.preventDefault(); reloadAll(); return; }
  const typing = e.target.closest('input, select, textarea');
  const onButton = e.target.closest('button');
  if (ed.open && !mod && !typing && !rec) {
    // sobre un botón enfocado, Espacio y Enter lo activan a él (comportamiento nativo)
    if (e.key === ' ' && !onButton) { e.preventDefault(); togglePlay(); return; }
    if (e.key === 'Enter' && !onButton) { e.preventDefault(); saveVideo(); return; }
    if (e.key.toLowerCase() === 'c') { e.preventDefault(); addEditorCut(); return; }
    if (e.key.toLowerCase() === 'z') { e.preventDefault(); addEditorZoom(); return; }
    if (e.key.toLowerCase() === 'e' && ed.style) { e.preventDefault(); const b = $('#recdone [data-a="style"]'); reflectStyle(); openPopover($('#edstyle'), b); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && ed.selCut >= 0) { e.preventDefault(); removeCut(ed.selCut); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && ed.selZoom >= 0) { e.preventDefault(); removeZoom(ed.selZoom); return; }
    if (e.key === 'Escape' && [...$$('.popover')].every((x) => x.hidden)) { e.preventDefault(); $('#recdone [data-a="discard"]').click(); return; }
  }
  if (e.key === 'Enter' && !$('#recsetup').hidden && !typing && !onButton) { e.preventDefault(); $('#recgo').click(); return; }
  if (isDrawing()) {
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undoDrawing(); return; }
    if (e.key === 'Escape' && [...$$('.popover')].every((x) => x.hidden)) { e.preventDefault(); setDrawing(false); return; }
  }
  if (isPrivPicking()) {
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); privUndo(); return; }
    if (e.key === 'Escape' && [...$$('.popover')].every((x) => x.hidden)) { e.preventDefault(); setPrivPick(false); return; }
  }
  if (isInspecting()) {
    if (!mod && !e.altKey && !typing && e.key.toLowerCase() === 'c') { e.preventDefault(); inspectCopy(); return; }
    if (e.key === 'Escape' && [...$$('.popover')].every((x) => x.hidden)) { e.preventDefault(); setInspectMode(false); return; }
  }
  if (e.key === 'Escape') {
    if (!$('#batchmodal').hidden) { closeBatch(); return; }
    if (isBatchRunning()) { stopBatch(); return; }
    if (rec && !rec.mr) { stopRecording(); return; }
    if (isTakeRecording()) { stopTakeRec(); return; }
    if (isTakePlaying()) { stopTakePlay(); return; }
    if ([...$$('.popover')].some((x) => !x.hidden)) closePopovers();
    else if (document.body.classList.contains('present')) togglePresent();
    return;
  }
  if (mod || e.altKey || e.target.closest('input, select, textarea') || !$('#batchmodal').hidden || ed.open) return;
  const p = active || panes[0];
  switch (e.key.toLowerCase()) {
    case 'r': rotate(p); break;
    case 'd': if (baseOf(p).fold) setPosture(p, p.posture === 'closed' ? 'open' : 'closed'); break;
    case 'f': setSetting('frame', !S.frame); break;
    case 's': shoot(p, true, false); break;
    case 'v': if (rec) stopRecording(); else recMenu($('#recbtn')); break;
    case 'm': if (rec?.mr) addRecMark(); break;
    case 't': toggleTakes(); break;
    case 'p': togglePresent(); break;
    case 'a': toggleDrawing(); break;
    case 'b': togglePrivacy(); break;
    case 'x': toggleXrayPopover(); break;
    case 'i': toggleInspect(); break;
    case 'o': if (!toggleOverlay(p)) toast('Este dispositivo no tiene capa de diseño'); break;
    case 'n':
      if (e.shiftKey) { e.preventDefault(); openPushPopover($('#settingsbtn')); }
      else addDevice();
      break;
    case '0': S.zoom = 'fit'; reflectSettings(); panes.forEach(applyScale); save(); break;
  }
});

function buildPaletteItems() {
  const p = active || panes[0];
  const ro = recOpts();
  const out = [];
  const add = (group, title, run, extra = {}) => out.push({ group, title, run, ...extra });

  // Acciones rápidas
  add('Acciones', rec ? 'Detener grabación de video' : 'Grabar video…', () => (rec ? stopRecording() : recMenu($('#recbtn'))), { icon: '#i-record', kbd: 'V' });
  add('Acciones', 'Abrir Estudio de capturas', () => p && openCaptureStudio(p, true), { icon: '#i-camera', sub: 'Fondos, pines ①②③, flechas y blur' });
  add('Acciones', 'Capturar página completa (scroll)', () => p && captureFullPage(p), { icon: '#i-camera', sub: 'Cose el scroll ocultando barras fijas' });
  add('Acciones', 'Capturar todos en una lámina', () => shootAll(false), { icon: '#i-grid' });
  add('Acciones', 'Inspector de medidas y tipografía (Figma)', () => toggleInspect(), { icon: '#i-ruler', kbd: 'I', active: isInspecting() });
  add('Acciones', 'Rayos X de UX móvil', () => toggleXrayPopover(), { icon: '#i-xray', kbd: 'X', sub: 'Táctil, overflow, contraste WCAG, pulgar' });
  add('Acciones', 'Modo privacidad (censurar datos)', () => togglePrivacy(), { icon: '#i-eyeoff', kbd: 'B', active: isPrivPicking() });
  add('Acciones', 'Dibujar sobre la pantalla', () => toggleDrawing(), { icon: '#i-pen', kbd: 'A', active: isDrawing() });
  add('Acciones', 'Tomas repetibles', () => toggleTakes(), { icon: '#i-repeat', kbd: 'T' });
  add('Acciones', 'Alternar capa de diseño', () => p && (toggleOverlay(p) || toast('Este dispositivo no tiene capa de diseño')), { icon: '#i-layers', kbd: 'O' });
  add('Acciones', 'Simular notificación push…', () => openPushPopover($('#settingsbtn')), { icon: '#i-bell', kbd: '⇧N', sub: 'Banner nativo iOS / Android para demos' });
  for (const pr of PUSH_PRESETS) {
    add('Notificaciones', `Push: ${pr.label}`, () => triggerPush({ ...pr }), { icon: '#i-bell', sub: `${pr.app} · ${pr.title}` });
  }
  add('Acciones', 'Rotar dispositivo', () => p && rotate(p), { icon: '#i-rotate', kbd: 'R' });
  if (p && baseOf(p).fold) add('Acciones', p.posture === 'closed' ? 'Abrir plegable' : 'Cerrar plegable', () => setPosture(p, p.posture === 'closed' ? 'open' : 'closed'), { icon: '#i-fold', kbd: 'D' });
  add('Acciones', 'Modo presentación', () => togglePresent(), { icon: '#i-present', kbd: 'P', active: document.body.classList.contains('present') });
  add('Acciones', 'Abrir en modo preciso (CDP)', () => p && openPrecise(p), { icon: '#i-target' });
  add('Acciones', 'Agregar otro dispositivo', () => addDevice(), { icon: '#i-plus', kbd: 'N' });
  add('Acciones', 'Recargar todos los dispositivos', () => reloadAll(), { icon: '#i-reload', kbd: '⌘R' });
  if (ext) add('Acciones', 'Recargar extensión Vista Móvil', () => chrome.runtime.reload(), { icon: '#i-reload', sub: 'Aplica cambios de código al instante' });

  // Tomas guardadas
  for (const tk of getTakes()) {
    add('Tomas', `Reproducir: ${tk.name}`, () => playTake(tk, false), { icon: '#i-play', sub: `${(tk.dur / 1000).toFixed(1)} s` });
    add('Tomas', `Grabar video de: ${tk.name}`, () => playTake(tk, true), { icon: '#i-record', sub: 'Automático' });
    add('Tomas', `Grabar lote de: ${tk.name}`, () => openBatch(tk), { icon: '#i-grid', sub: 'Multi-dispositivo / idioma' });
  }

  // Ajustes rápidos de estudio y entorno
  add('Entorno', 'Interfaz clara', () => setSetting('theme', 'light'), { active: S.theme === 'light', keys: 'tema light' });
  add('Entorno', 'Interfaz oscura', () => setSetting('theme', 'dark'), { active: S.theme === 'dark', keys: 'tema dark' });
  add('Entorno', 'Interfaz del sistema', () => setSetting('theme', 'auto'), { active: S.theme === 'auto', keys: 'tema auto' });
  add('Entorno', 'Sincronizar interacciones entre dispositivos', () => setSetting('syncInput', !S.syncInput), { active: S.syncInput, keys: 'sync clics escritura' });
  add('Entorno', 'Sincronizar scroll entre dispositivos', () => setSetting('syncScroll', !S.syncScroll), { active: S.syncScroll, keys: 'sync' });
  add('Entorno', 'Mostrar / ocultar marco del teléfono', () => setSetting('frame', !S.frame), { active: S.frame, kbd: 'F' });
  for (const [v, lbl] of [['0', 'No'], ['1', 'Suave'], ['2', 'Dinámica']]) {
    add('Grabación', `Perspectiva 3D: ${lbl}`, () => { S.rec = { ...recOpts(), tilt: v }; save(); reflectRecSetup(); toast(`Perspectiva 3D: ${lbl}`); }, { active: String(ro.tilt) === v, keys: '3d tilt' });
  }
  for (const [v, lbl] of [['es-PE', 'Español (Perú)'], ['en-US', 'Inglés (EE. UU.)'], ['pt-BR', 'Portugués (Brasil)'], ['ja-JP', 'Japonés'], ['', 'Idioma del navegador']]) {
    add('Entorno', `Idioma: ${lbl}`, () => setSetting('lang', v), { active: S.lang === v, keys: 'lang language' });
  }
  for (const [v, lbl] of [['none', 'Normal'], ['protanopia', 'Protanopia'], ['deuteranopia', 'Deuteranopia'], ['tritanopia', 'Tritanopia'], ['achromatopsia', 'Acromatopsia'], ['blurredVision', 'Visión borrosa']]) {
    add('Visión', `Simular visión: ${lbl}`, () => setSetting('vision', v), { active: (S.vision || 'none') === v, keys: 'daltonismo accesibilidad' });
  }

  // Combinaciones (presets)
  for (const pr of PRESETS) {
    add('Combinaciones', pr.name, () => applyPreset(pr.devices), { icon: '#i-grid', keys: 'preset layout' });
  }

  // Dispositivos (cambia el dispositivo activo)
  for (const d of [...DEVICES, ...(S.myDevices || [])]) {
    if (d.id === 'custom') continue;
    add('Dispositivos', d.name, () => p && changeDevice(p, d.id), { sub: `${d.w} × ${d.h}`, active: p?.deviceId === d.id, keys: d.group });
  }
  return out;
}

/* ---------- inicio ---------- */

const relayout = debounce(() => { if (S.zoom === 'fit') panes.forEach(applyScale); }, 60);
new ResizeObserver(relayout).observe(stage);

(async function init() {
  const saved = await load();
  if (saved) S = { ...DEFAULTS, ...saved };
  rebuildMyDevices();
  const q = new URLSearchParams(location.search).get('url');
  if (q) {
    S.url = q;
    history.replaceState(null, '', location.pathname);
    save(); // si la extensión se recarga, la pestaña vuelve a la misma página
  }
  initSettings();
  fillBgSwatches();
  initRecSetup();
  initStylePanel();
  initEditor();
  initConsole();
  initAnnotate({
    hostFor: () => rec?.target || panesEl,
    onActivity: () => logAct(),
    onChange: (on) => {
      $('#drawbtn').classList.toggle('on', on);
      $('#drawbtn').setAttribute('aria-pressed', String(on));
      if (on) { closePopovers(); if (isPrivPicking()) setPrivPick(false); if (isInspecting()) setInspectMode(false); }
    },
  });
  $('#drawbtn').addEventListener('click', toggleDrawing);
  initPushSim({
    activePane: () => active || panes[0],
    isFullMode: () => S.mode === 'full',
    onActivity: () => logAct(),
  });
  $('#openpush')?.addEventListener('click', () => { closePopovers(); openPushPopover($('#settingsbtn')); });
  initOverlay({ panes: () => panes, frameOf: (p) => p.iframe?.contentWindow, modeFull: () => S.mode === 'full' });
  initQaTools({
    panes: () => panes,
    activePane: () => active || panes[0],
    onToolOpen: () => { if (isDrawing()) setDrawing(false); },
    inspInsets: (p) => ({ top: S.mode === 'full' && S.frame ? 54 : 8, bot: S.mode === 'browser' && p?.os === 'ios' ? 72 : 12 }),
  });
  initShotStudio();
  initPalette({
    onOpen: () => { closePopovers(); if (rec && !rec.mr) stopRecording(); },
    buildItems: () => buildPaletteItems(),
  });
  initBatch({
    activePane: () => active || panes[0],
    deviceById: (id) => byId.get(ALIASES[id] || id) || myMap.get(id),
    currentTheme: () => S.theme,
    currentLang: () => S.lang,
    isRecBusy: () => !!rec || recStarting,
    captureSize: (pane) => captureSize(pane.sizer),
    applyVariant: async (pane, { deviceId, theme, lang }) => {
      if (deviceId && pane.deviceId !== deviceId) await changeDevice(pane, deviceId);
      if (theme != null && S.theme !== theme) await setSetting('theme', theme);
      if (lang != null && S.lang !== lang) await setSetting('lang', lang);
      await nextFrame();
      await wait(160);
    },
    recordVariant: (opts) => recordBatchVariant(opts),
    abortVariant: () => { if (isTakePlaying()) stopTakePlay(); else if (rec) stopRecording(); },
  });
  initTakes({
    activePane: () => active || panes[0],
    deviceName: (p) => deviceOf(p).name,
    openBatch: (take) => openBatch(take),
    reloadUrl: (p, url) => {
      p.url = url;
      p.expectUntil = Date.now() + 4000;
      p.el.classList.add('has-url');
      setHost(p, url);
      startProgress(p);
      if (p.iframe.src === url) { p.iframe.src = 'about:blank'; requestAnimationFrame(() => { p.iframe.src = url; }); }
      else p.iframe.src = url;
    },
    onPlayChange: () => setPointerTracking(),
    startVideoRec: (pane, hooks) => {
      const o = recOpts();
      startRecording({ kind: o.kind === 'all' && panes.length < 2 ? 'device' : o.kind, pane, opts: o, ...hooks });
    },
    stopVideoRec: () => stopRecording(),
  });
  reflectSettings();
  renderRecent();
  urlInput.value = S.url;
  const list = S.panes?.length ? S.panes : DEFAULTS.panes;
  for (const cfg of list) createPane(cfg);
  setActive(panes[0]);
  if (ext) {
    try {
      await send({ type: 'ensure' });
      await syncRules();
    } catch (err) { toast('Error al preparar el simulador: ' + (err?.message || err)); }
  }
  ready = true;
  if (S.url) for (const p of panes) go(p, S.url, true);
  else urlInput.focus();
})();
