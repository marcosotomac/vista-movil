// Simulador nativo de notificaciones Push (iOS 18 / Android 15):
// banners con física spring dentro de la pantalla que salen en grabaciones 3D y capturas.
import { $, $$, el, toast, openPopover, closePopovers } from './ui.js';

export const PUSH_PRESETS = [
  { id: 'pay', label: 'Pago aprobado', app: 'Banco', title: 'Pago aprobado', body: 'Compra de S/ 149.00 confirmada con tu tarjeta ••4821.', color: '#34c759', glyph: '✓' },
  { id: 'msg', label: 'Nuevo mensaje', app: 'Mensajes', title: 'Camila', body: '¿Ya viste cómo quedó la nueva vista móvil? Súper fluida.', color: '#007aff', glyph: '●' },
  { id: 'otp', label: 'Código 2FA', app: 'Seguridad', title: 'Código de verificación', body: 'Tu código de acceso es 482 910. Expira en 5 minutos.', color: '#5856d6', glyph: '◆' },
  { id: 'order', label: 'Pedido en camino', app: 'Envíos', title: 'Tu pedido llega en 8 min', body: 'El repartidor está a 2 cuadras de tu ubicación.', color: '#ff9500', glyph: '★' },
];

let ctx = null;
let delaySec = 0;
let curColor = PUSH_PRESETS[0].color;
let curGlyph = PUSH_PRESETS[0].glyph;
const paneTimers = new WeakMap();

export function initPushSim(c) {
  ctx = c;
  const pop = $('#pushpop');
  if (!pop) return;

  const chips = $('.ps-presets', pop);
  chips.replaceChildren(...PUSH_PRESETS.map((pr, i) => {
    const b = el('button', { className: 'bm-chip' + (i === 0 ? ' on' : ''), textContent: pr.label });
    b.type = 'button';
    b.dataset.pr = pr.id;
    return b;
  }));
  fillPreset(PUSH_PRESETS[0]);

  pop.addEventListener('click', (e) => {
    const prBtn = e.target.closest('[data-pr]');
    if (prBtn) {
      const pr = PUSH_PRESETS.find((x) => x.id === prBtn.dataset.pr);
      if (pr) {
        fillPreset(pr);
        for (const x of $$('[data-pr]', pop)) x.classList.toggle('on', x === prBtn);
      }
      return;
    }
    const delBtn = e.target.closest('[data-pdelay] button');
    if (delBtn) {
      delaySec = +delBtn.dataset.v || 0;
      for (const x of $$('[data-pdelay] button', pop)) x.classList.toggle('on', x === delBtn);
      $('#pushsend').textContent = delaySec ? `Enviar en ${delaySec} s` : 'Enviar notificación';
      return;
    }
  });

  $('#pushform').addEventListener('submit', (e) => {
    e.preventDefault();
    const app = $('#push-app').value.trim() || 'App';
    const title = $('#push-title').value.trim() || 'Notificación';
    const body = $('#push-body').value.trim() || '';
    closePopovers();
    triggerPush({ app, title, body, color: curColor, glyph: curGlyph, delay: delaySec });
  });
}

function fillPreset(pr) {
  $('#push-app').value = pr.app;
  $('#push-title').value = pr.title;
  $('#push-body').value = pr.body;
  curColor = pr.color;
  curGlyph = pr.glyph;
}

export function openPushPopover(anchor) {
  const pop = $('#pushpop');
  if (!pop) return;
  openPopover(pop, anchor || $('#settingsbtn'));
  $('#push-title')?.focus();
}

export function triggerPush({ app, title, body, color = '#0a84ff', glyph = '', delay = 0, pane = null } = {}) {
  const target = pane || ctx?.activePane?.();
  if (!target?.screen) { toast('No hay ningún dispositivo activo'); return; }
  const fire = () => {
    if (!target.el.isConnected) return;
    showBanner(target, { app, title, body, color, glyph });
  };
  if (delay > 0) {
    toast(`Notificación programada en ${delay} s…`, 1800);
    scheduleTimer(target, fire, delay * 1000);
  } else {
    fire();
  }
}

export function cleanupPushPane(pane) {
  const set = paneTimers.get(pane);
  if (set) {
    for (const id of set) clearTimeout(id);
    set.clear();
  }
  const prev = pane?.screen?.querySelector('.push-banner');
  prev?._cancel?.();
  prev?.remove();
}

export function repositionPush(pane) {
  const node = pane?.screen?.querySelector('.push-banner');
  if (!node) return;
  const pos = bannerPosition(pane);
  node.style.top = `${pos.top}px`;
  node.style.left = `${pos.left}px`;
}

function bannerPosition(pane) {
  let top = Math.max(pane.L?.top || 0, ctx?.isFullMode?.() ? 52 : 12);
  let left = 10;
  const cutout = pane.screen?.querySelector('.cutout');
  if (cutout && getComputedStyle(cutout).display !== 'none') {
    if (cutout.offsetTop < 40) top = Math.max(top, cutout.offsetTop + cutout.offsetHeight + 4);
    else if (cutout.offsetLeft < 40) left = Math.max(left, cutout.offsetLeft + cutout.offsetWidth + 10);
  }
  return { top: Math.round(top + 6), left: Math.round(left) };
}

function scheduleTimer(pane, fn, ms) {
  let set = paneTimers.get(pane);
  if (!set) { set = new Set(); paneTimers.set(pane, set); }
  const id = setTimeout(() => { set.delete(id); fn(); }, ms);
  set.add(id);
  return () => { clearTimeout(id); set.delete(id); };
}

function showBanner(pane, { app, title, body, color, glyph }) {
  const prev = pane.screen.querySelector('.push-banner');
  if (prev) { prev._cancel?.(); prev.remove(); }
  const isAndroid = pane.os === 'android';

  const ico = el('span', { className: 'pb-ico', textContent: glyph || (app[0] || 'A').toUpperCase() });
  ico.style.setProperty('--pc', color);

  const node = el(
    'div',
    { className: 'push-banner ' + (isAndroid ? 'and' : 'ios'), role: 'status', title: 'Clic o desliza hacia arriba para descartar' },
    ico,
    el(
      'div',
      { className: 'pb-body' },
      el('div', { className: 'pb-top' },
        el('span', { className: 'pb-app', textContent: app }),
        el('span', { className: 'pb-now', textContent: isAndroid ? '· ahora' : 'ahora' }),
      ),
      el('div', { className: 'pb-ttl', textContent: title }),
      body ? el('div', { className: 'pb-msg', textContent: body }) : '',
    ),
  );
  node.tabIndex = 0;
  node.setAttribute('aria-label', `${app}: ${title}${body ? '. ' + body : ''}. Pulsa Enter para descartar`);
  const pos = bannerPosition(pane);
  node.style.top = `${pos.top}px`;
  node.style.left = `${pos.left}px`;
  pane.screen.append(node);
  ctx?.onActivity?.();

  let dismissed = false;
  let cancelAuto = null, cancelFallback = null;
  let suppressClick = false;
  node._cancel = () => { dismissed = true; cancelAuto?.(); cancelFallback?.(); };
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    cancelAuto?.();
    node.classList.add('out');
    node.addEventListener('animationend', () => { cancelFallback?.(); node.remove(); }, { once: true });
    cancelFallback = scheduleTimer(pane, () => node.remove(), 340);
  };

  node.addEventListener('click', (e) => {
    e.stopPropagation();
    if (suppressClick) { suppressClick = false; return; }
    dismiss();
  });
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(); }
  });
  // Deslizar hacia arriba para descartar como en iOS / Android real
  let x0 = 0, y0 = 0, moved = false;
  node.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    x0 = e.clientX; y0 = e.clientY; moved = false;
    node.setPointerCapture(e.pointerId);
    node.onpointermove = (ev) => {
      if (Math.abs(ev.clientY - y0) > 6 || Math.abs(ev.clientX - x0) > 6) moved = true;
      const dy = Math.min(10, ev.clientY - y0);
      if (dy < -24) { node.onpointermove = null; dismiss(); return; }
      node.style.transform = `translate3d(0, ${dy}px, 0)`;
    };
    node.onpointerup = node.onpointercancel = () => {
      node.onpointermove = node.onpointerup = node.onpointercancel = null;
      if (!dismissed) {
        node.style.transform = '';
        if (moved) suppressClick = true;
      }
    };
  });

  cancelAuto = scheduleTimer(pane, dismiss, 4600);
}
