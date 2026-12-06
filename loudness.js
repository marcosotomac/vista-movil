// Volumen normalizado: sonoridad integrada según ITU-R BS.1770-4 (filtro K, bloques de 400 ms con
// solape del 75 %, compuertas absoluta de −70 LUFS y relativa de −10 LU) y un limitador con
// anticipación que deja los picos por debajo del techo sin chasquidos. Matemática pura, sin
// WebCodecs: se prueba en scripts/verify.mjs.

export const TARGET_LUFS = -16;   // referencia habitual para video en la web y redes
export const CEILING_DB = -1;     // techo de pico (dBFS)
export const MAX_BOOST = 12;      // no se sube más: en una toma casi muda solo se amplificaría ruido
export const MIN_CHANGE = 0.5;    // por debajo de esto el audio queda tal cual (sin recodificar)

// Coeficientes del filtro K (estante alto + paso alto) para cualquier frecuencia de muestreo
export function kWeighting(sr) {
  const shelf = (() => {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
    const a0 = 1 + K / Q + K * K;
    return { b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  })();
  const hp = (() => {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / sr);
    const a0 = 1 + K / Q + K * K;
    return { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  })();
  return [shelf, hp];
}

// Medidor en flujo: se le pasan los planos de cada bloque decodificado, en orden
export class LoudnessMeter {
  constructor(sr, channels) {
    this.sr = sr;
    this.ch = channels;
    this.stages = kWeighting(sr);
    this.state = Array.from({ length: channels }, () => this.stages.map(() => [0, 0, 0, 0])); // x1 x2 y1 y2
    this.step = Math.round(sr * 0.1);   // sub-bloques de 100 ms: un bloque de 400 ms son cuatro
    this.acc = 0;
    this.n = 0;
    this.subs = [];
    this.peak = 0;
  }
  push(planes, n) {
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let c = 0; c < this.ch; c++) {
        let x = planes[c][i];
        const a = Math.abs(x);
        if (a > this.peak) this.peak = a;
        for (let k = 0; k < this.stages.length; k++) {
          const { b, a: fa } = this.stages[k], s = this.state[c][k];
          const y = b[0] * x + b[1] * s[0] + b[2] * s[1] - fa[0] * s[2] - fa[1] * s[3];
          s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
          x = y;
        }
        e += x * x;   // L, R (y mono) pesan 1 en BS.1770
      }
      this.acc += e;
      if (++this.n === this.step) { this.subs.push(this.acc / this.step); this.acc = 0; this.n = 0; }
    }
  }
  // LUFS integrados, o -Infinity si no hay nada por encima de la compuerta absoluta
  integrated() {
    const blocks = [];
    for (let i = 3; i < this.subs.length; i++) blocks.push((this.subs[i] + this.subs[i - 1] + this.subs[i - 2] + this.subs[i - 3]) / 4);
    const lufs = (p) => -0.691 + 10 * Math.log10(p);
    const abs = blocks.filter((p) => lufs(p) > -70);
    if (!abs.length) return -Infinity;
    const rel = lufs(abs.reduce((s, p) => s + p, 0) / abs.length) - 10;
    const gated = abs.filter((p) => lufs(p) > rel);
    return lufs(gated.reduce((s, p) => s + p, 0) / gated.length);
  }
}

// Ganancia (dB) para llegar al objetivo, o 0 si no hace falta tocar nada
export function normalizeGain(lufs, peak) {
  if (!Number.isFinite(lufs)) return 0;
  const g = Math.min(MAX_BOOST, TARGET_LUFS - lufs);
  const peakDb = 20 * Math.log10(Math.max(1e-9, peak));
  if (Math.abs(g) < MIN_CHANGE && peakDb + g <= CEILING_DB) return 0;
  return g;
}

// Ganancia fija + limitador con anticipación de 5 ms: la reducción empieza antes del pico y se
// suelta en ~80 ms. La salida va retrasada «look» muestras; flush() entrega la cola.
export class Limiter {
  constructor(sr, channels, gainDb, ceilingDb = CEILING_DB) {
    this.ch = channels;
    this.g = 10 ** (gainDb / 20);
    this.c = 10 ** (ceilingDb / 20);
    this.look = Math.max(1, Math.round(sr * 0.005));
    this.attack = 1 - Math.exp(-5 / this.look);         // llega al objetivo dentro de la ventana
    this.release = 1 - Math.exp(-1 / (sr * 0.08));
    this.env = 1;
    this.delay = Array.from({ length: channels }, () => new Float32Array(this.look));
    this.need = new Float32Array(this.look);              // ganancia necesaria por muestra en la ventana
    this.need.fill(1);
    this.w = 0;
    this.primed = 0;
    // mínimo deslizante (cola monótona) sobre la ventana de anticipación
    this.qv = new Float32Array(this.look + 2);
    this.qi = new Int32Array(this.look + 2);
    this.qh = 0; this.qt = 0; this.t = 0;
  }
  _min(r) {
    const N = this.qv.length;
    while (this.qt !== this.qh && this.qv[(this.qt - 1 + N) % N] >= r) this.qt = (this.qt - 1 + N) % N;
    this.qv[this.qt] = r; this.qi[this.qt] = this.t; this.qt = (this.qt + 1) % N;
    // la ventana incluye la muestra que sale ahora (t − look) y las «look» siguientes
    while (this.qi[this.qh] < this.t - this.look) this.qh = (this.qh + 1) % N;
    this.t++;
    return this.qv[this.qh];
  }
  _sample(inp, out) {
    let m = 0;
    for (let c = 0; c < this.ch; c++) m = Math.max(m, Math.abs(inp[c] * this.g));
    const target = this._min(m > this.c ? this.c / m : 1);
    this.env += (target - this.env) * (target < this.env ? this.attack : this.release);
    const k = this.g * this.env;
    const emit = this.primed >= this.look;
    if (!emit) this.primed++;
    for (let c = 0; c < this.ch; c++) {
      const d = this.delay[c];
      const y = d[this.w] * k;
      d[this.w] = inp[c];
      // red de seguridad: el resto que el resorte no alcanzó se recorta (fracción de dB)
      if (emit) out.planes[c][out.n] = y > this.c ? this.c : y < -this.c ? -this.c : y;
    }
    if (emit) out.n++;
    this.w = (this.w + 1) % this.look;
  }
  // Procesa n muestras y devuelve { planes, n }: la salida va «look» muestras por detrás de la
  // entrada (las primeras se retienen), así que queda alineada en el tiempo con el original
  process(planes, n) {
    const out = { planes: Array.from({ length: this.ch }, () => new Float32Array(n)), n: 0 };
    const inp = new Float32Array(this.ch);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < this.ch; c++) inp[c] = planes[Math.min(c, planes.length - 1)][i];
      this._sample(inp, out);
    }
    return out;
  }
  flush() {
    return this.process(Array.from({ length: this.ch }, () => new Float32Array(this.look)), this.look);
  }
}
