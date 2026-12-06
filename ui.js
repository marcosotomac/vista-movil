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
  // hacia abajo si cabe; si no (botones al pie, como en el editor), hacia arriba
  const below = innerHeight - a.bottom - 16, above = a.top - 16;
  const up = pop.scrollHeight > below && above > below;
  pop.style.top = up ? '' : a.bottom + 6 + 'px';
  pop.style.bottom = up ? innerHeight - a.top + 6 + 'px' : '';
  pop.style.transformOrigin = `${a.left + a.width / 2 - left}px ${up ? 'bottom' : 'top'}`;
  pop.style.maxHeight = (up ? above : below) + 'px';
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

// IndexedDB mínimo: un almacén 'o' por base. idb(modo, (store) => petición) → resultado
export function idbStore(name) {
  let dbp = null;
  const db = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('o');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  return async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('o', mode);
      const q = fn(tx.objectStore('o'));
      tx.oncomplete = () => res(q?.result);
      tx.onerror = () => rej(tx.error);
    });
  };
}
