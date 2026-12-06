// Tomas repetibles: graba toques, scroll y escritura una vez y los reproduce igual en cualquier
// dispositivo, tema o idioma (solo para ver o grabando el video de principio a fin).
import { $, $$, el, toast, openPopover, closePopovers } from './ui.js';

const STORE_KEY = 'vm_takes_v1';
const ext = typeof chrome !== 'undefined' && !!chrome.storage?.local;

let ctx = null;
let list = [];
let recT = null;   // { pane, url, device, t0, steps, timer }
let playT = null;  // { take, pane, cancelled, timers, waitNav, withVideo, timer, t0 }
let resetOnReplay = true;

async function loadTakes() {
  try {
    if (ext) {
      const r = await chrome.storage.local.get(STORE_KEY);
      return Array.isArray(r[STORE_KEY]) ? r[STORE_KEY] : [];
    }
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveTakes() {
  try {
    if (ext) chrome.storage.local.set({ [STORE_KEY]: list });
    else localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {}
}

export const isTakeRecording = () => !!recT;
export const isTakePlaying = () => !!playT;

export async function initTakes(c) {
  ctx = c;
  list = await loadTakes();
  const pop = $('#takes');
  const btn = $('#takesbtn');

  btn.addEventListener('click', () => {
    if (recT) { stopTakeRec(); return; }
    if (playT) { stopTakePlay(); return; }
    renderList();
    openPopover(pop, btn);
  });

  $('#takestop').addEventListener('click', () => {
    if (recT) stopTakeRec();
    else if (playT) stopTakePlay();
  });

  $('[data-a="reset"]', pop).checked = resetOnReplay;
  $('[data-a="reset"]', pop).addEventListener('change', (e) => { resetOnReplay = e.target.checked; });

  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const act = b.dataset.a;
    if (act === 'new') { startTakeRec(); return; }
    const row = b.closest('.tk-row');
    if (!row) return;
    const take = list.find((x) => x.id === row.dataset.id);
    if (!take) return;
    if (act === 'play') playTake(take, false);
    else if (act === 'recplay') playTake(take, true);
    else if (act === 'rename') renameRow(row, take);
    else if (act === 'del') {
      list = list.filter((x) => x.id !== take.id);
      saveTakes();
      renderList();
      toast('Toma eliminada');
    }
  });
}

export function toggleTakes() {
  if (recT) { stopTakeRec(); return; }
  if (playT) { stopTakePlay(); return; }
  const pop = $('#takes');
  if (!pop.hidden) { closePopovers(); return; }
  renderList();
  openPopover(pop, $('#takesbtn'));
}

function hostOf(u) {
  try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; }
}

function fmtDur(ms) {
  return (ms / 1000).toFixed(1) + ' s';
}

function countActions(steps) {
  // agrupa varios keyframes seguidos de scroll en una sola acción legible
  let n = 0, prevScroll = false;
  for (const s of steps) {
    if (s.k === 'waitnav') continue;
    if (s.k === 'scroll') { if (!prevScroll) n++; prevScroll = true; }
    else { n++; prevScroll = false; }
  }
  return n;
}

function renderList() {
  const pop = $('#takes');
  const empty = $('.tk-empty', pop);
  const body = $('.tk-body', pop);
  const ul = $('.tk-list', pop);
  empty.hidden = list.length > 0;
  body.hidden = list.length === 0;
  if (!list.length) return;
  ul.replaceChildren(...list.map((tk) => {
    const acts = countActions(tk.steps);
    const meta = [fmtDur(tk.dur), `${acts} ${acts === 1 ? 'acción' : 'acciones'}`, hostOf(tk.url)].filter(Boolean).join(' · ');
    const row = el('div', { className: 'tk-row' },
      el('div', { className: 'tk-info' },
        el('div', { className: 'tk-name', title: tk.url || tk.name }, tk.name),
        el('div', { className: 'tk-meta' }, meta),
      ),
      el('div', { className: 'tk-acts' },
        iconBtn('play', '#i-play', 'Reproducir en este dispositivo'),
        iconBtn('recplay', '#i-record', 'Reproducir y grabar video'),
        iconBtn('rename', '#i-pen', 'Renombrar'),
        iconBtn('del', '#i-trash', 'Eliminar'),
      ),
    );
    row.dataset.id = tk.id;
    return row;
  }));
}

function iconBtn(a, icon, title) {
  const b = el('button', { className: 'tk-ib', title });
  b.dataset.a = a;
  b.innerHTML = `<svg><use href="${icon}"/></svg>`;
  return b;
}

function renameRow(row, take) {
  const nameEl = $('.tk-name', row);
  if (!nameEl || $('input', row)) return;
  const inp = el('input', { className: 'tk-edit', type: 'text', value: take.name, maxLength: 60 });
  const commit = () => {
    const v = inp.value.trim();
    if (v && v !== take.name) { take.name = v; saveTakes(); }
    renderList();
  };
  inp.addEventListener('blur', commit);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renderList(); }
  });
  nameEl.replaceWith(inp);
  inp.focus();
  inp.select();
}

function updatePill() {
  const pill = $('#takepill');
  const btn = $('#takesbtn');
  const active = recT || playT;
  btn.hidden = !!active;
  pill.hidden = !active;
  if (!active) return;
  pill.classList.toggle('playing', !!playT);
  const ms = Math.max(0, performance.now() - active.t0);
  const s = Math.floor(ms / 1000);
  const txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('.t', pill).textContent = playT ? `${txt} / ${fmtDur(playT.take.dur).replace(' s', '')}s` : txt;
  $('.lbl', pill).textContent = recT ? 'Toma' : 'Reproduciendo';
}

/* ---------- grabar toma ---------- */

export function startTakeRec() {
  if (recT || playT) return;
  const p = ctx.activePane();
  if (!p || !p.url) { toast('Primero abre una página para grabar una toma'); return; }
  closePopovers();
  recT = { pane: p, url: p.url, lastUrl: p.url, device: ctx.deviceName(p), t0: performance.now(), steps: [], timer: 0 };
  recT.timer = setInterval(updatePill, 200);
  updatePill();
  p.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-rec', on: true }, '*');
  toast('Grabando toma · interactúa con el teléfono y pulsa Detener');
}

export function stopTakeRec({ discard = false } = {}) {
  if (!recT) return;
  const r = recT;
  recT = null;
  clearInterval(r.timer);
  r.pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-rec', on: false }, '*');
  updatePill();
  if (discard) return;
  if (!r.steps.length) { toast('No se registró ninguna acción'); return; }
  const firstT = r.steps[0].t;
  // pequeño respiro al inicio (250 ms) para que la toma no arranque de golpe
  const shift = Math.max(0, firstT - 250);
  const steps = r.steps.map((s) => ({ ...s, t: Math.max(0, s.t - shift) }));
  const dur = Math.max(400, (steps.at(-1)?.t || 0) + 450);
  const num = list.length + 1;
  const host = hostOf(r.url);
  const take = {
    id: 'tk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: host ? `Toma ${num} · ${host}` : `Toma ${num}`,
    url: r.url,
    device: r.device,
    dur,
    steps,
    created: Date.now(),
  };
  list.unshift(take);
  if (list.length > 30) list.length = 30;
  saveTakes();
  toast(`Toma guardada (${countActions(steps)} acciones · ${fmtDur(dur)})`);
}

export function onTakeEvent(pane, ev) {
  if (!recT || pane !== recT.pane) return;
  const t = Math.round(performance.now() - recT.t0);
  recT.steps.push({ ...ev, t });
}

// Al navegar el iframe: reactiva la grabación si estamos grabando, o desbloquea la espera al reproducir
export function takeFrameReady(pane, url, ready = true) {
  if (recT && pane === recT.pane) {
    if (ready && recT.steps.length && url !== recT.lastUrl) {
      recT.lastUrl = url;
      const t = Math.round(performance.now() - recT.t0);
      recT.steps.push({ k: 'waitnav', t, url });
    }
    pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-rec', on: true }, '*');
  }
  if (playT && pane === playT.pane && ready) {
    playT.navSeq++;
    if (playT.waitNav) {
      const done = playT.waitNav;
      playT.waitNav = null;
      done();
    }
  }
}

/* ---------- reproducir toma (solo o grabando video) ---------- */

function waitForNav(pane, ms = 6000, sinceSeq = null) {
  return new Promise((resolve) => {
    if (!playT || playT.cancelled) { resolve(); return; }
    if (sinceSeq != null && playT.navSeq > sinceSeq) { resolve(); return; }
    let settled = false;
    const finish = () => { if (settled) return; settled = true; clearTimeout(tid); if (playT) playT.waitNav = null; resolve(); };
    const tid = setTimeout(finish, ms);
    playT.timers.push(tid);
    playT.waitNav = finish;
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    if (!playT || playT.cancelled || ms <= 0) { resolve(); return; }
    const tid = setTimeout(resolve, ms);
    playT.timers.push(tid);
  });
}

export async function playTake(take, withVideo = false) {
  if (recT || playT) return;
  const p = ctx.activePane();
  if (!p) { toast('No hay ningún dispositivo activo'); return; }
  closePopovers();

  const run = { take, pane: p, cancelled: false, timers: [], waitNav: null, navSeq: 0, withVideo, timer: 0, t0: performance.now() };
  playT = run;

  if (withVideo) {
    // Recarga la URL inicial antes de abrir la captura para mantener el gesto del usuario en getDisplayMedia
    const navWait = resetOnReplay && take.url ? (ctx.reloadUrl(p, take.url), waitForNav(p, 7000)) : Promise.resolve();
    let started = false;
    ctx.startVideoRec(p, {
      onStarted: async () => {
        started = true;
        if (run.cancelled) return;
        ctx.onPlayChange(true);
        run.t0 = performance.now();
        updatePill();
        run.timer = setInterval(updatePill, 200);
        await navWait;
        if (run.cancelled) return;
        await sleep(250);
        await runSteps(run);
        if (!run.cancelled) {
          await sleep(500);
          finishPlay(run, false);
          ctx.stopVideoRec();
        }
      },
      onCancelled: () => {
        if (!started || playT === run) finishPlay(run, true);
      },
    });
    return;
  }

  ctx.onPlayChange(true);
  updatePill();
  run.timer = setInterval(updatePill, 200);
  if (resetOnReplay && take.url) {
    const w = waitForNav(p, 7000);
    ctx.reloadUrl(p, take.url);
    await w;
    if (run.cancelled) return;
    await sleep(300);
  }
  run.t0 = performance.now();
  await runSteps(run);
  if (!run.cancelled) {
    await sleep(350);
    finishPlay(run, false);
    toast('Toma terminada');
  }
}

async function runSteps(run) {
  const { take, pane } = run;
  const steps = take.steps;
  let base = performance.now();
  let tShift = 0; // compensa el tiempo real que tardó una navegación
  let lastSeq = run.navSeq;

  for (let i = 0; i < steps.length; i++) {
    if (run.cancelled) return;
    const st = steps[i];
    if (st.k === 'waitnav') {
      const w0 = performance.now();
      await waitForNav(pane, 4500, lastSeq);
      await sleep(180);
      tShift += performance.now() - w0;
      lastSeq = run.navSeq;
      continue;
    }
    const target = base + st.t + tShift;
    const waitMs = target - performance.now();
    // si viene un toque y hay tiempo, deslizamos el punto táctil hacia el botón justo antes
    if (st.k === 'tap' && waitMs > 170) {
      await sleep(waitMs - 150);
      if (run.cancelled) return;
      pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-hover', step: st }, '*');
      await sleep(150);
    } else if (waitMs > 4) {
      await sleep(waitMs);
    }
    if (run.cancelled) return;
    lastSeq = run.navSeq;
    pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-run', step: st }, '*');
  }
}

function finishPlay(run, aborted) {
  if (playT !== run) return;
  run.cancelled = true;
  clearInterval(run.timer);
  for (const tid of run.timers) clearTimeout(tid);
  run.waitNav?.();
  run.pane.iframe?.contentWindow?.postMessage({ __vm: 1, t: 'take-end' }, '*');
  playT = null;
  updatePill();
  ctx.onPlayChange(false);
  if (aborted && !run.withVideo) toast('Reproducción detenida');
}

export function stopTakePlay() {
  if (!playT) return;
  const wasVideo = playT.withVideo;
  finishPlay(playT, true);
  if (wasVideo) ctx.stopVideoRec();
}
