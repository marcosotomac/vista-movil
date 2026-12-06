// Tomas repetibles: graba toques, scroll y escritura una vez y los reproduce igual en cualquier
// dispositivo, tema o idioma (solo para ver, grabando video o exportando a Playwright/JSON).
import { $, el, toast, openPopover, closePopovers, showMenu } from './ui.js';

const STORE_KEY = 'vm_takes_v1';
const ext = typeof chrome !== 'undefined' && !!chrome.storage?.local;

let ctx = null;
let list = [];
let recT = null;   // { pane, url, lastUrl, device, vp, t0, steps, timer }
let playT = null;  // { take, pane, cancelled, timers, waitNav, navSeq, withVideo, timer, t0 }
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
export const getTakes = () => list;

export async function initTakes(c) {
  ctx = c;
  list = await loadTakes();
  const pop = $('#takes');
  const btn = $('#takesbtn');
  const imp = $('#takeimport');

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

  imp.addEventListener('change', async () => {
    const f = imp.files[0];
    imp.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const items = Array.isArray(raw) ? raw : [raw];
      let added = 0;
      for (const x of items) {
        if (!x || !Array.isArray(x.steps) || !x.steps.length) continue;
        const cleanSteps = x.steps.filter((s) => s && typeof s.k === 'string').map((s) => ({
          ...s,
          t: Math.max(0, Number(s.t) || 0),
          ...(s.x != null ? { x: Math.round(Number(s.x) || 0) } : {}),
          ...(s.y != null ? { y: Math.round(Number(s.y) || 0) } : {}),
        }));
        if (!cleanSteps.length) continue;
        list.unshift({
          id: 'tk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: String(x.name || 'Toma importada').slice(0, 60),
          url: String(x.url || ''),
          device: String(x.device || ''),
          vp: x.vp && +x.vp.w > 0 && +x.vp.h > 0 ? { w: Math.round(+x.vp.w), h: Math.round(+x.vp.h) } : null,
          dur: Math.max(400, Number(x.dur) || ((cleanSteps.at(-1)?.t || 0) + 450)),
          steps: cleanSteps,
          created: Date.now(),
        });
        added++;
      }
      if (!added) { toast('Ese archivo no contiene tomas válidas'); return; }
      if (list.length > 30) list.length = 30;
      saveTakes();
      renderList();
      toast(added === 1 ? 'Toma importada' : `${added} tomas importadas`);
    } catch {
      toast('No se pudo leer el archivo JSON');
    }
  });

  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const act = b.dataset.a;
    if (act === 'new') { startTakeRec(); return; }
    if (act === 'import') { imp.click(); return; }
    const row = b.closest('.tk-row');
    if (!row) return;
    const take = list.find((x) => x.id === row.dataset.id);
    if (!take) return;
    if (act === 'play') playTake(take, false);
    else if (act === 'recplay') playTake(take, true);
    else if (act === 'more') takeMenu(b, take);
  });
}

function slug(s) {
  return String(s || 'toma').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'toma';
}

function downloadText(text, name, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Convierte una toma grabada en un test limpio de Playwright (.spec.ts)
function takeToPlaywright(take) {
  const q = (s) => JSON.stringify(String(s ?? ''));
  const lines = [];
  lines.push("import { test, expect } from '@playwright/test';");
  lines.push('');
  if (take.vp?.w && take.vp?.h) {
    const vw = Math.round(Number(take.vp.w) || 390), vh = Math.round(Number(take.vp.h) || 844);
    lines.push(`test.use({ viewport: { width: ${vw}, height: ${vh} }, hasTouch: true });`);
    lines.push('');
  }
  lines.push(`test(${q(take.name || 'Toma grabada')}, async ({ page }) => {`);
  if (take.url) lines.push(`  await page.goto(${q(take.url)});`);

  const steps = take.steps || [];
  let i = 0;
  while (i < steps.length) {
    const st = steps[i];
    if (st.k === 'scroll') {
      // agrupa keyframes seguidos del mismo contenedor en un solo scroll final
      let last = st;
      while (i + 1 < steps.length && steps[i + 1].k === 'scroll' && steps[i + 1].sel === st.sel) { i++; last = steps[i]; }
      const sx = Math.round(Number(last.x) || 0), sy = Math.round(Number(last.y) || 0);
      if (last.sel) {
        lines.push(`  await page.locator(${q(last.sel)}).evaluate((el) => el.scrollTo(${sx}, ${sy}));`);
      } else {
        lines.push(`  await page.evaluate(() => window.scrollTo(${sx}, ${sy}));`);
      }
      i++;
      continue;
    }
    if (st.k === 'char' || st.k === 'selall' || (st.k === 'key' && st.key === 'Backspace')) {
      // agrupa pulsaciones seguidas sobre el mismo campo: fill() si hubo selección total, pressSequentially() si añadió texto
      const sel = st.sel;
      let buf = '', isSecret = !!st.sec, cleared = st.k === 'selall', leadBs = 0;
      let j = i;
      while (j < steps.length) {
        const x = steps[j];
        if (x.sel !== sel) break;
        if (x.sec) isSecret = true;
        if (x.k === 'char') buf += x.ch;
        else if (x.k === 'selall') { buf = ''; cleared = true; leadBs = 0; }
        else if (x.k === 'key' && x.key === 'Backspace') {
          if (buf.length) buf = buf.slice(0, -1);
          else if (!cleared) leadBs++;
        } else break;
        j++;
      }
      const valExpr = isSecret ? `process.env.TEST_PASSWORD ?? '••••••••'` : q(buf);
      if (sel) {
        for (let b = 0; b < leadBs; b++) lines.push(`  await page.locator(${q(sel)}).press('Backspace');`);
        if (cleared || isSecret || buf) {
          const method = cleared || isSecret ? 'fill' : 'pressSequentially';
          lines.push(`  await page.locator(${q(sel)}).${method}(${valExpr});${isSecret ? ' // contraseña omitida' : ''}`);
        }
      } else {
        for (let b = 0; b < leadBs; b++) lines.push(`  await page.keyboard.press('Backspace');`);
        if (buf) lines.push(`  await page.keyboard.type(${valExpr});`);
      }
      i = j;
      continue;
    }
    if (st.k === 'tap') {
      if (st.sel) lines.push(`  await page.locator(${q(st.sel)}).click();`);
      else {
        const rx = Number.isFinite(Number(st.rx)) ? Number(st.rx) : 0.5;
        const ry = Number.isFinite(Number(st.ry)) ? Number(st.ry) : 0.5;
        lines.push(`  await page.mouse.click(${Math.round(rx * (Number(take.vp?.w) || 390))}, ${Math.round(ry * (Number(take.vp?.h) || 844))});`);
      }
    } else if (st.k === 'setval') {
      const valExpr = st.sec ? `process.env.TEST_PASSWORD ?? '••••••••'` : q(st.val ?? '');
      if (st.sel) lines.push(`  await page.locator(${q(st.sel)}).fill(${valExpr});`);
    } else if (st.k === 'select') {
      if (st.sel) lines.push(`  await page.locator(${q(st.sel)}).selectOption(${q(st.val ?? '')});`);
    } else if (st.k === 'key') {
      if (st.sel) lines.push(`  await page.locator(${q(st.sel)}).press(${q(st.key)});`);
      else lines.push(`  await page.keyboard.press(${q(st.key)});`);
    } else if (st.k === 'waitnav') {
      let pat = null;
      try { if (st.url) pat = '**' + new URL(st.url).pathname + '*'; } catch {}
      if (pat) lines.push(`  await page.waitForURL(${q(pat)});`);
      else lines.push(`  await page.waitForLoadState('domcontentloaded');`);
    }
    i++;
  }
  lines.push('});');
  lines.push('');
  return lines.join('\n');
}

function takeMenu(anchor, take) {
  const items = [];
  if (ctx.openBatch) {
    items.push({ text: 'Grabar lote multi-versión…', run: () => ctx.openBatch(take) });
    items.push('-');
  }
  items.push({
    text: 'Copiar test de Playwright',
    run: async () => {
      const code = takeToPlaywright(take);
      try { await navigator.clipboard.writeText(code); toast('Test de Playwright copiado'); }
      catch { downloadText(code, `${slug(take.name)}.spec.ts`, 'text/typescript'); toast('Descargado como .spec.ts'); }
    },
  });
  items.push({
    text: 'Descargar Playwright (.spec.ts)',
    run: () => { downloadText(takeToPlaywright(take), `${slug(take.name)}.spec.ts`, 'text/typescript'); toast('Archivo .spec.ts guardado'); },
  });
  items.push({
    text: 'Exportar toma (.json)',
    run: () => {
      const safe = { ...take, steps: (take.steps || []).map((s) => (s.sec ? { ...s, ...(s.ch != null ? { ch: '•' } : {}), ...(s.val != null ? { val: '••••••••' } : {}) } : s)) };
      downloadText(JSON.stringify(safe, null, 2), `${slug(take.name)}.take.json`, 'application/json');
      toast('Toma exportada');
    },
  });
  items.push('-');
  items.push({
    text: 'Renombrar',
    run: () => { openPopover($('#takes'), $('#takesbtn')); const r = $(`#takes .tk-row[data-id="${take.id}"]`); if (r) renameRow(r, take); },
  });
  items.push({
    text: 'Eliminar',
    run: () => {
      list = list.filter((x) => x.id !== take.id);
      saveTakes();
      renderList();
      toast('Toma eliminada');
    },
  });
  showMenu(anchor, items);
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
  if (!list.length) { ul.replaceChildren(); return; }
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
        iconBtn('more', '#i-dots', 'Más opciones (lote, Playwright, JSON…)'),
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

function startTakeRec() {
  if (recT || playT) return;
  const p = ctx.activePane();
  if (!p || !p.url) { toast('Primero abre una página para grabar una toma'); return; }
  closePopovers();
  recT = { pane: p, url: p.url, lastUrl: p.url, device: ctx.deviceName(p), vp: p.L ? { w: p.L.vw, h: p.L.vh } : null, t0: performance.now(), steps: [], timer: 0 };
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
    vp: r.vp,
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
    playT.lastNavUrl = url || '';
    if (playT.waitNav) {
      const done = playT.waitNav;
      playT.waitNav = null;
      done(true, playT.lastNavUrl);
    }
  }
}

/* ---------- reproducir toma (solo o grabando video) ---------- */

function sameNavTarget(actual, expected) {
  if (!expected) return true;
  try {
    const a = new URL(actual), b = new URL(expected);
    return a.origin === b.origin && a.pathname === b.pathname;
  } catch {
    return true;
  }
}

function waitForNav(ms = 6000, sinceSeq = null, expectUrl = '') {
  return new Promise((resolve) => {
    if (!playT || playT.cancelled) { resolve(false); return; }
    if (sinceSeq != null && playT.navSeq > sinceSeq) {
      resolve(sameNavTarget(playT.lastNavUrl, expectUrl));
      return;
    }
    let settled = false;
    const finish = (arrived = false, url = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(tid);
      if (playT) playT.waitNav = null;
      resolve(!!arrived && sameNavTarget(url || playT?.lastNavUrl || '', expectUrl));
    };
    const tid = setTimeout(() => finish(false), ms);
    playT.timers.push({ tid, resolve: () => finish(false) });
    playT.waitNav = finish;
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    if (!playT || playT.cancelled || ms <= 0) { resolve(); return; }
    let settled = false;
    const done = () => { if (settled) return; settled = true; clearTimeout(tid); resolve(); };
    const tid = setTimeout(done, ms);
    playT.timers.push({ tid, resolve: done });
  });
}

export async function playTake(take, withVideo = false) {
  if (recT || playT) return;
  const p = ctx.activePane();
  if (!p) { toast('No hay ningún dispositivo activo'); return; }
  closePopovers();

  const run = { take, pane: p, cancelled: false, failed: false, timers: [], waitNav: null, navSeq: 0, lastNavUrl: '', withVideo, timer: 0, t0: performance.now() };
  playT = run;

  if (withVideo) {
    // Recarga la URL inicial antes de abrir la captura para mantener el gesto del usuario en getDisplayMedia
    const navWait = resetOnReplay && take.url ? (ctx.reloadUrl(p, take.url), waitForNav(7000, null, take.url)) : Promise.resolve(true);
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
          if (!run.failed) await sleep(500);
          finishPlay(run, !!run.failed);
          ctx.stopVideoRec();
          if (run.failed) toast('Toma detenida: la página esperada no cargó');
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
    const w = waitForNav(7000, null, take.url);
    ctx.reloadUrl(p, take.url);
    await w;
    if (run.cancelled) return;
    await sleep(300);
  }
  run.t0 = performance.now();
  await runSteps(run);
  if (!run.cancelled) {
    if (!run.failed) await sleep(350);
    finishPlay(run, !!run.failed);
    toast(run.failed ? 'Toma detenida: la página esperada no cargó' : 'Toma terminada');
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
      const matched = await waitForNav(4500, lastSeq, st.url || '');
      if (!matched) { run.failed = true; return; }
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
  const pending = run.timers.splice(0);
  for (const t of pending) { clearTimeout(t.tid); t.resolve(); }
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

// Reproducción controlada por el modo lote: devuelve una promesa que resuelve al terminar o cancelar
export async function runTakeForBatch(take, pane, { reset = true } = {}) {
  if (recT || playT) return false;
  const run = { take, pane, cancelled: false, failed: false, timers: [], waitNav: null, navSeq: 0, lastNavUrl: '', withVideo: true, timer: 0, t0: performance.now() };
  playT = run;
  ctx.onPlayChange(true);
  if (reset && take.url) {
    const w = waitForNav(7000, null, take.url);
    ctx.reloadUrl(pane, take.url);
    const loaded = await w;
    if (run.cancelled || !loaded) { finishPlay(run, true); return false; }
    await sleep(250);
  }
  run.t0 = performance.now();
  await runSteps(run);
  if (!run.cancelled && !run.failed) await sleep(450);
  const ok = !run.cancelled && !run.failed;
  finishPlay(run, !ok);
  return ok;
}
