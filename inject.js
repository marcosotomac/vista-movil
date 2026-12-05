// Corre en el mundo MAIN, solo dentro de los iframes del simulador (registrado dinámicamente
// mientras haya una pestaña de Vista Móvil abierta). En cualquier otro frame sale en la primera línea.
(() => {
  'use strict';
  if (window === window.top) return;
  const raw = window.name;
  if (typeof raw !== 'string' || !raw.startsWith('__vm__')) return;
  const ao = location.ancestorOrigins;
  if (!ao || ao.length !== 1 || !ao[0].startsWith('chrome-extension://')) return;
  let c;
  try { c = JSON.parse(raw.slice(6)); } catch { return; }
  const parentOrigin = ao[0];
  const send = (m) => { try { parent.postMessage({ __vm: 1, ...m }, parentOrigin); } catch {} };
  const getter = (o, p, v) => {
    try { Object.defineProperty(o, p, { get: () => v, configurable: true, enumerable: true }); } catch {}
  };
  const nativeMatchMedia = window.matchMedia;
  const N = Navigator.prototype;

  /* ---------- identidad ---------- */
  if (c.ua) {
    getter(N, 'userAgent', c.ua);
    getter(N, 'appVersion', c.ua.replace(/^Mozilla\//, ''));
    getter(N, 'platform', c.platform);
    getter(N, 'vendor', c.vendor);
    if (c.uaData) {
      const d = c.uaData;
      const brands = Object.freeze(d.brands.map((b) => Object.freeze({ ...b })));
      const low = { brands, mobile: d.mobile, platform: d.platform };
      getter(N, 'userAgentData', {
        ...low,
        getHighEntropyValues: () => Promise.resolve({
          ...low,
          platformVersion: d.platformVersion, model: d.model, architecture: '', bitness: '', wow64: false,
          uaFullVersion: d.fullVersion,
          fullVersionList: brands.map((b) => ({ brand: b.brand, version: b.brand.startsWith('Not') ? b.version + '.0.0.0' : d.fullVersion })),
        }),
        toJSON: () => low,
      });
    } else {
      try { delete N.userAgentData; } catch {}
    }
    getter(window, 'devicePixelRatio', c.dpr);
  }

  /* ---------- pantalla, orientación y postura (cambian al rotar o plegar, sin recargar) ---------- */
  let env = c.env || { sw: c.sw, sh: c.sh, land: c.sw > c.sh, angle: 0, fold: false, posture: 'continuous', segs: null };
  const live = (o, p, fn) => { try { Object.defineProperty(o, p, { get: fn, configurable: true, enumerable: true }); } catch {} };
  const orientType = () => (env.land ? 'landscape-primary' : 'portrait-primary');
  if (c.ua) {
    const Sc = Screen.prototype;
    live(Sc, 'width', () => env.sw);
    live(Sc, 'height', () => env.sh);
    live(Sc, 'availWidth', () => env.sw);
    live(Sc, 'availHeight', () => env.sh);
    if (window.ScreenOrientation) {
      live(ScreenOrientation.prototype, 'type', orientType);
      live(ScreenOrientation.prototype, 'angle', () => env.angle);
    }
    if (c.touchDevice) live(window, 'orientation', () => env.angle);
  }
  let posture = null;
  if (env.fold) {
    // Device Posture API: navigator.devicePosture.type = 'continuous' | 'folded'
    posture = new EventTarget();
    let onchange = null;
    live(posture, 'type', () => env.posture);
    Object.defineProperty(posture, 'onchange', {
      get: () => onchange,
      set: (fn) => { if (onchange) posture.removeEventListener('change', onchange); onchange = typeof fn === 'function' ? fn : null; if (onchange) posture.addEventListener('change', onchange); },
    });
    live(N, 'devicePosture', () => posture);
    // Viewport Segments API: una región por cada lado del pliegue
    const segments = () => (env.segs || [[0, 0, innerWidth, innerHeight]]).map(([x, y, w, h]) => new DOMRect(x, y, w, h));
    if (window.viewport && typeof window.viewport === 'object') live(Object.getPrototypeOf(window.viewport), 'segments', segments);
    else live(window, 'viewport', () => ({ segments: segments() }));
    const segCount = (axis) => (env.segs ? (axis === 'h' ? (env.segs[0][1] === env.segs[1][1] ? 2 : 1) : (env.segs[0][0] === env.segs[1][0] ? 2 : 1)) : 1);
    const prevMatch = window.matchMedia;
    const YES = '(min-width:0px)';
    const NO = '(max-width:0px)';
    const foldQuery = (q) => String(q)
      .replace(/\(\s*device-posture\s*:\s*(continuous|folded)\s*\)/gi, (_, t) => (t.toLowerCase() === env.posture ? YES : NO))
      .replace(/\(\s*horizontal-viewport-segments\s*:\s*(\d+)\s*\)/gi, (_, n) => (+n === segCount('h') ? YES : NO))
      .replace(/\(\s*vertical-viewport-segments\s*:\s*(\d+)\s*\)/gi, (_, n) => (+n === segCount('v') ? YES : NO));
    window.matchMedia = function matchMedia(q) { return prevMatch.call(this, foldQuery(q)); };
  }
  function applyEnv(next) {
    const prev = env;
    env = next;
    if (prev.land !== next.land || prev.angle !== next.angle) {
      try { screen.orientation?.dispatchEvent(new Event('change')); } catch {}
      if (c.touchDevice) dispatchEvent(new Event('orientationchange'));
    }
    if (posture && prev.posture !== next.posture) posture.dispatchEvent(new Event('change'));
  }

  if (c.lang) {
    getter(N, 'language', c.lang);
    getter(N, 'languages', Object.freeze([c.lang, c.lang.split('-')[0]]));
  }

  if (c.geo && navigator.geolocation) {
    const G = Geolocation.prototype;
    const pos = () => ({
      coords: {
        latitude: c.geo.lat, longitude: c.geo.lng, accuracy: 12,
        altitude: null, altitudeAccuracy: null, heading: null, speed: null,
        toJSON() { return { latitude: this.latitude, longitude: this.longitude, accuracy: this.accuracy }; },
      },
      timestamp: Date.now(),
    });
    let watchId = 0;
    G.getCurrentPosition = function (ok) { if (typeof ok === 'function') setTimeout(() => ok(pos()), 40); };
    G.watchPosition = function (ok) { if (typeof ok === 'function') setTimeout(() => ok(pos()), 40); return ++watchId; };
    G.clearWatch = function () {};
  }

  /* ---------- pantalla táctil ---------- */
  if (c.touchDevice) {
    getter(N, 'maxTouchPoints', 5);
    const touchTypes = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    for (const target of [window, Document.prototype, Element.prototype]) {
      for (const type of touchTypes) {
        const key = Symbol(type);
        try {
          Object.defineProperty(target, 'on' + type, {
            configurable: true, enumerable: true,
            get() { return this[key] ?? null; },
            set(fn) {
              if (this[key]) this.removeEventListener(type, this[key]);
              this[key] = typeof fn === 'function' ? fn : null;
              if (this[key]) this.addEventListener(type, this[key]);
            },
          });
        } catch {}
      }
    }
    const YES = '(min-width:0px)';
    const NO = '(max-width:0px)';
    const fixQuery = (q) => String(q)
      .replace(/\(\s*(?:any-)?pointer\s*:\s*coarse\s*\)/gi, YES)
      .replace(/\(\s*(?:any-)?pointer\s*:\s*fine\s*\)/gi, NO)
      .replace(/\(\s*(?:any-)?hover\s*:\s*none\s*\)/gi, YES)
      .replace(/\(\s*(?:any-)?hover\s*:\s*hover\s*\)/gi, NO)
      .replace(/\(\s*(?:any-)?pointer\s*\)/gi, YES)
      .replace(/\(\s*(?:any-)?hover\s*\)/gi, NO);
    const innerMatch = window.matchMedia;
    window.matchMedia = function matchMedia(q) { return innerMatch.call(this, fixQuery(q)); };
  }

  /* ---------- estilos ---------- */
  let css = '';
  if (c.hideSb) css += '*{scrollbar-width:none!important}';
  if (c.touch) {
    css += 'html,html *{cursor:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'26\' height=\'26\'%3E%3Ccircle cx=\'13\' cy=\'13\' r=\'10\' fill=\'rgba(0,0,0,.22)\' stroke=\'rgba(255,255,255,.95)\' stroke-width=\'1.5\'/%3E%3C/svg%3E") 13 13,auto!important}';
    css += 'html.__vm-drag,html.__vm-drag *{user-select:none!important;-webkit-user-select:none!important}';
    css += 'html.__vm-s,html.__vm-s *{scroll-behavior:auto!important}';
  }
  if (css) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch {}
  }

  /* ---------- el mouse se comporta como un dedo ---------- */
  let lastUser = 0;
  const markUser = () => { lastUser = performance.now(); };
  addEventListener('pointerdown', markUser, { capture: true, passive: true });
  addEventListener('keydown', markUser, { capture: true, passive: true });

  if (c.touch) {
    const NO_DRAG = 'input,textarea,select,option,[contenteditable=""],[contenteditable="true"],[draggable="true"],video,audio,canvas';
    let tgt = null;
    let id = 0;
    let drag = null;
    let momentum = 0;

    const fire = (type, e) => {
      const t = new Touch({
        identifier: id, target: tgt,
        clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, pageX: e.pageX, pageY: e.pageY,
        radiusX: 11, radiusY: 11, force: 1,
      });
      const live = type === 'touchstart' || type === 'touchmove' ? [t] : [];
      return tgt.dispatchEvent(new TouchEvent(type, {
        bubbles: true, cancelable: true, composed: true, view: window,
        touches: live, targetTouches: live, changedTouches: [t],
      }));
    };

    const scrollable = (el, axis) => {
      const cs = getComputedStyle(el);
      return axis === 'y'
        ? /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
        : /(auto|scroll|overlay)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    };
    const scrollerFor = (start) => {
      const out = { x: null, y: null };
      let el = start;
      while (el && el !== document.body && el !== document.documentElement && (!out.x || !out.y)) {
        if (el.nodeType === 1) {
          if (!out.y && scrollable(el, 'y')) out.y = el;
          if (!out.x && scrollable(el, 'x')) out.x = el;
        }
        el = el.parentElement || el.getRootNode?.().host || null;
      }
      return out;
    };
    const page = () => document.scrollingElement || document.documentElement;
    // Desplaza en el contenedor más cercano y encadena a la página cuando llega al límite
    const scrollBy = (sc, dx, dy) => {
      if (dy) {
        const el = sc.y;
        const before = el ? el.scrollTop : 0;
        if (el) el.scrollTop = before + dy;
        if (!el || el.scrollTop === before) page().scrollTop += dy;
      }
      if (dx) {
        const el = sc.x;
        const before = el ? el.scrollLeft : 0;
        if (el) el.scrollLeft = before + dx;
        if (!el || el.scrollLeft === before) page().scrollLeft += dx;
      }
    };
    const html = () => document.documentElement.classList;
    const stopMomentum = () => { if (momentum) cancelAnimationFrame(momentum); momentum = 0; html().remove('__vm-s'); };

    addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !e.isTrusted) return;
      stopMomentum();
      tgt = e.target; id++;
      const allowed = fire('touchstart', e);
      if (!allowed) e.preventDefault();
      const noDrag = !!e.target.closest?.(NO_DRAG);
      drag = {
        x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY,
        moved: false, on: allowed && !noDrag, sc: noDrag ? null : scrollerFor(e.target),
        samples: [[performance.now(), e.clientX, e.clientY]],
      };
    }, true);

    addEventListener('mousemove', (e) => {
      if (!tgt || !e.isTrusted) return;
      if (!(e.buttons & 1)) { end(e); return; }
      const allowed = fire('touchmove', e);
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) {
        drag.moved = true;
        if (drag.on) { html().add('__vm-drag', '__vm-s'); getSelection()?.removeAllRanges(); }
      }
      if (drag.moved && drag.on && allowed) {
        scrollBy(drag.sc, drag.x - e.clientX, drag.y - e.clientY);
        const now = performance.now();
        drag.samples.push([now, e.clientX, e.clientY]);
        while (drag.samples.length > 2 && now - drag.samples[0][0] > 90) drag.samples.shift();
      }
      drag.x = e.clientX; drag.y = e.clientY;
    }, true);

    const end = (e) => {
      if (!tgt) return;
      fire('touchend', e);
      tgt = null;
      const d = drag;
      drag = null;
      html().remove('__vm-drag');
      if (!d || !d.moved) return;
      // Evita que soltar después de arrastrar cuente como toque
      const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', block, true), 60);
      if (!d.on) { html().remove('__vm-s'); return; }
      // Inercia: velocidad de los últimos ~90 ms con desaceleración exponencial
      const a = d.samples[0];
      const b = d.samples[d.samples.length - 1];
      const dt = Math.max(1, b[0] - a[0]);
      if (performance.now() - b[0] > 80) { html().remove('__vm-s'); return; }
      let vx = -(b[1] - a[1]) / dt;
      let vy = -(b[2] - a[2]) / dt;
      let last = performance.now();
      const step = (now) => {
        const ms = Math.min(32, now - last);
        last = now;
        scrollBy(d.sc, vx * ms, vy * ms);
        const k = Math.pow(0.9965, ms);
        vx *= k; vy *= k;
        if (Math.abs(vx) + Math.abs(vy) > 0.02) momentum = requestAnimationFrame(step);
        else stopMomentum();
      };
      if (Math.abs(vx) + Math.abs(vy) > 0.15) momentum = requestAnimationFrame(step);
      else html().remove('__vm-s');
    };
    addEventListener('mouseup', (e) => { if (e.isTrusted) end(e); }, true);
    addEventListener('wheel', stopMomentum, { capture: true, passive: true });
    addEventListener('blur', () => { tgt = null; drag = null; html().remove('__vm-drag', '__vm-s'); });
  }

  /* ---------- enlaces que abrirían otra pestaña ---------- */
  const keepInFrame = (el, attr) => {
    const t = (el.getAttribute(attr) || document.querySelector('base[target]')?.getAttribute('target') || '').trim();
    if (!t || t.toLowerCase() === '_self') return;
    if (!t.startsWith('_') && document.querySelector(`iframe[name="${CSS.escape(t)}"],frame[name="${CSS.escape(t)}"]`)) return;
    el.setAttribute(attr, '_self');
  };
  document.addEventListener('click', (e) => {
    const a = e.target?.closest?.('a[href],area[href]');
    if (a) keepInFrame(a, 'target');
  }, true);
  document.addEventListener('submit', (e) => { if (e.target instanceof HTMLFormElement) keepInFrame(e.target, 'target'); }, true);

  /* ---------- teclado en pantalla ---------- */
  const TEXTLESS = /^(button|submit|reset|checkbox|radio|file|image|range|color|hidden|date|time|datetime-local|month|week)$/i;
  const editable = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !TEXTLESS.test(el.type)));
  const deepActive = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  let kbOpen = false;
  let kbTimer = 0;
  document.addEventListener('focusin', () => {
    const el = deepActive();
    if (!editable(el)) return;
    clearTimeout(kbTimer);
    if (!kbOpen && performance.now() - lastUser > 1200) return; // autofocus sin toque: el teclado real no aparece
    kbOpen = true;
    const mode = (el.getAttribute('inputmode') || el.type || '').toLowerCase();
    send({ t: 'kb', show: true, numeric: /^(numeric|decimal|tel|number)$/.test(mode), enter: el.getAttribute('enterkeyhint') || (el.type === 'search' ? 'search' : el.form ? 'go' : '') });
  }, true);
  document.addEventListener('focusout', () => {
    clearTimeout(kbTimer);
    kbTimer = setTimeout(() => {
      if (editable(deepActive()) || !kbOpen) return;
      kbOpen = false;
      send({ t: 'kb', show: false });
    }, 60);
  }, true);

  const pressKey = (k) => {
    const el = deepActive();
    if (!editable(el)) return;
    if (k === '\b') { document.execCommand('delete'); return; }
    if (k === '\n') {
      if (el.tagName === 'TEXTAREA' || el.isContentEditable) { document.execCommand('insertLineBreak') || document.execCommand('insertText', false, '\n'); return; }
      const init = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, composed: true };
      const go = el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      if (go && el.form) { try { el.form.requestSubmit(); } catch {} }
      return;
    }
    document.execCommand('insertText', false, k);
  };

  const revealFocused = (overlap) => {
    const el = deepActive();
    if (!editable(el) || !overlap) return;
    const r = el.getBoundingClientRect();
    const limit = innerHeight - overlap - 16;
    if (r.bottom > limit) scrollBy({ top: r.bottom - limit, behavior: 'smooth' });
  };

  /* ---------- color de la página (para teñir las barras como Safari y Chrome) ---------- */
  const clear = (v) => !v || v === 'transparent' || /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(v);
  const bgAt = (el) => {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      const v = getComputedStyle(el).backgroundColor;
      if (!clear(v)) return v;
    }
    return '';
  };
  let themeQueued = false;
  let lastTheme = '';
  const theme = () => {
    themeQueued = false;
    if (!document.documentElement) return;
    let color = '';
    let meta = false;
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
      const media = m.getAttribute('media');
      if (!media || nativeMatchMedia.call(window, media).matches) { color = m.getAttribute('content') || ''; meta = !!color; break; }
    }
    if (!color && document.body) color = bgAt(document.elementFromPoint(innerWidth / 2, 2)) || bgAt(document.body);
    if (!color) color = getComputedStyle(document.documentElement).backgroundColor;
    if (clear(color)) color = '#ffffff';
    const key = color + meta;
    if (key === lastTheme) return;
    lastTheme = key;
    send({ t: 'theme', color, meta });
  };
  const queueTheme = () => { if (!themeQueued) { themeQueued = true; requestAnimationFrame(theme); } };

  /* ---------- comunicación con el simulador ---------- */
  const nav = () => { send({ t: 'nav', url: location.href, title: document.title }); queueTheme(); };
  nav();
  document.addEventListener('DOMContentLoaded', () => {
    nav();
    if (document.head) {
      new MutationObserver(queueTheme).observe(document.head, { subtree: true, childList: true, attributes: true, attributeFilter: ['content', 'media'] });
    }
  }, { once: true });
  addEventListener('load', () => setTimeout(queueTheme, 300), { once: true });
  for (const k of ['pushState', 'replaceState']) {
    const orig = history[k];
    history[k] = function () { const r = orig.apply(this, arguments); queueMicrotask(nav); return r; };
  }
  addEventListener('popstate', nav);
  addEventListener('hashchange', nav);
  addEventListener('pointerdown', () => send({ t: 'focus' }), { capture: true, passive: true });
  try { nativeMatchMedia.call(window, '(prefers-color-scheme: dark)').addEventListener('change', queueTheme); } catch {}

  // Posición del dedo para el indicador de toques (solo mientras se graba o presenta)
  let ptrOn = !!c.ptr;
  let ptrMsg = null;
  let ptrRaf = 0;
  const ptrFlush = () => { ptrRaf = 0; if (ptrMsg) send(ptrMsg); ptrMsg = null; };
  const ptr = (e) => {
    if (!ptrOn || !e.isTrusted) return;
    ptrMsg = { t: 'ptr', x: e.clientX, y: e.clientY, d: (e.buttons & 1) === 1 };
    if (e.type !== 'pointermove') ptrFlush(); // pulsar y soltar se envían al instante
    else if (!ptrRaf) ptrRaf = requestAnimationFrame(ptrFlush);
  };
  for (const t of ['pointermove', 'pointerdown', 'pointerup']) addEventListener(t, ptr, { capture: true, passive: true });
  document.addEventListener('mouseout', (e) => { if (ptrOn && !e.relatedTarget) send({ t: 'ptr', out: true }); }, { passive: true });

  let applied = null;
  const root = () => document.scrollingElement || document.documentElement;
  if (c.syncScroll) {
    let pending = false;
    addEventListener('scroll', () => {
      if (applied && Math.abs(scrollY - applied.y) < 2 && Math.abs(scrollX - applied.x) < 2) { applied = null; return; }
      applied = null;
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const r = root();
        const my = r.scrollHeight - innerHeight;
        const mx = r.scrollWidth - innerWidth;
        send({ t: 'scroll', y: my > 0 ? scrollY / my : 0, x: mx > 0 ? scrollX / mx : 0 });
      });
    }, { passive: true });
  }

  addEventListener('message', (e) => {
    if (e.source !== parent || e.origin !== parentOrigin) return;
    const m = e.data;
    if (!m || m.__vm !== 1) return;
    if (m.t === 'key') pressKey(m.k);
    else if (m.t === 'kbh') revealFocused(m.h);
    else if (m.t === 'ptr') ptrOn = !!m.on;
    else if (m.t === 'env' && m.env) applyEnv(m.env);
    else if (m.t === 'scroll' && c.syncScroll) {
      const r = root();
      const x = Math.round(m.x * Math.max(0, r.scrollWidth - innerWidth));
      const y = Math.round(m.y * Math.max(0, r.scrollHeight - innerHeight));
      applied = { x, y };
      scrollTo({ left: x, top: y, behavior: 'instant' });
    }
  });
})();
