// Utilidades de interfaz compartidas por el simulador y sus módulos

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => r.querySelectorAll(s);

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

let toastTimer;
export function toast(text, ms = 2200) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function openPopover(pop, anchor) {
  const wasOpen = !pop.hidden && pop.anchor === anchor;
  closePopovers();
  if (wasOpen) return;
  pop.hidden = false;
  pop.anchor = anchor;
  const a = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const left = Math.max(8, Math.min(innerWidth - w - 8, a.right - w));
  pop.style.left = left + 'px';
  pop.style.top = a.bottom + 6 + 'px';
  pop.style.transformOrigin = `${a.left + a.width / 2 - left}px top`;
  const maxH = innerHeight - a.bottom - 16;
  pop.style.maxHeight = maxH + 'px';
  pop.style.overflowY = 'auto';
  anchor.classList.add('on');
}

export function closePopovers() {
  for (const pop of $$('.popover')) {
    if (pop.hidden) continue;
    pop.hidden = true;
    pop.anchor?.classList.remove('on');
    pop.anchor = null;
  }
}

export function showMenu(anchor, items) {
  const menu = $('#menu');
  menu.replaceChildren();
  for (const it of items) {
    if (it === '-') { menu.append(el('hr')); continue; }
    if (it.label) { menu.append(el('div', { className: 'label', textContent: it.label })); continue; }
    if (it.node) { menu.append(it.node); continue; }
    const b = el('button', { textContent: it.text });
    b.addEventListener('click', () => { closePopovers(); it.run(); });
    menu.append(b);
  }
  openPopover(menu, anchor);
}
