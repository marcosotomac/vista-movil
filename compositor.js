// Compositor: dibuja el lienzo final a partir de la captura del dispositivo (fondo, formato, cámara
// virtual con zoom automático, perspectiva 3D, dedo suavizado, teclas y burbuja de webcam).
// Lo usan la grabación en vivo (rec-worker.js) y la recomposición del editor (compose-worker.js):
// cada worker tiene su propia instancia del módulo, así que el estado global es por worker.
// El tiempo siempre llega como parámetro (`now`, ms del reloj de grabación): en vivo es el reloj
// real sin pausas y al recomponer es el instante del fotograma de salida.
import { SmoothCursor, MotionBlur, cameraBlur, rippleEase, smoothstep, CURSOR, SHUTTER } from './motion.js';

let W = 0, H = 0;           // tamaño del lienzo (0 = el de la captura)
// Tope de píxeles por fotograma con «Original»: el H.264 por hardware no sostiene 60 fps por
// encima de ~3,3 MP (medido en Apple M3: 3140 × 2112 sale a 20–25 fps). Los teléfonos quedan
// por debajo; un escritorio grande se escala con filtro de alta calidad y va a 60 fps reales.
export const MAX_PX = 3.3e6;
let round = 0;              // radio de las esquinas (fracción del ancho; o [sup. izq., sup. der., inf. der., inf. izq.] si difieren)
let bg = '#e8e8eb';
let bgImg = null;            // fondo pintado (degradado o imagen) al tamaño del lienzo
let blurBg = false;          // fondo = el propio contenido desenfocado (solo pantalla)
let zoomLevel = 1.5;
let tiltLevel = 0;           // 0 = plano, 1 = suave, 2 = dinámica
let margin = 0.9;           // cuánto del lienzo ocupa el dispositivo en los formatos fijos
let canvas = null, ctx = null;
let src = null;             // último frame del dispositivo
let crop = null;            // región útil de la captura (fracciones), p. ej. solo la pantalla
let cam = null;             // último frame de la webcam
let bubble = { x: 0.84, y: 0.86, d: 0.24, on: false };
let cursorOn = false;        // el compositor dibuja el dedo suavizado (la interfaz oculta el suyo)
let mblurOn = false;         // desenfoque de movimiento en paneos y zoom de la cámara virtual
const K = new SmoothCursor();
let mb = null;               // pasada de desenfoque por GPU (perezosa)
let camPrev = null;          // estado de cámara del último frame dibujado
let fxPending = false;       // el último frame llevaba estela: se dibuja uno nítido al detenerse
let dirty = true;
// estilo editable después de grabar
let shadowK = 1;             // intensidad de la sombra (0 = sin sombra)
let cursorK = 1;             // tamaño del dedo
let idleHide = false;        // el dedo se desvanece si no se mueve
let keysOn = true;
let hw = null;               // botones laterales del dispositivo (fracciones de la captura) al recortar su margen
let bubbleLock = null;       // el editor fija la cámara (visible / tamaño) por encima de lo grabado
let roundLock = null;        // …y el radio de las esquinas por encima de los recortes grabados
let plan = null;             // zoom automático planificado (bloques editados): [{ t0, t1, scale, fx, fy }]
let planSeg = null;
let lastMove = -1e9;         // último movimiento del dedo
const IDLE_MS = 1600, IDLE_FADE = 320;

// teclas en pantalla: texto ya agrupado por la página; aquí solo se dibuja y se desvanece
const KEY_HOLD = 1500, KEY_FADE = 280, KEY_IN = 110;
const keys = { text: '', at: 0, born: 0 };
const FONT = 'system-ui, -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif';

// cámara virtual: centro (cx, cy), zoom z e inclinación 3D (rx, ry) con resortes críticamente amortiguados
const C = { z: 1, cx: 0, cy: 0, vz: 0, vcx: 0, vcy: 0, tz: 1, tcx: 0, tcy: 0, rx: 0, ry: 0, vrx: 0, vry: 0, trx: 0, try: 0 };
let pressed = false;
let lastAct = 0;
const HOLD = 1900;          // ms sin actividad antes de volver a la vista completa
const W_ZOOM = 6.5, W_PAN = 6, W_TILT = 5.2;
const TILT_MAX = [
  { yaw: 0, pitch: 0, rest: 0 },
  { yaw: 0.13, pitch: 0.08, rest: 0.055 },   // ~7.5° / 4.5°, reposo sutil ~3.2°
  { yaw: 0.22, pitch: 0.14, rest: 0.095 },   // ~12.5° / 8°, reposo ~5.4°
];

// Región de la captura que se dibuja, en píxeles del frame
function srcRect() {
  const fw = src.displayWidth, fh = src.displayHeight;
  if (!crop) return { sx: 0, sy: 0, sw: fw, sh: fh };
  return { sx: crop.x * fw, sy: crop.y * fh, sw: crop.w * fw, sh: crop.h * fh };
}

function layout() {
  const { sw, sh } = srcRect();
  const s = Math.min((W * margin) / sw, (H * margin) / sh);
  const w = sw * s, h = sh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

function ensureCanvas() {
  if (canvas) return false;
  if (!W || !H) {
    const { sw, sh } = srcRect();
    const k = Math.min(1, Math.sqrt(MAX_PX / (sw * sh)));
    W = Math.max(2, Math.round(sw * k) & ~1); H = Math.max(2, Math.round(sh * k) & ~1);
  }
  canvas = new OffscreenCanvas(W, H);
  ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  ctx.imageSmoothingQuality = 'high';
  C.cx = C.tcx = W / 2;
  C.cy = C.tcy = H / 2;
  // el shader se compila durante la cuenta regresiva, no en el primer paneo
  if (mblurOn) { mb = new MotionBlur(W, H); mb.apply(canvas, { a: 0, bx: 1, by: 0, len: 1 }); }
  return true;
}

const clampView = (z, x, y) => {
  const hw = W / (2 * z), hh = H / (2 * z);
  return [Math.min(W - hw, Math.max(hw, x)), Math.min(H - hh, Math.max(hh, y))];
};

// Punto del lienzo a partir de coordenadas normalizadas de la captura
function toCanvas(nx, ny) {
  const r = layout();
  return [r.x + nx * r.w, r.y + ny * r.h];
}

function focus(m, now) {
  if (!src || !canvas) return;
  // indicador de toque como en las grabaciones de iOS/Android: solo mientras el dedo toca la pantalla
  // (nada que persiga al puntero) y nunca en escritorio, donde la flecha real ya sale en la captura
  if (cursorOn && m.touch !== false) {
    const sid = m.src ?? null;
    if (m.phase === 'hover' || m.phase === 'out') K.input('out', 0, 0, 0, now, sid);
    else {
      const [x, y] = toCanvas(m.x, m.y);
      lastMove = now;
      K.input(m.phase, x, y, (m.r || 0) * layout().w * cursorK, now, sid);
      if (m.phase === 'up') K.input('out', 0, 0, 0, now, sid);
    }
    dirty = true;
  }
  if (m.phase === 'out') return;
  if (tiltLevel > 0) {
    const t = TILT_MAX[tiltLevel] || TILT_MAX[1];
    // inclinación reactiva al cursor/toque: suave y natural hacia donde ocurre la acción
    const nx = Math.max(-1, Math.min(1, (m.x - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, (m.y - 0.5) * 2));
    // al hacer zoom cercano se endereza ligeramente para mantener máxima nitidez de lectura
    const damp = C.tz > 1.1 ? 0.65 : 1;
    C.try = nx * t.yaw * damp;
    C.trx = -ny * t.pitch * damp;
    lastAct = now;
    dirty = true;
  }
  if (plan ? !planSeg : zoomLevel <= 1) return;
  const [x, y] = toCanvas(m.x, m.y);
  if (m.phase === 'down') {
    pressed = true;
    lastAct = now;
    const zoomedOut = C.tz <= 1.001;
    C.tz = plan ? planSeg.scale : zoomLevel;
    // ya con zoom: solo se mueve si el toque cae fuera de la zona central de la vista
    const hw = W / (2 * C.tz) * 0.62, hh = H / (2 * C.tz) * 0.62;
    if (zoomedOut || Math.abs(x - C.tcx) > hw || Math.abs(y - C.tcy) > hh) { C.tcx = x; C.tcy = y; }
  } else if (m.phase === 'move' && pressed) {
    lastAct = now;
    const hw = W / (2 * C.tz) * 0.7, hh = H / (2 * C.tz) * 0.7;
    if (Math.abs(x - C.tcx) > hw) C.tcx += (x - C.tcx) - Math.sign(x - C.tcx) * hw;
    if (Math.abs(y - C.tcy) > hh) C.tcy += (y - C.tcy) - Math.sign(y - C.tcy) * hh;
  } else if (m.phase === 'up') {
    pressed = false;
    lastAct = now;
  }
  [C.tcx, C.tcy] = clampView(C.tz, C.tcx, C.tcy);
  dirty = true;
}

// Zoom planificado: dentro de un bloque la cámara acerca y sigue los toques como en vivo; al entrar
// se centra en el primer toque del bloque y al salir vuelve a la vista completa
function stepPlan(now) {
  const seg = plan.find((s) => now >= s.t0 && now < s.t1) || null;
  if (seg === planSeg) return;
  planSeg = seg;
  if (seg) {
    C.tz = seg.scale;
    [C.tcx, C.tcy] = clampView(C.tz, ...toCanvas(seg.fx, seg.fy));
  } else {
    C.tz = 1; C.tcx = W / 2; C.tcy = H / 2;
  }
  dirty = true;
}

function spring(x, v, t, w, dt) {
  const a = w * w * (t - x) - 2 * w * v;
  v += a * dt;
  return [x + v * dt, v];
}

let lastT = 0;
function step(now) {
  const dt = Math.min(1 / 30, lastT ? (now - lastT) / 1000 : 1 / 60);
  lastT = now;
  if (plan) stepPlan(now);
  else if (!pressed && C.tz > 1 && now - lastAct > HOLD) { C.tz = 1; C.tcx = W / 2; C.tcy = H / 2; }
  if (tiltLevel > 0 && !pressed && now - lastAct > HOLD) {
    const t = TILT_MAX[tiltLevel] || TILT_MAX[1];
    C.try = t.rest;
    C.trx = t.rest * 0.28;
  }
  const before = C.z + C.cx + C.cy + C.rx + C.ry;
  [C.z, C.vz] = spring(C.z, C.vz, C.tz, W_ZOOM, dt);
  [C.cx, C.vcx] = spring(C.cx, C.vcx, C.tcx, W_PAN, dt);
  [C.cy, C.vcy] = spring(C.cy, C.vcy, C.tcy, W_PAN, dt);
  if (tiltLevel > 0) {
    [C.rx, C.vrx] = spring(C.rx, C.vrx, C.trx, W_TILT, dt);
    [C.ry, C.vry] = spring(C.ry, C.vry, C.try, W_TILT, dt);
    if (Math.abs(C.rx - C.trx) < 0.0002 && Math.abs(C.vrx) < 0.0005) { C.rx = C.trx; C.vrx = 0; }
    if (Math.abs(C.ry - C.try) < 0.0002 && Math.abs(C.vry) < 0.0005) { C.ry = C.try; C.vry = 0; }
  }
  if (Math.abs(C.z - C.tz) < 0.0005 && Math.abs(C.vz) < 0.001) { C.z = C.tz; C.vz = 0; }
  if (Math.abs(C.cx - C.tcx) < 0.05 && Math.abs(C.vcx) < 0.05) { C.cx = C.tcx; C.vcx = 0; }
  if (Math.abs(C.cy - C.tcy) < 0.05 && Math.abs(C.vcy) < 0.05) { C.cy = C.tcy; C.vcy = 0; }
  C.z = Math.max(1, C.z);
  [C.cx, C.cy] = clampView(C.z, C.cx, C.cy);
  if (C.z + C.cx + C.cy + C.rx + C.ry !== before) dirty = true;
  if (cursorOn && K.step(now, dt)) dirty = true;
}

// «Solo pantalla»: fondo, sombra y esquinas en una máscara pintada una vez. Cada frame es
// solo la captura y la máscara encima; un clip redondeado por frame bajaba a ~37 fps en 1440².
let plate = null, plateKey = '';
// Radios en px de las cuatro esquinas para un rectángulo de ancho r.w
function radFor(r) {
  const f = Array.isArray(round) ? round : [round, round, round, round];
  return f.map((x) => Math.max(0, x || 0) * r.w);
}
const radKey = (rad) => [].concat(rad).map((x) => x.toFixed(1)).join(',');

function plateFor(r, rad) {
  const key = `${W}x${H}:${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w.toFixed(1)},${r.h.toFixed(1)}:${bgImg ? 'img' : bg}:${radKey(rad)}:${shadowK}:${hw && crop ? JSON.stringify(crop) : ''}`;
  if (plate && key === plateKey) return plate;
  plate?.close?.();
  plate = new OffscreenCanvas(W, H);
  const c = plate.getContext('2d');
  if (bgImg) c.drawImage(bgImg, 0, 0, W, H);
  else { c.fillStyle = bg; c.fillRect(0, 0, W, H); }
  c.shadowColor = `rgba(0, 0, 0, ${(0.28 * shadowK).toFixed(3)})`;
  c.shadowBlur = r.w * 0.08;
  c.shadowOffsetY = r.w * 0.03;
  c.beginPath();
  c.roundRect(r.x, r.y, r.w, r.h, rad);
  c.fillStyle = '#fff';
  c.fill();
  // se vacía la pantalla: queda una máscara con el fondo, la sombra y las esquinas redondeadas
  c.shadowColor = 'transparent';
  c.globalCompositeOperation = 'destination-out';
  c.fill();
  // botones laterales: en el margen recortado de la captura había fondo grabado; se dibujan aquí con el
  // color real del marco, fuera del contorno del dispositivo (la máscara se vuelve a vaciar encima)
  if (hw?.length && crop) {
    c.globalCompositeOperation = 'source-over';
    const sx = r.w / crop.w, sy = r.h / crop.h;
    for (const b of hw) {
      const w = b.w * sx, h = b.h * sy;
      c.fillStyle = b.color;
      c.beginPath();
      c.roundRect(r.x + (b.x - crop.x) * sx, r.y + (b.y - crop.y) * sy, w, h, Math.min(w, h) / 2);
      c.fill();
    }
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.roundRect(r.x, r.y, r.w, r.h, rad);
    c.fill();
  }
  // como ImageBitmap se sube a la GPU una sola vez; un lienzo de software se volvería a subir en cada frame
  plate = plate.transferToImageBitmap();
  plateKey = key;
  return plate;
}

// Fondo desenfocado: el contenido reducido a 1/8 con desenfoque y vuelto a ampliar (bilineal).
// Cuesta lo mismo que dibujar una miniatura; un blur a tamaño completo por frame sería caro.
let blurCv = null, blurCtx = null;
function drawBlurBg(q) {
  const bw = Math.max(8, Math.round(W / 8)), bh = Math.max(8, Math.round(H / 8));
  if (!blurCv) {
    blurCv = new OffscreenCanvas(bw, bh);
    blurCtx = blurCv.getContext('2d', { alpha: false });
    blurCtx.filter = 'blur(9px) saturate(1.35) brightness(.94)';
    blurCtx.imageSmoothingQuality = 'low';
  }
  // cubre el lienzo manteniendo la proporción de la pantalla; el borde se estira un poco para que el desenfoque no oscurezca las orillas
  const k = Math.max(bw / q.sw, bh / q.sh) * 1.3;
  const dw = q.sw * k, dh = q.sh * k;
  blurCtx.drawImage(src, q.sx, q.sy, q.sw, q.sh, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
  smooth('low', () => ctx.drawImage(blurCv, 0, 0, W, H));
}

// Solo la sombra de la pantalla (hueco transparente), para dibujar sobre el fondo desenfocado
let shade = null, shadeKey = '';
function shadeFor(r, rad) {
  const key = `${W}x${H}:${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w.toFixed(1)},${r.h.toFixed(1)}:${radKey(rad)}:${shadowK}`;
  if (shade && key === shadeKey) return shade;
  shade?.close?.();
  const c0 = new OffscreenCanvas(W, H);
  const c = c0.getContext('2d');
  c.shadowColor = `rgba(0, 0, 0, ${(0.32 * shadowK).toFixed(3)})`;
  c.shadowBlur = r.w * 0.08;
  c.shadowOffsetY = r.w * 0.03;
  c.beginPath();
  c.roundRect(r.x, r.y, r.w, r.h, rad);
  c.fillStyle = '#000';
  c.fill();
  c.shadowColor = 'transparent';
  c.globalCompositeOperation = 'destination-out';
  c.fill();
  shade = c0.transferToImageBitmap();
  shadeKey = key;
  return shade;
}

// Sombra de la burbuja como sprite, rehecho solo si cambia el tamaño
let halo = null, haloD = 0;
function haloFor(D) {
  if (halo && Math.abs(D - haloD) < 0.5) return halo;
  const S = Math.ceil(D * 1.6);
  const halo0 = new OffscreenCanvas(S, S);
  const c = halo0.getContext('2d');
  c.shadowColor = 'rgba(0, 0, 0, .32)';
  c.shadowBlur = D * 0.14;
  c.shadowOffsetY = D * 0.045;
  c.beginPath();
  c.arc(S / 2, S / 2, D / 2, 0, Math.PI * 2);
  c.fillStyle = '#1c1c1e';
  c.fill();
  halo?.close?.();
  halo = halo0.transferToImageBitmap();
  haloD = D;
  return halo;
}

/* ---------- perspectiva 3D por GPU (WebGL2): proyección real, esquinas AA y sombra suave ---------- */
let gl3d = null;
function ensure3d() {
  if (gl3d !== null) return gl3d;
  try {
    const cv = new OffscreenCanvas(W, H);
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) { gl3d = false; return false; }
    const vs = `#version 300 es
      in vec2 a_pos;
      uniform vec2 u_res;
      uniform vec2 u_size;
      uniform vec2 u_pad;
      uniform vec2 u_shift;
      uniform vec2 u_rot;
      uniform float u_dist;
      uniform vec3 u_cam;
      out vec2 v_uv;
      out vec2 v_local;
      void main() {
        vec2 halfS = u_size * 0.5 + u_pad;
        vec2 p = a_pos * halfS;
        v_local = p;
        v_uv = p / max(u_size, vec2(1.0)) + 0.5;
        float cy = cos(u_rot.y), sy = sin(u_rot.y);
        float cx = cos(u_rot.x), sx = sin(u_rot.x);
        float x1 = p.x * cy;
        float z1 = -p.x * sy;
        float y2 = p.y * cx - z1 * sx;
        float z2 = p.y * sx + z1 * cx;
        float w = u_dist - z2;
        vec2 proj = (vec2(x1, y2) + u_shift) * (u_dist / w);
        vec2 camPos = (proj - u_cam.yz) * u_cam.x;
        vec2 clip = vec2(camPos.x / (u_res.x * 0.5), -camPos.y / (u_res.y * 0.5));
        gl_Position = vec4(clip * w, 0.0, w);
      }`;
    const fs = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      in vec2 v_local;
      uniform sampler2D u_tex;
      uniform vec4 u_crop;
      uniform vec2 u_size;
      uniform vec4 u_rad; // sup. izq., sup. der., inf. der., inf. izq. (y crece hacia abajo)
      uniform vec2 u_rot;
      uniform int u_mode; // 0 = sombra, 1 = dispositivo
      uniform float u_shadow;
      out vec4 outCol;
      float sdRoundBox(vec2 p, vec2 b, vec4 rr) {
        float r = p.x < 0.0 ? (p.y < 0.0 ? rr.x : rr.w) : (p.y < 0.0 ? rr.y : rr.z);
        vec2 q = abs(p) - b + r;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
      }
      void main() {
        float d = sdRoundBox(v_local, u_size * 0.5, u_rad);
        if (u_mode == 0) {
          float blur = max(12.0, u_size.x * 0.11);
          float a = exp(-max(0.0, d) / (blur * 0.42)) * 0.36 * u_shadow;
          if (d > blur * 2.2) discard;
          outCol = vec4(0.0, 0.0, 0.0, a);
          return;
        }
        float aa = max(0.75, fwidth(d));
        float mask = 1.0 - smoothstep(-aa, aa, d);
        if (mask <= 0.001) discard;
        vec2 uv = u_crop.xy + clamp(v_uv, 0.0, 1.0) * u_crop.zw;
        vec3 col = texture(u_tex, uv).rgb;
        // brillo direccional sutil que acompaña la inclinación 3D
        float light = clamp(dot(clamp(v_uv, 0.0, 1.0) - 0.5, vec2(sin(u_rot.y), -sin(u_rot.x))) * 1.4, -0.5, 0.5);
        col += max(0.0, light) * 0.055;
        // borde sutil de cristal
        float rim = smoothstep(-aa * 2.5, 0.0, d) * mask;
        col = mix(col, col + vec3(0.08), rim * 0.5);
        outCol = vec4(col * mask, mask);
      }`;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = {};
    for (const k of ['u_res', 'u_size', 'u_pad', 'u_shift', 'u_rot', 'u_dist', 'u_cam', 'u_crop', 'u_rad', 'u_mode', 'u_shadow']) {
      u[k] = gl.getUniformLocation(prog, k);
    }
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl3d = false; }, { once: true });
    gl3d = { cv, gl, prog, tex, u, lastSrc: null };
  } catch {
    gl3d = false;
  }
  return gl3d;
}

function draw3d(r) {
  const g = ensure3d();
  if (!g) { drawOverPlate(r); return; }
  const q = srcRect();
  // 1) fondo plano o desenfocado debajo del dispositivo 3D
  if (blurBg && round) drawBlurBg(q);
  else if (bgImg) smooth('low', () => ctx.drawImage(bgImg, 0, 0, W, H));
  else { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }

  const { gl, prog, tex, u, cv } = g;
  if (gl.isContextLost()) { gl3d = false; drawOverPlate(r); return; }
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(prog);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (g.lastSrc !== src) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    g.lastSrc = src;
  }

  const fw = src.displayWidth, fh = src.displayHeight;
  const rad = radFor(r);
  const dist = Math.max(W, H) * 2.15;
  gl.uniform2f(u.u_res, W, H);
  gl.uniform2f(u.u_size, r.w, r.h);
  gl.uniform2f(u.u_rot, C.rx, C.ry);
  gl.uniform1f(u.u_dist, dist);
  gl.uniform3f(u.u_cam, C.z, C.cx - W * 0.5, C.cy - H * 0.5);
  gl.uniform4f(u.u_crop, q.sx / fw, q.sy / fh, q.sw / fw, q.sh / fh);
  gl.uniform4f(u.u_rad, rad[0], rad[1], rad[2], rad[3]);
  gl.uniform1f(u.u_shadow, shadowK);

  // pasada 1: sombra dinámica proyectada en sentido opuesto a la inclinación
  const pad = r.w * 0.26;
  gl.uniform1i(u.u_mode, 0);
  gl.uniform2f(u.u_pad, pad, pad);
  gl.uniform2f(u.u_shift, -Math.sin(C.ry) * r.w * 0.16, r.w * 0.045 + Math.sin(C.rx) * r.w * 0.12);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // pasada 2: dispositivo en perspectiva 3D con margen exterior AA para suavizar también lados rectos
  gl.uniform1i(u.u_mode, 1);
  gl.uniform2f(u.u_pad, 4, 4);
  gl.uniform2f(u.u_shift, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // composición 1:1 sin reescalado 2D: máxima nitidez incluso con zoom automático + 3D
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cv, 0, 0);
}

function draw(now) {
  const r = layout();
  const z = C.z;
  // todo bajo la cámara virtual: con zoom, el fondo se acerca junto con el dispositivo
  ctx.setTransform(z, 0, 0, z, W / 2 - C.cx * z, H / 2 - C.cy * z);
  if (tiltLevel > 0) draw3d(r);
  else if (blurBg && round) drawOverBlur(r);
  else drawOverPlate(r);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  fxPending = false;
  // los efectos son un extra: si uno falla, el frame sale igual y nunca se congela el video
  if (mblurOn) fx(applyMotionBlur, now);
  if (cursorOn) fx(drawCursor, now);
  if (bubble.on && cam) drawBubble();
  if (keys.text && keysOn) drawKeys(now);
}

/* ---------- desenfoque de movimiento: la escena se promedia a lo largo del desplazamiento real de la cámara ---------- */
function fx(f, now) {
  try { f(now); } catch { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
}

function applyMotionBlur(now) {
  const cur = { z: C.z, cx: C.cx, cy: C.cy };
  const f = cameraBlur(camPrev, cur, camPrev ? (now - camPrev.t) / 1000 : 0, W, H);
  camPrev = { ...cur, t: now };
  if (!f) return;
  mb ||= new MotionBlur(W, H);
  const out = mb.apply(canvas, f);
  if (!out) return;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(out, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  fxPending = true;
}

/* ---------- dedo suavizado: trayectoria con resorte, onda al tocar y estela de movimiento ---------- */
// Punto del lienzo (antes de la cámara) → píxel del video; en 3D replica la proyección del shader
function project(x, y) {
  let px = x - W / 2, py = y - H / 2;
  if (tiltLevel > 0 && gl3d) {
    const cy = Math.cos(C.ry), sy = Math.sin(C.ry), cx = Math.cos(C.rx), sx = Math.sin(C.rx);
    const x1 = px * cy, z1 = -px * sy;
    const y2 = py * cx - z1 * sx, z2 = py * sx + z1 * cx;
    const dist = Math.max(W, H) * 2.15;
    const k = dist / (dist - z2);
    px = x1 * k; py = y2 * k;
  }
  return [W / 2 + C.z * (px - (C.cx - W / 2)), H / 2 + C.z * (py - (C.cy - H / 2))];
}

// Escala local (píxeles del video por unidad del lienzo) alrededor de un punto
function localScale(x, y, h) {
  const [ox, oy] = project(x, y), [ax, ay] = project(x + h, y), [bx, by] = project(x, y + h);
  return Math.sqrt(Math.abs((ax - ox) * (by - oy) - (ay - oy) * (bx - ox))) / h;
}

// Borde difuminado de un disco (perfil gaussiano): la sombra sale de un degradado radial, sin
// shadowBlur, así cambiar de tamaño con el zoom no cuesta nada
function erfc(x) {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? y : 2 - y;
}

// El dedo de este frame, como .tdot: sombra 0 2px 8px, anillo blanco de 1 px y relleno según presión
let dotCv = null, dotCtx = null;
function dotFor(R, u, s, press) {
  const need = Math.ceil(2 * (R + 15 * u) + 4);
  if (!dotCv || dotCv.width < need) { dotCv = new OffscreenCanvas(need, need); dotCtx = dotCv.getContext('2d'); }
  const c = dotCtx, m = dotCv.width / 2;
  c.clearRect(0, 0, dotCv.width, dotCv.height);
  const Rs = R * s, us = u * s, sig = 4 * us, ext = Rs + 3 * sig;
  const g = c.createRadialGradient(m, m + 2 * us, 0, m, m + 2 * us, ext);
  const r0 = Math.max(0, Rs - 2 * sig);
  for (let i = 0; i <= 10; i++) {
    const r = r0 + (ext - r0) * (i / 10);
    // addColorStop lanza fuera de [0, 1] y r / ext puede pasarse de 1 por un ulp
    g.addColorStop(Math.min(1, r / ext), `rgba(0, 0, 0, ${(0.18 * 0.5 * erfc((r - Rs) / (sig * Math.SQRT2))).toFixed(4)})`);
  }
  if (Rs - 2 * sig > 0) g.addColorStop(0, 'rgba(0, 0, 0, .18)');
  c.fillStyle = g;
  c.beginPath(); c.arc(m, m + 2 * us, ext, 0, Math.PI * 2); c.fill();
  // como box-shadow, la sombra no pasa por debajo del disco
  c.globalCompositeOperation = 'destination-out';
  c.beginPath(); c.arc(m, m, Rs, 0, Math.PI * 2); c.fill();
  c.globalCompositeOperation = 'source-over';
  c.lineWidth = us;
  c.strokeStyle = 'rgba(255, 255, 255, .65)';
  c.beginPath(); c.arc(m, m, Rs + us / 2, 0, Math.PI * 2); c.stroke();
  const l = (a, b) => a + (b - a) * press;
  c.fillStyle = `rgba(${l(120, 70)}, ${l(120, 70)}, ${l(128, 78)}, ${l(0.42, 0.58)})`;
  c.beginPath(); c.arc(m, m, Rs, 0, Math.PI * 2); c.fill();
  return dotCv;
}

let streakCv = null, streakCtx = null, curPrev = null;
function drawCursor(now) {
  for (const q of K.ripples) drawRipple(q, now);
  const idle = idleHide && !K.down ? 1 - Math.min(1, Math.max(0, (now - lastMove - IDLE_MS) / IDLE_FADE)) : 1;
  const vis = smoothstep(K.vis) * smoothstep(idle);
  if (vis <= 0.002 || !K.r) { curPrev = null; return; }
  const [px, py] = project(K.x, K.y);
  const R = K.r * localScale(K.x, K.y, K.r), u = R / 19;
  const press = smoothstep(K.pr);
  const dot = dotFor(R, u, (0.6 + 0.4 * vis) * (1 - 0.22 * press), press);
  // estela: lo que recorrió el dedo en pantalla durante el obturador (cámara incluida)
  let dx = 0, dy = 0;
  if (curPrev) {
    const dt = (now - curPrev.t) / 1000;
    if (dt > 0 && dt <= 0.05) { const k = SHUTTER / 60 / dt; dx = (px - curPrev.x) * k; dy = (py - curPrev.y) * k; }
  }
  curPrev = { x: px, y: py, t: now };
  let len = Math.hypot(dx, dy);
  const cap = R * 2.2;
  if (len > cap) { dx *= cap / len; dy *= cap / len; len = cap; }
  ctx.globalAlpha = vis;
  if (len < 0.75) {
    ctx.drawImage(dot, px - dot.width / 2, py - dot.height / 2);
  } else {
    // promedio exacto de copias a lo largo de la estela (suma premultiplicada con peso 1/n)
    const n = Math.max(2, Math.min(14, Math.ceil(len / 1.1)));
    const sw = Math.ceil(dot.width + Math.abs(dx)) + 2, sh = Math.ceil(dot.height + Math.abs(dy)) + 2;
    if (!streakCv || streakCv.width < sw || streakCv.height < sh) {
      streakCv = new OffscreenCanvas(Math.max(sw, streakCv?.width || 0), Math.max(sh, streakCv?.height || 0));
      streakCtx = streakCv.getContext('2d');
    }
    const c = streakCtx;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, sw, sh);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 1 / n;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      c.drawImage(dot, sw / 2 - dot.width / 2 + dx * t, sh / 2 - dot.height / 2 + dy * t);
    }
    ctx.drawImage(streakCv, 0, 0, sw, sh, px - sw / 2, py - sh / 2, sw, sh);
    fxPending = true;
  }
  ctx.globalAlpha = 1;
}

// Onda al tocar (como .tripple): crece y se desvanece con la misma curva que la interfaz
function drawRipple(q, now) {
  const e = rippleEase((now - q.t0) / CURSOR.RIPPLE_MS);
  const a = 0.82 * (1 - e);
  if (a <= 0.003 || !q.r) return;
  const [px, py] = project(q.x, q.y);
  const R = q.r * localScale(q.x, q.y, q.r), u = R / 19, s = 0.62 + 1.53 * e;
  const arc = (rad, w, col) => { ctx.lineWidth = w; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.stroke(); };
  ctx.globalAlpha = a;
  arc((R + u / 2) * s, u * s, 'rgba(0, 0, 0, .14)');
  arc((R - 2.5 * u) * s, u * s, 'rgba(0, 0, 0, .08)');
  arc((R - u) * s, 2 * u * s, 'rgba(255, 255, 255, .85)');
  ctx.globalAlpha = 1;
}

// Fondo sólido o pintado; en «solo pantalla» la máscara (fondo + sombra + esquinas) va encima
function drawOverPlate(r) {
  const q = srcRect();
  if (!round) {
    if (bgImg) smooth('low', () => ctx.drawImage(bgImg, 0, 0, W, H));
    else { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
  }
  ctx.drawImage(src, q.sx, q.sy, q.sw, q.sh, r.x, r.y, r.w, r.h);
  // la máscara es suave (fondo, sombra): bilineal basta; bicúbico sobre 1440² con zoom costaba ~20 ms por frame
  if (round) smooth('low', () => ctx.drawImage(plateFor(r, radFor(r)), 0, 0));
}

// Fondo vivo desenfocado: no cabe en una máscara fija, así que la pantalla se recorta con un clip
function drawOverBlur(r) {
  const q = srcRect();
  drawBlurBg(q);
  smooth('low', () => ctx.drawImage(shadeFor(r, radFor(r)), 0, 0));
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radFor(r));
  ctx.clip();
  ctx.drawImage(src, q.sx, q.sy, q.sw, q.sh, r.x, r.y, r.w, r.h);
  ctx.restore();
}

function smooth(q, fn) {
  ctx.imageSmoothingQuality = q;
  fn();
  ctx.imageSmoothingQuality = 'high';
}

function keyAlpha(now) {
  const age = now - keys.at;
  if (age >= KEY_HOLD + KEY_FADE) return 0;
  const fin = Math.min(1, (now - keys.born) / KEY_IN);
  const out = age < KEY_HOLD ? 1 : 1 - (age - KEY_HOLD) / KEY_FADE;
  const e = (t) => t * t * (3 - 2 * t); // suave en ambos extremos
  return e(fin) * e(Math.max(0, out));
}

// Geometría compartida con la vista previa de la página (mismas proporciones)
function drawKeys(now) {
  const a = keyAlpha(now);
  if (a <= 0) { keys.text = ''; return; }
  const m = Math.min(W, H);
  const fs = Math.round(m * 0.034);
  ctx.font = `600 ${fs}px ${FONT}`;
  const tw = ctx.measureText(keys.text).width;
  const ph = Math.round(fs * 2.1), pw = Math.round(tw + fs * 1.7);
  const x = Math.round((W - pw) / 2), y = Math.round(H - m * 0.06 - ph);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(28, 28, 30, .84)';
  ctx.beginPath();
  ctx.roundRect(x, y, pw, ph, ph * 0.3);
  ctx.fill();
  ctx.lineWidth = Math.max(1, m * 0.0012);
  ctx.strokeStyle = 'rgba(255, 255, 255, .14)';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(keys.text, W / 2, y + ph / 2 + fs * 0.03);
  ctx.globalAlpha = 1;
}

function drawBubble() {
  const D = bubble.d * Math.min(W, H);
  const x = bubble.x * W, y = bubble.y * H, rad = D / 2;
  const h = haloFor(D);
  ctx.drawImage(h, x - h.width / 2, y - h.height / 2);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, Math.PI * 2);
  ctx.clip();
  // recorte cuadrado al centro y en espejo, como la cámara frontal
  const cw = cam.displayWidth, ch = cam.displayHeight, s = Math.min(cw, ch);
  ctx.translate(x + rad, y - rad);
  ctx.scale(-1, 1);
  ctx.drawImage(cam, (cw - s) / 2, (ch - s) / 2, s, s, 0, 0, D, D);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, rad - 0.75, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
  ctx.stroke();
}

/* ---------- API ---------- */

export function configure(m) {
  W = (m.W || 0) & ~1; H = (m.H || 0) & ~1;
  round = m.round || 0;
  crop = m.crop || null;
  bg = m.bg || bg;
  bgImg = m.bgImg || null;
  blurBg = !!m.blur;
  zoomLevel = m.zoom || 1;
  tiltLevel = m.tilt || 0;
  if (tiltLevel > 0) {
    const t = TILT_MAX[tiltLevel] || TILT_MAX[1];
    C.ry = C.try = t.rest;
    C.rx = C.trx = t.rest * 0.28;
  }
  margin = m.margin || margin;
  cursorOn = !!m.cursor;
  mblurOn = !!m.mblur;
  bubbleLock = m.bubbleLock || null;
  hw = m.hw || null;
  roundLock = m.roundLock ?? null;
  if (roundLock != null) round = roundLock;
  if (m.bubble || bubbleLock) bubble = { ...bubble, ...m.bubble, ...bubbleLock };
  shadowK = m.shadow ?? 1;
  cursorK = m.cursorSize ?? 1;
  idleHide = !!m.idleHide;
  keysOn = m.keys ?? true;
  plan = m.plan || null;
}

// Nuevo fotograma de la captura; devuelve true si con él se creó el lienzo (ya se conoce el tamaño)
export function setSource(f) {
  src?.close();
  src = f;
  dirty = true;
  return ensureCanvas();
}
export function setCam(f) {
  cam?.close();
  cam = f;
  if (bubble.on) dirty = true;
}
export const hasSource = () => !!src;
export const getCanvas = () => canvas;
export const size = () => [W, H];

export function keyText(text, now) {
  if (!keys.text || now - keys.at > KEY_HOLD + KEY_FADE) keys.born = now;
  keys.text = text;
  keys.at = now;
  dirty = true;
}
export function setBubble(b) { bubble = { ...bubble, ...b, ...bubbleLock }; dirty = true; }
export function setCrop(c, r) { crop = c || null; if (r != null) round = roundLock ?? r; dirty = true; }

// Pausa: se sueltan los toques y la estela no une el antes y el después
export function pauseReset() { pressed = false; camPrev = null; curPrev = null; }
export function resumeReset() { lastT = 0; dirty = true; }

// ¿Hace falta un fotograma nuevo en este instante? (teclas animándose o estela pendiente)
export function wantsFrame(now) {
  if (keys.text && keysOn) { const age = now - keys.at; if (now - keys.born < KEY_IN + 20 || age > KEY_HOLD - 20) dirty = true; }
  // tras un frame con estela, uno nítido: el video nunca se queda congelado a medio movimiento
  if (fxPending) dirty = true;
  return dirty;
}
export function clearDirty() { dirty = false; }

export { focus, step, draw };

export function dispose() {
  src?.close(); cam?.close(); bgImg?.close?.();
  src = cam = null;
  plate?.close?.(); shade?.close?.(); halo?.close?.();
  mb?.dispose();
  if (gl3d) {
    gl3d.lastSrc = null;
    gl3d.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
