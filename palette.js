// Paleta de comandos (⌘K): buscador instantáneo tipo Raycast/Spotlight para ejecutar cualquier
// acción, cambiar dispositivo, entorno, grabación o lanzar tomas sin soltar el teclado.
import { $, el } from './ui.js';

let ctx = null;
let open = false;
let items = [];
let filtered = [];
let sel = 0;

export const isPaletteOpen = () => open;

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function score(item, q) {
  if (!q) return 1;
  const hay = item._hay;
  const t = item._title;
  if (t.startsWith(q)) return 100;
  if (t.includes(q)) return 70;
  if (hay.includes(q)) return 45;
  // coincidencia por palabras en cualquier orden
  const parts = q.split(/\s+/).filter(Boolean);
  if (parts.length > 1 && parts.every((p) => hay.includes(p))) return 35;
  // subsecuencia ligera (fuzzy)
  let j = 0;
  for (let i = 0; i < hay.length && j < q.length; i++) if (hay[i] === q[j]) j++;
  return j === q.length ? 15 : 0;
}

export function initPalette(c) {
  ctx = c;
  const modal = $('#cmdk');
  const inp = $('#cmdk-in');
  const list = $('#cmdk-list');

  $('#cmdkbtn')?.addEventListener('click', togglePalette);

  modal.addEventListener('mousedown', (e) => {
    if (e.target === modal) closePalette();
  });

  inp.addEventListener('input', () => { sel = 0; render(); });

  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length) { sel = (sel + 1) % filtered.length; syncActive(); } return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length) { sel = (sel - 1 + filtered.length) % filtered.length; syncActive(); } return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const it = filtered[sel];
      if (it) runItem(it);
    }
  });

  list.addEventListener('mousemove', (e) => {
    const row = e.target.closest('.ck-row');
    if (!row) return;
    const idx = +row.dataset.i;
    if (idx !== sel) { sel = idx; syncActive(false); }
  });

  list.addEventListener('click', (e) => {
    const row = e.target.closest('.ck-row');
    if (!row) return;
    const it = filtered[+row.dataset.i];
    if (it) runItem(it);
  });
}

let prevFocus = null;

function openPalette() {
  if (open) return;
  open = true;
  prevFocus = document.activeElement;
  ctx.onOpen?.();
  items = ctx.buildItems().map((it) => ({
    ...it,
    _title: norm(it.title),
    _hay: norm(`${it.group} ${it.title} ${it.sub || ''} ${it.keys || ''}`),
  }));
  const modal = $('#cmdk');
  const inp = $('#cmdk-in');
  inp.value = '';
  sel = 0;
  modal.hidden = false;
  render();
  inp.focus();
}

export function closePalette() {
  if (!open) return;
  open = false;
  $('#cmdk').hidden = true;
  prevFocus?.focus?.();
  prevFocus = null;
}

export function togglePalette() {
  if (open) closePalette(); else openPalette();
}

function runItem(it) {
  closePalette();
  try { it.run(); } catch {}
}

function render() {
  const q = norm($('#cmdk-in').value.trim());
  const list = $('#cmdk-list');
  if (!q) {
    filtered = items;
  } else {
    filtered = items
      .map((it) => ({ it, s: score(it, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.it);
  }
  if (sel >= filtered.length) sel = 0;
  if (!filtered.length) {
    list.replaceChildren(el('div', { className: 'ck-empty', textContent: 'Sin resultados para esa búsqueda' }));
    return;
  }
  const frag = document.createDocumentFragment();
  let lastGroup = null;
  filtered.forEach((it, idx) => {
    if (!q && it.group !== lastGroup) {
      lastGroup = it.group;
      frag.append(el('div', { className: 'ck-grp', textContent: it.group }));
    }
    const row = el('div', { className: 'ck-row' + (idx === sel ? ' sel' : '') });
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', idx === sel ? 'true' : 'false');
    row.dataset.i = idx;
    if (it.icon) {
      const ico = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ico.setAttribute('class', 'ck-ico');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', it.icon);
      ico.appendChild(use);
      row.append(ico);
    }
    const info = el('div', { className: 'ck-txt' },
      el('span', { className: 'ck-t', textContent: it.title }),
      it.sub ? el('span', { className: 'ck-s', textContent: it.sub }) : '',
    );
    row.append(info);
    if (it.active) row.append(el('i', { className: 'ck-on', title: 'Activo' }));
    if (it.kbd) row.append(el('kbd', { className: 'ck-k', textContent: it.kbd }));
    frag.append(row);
  });
  list.replaceChildren(frag);
}

function syncActive(scroll = true) {
  const list = $('#cmdk-list');
  for (const r of list.querySelectorAll('.ck-row')) {
    const on = +r.dataset.i === sel;
    r.classList.toggle('sel', on);
    r.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on && scroll) r.scrollIntoView({ block: 'nearest' });
  }
}
