// Línea de tiempo del editor: recorte, cortes en medio y pausas aceleradas. Funciones puras
// (segundos del editor) que usan la vista previa, la duración final y el render.
export const SPEED = 4;
const EPS = 0.01;

// Pausas: tramos sin actividad (toques, teclas, desplazamiento, dibujo) de al menos `min` s.
// Se deja aire después de cada acción (la página termina de animar) y antes de la siguiente.
export function detectIdle(acts, dur, { min = 2, after = 0.8, before = 0.4 } = {}) {
  const t = [...acts].filter((x) => x >= 0 && x <= dur).sort((a, b) => a - b);
  const edges = [0, ...t, dur];
  const out = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const g0 = edges[i], g1 = edges[i + 1];
    if (g1 - g0 < min) continue;
    const a = i === 0 ? g0 + 0.3 : g0 + after;              // al principio no hay acción que dejar terminar
    const b = i === edges.length - 2 ? g1 - 0.3 : g1 - before; // al final, tampoco una que anticipar
    if (b - a >= 1) out.push({ a: round(a), b: round(b), on: true });
  }
  return out;
}

const round = (x) => Math.round(x * 1000) / 1000;

// Lo que queda de [A, B] al quitar los cortes
function keptRanges(A, B, cuts) {
  let kept = [[A, B]];
  for (const c of cuts) {
    kept = kept.flatMap(([x, y]) => (c.b <= x || c.a >= y ? [[x, y]] : [[x, Math.min(y, c.a)], [Math.max(x, c.b), y]]));
    kept = kept.filter(([x, y]) => y - x > EPS);
  }
  return kept;
}

// Tramos de salida en orden: { s0, s1, speed }
export function segmentsOf({ A, B, cuts = [], idle = [], speedOn = false }) {
  const kept = keptRanges(A, B, cuts);
  if (!speedOn) return kept.map(([s0, s1]) => ({ s0, s1, speed: 1 }));
  const fast = idle.filter((r) => r.on).sort((p, q) => p.a - q.a);
  const out = [];
  for (const [x, y] of kept) {
    let t = x;
    for (const r of fast) {
      if (r.b <= x || r.a >= y) continue;
      const p = Math.max(x, r.a), q = Math.min(y, r.b);
      if (p - t > EPS) out.push({ s0: t, s1: p, speed: 1 });
      out.push({ s0: p, s1: q, speed: SPEED });
      t = q;
    }
    if (y - t > EPS) out.push({ s0: t, s1: y, speed: 1 });
  }
  // tramos consecutivos a la misma velocidad se funden (un corte que cae dentro de una pausa, por ejemplo)
  return out.filter((s) => s.s1 - s.s0 > EPS).reduce((acc, s) => {
    const l = acc.at(-1);
    if (l && l.speed === s.speed && Math.abs(l.s1 - s.s0) < EPS) l.s1 = s.s1; else acc.push({ ...s });
    return acc;
  }, []);
}

export const outDuration = (segs) => segs.reduce((d, s) => d + (s.s1 - s.s0) / s.speed, 0);

// ¿Hace falta recodificar? Si hay cortes en medio, tramos acelerados o keyframes de zoom
export const needsRender = (segs, zooms = []) => segs.length > 1 || segs.some((s) => s.speed !== 1) || zooms.length > 0;

// Zoom suave (Screen Studio) en el instante t del video original
export function zoomAt(zooms, t) {
  if (!zooms?.length) return { scale: 1, x: 0.5, y: 0.5 };
  let best = { scale: 1, x: 0.5, y: 0.5 };
  for (const z of zooms) {
    if (t < z.a || t > z.b || z.b - z.a < 0.05) continue;
    const ramp = Math.min(0.32, (z.b - z.a) * 0.3);
    let k = 1;
    if (ramp > 0.005) {
      if (t - z.a < ramp) { const u = (t - z.a) / ramp; k = u * u * (3 - 2 * u); }
      else if (z.b - t < ramp) { const u = (z.b - t) / ramp; k = u * u * (3 - 2 * u); }
    }
    const s = 1 + ((z.scale || 1.65) - 1) * k;
    if (s > best.scale) best = { scale: s, x: z.x ?? 0.5, y: z.y ?? 0.5 };
  }
  return best;
}

// Rectángulo de recorte en píxeles de la fuente para un zoom dado (sin mostrar bordes negros)
export function zoomCrop(z, W, H) {
  const s = Math.max(1, z.scale || 1);
  const sw = W / s, sh = H / s;
  const sx = Math.max(0, Math.min(W - sw, (z.x ?? 0.5) * W - sw / 2));
  const sy = Math.max(0, Math.min(H - sh, (z.y ?? 0.5) * H - sh / 2));
  return { sx, sy, sw, sh };
}

// Corte nuevo alrededor de t: entre los marcadores que lo rodean, o 1 s centrado
export function cutAround(t, marks, dur) {
  const prev = marks.filter((m) => m <= t).at(-1);
  const next = marks.find((m) => m > t);
  if (prev != null && next != null && next - prev >= 0.1) return { a: prev, b: next };
  const a = Math.max(0, t - 0.5);
  return { a, b: Math.min(dur, a + 1) };
}

// Inserta y funde los cortes que se tocan; devuelve la lista ordenada y el índice del nuevo
export function addCut(cuts, c) {
  const all = [...cuts.map((x) => ({ ...x })), { ...c, fresh: true }].sort((p, q) => p.a - q.a);
  const out = [];
  for (const x of all) {
    const l = out.at(-1);
    if (l && x.a <= l.b + EPS) { l.b = Math.max(l.b, x.b); l.fresh ||= x.fresh; } else out.push(x);
  }
  const i = out.findIndex((x) => x.fresh);
  out.forEach((x) => delete x.fresh);
  return { cuts: out, index: i };
}
