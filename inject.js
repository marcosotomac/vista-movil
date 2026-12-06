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

  /* ---------- zona horaria ---------- */
  // Zona horaria simulada: Date e Intl se comportan como en un teléfono configurado en `tz`.
  // El instante (Date.now, getTime) no cambia; solo la hora local y su presentación.
  function installTimeZone(G, tz) {
    const NativeDate = G.Date;
    const NDTF = G.Intl.DateTimeFormat;
    try { new NDTF('en-US', { timeZone: tz }); } catch { return; }
    const P = NativeDate.prototype;
    const nat = {};
    for (const k of Object.getOwnPropertyNames(P)) if (typeof P[k] === 'function') nat[k] = P[k];
    const time = (d) => nat.getTime.call(d);

    // Desfase (minutos al este de UTC) en un instante dado, con caché por hora
    const parts = new NDTF('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' });
    const cache = new Map();
    const offsetAt = (t) => {
      if (!Number.isFinite(t)) return 0;
      const key = Math.floor(t / 900000); // los cambios de horario caen en múltiplos de 15 min
      let o = cache.get(key);
      if (o !== undefined) return o;
      const v = {};
      for (const p of parts.formatToParts(new NativeDate(key * 900000))) v[p.type] = p.value;
      let y = +v.year;
      if (v.era === 'BC' || v.era === 'B') y = 1 - y;
      const u = new NativeDate(0);
      nat.setUTCFullYear.call(u, y, v.month - 1, v.day);
      nat.setUTCHours.call(u, +v.hour, +v.minute, +v.second, 0);
      o = Math.round((time(u) - key * 900000) / 60000);
      if (cache.size > 4096) cache.clear();
      cache.set(key, o);
      return o;
    };
    // Hora local (como milisegundos "UTC" de pared) → instante real. Igual que el motor nativo:
    // en la hora repetida (fin del horario de verano) gana la primera; en la que no existe
    // (inicio) se usa el desfase anterior al cambio, así 2:30 pasa a ser 3:30.
    const fromLocal = (local) => {
      if (!Number.isFinite(local)) return NaN;
      const before = offsetAt(local - 43200000), after = offsetAt(local + 43200000);
      if (offsetAt(local - before * 60000) === before) return local - before * 60000;
      if (offsetAt(local - after * 60000) === after) return local - after * 60000;
      return local - before * 60000;
    };
    const wall = (d) => { const t = time(d); return Number.isFinite(t) ? new NativeDate(t + offsetAt(t) * 60000) : null; };

    // Getters locales: los de UTC aplicados sobre la hora de pared
    const GET = { FullYear: 'getUTCFullYear', Month: 'getUTCMonth', Date: 'getUTCDate', Day: 'getUTCDay', Hours: 'getUTCHours', Minutes: 'getUTCMinutes', Seconds: 'getUTCSeconds', Milliseconds: 'getUTCMilliseconds' };
    const def = (name, fn) => Object.defineProperty(P, name, { value: fn, writable: true, configurable: true, enumerable: false });
    for (const [k, u] of Object.entries(GET)) {
      def('get' + k, { ['get' + k]() { const w = wall(this); return w ? nat[u].call(w) : NaN; } }['get' + k]);
    }
    def('getYear', function getYear() { const w = wall(this); return w ? nat.getUTCFullYear.call(w) - 1900 : NaN; });
    def('getTimezoneOffset', function getTimezoneOffset() { const t = time(this); return Number.isFinite(t) ? -offsetAt(t) : NaN; });
    for (const k of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
      def('set' + k, { ['set' + k](...a) {
        const w = wall(this);
        if (!w) { if (k !== 'FullYear') return NaN; nat.setTime.call(this, 0); return P['set' + k].apply(this, a); }
        nat['setUTC' + k].apply(w, a);
        return nat.setTime.call(this, fromLocal(time(w)));
      } }['set' + k]);
    }
    def('setYear', function setYear(y) { y = +y; return this.setFullYear(y >= 0 && y <= 99 ? 1900 + y : y); });

    // Presentación
    const lang = () => G.navigator.language || 'en-US';
    const pad = (n, l = 2) => String(Math.abs(n)).padStart(l, '0');
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const zoneName = (t) => {
      try { return new NDTF(lang(), { timeZone: tz, timeZoneName: 'long' }).formatToParts(new NativeDate(t)).find((p) => p.type === 'timeZoneName')?.value || tz; } catch { return tz; }
    };
    const gmt = (t) => { const o = offsetAt(t); return `GMT${o < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(o) / 60))}${pad(Math.abs(o) % 60)}`; };
    const dateStr = (w) => `${DAYS[nat.getUTCDay.call(w)]} ${MONTHS[nat.getUTCMonth.call(w)]} ${pad(nat.getUTCDate.call(w))} ${(() => { const y = nat.getUTCFullYear.call(w); return y < 0 ? '-' + pad(-y, 6) : pad(y, 4); })()}`;
    const timeStr = (w, t) => `${pad(nat.getUTCHours.call(w))}:${pad(nat.getUTCMinutes.call(w))}:${pad(nat.getUTCSeconds.call(w))} ${gmt(t)} (${zoneName(t)})`;
    def('toString', function toString() { const w = wall(this); return w ? `${dateStr(w)} ${timeStr(w, time(this))}` : 'Invalid Date'; });
    def('toDateString', function toDateString() { const w = wall(this); return w ? dateStr(w) : 'Invalid Date'; });
    def('toTimeString', function toTimeString() { const w = wall(this); return w ? timeStr(w, time(this)) : 'Invalid Date'; });
    const withTz = (o) => (o && o.timeZone !== undefined ? o : { ...(o || {}), timeZone: tz });
    for (const k of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      def(k, { [k](locales, options) { return nat[k].call(this, locales, withTz(options)); } }[k]);
    }

    // Constructor: componentes sueltos y textos sin zona se leen como hora local simulada
    const realLocal = (t) => t - nat.getTimezoneOffset.call(new NativeDate(t)) * 60000; // instante leído en la zona real → pared
    const hasZone = (s) => /(?:Z|[+-]\d\d:?\d\d|\b(?:GMT|UTC|UT)\b)\s*(?:\(.*\))?\s*$/i.test(s.trim()) || /^\d{4}(?:-\d\d(?:-\d\d)?)?$/.test(s.trim()) || /^[+-]\d{6}(?:-\d\d(?:-\d\d)?)?$/.test(s.trim());
    const parse = (s) => {
      s = String(s);
      const t = NativeDate.parse(s);
      if (!Number.isFinite(t) || hasZone(s)) return t;
      return fromLocal(realLocal(t));
    };
    const Fake = new Proxy(NativeDate, {
      construct(target, args, nt) {
        let d;
        if (args.length === 0) d = Reflect.construct(target, [], nt);
        else if (args.length === 1) {
          const a = args[0];
          d = typeof a === 'string' ? Reflect.construct(target, [parse(a)], nt) : Reflect.construct(target, [a], nt);
        } else {
          const u = NativeDate.UTC(...args);
          const yr = +args[0];
          // Date.UTC trata 0–99 como 1900–1999, igual que el constructor local
          d = Reflect.construct(target, [fromLocal(Number.isFinite(yr) ? u : NaN)], nt);
        }
        return d;
      },
      apply() { return new Fake().toString(); },
      get(target, k, r) { return k === 'parse' ? parse : Reflect.get(target, k, r); },
    });
    def('constructor', Fake);
    G.Date = Fake;

    // Intl.DateTimeFormat sin timeZone explícita usa la simulada
    const DTF = new Proxy(NDTF, {
      construct(target, [l, o], nt) { return Reflect.construct(target, [l, withTz(o)], nt); },
      apply(target, self, [l, o]) { return Reflect.apply(target, self, [l, withTz(o)]); },
    });
    try { Object.defineProperty(NDTF.prototype, 'constructor', { value: DTF, writable: true, configurable: true }); } catch {}
    G.Intl.DateTimeFormat = DTF;
    if (G.Temporal?.Now?.timeZoneId) { try { G.Temporal.Now.timeZoneId = () => tz; } catch {} }
  }
  if (c.tz) installTimeZone(window, c.tz);

  /* ---------- simulación de visión ----------
     Chromium no aplica filtros SVG del documento padre a un iframe de otro proceso, así que la matriz
     (la misma de DevTools, en linearRGB) se aplica aquí, sobre <html>: en la raíz el filtro no altera
     position: fixed. Hoja adoptada: no toca el DOM de la página. Desenfoque y contraste los pone el padre. */
  const VISION = {
    protanopia: '0.152 1.053 -0.205 0 0 0.115 0.786 0.099 0 0 -0.004 -0.048 1.052 0 0 0 0 0 1 0',
    deuteranopia: '0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0',
    tritanopia: '1.256 -0.077 -0.179 0 0 -0.078 0.931 0.148 0 0 0.005 0.691 0.304 0 0 0 0 0 1 0',
    achromatopsia: '0.213 0.715 0.072 0 0 0.213 0.715 0.072 0 0 0.213 0.715 0.072 0 0 0 0 0 1 0',
  };
  let visionSheet = null;
  function applyVision(v) {
    const m = VISION[v];
    if (!m && !visionSheet) return;
    if (!visionSheet) visionSheet = new CSSStyleSheet();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" color-interpolation-filters="linearRGB"><feColorMatrix values="${m}"/></filter></svg>`;
    visionSheet.replaceSync(m ? `html { filter: url("data:image/svg+xml,${encodeURIComponent(svg)}#f") !important; }` : '');
    const list = document.adoptedStyleSheets;
    if (m && !list.includes(visionSheet)) document.adoptedStyleSheets = [...list, visionSheet];
  }
  applyVision(c.vision);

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

    // Las reglas @media (hover/pointer) de las hojas de estilo también responden como en el teléfono:
    // sin esto, el mouse activaría los estilos «solo con puntero fino» (p. ej. hover: de Tailwind).
    // Cada hoja se reescribe una sola vez; las de otro origen sin CORS no son legibles y quedan igual.
    const HOVERQ = /(?:hover|pointer)/i;
    const seen = new WeakSet();
    const fixMedia = (ml) => {
      const t = ml?.mediaText;
      if (!t || !HOVERQ.test(t)) return;
      const n = fixQuery(t);
      if (n !== t) { try { ml.mediaText = n; } catch {} }
    };
    const fixRules = (rules) => {
      for (const r of rules) {
        if (r instanceof CSSMediaRule) fixMedia(r.media);
        if (r instanceof CSSImportRule) { fixMedia(r.media); fixSheet(r.styleSheet); }
        if (r.cssRules) fixRules(r.cssRules); // @media, @supports, @layer y @container anidados
      }
    };
    function fixSheet(sh) {
      if (!sh || seen.has(sh)) return;
      let rules;
      try { rules = sh.cssRules; } catch { return; }
      seen.add(sh);
      fixMedia(sh.media);
      fixRules(rules);
    }
    let scanQueued = false;
    const scan = () => {
      scanQueued = false;
      for (const sh of document.styleSheets) fixSheet(sh);
      for (const sh of document.adoptedStyleSheets) fixSheet(sh);
    };
    const queueScan = () => { if (!scanQueued) { scanQueued = true; queueMicrotask(scan); } };
    const isSheetNode = (n) => n.nodeName === 'STYLE' || n.nodeName === 'LINK';
    new MutationObserver((list) => {
      for (const m of list) {
        if (isSheetNode(m.target)) { queueScan(); return; }
        for (const n of m.addedNodes) if (isSheetNode(n)) { queueScan(); return; }
      }
    }).observe(document, { childList: true, subtree: true });
    // <link> termina de cargar después de insertarse; load no burbujea pero se ve en captura
    document.addEventListener('load', (e) => { if (e.target?.nodeName === 'LINK') queueScan(); }, true);
    // CSS-in-JS en producción inserta reglas sueltas; las hojas construidas se reescriben al reemplazarlas
    const SP = CSSStyleSheet.prototype;
    const insertRule = SP.insertRule;
    SP.insertRule = function (rule, index) {
      const i = insertRule.apply(this, arguments);
      if (HOVERQ.test(rule)) { try { const r = this.cssRules[i]; if (r instanceof CSSMediaRule) fixMedia(r.media); if (r.cssRules) fixRules(r.cssRules); } catch {} }
      return i;
    };
    const replaceSync = SP.replaceSync;
    SP.replaceSync = function (text) { replaceSync.call(this, text); seen.delete(this); fixSheet(this); };
    const replace = SP.replace;
    SP.replace = function (text) { return replace.call(this, text).then((sh) => { seen.delete(sh); fixSheet(sh); return sh; }); };
    document.addEventListener('DOMContentLoaded', queueScan, { once: true });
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
      if (privPick || inspOn || e.button !== 0 || !e.isTrusted) return;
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
  // Campos editables visibles en orden del documento: las flechas ‹ › de la barra de formularios de iOS
  const fields = () => [...document.querySelectorAll('input, textarea, [contenteditable=""], [contenteditable="true"]')]
    .filter((f) => editable(f) && !f.disabled && !f.readOnly && f.getClientRects().length && getComputedStyle(f).visibility !== 'hidden');
  const moveField = (d) => {
    const list = fields(), i = list.indexOf(deepActive()), next = list[i + d];
    if (i < 0 || !next) return;
    lastUser = performance.now();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  document.addEventListener('focusin', () => {
    const el = deepActive();
    if (!editable(el)) return;
    clearTimeout(kbTimer);
    if (!kbOpen && performance.now() - lastUser > 1200) return; // autofocus sin toque: el teclado real no aparece
    kbOpen = true;
    const mode = (el.getAttribute('inputmode') || el.type || '').toLowerCase();
    const i = fields().indexOf(el), n = fields().length;
    const vp = document.querySelector('meta[name="viewport"]')?.content || '';
    send({ t: 'kb', show: true, resizes: /interactive-widget\s*=\s*resizes-content/.test(vp), numeric: /^(numeric|decimal|tel|number)$/.test(mode), enter: el.getAttribute('enterkeyhint') || (el.type === 'search' ? 'search' : el.form ? 'go' : ''), prev: i > 0, next: i >= 0 && i < n - 1 });
  }, true);
  document.addEventListener('focusout', () => {
    clearTimeout(kbTimer);
    kbTimer = setTimeout(() => {
      if (editable(deepActive()) || !kbOpen) return;
      kbOpen = false;
      send({ t: 'kb', show: false });
    }, 60);
  }, true);

  const secretEls = new WeakSet();
  const secret = (el) => {
    if (!el || el.tagName !== 'INPUT') return false;
    if (el.type === 'password' || /password/i.test(el.autocomplete || '')) {
      secretEls.add(el);
      return true;
    }
    return secretEls.has(el);
  };
  let takeRec = false, takePlaying = false, syncIn = !!c.syncInput, syncBusy = false;
  const emitAct = (ev) => {
    if (takePlaying || syncBusy) return;
    if (ev.sec) {
      // Nunca exponer contraseñas en claro en tomas guardadas ni reenviarlas por sincronización
      if (takeRec) {
        const masked = ev.k === 'char'
          ? { ...ev, ch: '•' }
          : ev.k === 'setval'
            ? { ...ev, val: '•'.repeat(Math.min(12, Math.max(4, String(ev.val || '').length))) }
            : ev;
        send({ t: 'take-ev', ev: masked });
      }
      return;
    }
    if (takeRec) send({ t: 'take-ev', ev });
    if (syncIn && ev.k !== 'scroll') send({ t: 'sync-ev', ev });
  };
  const pressKey = (k) => {
    const el = deepActive();
    if (!editable(el)) return;
    if (ptrOn) send({ t: 'kd', kind: k === '\b' || k === '\n' ? 'special' : 'char', k: k === '\b' ? '⌫' : k === '\n' ? '⏎' : secret(el) ? '•' : k });
    if ((takeRec || syncIn) && !takePlaying && !syncBusy) {
      const sel = selectorOf(el);
      const sec = secret(el) || undefined;
      if (k === '\b') emitAct({ k: 'key', sel, key: 'Backspace', sec });
      else if (k === '\n') emitAct({ k: 'key', sel, key: 'Enter', sec });
      else emitAct({ k: 'char', sel, ch: k, sec });
    }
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

  // Con el teclado de iOS abierto: primero se desplaza el documento; si el campo sigue tapado (un
  // campo fijo abajo, como el de un chat, o el final de la página), Safari desplaza toda la vista
  // hacia arriba sin cambiar innerHeight. Eso último lo hace el simulador (mensaje «pan»).
  const revealFocused = (overlap) => {
    const el = deepActive();
    if (!editable(el) || !overlap) return;
    const limit = innerHeight - overlap - 12;
    const need = () => Math.max(0, Math.ceil(el.getBoundingClientRect().bottom - limit));
    let fixed = false;
    for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
      const pos = getComputedStyle(a).position;
      if (pos === 'fixed' || pos === 'sticky') { fixed = true; break; }
    }
    if (fixed) { send({ t: 'pan', y: need() }); return; }
    const d = need();
    if (!d) return;
    scrollBy({ top: d, behavior: 'smooth' });
    setTimeout(() => { if (deepActive() === el) send({ t: 'pan', y: need() }); }, 380);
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
    // color del pie (Safari tiñe con él la franja de su barra inferior)
    let bottom = document.body ? bgAt(document.elementFromPoint(innerWidth / 2, innerHeight - 2)) : '';
    if (clear(bottom)) bottom = color;
    const key = color + meta + bottom;
    if (key === lastTheme) return;
    lastTheme = key;
    send({ t: 'theme', color, meta, bottom });
  };
  const queueTheme = () => { if (!themeQueued) { themeQueued = true; requestAnimationFrame(theme); } };


  /* ---------- consola: errores, avisos y peticiones fallidas, para el panel del simulador ---------- */
  {
    // Resumen acotado de cualquier valor: nunca recorre objetos grandes ni dispara getters caros
    const brief = (v, depth = 0) => {
      try {
        if (v instanceof Error) {
          const where = (v.stack || '').split('\n').find((l) => /^\s*at\s/.test(l));
          return `${v.name}: ${v.message}${where ? ' — ' + where.trim().replace(/^at\s+/, '') : ''}`;
        }
        if (typeof v === 'string') return v.length > 400 ? v.slice(0, 400) + '…' : v;
        if (v === null || typeof v !== 'object') return typeof v === 'function' ? `ƒ ${v.name || ''}()` : String(v);
        if (v instanceof Node) return `<${(v.nodeName || '').toLowerCase()}${v.id ? '#' + v.id : ''}>`;
        if (depth > 1) return Array.isArray(v) ? `Array(${v.length})` : '{…}';
        if (Array.isArray(v)) return `[${v.slice(0, 8).map((x) => brief(x, depth + 1)).join(', ')}${v.length > 8 ? ', …' : ''}]`;
        const keys = Object.keys(v).slice(0, 8);
        return `{${keys.map((k) => `${k}: ${brief(v[k], depth + 1)}`).join(', ')}${Object.keys(v).length > 8 ? ', …' : ''}}`;
      } catch { return '[valor]'; }
    };
    const short = (u) => { try { const x = new URL(u, location.href); return x.origin === location.origin ? x.pathname + x.search : x.href; } catch { return String(u); } };
    let budget = 40, refill = 0;
    const log = (l, m, s = '') => {
      const now = performance.now();
      if (now - refill > 1000) { budget = 40; refill = now; }
      if (budget-- <= 0) return; // una página que escupe errores en bucle no satura el simulador
      send({ t: 'log', l, m: m.length > 1200 ? m.slice(0, 1200) + '…' : m, s });
    };
    for (const [k, l] of [['error', 'error'], ['warn', 'warn']]) {
      const orig = console[k];
      console[k] = function (...a) { log(l, a.map((x) => brief(x)).join(' ')); return orig.apply(this, a); };
    }
    addEventListener('error', (e) => {
      if (e instanceof ErrorEvent) {
        const er = e.error;
        log('error', er instanceof Error ? `${er.name}: ${er.message}` : e.message || 'Error', e.filename ? `${short(e.filename)}:${e.lineno}:${e.colno}` : '');
      } else {
        const t = e.target;
        const u = t && (t.currentSrc || t.src || t.href);
        if (u) log('net', `No se pudo cargar ${(t.tagName || '').toLowerCase()}: ${short(u)}`);
      }
    }, true);
    addEventListener('unhandledrejection', (e) => log('error', 'Promesa rechazada sin manejar: ' + brief(e.reason)));
    addEventListener('securitypolicyviolation', (e) => log('warn', `CSP bloqueó ${short(e.blockedURI) || e.blockedURI} (${e.effectiveDirective})`));
    const of = window.fetch;
    if (of) {
      window.fetch = function (input, init) {
        const p = of.apply(this, arguments);
        const method = (init?.method || input?.method || 'GET').toUpperCase();
        const url = short(input?.url || input);
        p.then((r) => { if (r.status >= 400) log('net', `${method} ${url} → ${r.status}${r.statusText ? ' ' + r.statusText : ''}`); },
          (err) => { if (err?.name !== 'AbortError') log('net', `${method} ${url} → falló (${err?.message || err})`); });
        return p;
      };
    }
    const XP = XMLHttpRequest.prototype, xo = XP.open, xs = XP.send;
    const info = new WeakMap();
    XP.open = function (m, u) { info.set(this, [String(m || 'GET').toUpperCase(), short(u)]); return xo.apply(this, arguments); };
    XP.send = function () {
      let aborted = false;
      this.addEventListener('abort', () => { aborted = true; }, { once: true });
      this.addEventListener('loadend', () => {
        const [m, u] = info.get(this) || ['GET', ''];
        if (!aborted && (this.status >= 400 || this.status === 0)) log('net', `${m} ${u} → ${this.status || 'falló'}`);
      }, { once: true });
      return xs.apply(this, arguments);
    };
  }

  /* ---------- comunicación con el simulador ---------- */
  const nav = () => { send({ t: 'nav', url: location.href, title: document.title, ready: document.readyState !== 'loading' }); queueTheme(); };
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

  // Teclas para el video (solo mientras se graba o presenta). En campos de contraseña solo se ve •
  const SPECIAL = {
    Enter: '⏎', Backspace: '⌫', Delete: '⌦', Tab: '⇥', Escape: 'esc', ArrowLeft: '←', ArrowRight: '→',
    ArrowUp: '↑', ArrowDown: '↓', PageUp: '⇞', PageDown: '⇟', Home: '↖', End: '↘',
  };
  const MODS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'Dead', 'Process', 'Unidentified', 'AltGraph']);
  const baseOf = (e) => {
    if (SPECIAL[e.key]) return SPECIAL[e.key];
    if (e.key === ' ') return 'Espacio';
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
    if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
    return e.key.length === 1 ? e.key.toUpperCase() : e.key;
  };
  // desplazarse con el trackpad no genera eventos de puntero: también cuenta como actividad
  let actT = 0;
  addEventListener('scroll', () => {
    if (!ptrOn) return;
    const now = performance.now();
    if (now - actT > 200) { actT = now; send({ t: 'act' }); }
  }, { capture: true, passive: true });
  addEventListener('keydown', (e) => {
    if ((takeRec || syncIn) && !takePlaying && !syncBusy && e.isTrusted && !e.isComposing && !MODS.has(e.key)) {
      const el = deepActive();
      if (editable(el)) {
        const sel = selectorOf(el);
        const sec = secret(el) || undefined;
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'a') emitAct({ k: 'selall', sel, sec });
        else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          if (e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape') emitAct({ k: 'key', sel, key: e.key, sec });
          else if ([...e.key].length === 1) emitAct({ k: 'char', sel, ch: e.key, sec });
        }
      }
    }
    if (!ptrOn || !e.isTrusted || e.isComposing || MODS.has(e.key)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'm' && !editable(deepActive())) {
      send({ t: 'mark' });
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const mods = (e.ctrlKey ? '⌃' : '') + (e.altKey ? '⌥' : '') + (e.shiftKey ? '⇧' : '') + (e.metaKey ? '⌘' : '');
      send({ t: 'kd', kind: 'combo', k: mods + baseOf(e) });
    } else if (SPECIAL[e.key] || /^F\d{1,2}$/.test(e.key)) {
      send({ t: 'kd', kind: 'special', k: (e.shiftKey && e.key === 'Tab' ? '⇧' : '') + (SPECIAL[e.key] || e.key) });
    } else if ([...e.key].length === 1) {
      send({ t: 'kd', kind: 'char', k: secret(deepActive()) ? '•' : e.key });
    }
  }, { capture: true, passive: true });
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

  // Barra de Safari en iPhone: se minimiza al bajar el documento y vuelve al subir, arriba del todo
  // o al llegar al final. Como en iOS, el scroll de un contenedor interno (un chat) no la mueve.
  if (c.touchDevice) {
    let lastY = scrollY, acc = 0, min = false;
    addEventListener('scroll', (e) => {
      if (e.target !== document && e.target !== document.documentElement) return;
      if (fsState) { lastY = scrollY; return; } // la captura de página completa desplaza sola: la barra no se mueve
      const y = scrollY, dy = y - lastY;
      lastY = y;
      const r = root();
      acc = Math.sign(dy) === Math.sign(acc) ? acc + dy : dy;
      let want = min;
      if (y <= 4 || y + innerHeight >= r.scrollHeight - 2) want = false;
      else if (acc > 28) want = true;
      else if (acc < -28) want = false;
      if (want !== min) { min = want; acc = 0; send({ t: 'bar', min }); }
    }, { passive: true });
  }

  // Posición de scroll para la capa de diseño del simulador (solo mientras haya una capa)
  let sy = !!c.sy, syRaf = 0;
  const reportScroll = () => { syRaf = 0; send({ t: 'sy', x: scrollX, y: scrollY }); };
  addEventListener('scroll', () => { if (sy && !syRaf) syRaf = requestAnimationFrame(reportScroll); }, { passive: true });

  /* ---------- tomas repetibles: captura y reproducción de acciones ---------- */
  const INTERACTIVE = 'button,a,input,textarea,select,label,[role="button"],[role="link"],[role="tab"],[contenteditable=""],[contenteditable="true"]';
  const AUTO_ID = /^(:r\d+:|react-|radix-|headlessui-|\d+$)/;
  const uniqueSel = (s) => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  const pickInteractive = (node) => {
    let el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el) return null;
    if (el.matches?.(INTERACTIVE)) return el;
    let cur = el.parentElement;
    for (let i = 0; i < 4 && cur; i++, cur = cur.parentElement) {
      if (cur.matches?.(INTERACTIVE)) return cur;
    }
    return el;
  };
  const selectorOf = (el) => {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    if (el.id && !AUTO_ID.test(el.id)) {
      const s = '#' + CSS.escape(el.id);
      if (uniqueSel(s)) return s;
    }
    for (const attr of ['data-testid', 'name']) {
      const v = el.getAttribute(attr);
      if (v) {
        const s = `${tag}[${attr}="${CSS.escape(v)}"]`;
        if (uniqueSel(s)) return s;
      }
    }
    const parts = [];
    for (let cur = el; cur && cur.nodeType === 1 && cur !== document.documentElement; cur = cur.parentElement) {
      const t = cur.tagName.toLowerCase();
      if (cur.id && !AUTO_ID.test(cur.id)) {
        const s = '#' + CSS.escape(cur.id);
        if (uniqueSel(s)) { parts.unshift(s); break; }
      }
      let idx = 1, same = 0;
      if (cur.parentElement) {
        for (const ch of cur.parentElement.children) {
          if (ch.tagName === cur.tagName) { same++; if (ch === cur) idx = same; }
        }
      }
      parts.unshift(same > 1 ? `${t}:nth-of-type(${idx})` : t);
      const cand = parts.join('>');
      if (uniqueSel(cand)) return cand;
    }
    return parts.join('>');
  };

  let lastLabelT = 0;
  document.addEventListener('click', (e) => {
    if (privPick || inspOn || (!takeRec && !syncIn) || takePlaying || syncBusy || !e.isTrusted) return;
    const now = performance.now();
    // un clic en <label> dispara un segundo clic sintético en su <input>
    if (e.target?.tagName === 'INPUT' && now - lastLabelT < 50) return;
    const el = pickInteractive(e.target);
    if (!el) return;
    if (el.tagName === 'LABEL') lastLabelT = now;
    const r = el.getBoundingClientRect();
    const ox = r.width > 0 ? +Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)).toFixed(3) : 0.5;
    const oy = r.height > 0 ? +Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)).toFixed(3) : 0.5;
    const rx = +(e.clientX / Math.max(1, innerWidth)).toFixed(4);
    const ry = +(e.clientY / Math.max(1, innerHeight)).toFixed(4);
    emitAct({ k: 'tap', sel: selectorOf(el), ox, oy, rx, ry });
  }, { capture: true, passive: true });

  document.addEventListener('change', (e) => {
    if ((!takeRec && !syncIn) || takePlaying || syncBusy) return;
    if (e.target?.tagName === 'SELECT') {
      emitAct({ k: 'select', sel: selectorOf(e.target), val: e.target.value, idx: e.target.selectedIndex });
    }
  }, { capture: true, passive: true });

  document.addEventListener('input', (e) => {
    if ((!takeRec && !syncIn) || takePlaying || syncBusy) return;
    if ((e.inputType === 'insertFromPaste' || e.inputType === 'insertReplacementText') && editable(e.target)) {
      emitAct({ k: 'setval', sel: selectorOf(e.target), val: e.target.value ?? e.target.textContent, sec: secret(e.target) || undefined });
    }
  }, { capture: true, passive: true });

  let scLast = 0, scEnd = 0;
  const emitScroll = (target) => {
    const isRoot = target === document || target === document.documentElement || target === document.body;
    const node = isRoot ? root() : target;
    if (!node) return;
    const maxY = Math.max(0, node.scrollHeight - (isRoot ? innerHeight : node.clientHeight));
    const maxX = Math.max(0, node.scrollWidth - (isRoot ? innerWidth : node.clientWidth));
    send({
      t: 'take-ev',
      ev: {
        k: 'scroll',
        sel: isRoot ? null : selectorOf(node),
        x: Math.round(node.scrollLeft),
        y: Math.round(node.scrollTop),
        rx: maxX > 0 ? +(node.scrollLeft / maxX).toFixed(4) : 0,
        ry: maxY > 0 ? +(node.scrollTop / maxY).toFixed(4) : 0,
      },
    });
  };
  addEventListener('scroll', (e) => {
    if (!takeRec || takePlaying) return;
    const target = e.target;
    const now = performance.now();
    clearTimeout(scEnd);
    if (now - scLast >= 35) { scLast = now; emitScroll(target); }
    scEnd = setTimeout(() => { if (takeRec && !takePlaying) emitScroll(target); }, 75);
  }, { capture: true, passive: true });

  const findTarget = (st) => {
    if (st.sel) { try { const el = document.querySelector(st.sel); if (el) return el; } catch {} }
    if (st.rx != null && st.ry != null) return document.elementFromPoint(st.rx * innerWidth, st.ry * innerHeight);
    return null;
  };
  const pointOf = (el, st) => {
    if (el) {
      let r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth)) {
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        r = el.getBoundingClientRect();
      }
      if (r.width > 0 && r.height > 0) {
        const ox = Math.min(0.85, Math.max(0.15, st.ox ?? 0.5));
        const oy = Math.min(0.85, Math.max(0.15, st.oy ?? 0.5));
        return { x: r.left + r.width * ox, y: r.top + r.height * oy };
      }
    }
    return { x: (st.rx ?? 0.5) * innerWidth, y: (st.ry ?? 0.5) * innerHeight };
  };
  const setNativeVal = (el, val) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'INPUT' ? HTMLInputElement.prototype : null;
    const set = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (set) set.call(el, val);
    else if (el.isContentEditable) el.textContent = val;
    else el.value = val;
  };
  const runTakeHover = (st) => {
    takePlaying = true;
    const el = findTarget(st);
    const { x, y } = pointOf(el, st);
    send({ t: 'ptr', x, y, d: false });
  };
  let tapTid = 0;
  const safeFocus = (el) => {
    if (!el?.focus || !document.hasFocus()) return;
    try { el.focus({ preventScroll: true }); } catch {}
  };
  const runTakeStep = (st, { silent = false } = {}) => {
    if (!silent) takePlaying = true;
    else { syncBusy = true; setTimeout(() => { syncBusy = false; }, 120); }
    if (st.k === 'tap') {
      const el = findTarget(st);
      const { x, y } = pointOf(el, st);
      if (!silent) send({ t: 'ptr', x, y, d: true });
      const tgt = el || document.elementFromPoint(x, y);
      const common = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0 };
      if (tgt) {
        try { tgt.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerId: 1, pointerType: 'touch', isPrimary: true, buttons: 1 })); } catch {}
        try { tgt.dispatchEvent(new MouseEvent('mousedown', { ...common, buttons: 1 })); } catch {}
      }
      const finishTap = () => {
        if (!silent) send({ t: 'ptr', x, y, d: false });
        if (!tgt) return;
        try { tgt.dispatchEvent(new PointerEvent('pointerup', { ...common, pointerId: 1, pointerType: 'touch', isPrimary: true, buttons: 0 })); } catch {}
        try { tgt.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0 })); } catch {}
        safeFocus(tgt);
        if (typeof tgt.click === 'function') tgt.click();
        else tgt.dispatchEvent(new MouseEvent('click', common));
      };
      if (silent) finishTap();
      else { clearTimeout(tapTid); tapTid = setTimeout(() => { tapTid = 0; if (takePlaying) finishTap(); }, 95); }
    } else if (st.k === 'char') {
      const el = findTarget(st) || (silent && st.sel ? null : deepActive());
      if (!editable(el)) return;
      if (deepActive() !== el) safeFocus(el);
      if (!silent) send({ t: 'kd', kind: 'char', k: secret(el) ? '•' : st.ch });
      const init = { key: st.ch, bubbles: true, cancelable: true, composed: true };
      el.dispatchEvent(new KeyboardEvent('keydown', init));
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        const s0 = el.selectionStart ?? el.value.length;
        const s1 = el.selectionEnd ?? el.value.length;
        setNativeVal(el, el.value.slice(0, s0) + st.ch + el.value.slice(s1));
        try { el.setSelectionRange(s0 + st.ch.length, s0 + st.ch.length); } catch {}
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: st.ch, inputType: 'insertText' }));
      } else if (deepActive() === el && document.execCommand('insertText', false, st.ch)) {
        // insertText ya disparó input
      } else if (!silent) {
        el.appendChild(document.createTextNode(st.ch));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: st.ch, inputType: 'insertText' }));
      }
      el.dispatchEvent(new KeyboardEvent('keyup', init));
    } else if (st.k === 'key') {
      const el = findTarget(st) || (silent && st.sel ? null : deepActive());
      if (!el) return;
      if (deepActive() !== el) safeFocus(el);
      if (!silent) send({ t: 'kd', kind: 'special', k: SPECIAL[st.key] || st.key });
      const init = { key: st.key, code: st.key, bubbles: true, cancelable: true, composed: true };
      const go = el.dispatchEvent(new KeyboardEvent('keydown', init));
      if (st.key === 'Backspace' && editable(el)) {
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          const s0 = el.selectionStart ?? el.value.length;
          const s1 = el.selectionEnd ?? el.value.length;
          if (s1 > s0) { setNativeVal(el, el.value.slice(0, s0) + el.value.slice(s1)); try { el.setSelectionRange(s0, s0); } catch {} }
          else if (s0 > 0) { setNativeVal(el, el.value.slice(0, s0 - 1) + el.value.slice(s0)); try { el.setSelectionRange(s0 - 1, s0 - 1); } catch {} }
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        } else if (deepActive() === el) {
          document.execCommand('delete');
        }
      } else if (st.key === 'Enter' && go && editable(el)) {
        if (el.tagName === 'TEXTAREA') {
          const s0 = el.selectionStart ?? el.value.length;
          const s1 = el.selectionEnd ?? el.value.length;
          setNativeVal(el, el.value.slice(0, s0) + '\n' + el.value.slice(s1));
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }));
        } else if (el.isContentEditable) {
          document.execCommand('insertLineBreak') || document.execCommand('insertText', false, '\n');
        } else if (el.form) {
          el.dispatchEvent(new Event('change', { bubbles: true }));
          try { el.form.requestSubmit(); } catch {}
        }
      }
      el.dispatchEvent(new KeyboardEvent('keyup', init));
    } else if (st.k === 'selall') {
      const el = findTarget(st) || (silent && st.sel ? null : deepActive());
      if (el?.select) el.select();
      if (!silent) send({ t: 'kd', kind: 'combo', k: '⌘A' });
    } else if (st.k === 'setval') {
      const el = findTarget(st);
      if (!editable(el)) return;
      safeFocus(el);
      setNativeVal(el, st.val ?? '');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (!silent) send({ t: 'act' });
    } else if (st.k === 'select') {
      const el = findTarget(st);
      if (!el || el.tagName !== 'SELECT') return;
      el.value = st.val;
      if (el.value !== st.val && st.idx != null) el.selectedIndex = st.idx;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (!silent) send({ t: 'act' });
    } else if (st.k === 'scroll') {
      const node = st.sel ? document.querySelector(st.sel) : root();
      if (!node) return;
      const maxY = Math.max(0, node.scrollHeight - (st.sel ? node.clientHeight : innerHeight));
      const maxX = Math.max(0, node.scrollWidth - (st.sel ? node.clientWidth : innerWidth));
      const ty = maxY > 0 ? Math.round(st.ry * maxY) : st.y;
      const tx = maxX > 0 ? Math.round(st.rx * maxX) : st.x;
      node.scrollTo({ left: tx, top: ty, behavior: 'instant' });
      send({ t: 'act' });
    }
  };

  /* ---------- modo privacidad (censura en 1 clic) ---------- */
  let privPick = false, privHover = null, privRaf = 0;
  const privStack = [];
  const privCss = () => {
    if (document.getElementById('__vm-priv-css')) return;
    const st = document.createElement('style');
    st.id = '__vm-priv-css';
    st.textContent = '[data-vm-blur]{filter:blur(7px)!important;transition:filter .18s ease!important;user-select:none!important}[data-vm-priv-hover]{outline:2px solid #0a84ff!important;outline-offset:2px!important;border-radius:4px!important;cursor:crosshair!important}@media (prefers-reduced-motion:reduce){[data-vm-blur]{transition:none!important}}';
    (document.head || document.documentElement).appendChild(st);
  };
  const privCount = () => {
    const manual = [];
    for (const el of document.querySelectorAll('[data-vm-blur="manual"]')) {
      const s = selectorOf(el);
      if (s) manual.push(s);
    }
    send({ t: 'priv-n', n: document.querySelectorAll('[data-vm-blur]').length, sels: manual });
  };
  const clearHover = () => { if (privHover) { privHover.removeAttribute('data-vm-priv-hover'); privHover = null; } };
  const privMove = (e) => {
    if (!privPick || privRaf) return;
    const x = e.clientX, y = e.clientY;
    privRaf = requestAnimationFrame(() => {
      privRaf = 0;
      if (!privPick) return;
      const el = document.elementFromPoint(x, y);
      if (!el || el === document.documentElement || el === document.body || el.id === '__vm-xray-host') { clearHover(); return; }
      if (el !== privHover) { clearHover(); privHover = el; el.setAttribute('data-vm-priv-hover', '1'); }
    });
  };
  const privBlock = (e) => { if (privPick) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const privClick = (e) => {
    if (!privPick) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY) || privHover;
    if (!el || el === document.documentElement || el === document.body || el.id === '__vm-xray-host') return;
    privCss();
    if (el.hasAttribute('data-vm-blur')) {
      el.removeAttribute('data-vm-blur');
    } else {
      el.setAttribute('data-vm-blur', 'manual');
      privStack.push([el]);
    }
    privCount();
  };
  const setPrivPick = (on) => {
    if (privPick === on) return;
    privPick = on;
    if (on) {
      privCss();
      document.addEventListener('mousemove', privMove, { capture: true, passive: true });
      document.addEventListener('pointerdown', privBlock, { capture: true });
      document.addEventListener('mousedown', privBlock, { capture: true });
      document.addEventListener('click', privClick, { capture: true });
      document.addEventListener('mouseleave', clearHover, { passive: true });
    } else {
      clearHover();
      document.removeEventListener('mousemove', privMove, { capture: true });
      document.removeEventListener('pointerdown', privBlock, { capture: true });
      document.removeEventListener('mousedown', privBlock, { capture: true });
      document.removeEventListener('click', privClick, { capture: true });
      document.removeEventListener('mouseleave', clearHover);
    }
  };
  const SENSITIVE_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|((?:S\/|\$|€|£)\s?\d[\d.,]*)|(\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b)|(\+?\d[\d\s()-]{7,}\d)/i;
  const privAuto = () => {
    privCss();
    const added = [];
    const seen = new Set();
    const mark = (el) => {
      if (!el || seen.has(el) || el.hasAttribute('data-vm-blur')) return;
      seen.add(el);
      el.setAttribute('data-vm-blur', '1');
      added.push(el);
    };
    for (const inp of document.querySelectorAll('input[type="email"],input[type="password"],input[type="tel"],input[name*="mail" i],input[name*="pass" i],input[name*="card" i],input[name*="phone" i],input[name*="tel" i]')) {
      mark(inp);
    }
    const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let n, scanned = 0;
    while ((n = w.nextNode()) && scanned < 800) {
      scanned++;
      const txt = n.nodeValue?.trim();
      if (!txt || txt.length > 140 || !SENSITIVE_RE.test(txt)) continue;
      const el = n.parentElement;
      if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.closest('[data-vm-blur]')) continue;
      mark(el);
    }
    if (added.length) privStack.push(added);
    privCount();
  };
  const privRestore = (auto, sels) => {
    const apply = () => {
      if (Array.isArray(sels) && sels.length) {
        privCss();
        for (const s of sels) {
          try {
            const el = document.querySelector(s);
            if (el && !el.hasAttribute('data-vm-blur')) el.setAttribute('data-vm-blur', 'manual');
          } catch {}
        }
      }
      if (auto) privAuto();
      else if (Array.isArray(sels) && sels.length) privCount();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true });
    else apply();
  };
  const privUndo = () => {
    while (privStack.length) {
      const batch = privStack.pop();
      let changed = false;
      for (const el of batch) {
        if (el?.isConnected && el.hasAttribute('data-vm-blur')) { el.removeAttribute('data-vm-blur'); changed = true; }
      }
      if (changed) break;
    }
    privCount();
  };
  const privClear = () => {
    for (const el of document.querySelectorAll('[data-vm-blur]')) el.removeAttribute('data-vm-blur');
    privStack.length = 0;
    if (!privPick) document.getElementById('__vm-priv-css')?.remove();
    privCount();
  };

  /* ---------- rayos X de UX móvil (táctil, overflow, contraste WCAG, pulgar) ---------- */
  let xrayCfg = { touch: false, overflow: false, contrast: false, thumb: false };
  let xrayHost = null, xrayRoot = null, xrayItems = [], xrayRaf = 0, xrayOn = false;

  const parseRgba = (s) => {
    if (!s || s === 'transparent') return [0, 0, 0, 0];
    const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
    if (!m) return null;
    return [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
  };
  const blend = (fg, bg) => {
    const a = fg[3];
    if (a >= 0.999) return [fg[0], fg[1], fg[2], 1];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastRatio = (c1, c2) => {
    const l1 = lum(c1), l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const resolveBg = (el) => {
    const chain = [];
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const c = parseRgba(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0) { chain.push(c); if (c[3] >= 0.999) break; }
    }
    let out = [255, 255, 255, 1];
    for (let i = chain.length - 1; i >= 0; i--) out = blend(chain[i], out);
    return out;
  };
  const isClippedX = (el) => {
    for (let cur = el.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
      const ox = getComputedStyle(cur).overflowX;
      if (ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll') return true;
    }
    return false;
  };
  const ensureXrayHost = () => {
    if (xrayHost?.isConnected) return;
    xrayHost = document.createElement('div');
    xrayHost.id = '__vm-xray-host';
    xrayHost.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;';
    xrayRoot = xrayHost.attachShadow({ mode: 'open' });
    xrayRoot.innerHTML = `<style>
      :host{all:initial}
      .lay{position:fixed;inset:0;pointer-events:none;font:600 10px/1 system-ui,-apple-system,sans-serif}
      .b{position:fixed;box-sizing:border-box;border-radius:4px;pointer-events:none}
      .b i{position:absolute;top:-15px;left:0;padding:2px 5px;border-radius:4px;font-style:normal;color:#fff;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.28)}
      .b.touch{border:1.5px dashed #ff3b30;background:rgba(255,59,48,.1)}
      .b.touch i{background:#ff3b30}
      .b.overflow{border:2px solid #ff9f0a;background:rgba(255,159,10,.14)}
      .b.overflow i{background:#d97706;left:auto;right:2px}
      .b.contrast{border:1.5px solid #af52de;background:rgba(175,82,222,.1)}
      .b.contrast i{background:#9333ea}
      svg.th{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
    </style><div class="thw"></div><div class="lay"></div>`;
    document.documentElement.appendChild(xrayHost);
  };
  const renderThumb = () => {
    if (!xrayRoot) return;
    const w = xrayRoot.querySelector('.thw');
    if (!xrayCfg.thumb) { w.innerHTML = ''; return; }
    w.innerHTML = `<svg class="th" viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs>
        <radialGradient id="tg" cx="76%" cy="88%" r="92%">
          <stop offset="0%" stop-color="#34c759" stop-opacity=".22"/>
          <stop offset="44%" stop-color="#34c759" stop-opacity=".14"/>
          <stop offset="56%" stop-color="#ffcc00" stop-opacity=".16"/>
          <stop offset="76%" stop-color="#ffcc00" stop-opacity=".12"/>
          <stop offset="86%" stop-color="#ff3b30" stop-opacity=".18"/>
          <stop offset="100%" stop-color="#ff3b30" stop-opacity=".24"/>
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#tg)"/>
      <line x1="0" y1="6" x2="100" y2="6" stroke="#0a84ff" stroke-opacity=".55" stroke-width=".35" stroke-dasharray="2 1.5"/>
      <line x1="0" y1="95.5" x2="100" y2="95.5" stroke="#0a84ff" stroke-opacity=".55" stroke-width=".35" stroke-dasharray="2 1.5"/>
    </svg>`;
  };
  const drawXray = () => {
    xrayRaf = 0;
    if (!xrayOn || !xrayRoot) return;
    const lay = xrayRoot.querySelector('.lay');
    const frag = document.createDocumentFragment();
    const vw = innerWidth, vh = innerHeight;
    for (const it of xrayItems) {
      if (!it.el.isConnected) continue;
      const r = it.el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh) continue;
      const d = document.createElement('div');
      d.className = 'b ' + it.kind;
      const left = Math.max(0, Math.min(vw - 4, r.left));
      const width = Math.max(4, Math.min(vw - left, r.right - left));
      d.style.cssText = `left:${left}px;top:${r.top}px;width:${width}px;height:${r.height}px;`;
      const tag = document.createElement('i');
      tag.textContent = it.label;
      if (r.top < 18) tag.style.top = '2px';
      d.appendChild(tag);
      frag.appendChild(d);
    }
    lay.replaceChildren(frag);
  };
  const queueXrayDraw = () => { if (xrayOn && !xrayRaf) xrayRaf = requestAnimationFrame(drawXray); };
  const scanXray = () => {
    xrayItems = [];
    const stats = { touch: 0, overflow: 0, contrast: 0 };
    const vw = innerWidth;
    if (xrayCfg.touch) {
      const list = document.querySelectorAll('a,button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"],[role="tab"],summary');
      let scanned = 0;
      for (const el of list) {
        if (++scanned > 400) break;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
        if (r.width < 43.5 || r.height < 43.5) {
          stats.touch++;
          xrayItems.push({ el, kind: 'touch', label: `${Math.round(r.width)}×${Math.round(r.height)}` });
        }
      }
    }
    if (xrayCfg.overflow) {
      const all = (document.body || document.documentElement).querySelectorAll('*');
      let scanned = 0;
      for (const el of all) {
        if (++scanned > 600) break;
        if (el.id === '__vm-xray-host' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const over = Math.max(r.right - vw, -r.left);
        if (over > 1.5 && !isClippedX(el)) {
          stats.overflow++;
          xrayItems.push({ el, kind: 'overflow', label: `+${Math.round(over)}px` });
        }
      }
    }
    if (xrayCfg.contrast) {
      const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      const checked = new Set();
      let n, scanned = 0;
      while ((n = w.nextNode()) && scanned < 600) {
        if (!n.nodeValue?.trim()) continue;
        const el = n.parentElement;
        if (!el || checked.has(el) || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        checked.add(el);
        scanned++;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
        const fg0 = parseRgba(cs.color);
        if (!fg0 || fg0[3] < 0.05) continue;
        const bgc = resolveBg(el);
        const fg = blend(fg0, bgc);
        const ratio = contrastRatio(fg, bgc);
        const fs = parseFloat(cs.fontSize) || 14;
        const wt = parseInt(cs.fontWeight, 10) || 400;
        const need = fs >= 24 || (fs >= 18.66 && wt >= 700) ? 3 : 4.5;
        if (ratio < need) {
          stats.contrast++;
          xrayItems.push({ el, kind: 'contrast', label: `${ratio.toFixed(1)}:1` });
        }
      }
    }
    renderThumb();
    drawXray();
    send({ t: 'xray-stats', stats });
  };
  let xrayMo = null, xrayMoTid = 0, xrayMoFirst = 0;
  const scheduleXrayScan = () => {
    if (!xrayOn) return;
    const now = performance.now();
    if (!xrayMoFirst) xrayMoFirst = now;
    const run = () => { xrayMoTid = 0; xrayMoFirst = 0; if (xrayOn) scanXray(); };
    if (now - xrayMoFirst >= 1200) { clearTimeout(xrayMoTid); run(); return; }
    clearTimeout(xrayMoTid);
    xrayMoTid = setTimeout(run, 420);
  };
  const setXray = (cfg) => {
    xrayCfg = { touch: !!cfg?.touch, overflow: !!cfg?.overflow, contrast: !!cfg?.contrast, thumb: !!cfg?.thumb };
    const want = xrayCfg.touch || xrayCfg.overflow || xrayCfg.contrast || xrayCfg.thumb;
    if (!want) {
      if (xrayOn) {
        xrayOn = false;
        removeEventListener('scroll', queueXrayDraw, { capture: true });
        removeEventListener('resize', scanXray);
        clearTimeout(xrayMoTid); xrayMoTid = 0; xrayMoFirst = 0;
        xrayMo?.disconnect(); xrayMo = null;
        xrayHost?.remove();
        xrayHost = xrayRoot = null;
        xrayItems = [];
      }
      send({ t: 'xray-stats', stats: { touch: 0, overflow: 0, contrast: 0 } });
      return;
    }
    ensureXrayHost();
    if (!xrayOn) {
      xrayOn = true;
      addEventListener('scroll', queueXrayDraw, { capture: true, passive: true });
      addEventListener('resize', scanXray, { passive: true });
      const rootNode = document.documentElement;
      if (rootNode && typeof MutationObserver !== 'undefined') {
        xrayMo = new MutationObserver((muts) => {
          for (const m of muts) {
            const t = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
            if (t?.id === '__vm-xray-host' || t?.id === '__vm-insp-host') continue;
            scheduleXrayScan();
            return;
          }
        });
        xrayMo.observe(rootNode, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      }
    }
    scanXray();
  };

  /* ---------- inspector de medidas y tipografía tipo Figma Dev Mode ---------- */
  let inspOn = false, inspHost = null, inspRoot = null, inspHover = null, inspPin = null, inspRaf = 0;
  let inspTop = 8, inspBot = 72;
  const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const toHex = (c) => {
    if (!c || c[3] < 0.02) return '';
    const h = (v) => Math.round(v).toString(16).padStart(2, '0');
    return '#' + h(c[0]) + h(c[1]) + h(c[2]) + (c[3] < 0.99 ? h(c[3] * 255) : '');
  };
  const pxVal = (s) => Math.round(parseFloat(s) || 0);
  const short4 = (t, r, b, l) => (t === r && r === b && b === l ? `${t}px` : t === b && r === l ? `${t}px ${r}px` : `${t}px ${r}px ${b}px ${l}px`);
  const tagLabel = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (el.classList?.length) s += '.' + [...el.classList].slice(0, 2).join('.');
    return s;
  };
  const ensureInspHost = () => {
    if (inspHost?.isConnected) return;
    inspHost = document.createElement('div');
    inspHost.id = '__vm-insp-host';
    inspHost.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';
    inspRoot = inspHost.attachShadow({ mode: 'open' });
    inspRoot.innerHTML = `<style>
      :host{all:initial}
      .lay{position:fixed;inset:0;pointer-events:none;font:600 10px/1 system-ui,-apple-system,sans-serif}
      .box{position:fixed;box-sizing:border-box;pointer-events:none}
      .box.hov{border:1.5px solid #0a84ff;background:rgba(10,132,255,.09)}
      .box.pin{border:1.5px solid #ff2d55;background:rgba(255,45,85,.08)}
      .pad{position:fixed;background:rgba(52,199,89,.22);pointer-events:none}
      .mar{position:fixed;background:rgba(255,159,10,.22);pointer-events:none}
      .dim{position:fixed;padding:2px 6px;border-radius:4px;background:#0a84ff;color:#fff;font-size:10px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.28)}
      .dim.pin{background:#ff2d55}
      .ln{position:fixed;background:#ff2d55;pointer-events:none}
      .ln.h{height:1px}
      .ln.v{width:1px}
      .pill{position:fixed;transform:translate(-50%,-50%);padding:2px 5px;border-radius:4px;background:#ff2d55;color:#fff;font-size:10px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.28)}
      .hud{position:fixed;left:8px;right:8px;padding:8px 10px;border-radius:10px;background:rgba(22,22,24,.92);color:#fff;backdrop-filter:blur(12px);box-shadow:0 6px 20px rgba(0,0,0,.32);font:500 11px/1.4 system-ui,-apple-system,sans-serif;pointer-events:none}
      .hud.top{top:var(--itop,8px)}
      .hud.bot{bottom:var(--ibot,72px)}
      .hh{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}
      .htag{font-weight:700;color:#64d2ff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .hsz{font-variant-numeric:tabular-nums;color:rgba(255,255,255,.72);white-space:nowrap}
      .hrow{display:flex;flex-wrap:wrap;gap:6px 10px;color:rgba(255,255,255,.88);font-variant-numeric:tabular-nums}
      .sw{display:inline-flex;align-items:center;gap:4px}
      .sw i{width:9px;height:9px;border-radius:3px;border:1px solid rgba(255,255,255,.35);display:inline-block}
      .hint{margin-top:4px;font-size:10px;color:rgba(255,255,255,.52)}
    </style><div class="lay"></div>`;
    document.documentElement.appendChild(inspHost);
  };
  const drawBox = (frag, el, cls) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const pt = pxVal(cs.paddingTop), pr = pxVal(cs.paddingRight), pb = pxVal(cs.paddingBottom), pl = pxVal(cs.paddingLeft);
    const mt = pxVal(cs.marginTop), mr = pxVal(cs.marginRight), mb = pxVal(cs.marginBottom), ml = pxVal(cs.marginLeft);
    const add = (c, x, y, w, h) => {
      if (w <= 0 || h <= 0) return;
      const d = document.createElement('div');
      d.className = c;
      d.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;
      frag.appendChild(d);
    };
    if (cls === 'hov') {
      // márgenes (naranja) y paddings (verde)
      add('mar', r.left - ml, r.top - mt, r.width + ml + mr, mt);
      add('mar', r.left - ml, r.bottom, r.width + ml + mr, mb);
      add('mar', r.left - ml, r.top, ml, r.height);
      add('mar', r.right, r.top, mr, r.height);
      add('pad', r.left, r.top, r.width, pt);
      add('pad', r.left, r.bottom - pb, r.width, pb);
      add('pad', r.left, r.top + pt, pl, r.height - pt - pb);
      add('pad', r.right - pr, r.top + pt, pr, r.height - pt - pb);
    }
    add('box ' + cls, r.left, r.top, r.width, r.height);
    const dim = document.createElement('div');
    dim.className = 'dim' + (cls === 'pin' ? ' pin' : '');
    dim.textContent = `${Math.round(r.width)} × ${Math.round(r.height)}`;
    const ty = r.top > 20 ? r.top - 18 : r.bottom + 4;
    dim.style.cssText = `left:${Math.max(4, Math.min(innerWidth - 74, r.left))}px;top:${Math.max(4, Math.min(innerHeight - 18, ty))}px;`;
    frag.appendChild(dim);
    return { r, cs, pt, pr, pb, pl, mt, mr, mb, ml };
  };
  const drawMeasure = (frag, a, b) => {
    const line = (horiz, x, y, len) => {
      if (len < 1) return;
      const l = document.createElement('div');
      l.className = 'ln ' + (horiz ? 'h' : 'v');
      l.style.cssText = horiz ? `left:${x}px;top:${y}px;width:${len}px;` : `left:${x}px;top:${y}px;height:${len}px;`;
      frag.appendChild(l);
      const p = document.createElement('div');
      p.className = 'pill';
      p.textContent = Math.round(len) + 'px';
      p.style.cssText = horiz ? `left:${x + len / 2}px;top:${y}px;` : `left:${x}px;top:${y + len / 2}px;`;
      frag.appendChild(p);
    };
    // si uno contiene al otro: distancias internas a los 4 bordes
    const aInB = a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
    const bInA = b.left >= a.left - 0.5 && b.right <= a.right + 0.5 && b.top >= a.top - 0.5 && b.bottom <= a.bottom + 0.5;
    if (aInB || bInA) {
      const inn = aInB ? a : b, out = aInB ? b : a;
      const cx = inn.left + inn.width / 2, cy = inn.top + inn.height / 2;
      line(false, cx, out.top, inn.top - out.top);
      line(false, cx, inn.bottom, out.bottom - inn.bottom);
      line(true, out.left, cy, inn.left - out.left);
      line(true, inn.right, cy, out.right - inn.right);
      return;
    }
    // elementos separados: hueco vertical y horizontal + guías punteadas
    const cx = Math.max(a.left, b.left) < Math.min(a.right, b.right)
      ? (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2
      : a.left + a.width / 2;
    const cy = Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom)
      ? (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2
      : a.top + a.height / 2;
    if (b.top >= a.bottom) line(false, cx, a.bottom, b.top - a.bottom);
    else if (a.top >= b.bottom) line(false, cx, b.bottom, a.top - b.bottom);
    if (b.left >= a.right) line(true, a.right, cy, b.left - a.right);
    else if (a.left >= b.right) line(true, b.right, cy, a.left - b.right);
  };
  const renderInsp = () => {
    inspRaf = 0;
    if (!inspOn || !inspRoot) return;
    const lay = inspRoot.querySelector('.lay');
    const frag = document.createDocumentFragment();
    let pinInfo = null, hovInfo = null;
    if (inspPin?.isConnected) pinInfo = drawBox(frag, inspPin, 'pin');
    if (inspHover?.isConnected && inspHover !== inspPin) hovInfo = drawBox(frag, inspHover, 'hov');
    if (pinInfo && hovInfo) drawMeasure(frag, pinInfo.r, hovInfo.r);

    const focus = hovInfo || pinInfo;
    const el = hovInfo ? inspHover : inspPin;
    if (focus && el) {
      const { r, cs, pt, pr, pb, pl, mt, mr, mb, ml } = focus;
      const font = (cs.fontFamily || '').split(',')[0].replace(/['"]/g, '').trim();
      const fg = toHex(parseRgba(cs.color));
      const bgHex = toHex(parseRgba(cs.backgroundColor));
      const rad = pxVal(cs.borderRadius);
      const hud = document.createElement('div');
      hud.className = 'hud ' + (r.top + r.height / 2 > innerHeight * 0.55 ? 'top' : 'bot');
      hud.style.setProperty('--itop', inspTop + 'px');
      hud.style.setProperty('--ibot', inspBot + 'px');
      const parts = [];
      parts.push(`<span>${escHtml(font)} · ${Math.round(parseFloat(cs.fontSize))}px / ${escHtml(cs.fontWeight)}</span>`);
      if (fg) parts.push(`<span class="sw"><i style="background:${fg}"></i>${fg}</span>`);
      if (bgHex) parts.push(`<span class="sw"><i style="background:${bgHex}"></i>bg ${bgHex}</span>`);
      if (pt || pr || pb || pl) parts.push(`<span>pad ${short4(pt, pr, pb, pl)}</span>`);
      if (mt || mr || mb || ml) parts.push(`<span>mar ${short4(mt, mr, mb, ml)}</span>`);
      if (rad) parts.push(`<span>r ${rad}px</span>`);
      hud.innerHTML = `<div class="hh"><span class="htag">${escHtml(tagLabel(el))}</span><span class="hsz">${Math.round(r.width)} × ${Math.round(r.height)}</span></div><div class="hrow">${parts.join('')}</div><div class="hint">${inspPin ? 'Fijado · pasa por otro elemento para medir · C copiar CSS · Esc soltar' : 'Clic para fijar y medir distancias · C copiar CSS'}</div>`;
      frag.appendChild(hud);
    }
    lay.replaceChildren(frag);
  };
  const queueInsp = () => { if (inspOn && !inspRaf) inspRaf = requestAnimationFrame(renderInsp); };
  const inspMove = (e) => {
    if (!inspOn) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === document.documentElement || el === document.body || el.id === '__vm-insp-host' || el.id === '__vm-xray-host') return;
    if (el !== inspHover) { inspHover = el; queueInsp(); }
  };
  const inspBlock = (e) => { if (inspOn) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const inspClick = (e) => {
    if (!inspOn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const el = inspHover || document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === document.documentElement || el === document.body) return;
    inspPin = inspPin === el ? null : el;
    queueInsp();
  };
  const inspCopyCss = () => {
    const el = inspPin || inspHover;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const lines = [
      `/* ${tagLabel(el)} */`,
      `width: ${Math.round(r.width)}px;`,
      `height: ${Math.round(r.height)}px;`,
      `font: ${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily};`,
    ];
    const fg = toHex(parseRgba(cs.color)), bgHex = toHex(parseRgba(cs.backgroundColor));
    if (fg) lines.push(`color: ${fg};`);
    if (bgHex) lines.push(`background: ${bgHex};`);
    if (pxVal(cs.borderRadius)) lines.push(`border-radius: ${cs.borderRadius};`);
    if (cs.padding && cs.padding !== '0px') lines.push(`padding: ${cs.padding};`);
    send({ t: 'insp-css', css: lines.join('\n') });
  };
  const inspKey = (e) => {
    if (!inspOn) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); inspCopyCss(); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      if (inspPin) { inspPin = null; queueInsp(); }
      else send({ t: 'insp-off' });
    }
  };
  const setInspect = (on) => {
    if (inspOn === on) return;
    inspOn = on;
    if (on) {
      ensureInspHost();
      document.addEventListener('mousemove', inspMove, { capture: true, passive: true });
      document.addEventListener('pointerdown', inspBlock, { capture: true });
      document.addEventListener('mousedown', inspBlock, { capture: true });
      document.addEventListener('click', inspClick, { capture: true });
      document.addEventListener('keydown', inspKey, { capture: true });
      addEventListener('scroll', queueInsp, { capture: true, passive: true });
      addEventListener('resize', queueInsp, { passive: true });
      queueInsp();
    } else {
      inspHover = inspPin = null;
      document.removeEventListener('mousemove', inspMove, { capture: true });
      document.removeEventListener('pointerdown', inspBlock, { capture: true });
      document.removeEventListener('mousedown', inspBlock, { capture: true });
      document.removeEventListener('click', inspClick, { capture: true });
      document.removeEventListener('keydown', inspKey, { capture: true });
      removeEventListener('scroll', queueInsp, { capture: true });
      removeEventListener('resize', queueInsp);
      inspHost?.remove();
      inspHost = inspRoot = null;
    }
  };

  /* ---------- captura de página completa (scroll stitch sin duplicar barras fijas) ---------- */
  let fsState = null;
  const fullshotPrep = () => {
    const r = root();
    const fixed = [];
    for (const el of (document.body || document.documentElement).querySelectorAll('*')) {
      if (el.id === '__vm-xray-host' || el.id === '__vm-insp-host') continue;
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') fixed.push({ el, vis: el.style.visibility });
    }
    fsState = { sy: r.scrollTop, fixed };
    send({ t: 'fullshot-info', sh: Math.max(r.scrollHeight, innerHeight), ih: innerHeight, sw: innerWidth });
  };
  const fullshotStep = (y, hideFixed) => {
    if (!fsState) return;
    for (const f of fsState.fixed) f.el.style.visibility = hideFixed ? 'hidden' : f.vis;
    root().scrollTo({ top: y, behavior: 'instant' });
    requestAnimationFrame(() => requestAnimationFrame(() => send({ t: 'fullshot-ready', sy: root().scrollTop })));
  };
  const fullshotEnd = () => {
    if (!fsState) return;
    for (const f of fsState.fixed) f.el.style.visibility = f.vis;
    root().scrollTo({ top: fsState.sy, behavior: 'instant' });
    fsState = null;
  };

  addEventListener('message', (e) => {
    if (e.source !== parent || e.origin !== parentOrigin) return;
    const m = e.data;
    if (!m || m.__vm !== 1) return;
    if (m.t === 'key') pressKey(m.k);
    else if (m.t === 'kbh') revealFocused(m.h);
    else if (m.t === 'kbnav') moveField(m.d);
    else if (m.t === 'kbdone') deepActive()?.blur();
    else if (m.t === 'ptr') ptrOn = !!m.on;
    else if (m.t === 'sy') { sy = !!m.on; if (sy) reportScroll(); }
    else if (m.t === 'env' && m.env) applyEnv(m.env);
    else if (m.t === 'vision') applyVision(m.v);
    else if (m.t === 'take-rec') { takeRec = !!m.on; if (!takeRec) clearTimeout(scEnd); }
    else if (m.t === 'take-hover') runTakeHover(m.step);
    else if (m.t === 'take-run') runTakeStep(m.step);
    else if (m.t === 'take-end') { takePlaying = false; clearTimeout(tapTid); tapTid = 0; send({ t: 'ptr', out: true }); }
    else if (m.t === 'sync-in') syncIn = !!m.on;
    else if (m.t === 'sync-run') runTakeStep(m.step, { silent: true });
    else if (m.t === 'priv-pick') setPrivPick(!!m.on);
    else if (m.t === 'priv-auto') privAuto();
    else if (m.t === 'priv-restore') privRestore(!!m.auto, m.sels);
    else if (m.t === 'priv-undo') privUndo();
    else if (m.t === 'priv-clear') privClear();
    else if (m.t === 'xray') setXray(m.cfg);
    else if (m.t === 'insp') {
      if (typeof m.top === 'number') inspTop = m.top;
      if (typeof m.bot === 'number') inspBot = m.bot;
      setInspect(!!m.on);
    }
    else if (m.t === 'insp-copy') inspCopyCss();
    else if (m.t === 'fullshot-prep') fullshotPrep();
    else if (m.t === 'fullshot-step') fullshotStep(m.y, !!m.hideFixed);
    else if (m.t === 'fullshot-end') fullshotEnd();
    else if (m.t === 'scroll' && c.syncScroll) {
      const r = root();
      const x = Math.round(m.x * Math.max(0, r.scrollWidth - innerWidth));
      const y = Math.round(m.y * Math.max(0, r.scrollHeight - innerHeight));
      applied = { x, y };
      scrollTo({ left: x, top: y, behavior: 'instant' });
    }
  });
})();
