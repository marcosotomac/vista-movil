// Movimiento con acabado de estudio: desenfoque de movimiento de la cámara virtual y cursor
// (dedo) suavizado. La matemática es pura y se prueba en Node; la pasada de GPU la comparten
// el compositor de grabación (rec-worker.js) y el render del editor (render-worker.js).

export const SHUTTER = 0.5;        // obturador de 180°: la estela dura medio intervalo entre frames
export const BLUR_MAX = 0.015;     // estela máxima como fracción del lado corto: desenfoque leve
export const BLUR_MIN_PX = 0.6;    // por debajo no se aprecia y la pasada se omite
const MAX_TAPS = 24;
const TAPS_PER_PX = '0.7';     // muestras por píxel de estela: el filtrado bilineal cubre el resto

// Campo de desplazamiento lineal d(p) = a·p + b (píxeles recorridos durante el obturador).
// Devuelve null si es imperceptible; si supera el máximo se escala entero (misma dirección).
export function blurField(a, bx, by, W, H) {
  let m = 0;
  for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) m = Math.max(m, Math.hypot(a * x + bx, a * y + by));
  if (!(m >= BLUR_MIN_PX)) return null;
  const cap = BLUR_MAX * Math.min(W, H);
  const k = m > cap ? cap / m : 1;
  return { a: a * k, bx: bx * k, by: by * k, len: m * k };
}

// Cámara virtual: pantalla = centro + z·(q − c). Compara dos estados reales consecutivos
// (después de los límites del lienzo), así un encuadre topado contra el borde no se desenfoca.
// dt: segundos entre ambos frames; fps: cadencia de salida.
export function cameraBlur(prev, cur, dt, W, H, fps = 60) {
  if (!prev || !cur || !(dt > 0) || dt > 0.05) return null;
  const k = SHUTTER / fps / dt;
  // el punto que ahora se ve en p estaba en p0 = centro + (z0/z1)(p − centro) + z0(c1 − c0)
  const a = (1 - prev.z / cur.z) * k;
  const bx = (-prev.z * (cur.cx - prev.cx)) * k - a * W / 2;
  const by = (-prev.z * (cur.cy - prev.cy)) * k - a * H / 2;
  return blurField(a, bx, by, W, H);
}

// Recorte animado del editor como cámara: zoom W/sw centrado en el recorte
export const cropCamera = (c, W) => ({ z: W / c.sw, cx: c.sx + c.sw / 2, cy: c.sy + c.sh / 2 });

// Resorte críticamente amortiguado con solución exacta: estable con cualquier dt
export function springTo(x, v, target, w, dt) {
  const x0 = x - target;
  const e = Math.exp(-w * dt);
  const j = (v + w * x0) * dt;
  return [target + (x0 + j) * e, (v - w * j) * e];
}

// cubic-bezier(.16, 1, .3, 1): la curva de la onda táctil de la interfaz
export function rippleEase(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const x1 = 0.16, y1 = 1, x2 = 0.3, y2 = 1;
  const bx = (u) => 3 * u * (1 - u) * (1 - u) * x1 + 3 * u * u * (1 - u) * x2 + u * u * u;
  const by = (u) => 3 * u * (1 - u) * (1 - u) * y1 + 3 * u * u * (1 - u) * y2 + u * u * u;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 24; i++) {
    const x = bx(u);
    if (Math.abs(x - t) < 1e-5) break;
    if (x < t) lo = u; else hi = u;
    u = (lo + hi) / 2;
  }
  return by(u);
}

export const smoothstep = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// Tiempos del indicador táctil (los mismos que la interfaz: .tdot y .tripple)
export const CURSOR = {
  GLIDE: 17,       // rad/s: deslizamiento suave que borra el temblor de la mano
  PRESS: 38,       // rad/s: al tocar o arrastrar, el dedo se pega al contenido
  SNAP_MS: 160,    // tras un toque se mantiene ágil un instante para llegar a tiempo
  FADE_IN: 160,
  FADE_OUT: 220,
  PRESS_MS: 180,
  RIPPLE_MS: 440,
};

// Estado del dedo en coordenadas del lienzo (antes de la cámara). Sin dibujo: lo pinta el compositor.
export class SmoothCursor {
  constructor() {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.tx = 0; this.ty = 0;
    this.r = 0; this.on = false; this.down = false; this.vis = 0; this.pr = 0;
    this.snap = 0; this.src = null; this.ripples = [];
  }

  // phase: hover | down | move | up | out; src identifica el dispositivo que lo envía
  input(phase, x, y, r, now, src = null) {
    if (phase === 'out') {
      if (src == null || src === this.src) { this.on = false; this.down = false; }
      return;
    }
    // reaparece en su sitio: nunca se desliza desde donde se fue
    if (!this.on && this.vis < 0.02) { this.x = x; this.y = y; this.vx = 0; this.vy = 0; }
    this.on = true;
    this.src = src;
    this.tx = x; this.ty = y;
    if (r > 0) this.r = r;
    if (phase === 'down') {
      this.down = true;
      this.snap = now + CURSOR.SNAP_MS;
      this.ripples.push({ x, y, r: this.r, t0: now });
    } else if (phase === 'up' || phase === 'hover') {
      this.down = false;
    }
  }

  // Avanza dt segundos; devuelve true si este paso cambió algo visible (incluido el último ajuste)
  step(now, dt) {
    const { x: x0, y: y0, vis: v0, pr: p0 } = this, n0 = this.ripples.length;
    const w = this.down || now < this.snap ? CURSOR.PRESS : CURSOR.GLIDE;
    [this.x, this.vx] = springTo(this.x, this.vx, this.tx, w, dt);
    [this.y, this.vy] = springTo(this.y, this.vy, this.ty, w, dt);
    if (Math.abs(this.x - this.tx) < 0.02 && Math.abs(this.y - this.ty) < 0.02 && Math.hypot(this.vx, this.vy) < 0.5) {
      this.x = this.tx; this.y = this.ty; this.vx = 0; this.vy = 0;
    }
    const ms = dt * 1000;
    const vt = this.on ? 1 : 0;
    this.vis = vt > this.vis ? Math.min(1, this.vis + ms / CURSOR.FADE_IN) : Math.max(0, this.vis - ms / CURSOR.FADE_OUT);
    const pt = this.down ? 1 : 0;
    this.pr = pt > this.pr ? Math.min(1, this.pr + ms / CURSOR.PRESS_MS) : Math.max(0, this.pr - ms / CURSOR.PRESS_MS);
    this.ripples = this.ripples.filter((q) => now - q.t0 < CURSOR.RIPPLE_MS);
    const changed = this.x !== x0 || this.y !== y0 || this.vis !== v0 || this.pr !== p0 || this.ripples.length !== n0;
    return changed || this.vx !== 0 || this.vy !== 0 || this.vis !== vt || this.pr !== pt || this.ripples.length > 0;
  }
}

// Pasada de GPU: promedia el frame a lo largo de d(p) con un núcleo en tienda (centro nítido,
// extremos que se desvanecen). Una sola pasada a pantalla completa, solo mientras hay movimiento.
export class MotionBlur {
  constructor(W, H) {
    this.W = W; this.H = H; this.ok = null;
  }

  init() {
    if (this.ok !== null) return this.ok;
    try {
      const cv = new OffscreenCanvas(this.W, this.H);
      const gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: true, desynchronized: true });
      if (!gl) return (this.ok = false);
      const vs = `#version 300 es
        in vec2 a_pos;
        void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
      const fs = `#version 300 es
        precision highp float;
        uniform sampler2D u_tex;
        uniform vec2 u_res;
        uniform float u_a;
        uniform vec2 u_b;
        uniform int u_n;
        out vec4 outCol;
        void main() {
          vec2 p = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
          vec2 d = u_a * p + u_b;
          // muestras según la estela de este píxel: en el centro de un zoom casi no hay movimiento
          int n = min(u_n, int(ceil(length(d) * ${TAPS_PER_PX})));
          if (n < 2) { outCol = texelFetch(u_tex, ivec2(p), 0); return; }
          vec4 acc = vec4(0.0);
          float ws = 0.0;
          for (int i = 0; i < ${MAX_TAPS}; i++) {
            if (i >= n) break;
            float t = (float(i) + 0.5) / float(n) - 0.5;
            float w = 1.0 - abs(t) * 1.1;
            acc += texture(u_tex, (p + d * t) / u_res) * w;
            ws += w;
          }
          outCol = acc / ws;
        }`;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.W, this.H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.viewport(0, 0, this.W, this.H);
      const u = {};
      for (const k of ['u_res', 'u_a', 'u_b', 'u_n']) u[k] = gl.getUniformLocation(prog, k);
      gl.uniform2f(u.u_res, this.W, this.H);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);
      cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; }, { once: true });
      Object.assign(this, { cv, gl, u });
      return (this.ok = true);
    } catch {
      return (this.ok = false);
    }
  }

  // source: lienzo o frame del mismo tamaño. Devuelve el lienzo desenfocado, o null si no hace falta / no se puede.
  apply(source, f) {
    if (!f || !this.init()) return null;
    const { gl, u } = this;
    if (gl.isContextLost()) { this.ok = false; return null; }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform1f(u.u_a, f.a);
    gl.uniform2f(u.u_b, f.bx, f.by);
    gl.uniform1i(u.u_n, MAX_TAPS);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.cv;
  }

  dispose() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.ok = false;
  }
}
