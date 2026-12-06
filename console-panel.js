// Consola de cada dispositivo: errores de JS, avisos y peticiones fallidas que reporta inject.js.
// El contador aparece en la barra del dispositivo solo cuando hay algo que ver.
import { $, el, openPopover, toast } from './ui.js';

const MAX = 300;
const LABEL = { error: 'Error', warn: 'Aviso', net: 'Red', nav: '' };
let openFor = null; // dispositivo cuya consola está abierta

const pop = () => $('#logs');
const clock = (t) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function attachConsole(p, node, nameOf) {
  p.logs = [];
  p.unseen = 0;
  p.logBtn = $('.logs', node);
  p.logName = nameOf;
  p.logBtn.addEventListener('click', () => openConsole(p));
}

export function addLog(p, m) {
  const last = p.logs.at(-1);
  // el mismo mensaje repetido se agrupa con un contador, como en DevTools
  if (last && last.l === m.l && last.m === m.m && last.s === m.s) { last.n++; last.t = Date.now(); }
  else {
    p.logs.push({ l: m.l, m: String(m.m || ''), s: m.s || '', t: Date.now(), n: 1 });
    if (p.logs.length > MAX) p.logs.splice(0, p.logs.length - MAX);
  }
  if (openFor === p && !pop().hidden) { render(p); return; }
  if (m.l !== 'nav') p.unseen++;
  badge(p);
}

// Separador al navegar: los errores de cada página quedan agrupados
export function logNav(p, url) {
  if (!p.logs?.length || p.logs.at(-1).l === 'nav') { if (p.logs?.length) p.logs.at(-1).m = url; return; }
  addLog(p, { l: 'nav', m: url });
}

function badge(p) {
  const b = p.logBtn;
  const n = p.logs.filter((x) => x.l !== 'nav').length;
  b.hidden = n === 0;
  if (!n) return;
  const errors = p.unseen && p.logs.some((x) => x.l === 'error' || x.l === 'net');
  const was = b.dataset.state;
  b.dataset.state = p.unseen ? (errors ? 'error' : 'warn') : 'seen';
  $('span', b).textContent = p.unseen || n;
  b.title = `${n} ${n === 1 ? 'mensaje' : 'mensajes'} en la consola`;
  if (p.unseen && was !== b.dataset.state) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
}

function openConsole(p) {
  openFor = p;
  p.unseen = 0;
  badge(p);
  render(p);
  openPopover(pop(), p.logBtn);
  const list = $('.lg-list', pop());
  list.scrollTop = list.scrollHeight;
}

function render(p) {
  const box = pop();
  $('.lg-title', box).textContent = `Consola · ${p.logName()}`;
  const list = $('.lg-list', box);
  const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  list.replaceChildren(...(p.logs.length ? p.logs.map(row) : [el('p', { className: 'lg-empty', textContent: 'Sin mensajes' })]));
  if (stick) list.scrollTop = list.scrollHeight;
}

function row(x) {
  if (x.l === 'nav') return el('div', { className: 'lg-nav', textContent: x.m });
  const meta = el('div', { className: 'lg-meta' }, el('span', { textContent: LABEL[x.l] }), el('span', { textContent: clock(x.t) }));
  if (x.s) meta.append(el('span', { className: 'lg-src', textContent: x.s, title: x.s }));
  const msg = el('div', { className: 'lg-msg', textContent: x.m });
  const r = el('div', { className: `lg-row ${x.l}` }, el('i'), el('div', { className: 'lg-body' }, msg, meta));
  if (x.n > 1) r.append(el('b', { className: 'lg-n', textContent: x.n }));
  r.addEventListener('click', () => r.classList.toggle('open'));
  return r;
}

export function initConsole() {
  const box = pop();
  $('[data-a="clear"]', box).addEventListener('click', () => {
    if (!openFor) return;
    openFor.logs = [];
    openFor.unseen = 0;
    render(openFor);
    badge(openFor);
  });
  $('[data-a="copy"]', box).addEventListener('click', async () => {
    if (!openFor?.logs.length) return;
    const text = openFor.logs.map((x) => (x.l === 'nav' ? `— ${x.m}` : `[${clock(x.t)}] ${LABEL[x.l]}: ${x.m}${x.s ? ` (${x.s})` : ''}${x.n > 1 ? ` ×${x.n}` : ''}`)).join('\n');
    try { await navigator.clipboard.writeText(text); toast('Consola copiada'); } catch { toast('No se pudo copiar'); }
  });
}
