// Fondos para los formatos fijos (9:16, 1:1, 16:9): degradados sobrios o una imagen propia.
// Se pinta una sola vez al tamaño del video; el compositor y el CSS del área grabada usan la
// misma imagen, así el margen capturado alrededor del dispositivo empalma sin costura.
import { idbStore } from './ui.js';

const idb = idbStore('vm-media');

// Sobrios: degradado lineal con una luz suave. Fondos de pantalla: degradado de malla (manchas de
// color muy difuminadas sobre una base), como los de los editores de video de producto.
// Todos se generan por código al tamaño exacto del video o la foto: nítidos a cualquier resolución.
export const BG_PRESETS = {
  niebla: { name: 'Niebla', a: '#f2f4f8', b: '#c6cfdb' },
  arena: { name: 'Arena', a: '#f7eee3', b: '#d5b998' },
  salvia: { name: 'Salvia', a: '#e8efe6', b: '#a1b9a6' },
  oceano: { name: 'Océano', a: '#2d4f74', b: '#0b1827' },
  grafito: { name: 'Grafito', a: '#4b4b50', b: '#19191b' },
  aurora: { name: 'Aurora', base: '#0a0f2c', blobs: [[0.12, 0.18, 0.7, '#1fc8b4'], [0.85, 0.25, 0.65, '#6c47ff'], [0.55, 0.95, 0.75, '#ff4d9d'], [0.2, 0.85, 0.45, '#2d6bff']] },
  atardecer: { name: 'Atardecer', base: '#ff8a5b', blobs: [[0.1, 0.1, 0.7, '#ffc65c'], [0.95, 0.3, 0.7, '#ff4f7b'], [0.4, 1, 0.8, '#7b2fa8'], [0.6, 0.45, 0.4, '#ff7a45']] },
  lavanda: { name: 'Lavanda', base: '#e9e4ff', blobs: [[0.15, 0.15, 0.65, '#b9a4ff'], [0.9, 0.2, 0.6, '#ffc4ec'], [0.7, 0.95, 0.7, '#9cc7ff'], [0.15, 0.9, 0.5, '#d8c9ff']] },
  menta: { name: 'Menta', base: '#e6fbf1', blobs: [[0.1, 0.2, 0.65, '#8fe8c4'], [0.9, 0.15, 0.6, '#8ad3ff'], [0.75, 0.9, 0.7, '#c9f5a8'], [0.2, 0.95, 0.5, '#6fd8d0']] },
  durazno: { name: 'Durazno', base: '#fff1e6', blobs: [[0.15, 0.1, 0.65, '#ffc3a6'], [0.9, 0.35, 0.6, '#ffb0c8'], [0.4, 0.95, 0.75, '#ffe1a1'], [0.85, 0.95, 0.45, '#ff9f9f']] },
  citrico: { name: 'Cítrico', base: '#ffd84d', blobs: [[0.1, 0.15, 0.7, '#fff27a'], [0.9, 0.3, 0.65, '#ff9a3d'], [0.5, 1, 0.8, '#ff5f7e'], [0.15, 0.8, 0.45, '#ffc93d']] },
  bosque: { name: 'Bosque', base: '#0b231c', blobs: [[0.15, 0.15, 0.6, '#1f7a57'], [0.9, 0.3, 0.6, '#0f4f5c'], [0.6, 0.95, 0.7, '#7bbf4a'], [0.2, 0.9, 0.45, '#145c43']] },
  ciruela: { name: 'Ciruela', base: '#1d0b2e', blobs: [[0.1, 0.2, 0.65, '#7d2ae8'], [0.9, 0.15, 0.6, '#ff5fa2'], [0.6, 0.95, 0.75, '#3b1c8f'], [0.85, 0.7, 0.4, '#c13fd1']] },
  hielo: { name: 'Hielo', base: '#eef5ff', blobs: [[0.12, 0.12, 0.65, '#bfdcff'], [0.9, 0.25, 0.6, '#d6d0ff'], [0.6, 0.95, 0.75, '#a9e4ff'], [0.15, 0.85, 0.45, '#dfe9ff']] },
  medianoche: { name: 'Medianoche', base: '#05070f', blobs: [[0.15, 0.1, 0.65, '#1a2a6b'], [0.9, 0.35, 0.6, '#3a1d6b'], [0.5, 1, 0.7, '#0e4a5e'], [0.8, 0.85, 0.35, '#25307a']] },
  // Fondos con forma: cintas de luz, haces, rejilla con resplandor y prisma holográfico
  cintas: { name: 'Cintas', kind: 'waves', base: ['#0b1030', '#1a0b2e'], cols: [['#3d2bff', '#8a3cff'], ['#00b4ff', '#3f6bff'], ['#7a3cff', '#ff4fa3'], ['#ff5f8a', '#ffb347'], ['#ffd36b', '#ff7a45']] },
  coral: { name: 'Coral', kind: 'waves', base: ['#ffe3d3', '#ffc7c7'], cols: [['#ffb38a', '#ff6f91'], ['#ff8a5c', '#ff4f7b'], ['#ffc15e', '#ff7a45'], ['#ff6fa8', '#c06cff'], ['#ffe08a', '#ff9a6b']] },
  rayos: { name: 'Rayos', kind: 'rays', base: '#05060c', cols: ['#4f7cff', '#a34bff', '#00d4ff', '#ff4fd8'] },
  brasas: { name: 'Brasas', kind: 'rays', base: '#0c0504', cols: ['#ff5a1f', '#ffb020', '#ff2d55', '#ff8a3d'] },
  rejilla: { name: 'Rejilla', kind: 'grid', base: '#06070d', cols: ['#5b4bff', '#00b3ff'] },
  prisma: { name: 'Prisma', kind: 'prism', base: '#0a0a12', cols: ['#ff5ea8', '#ffb35c', '#5cffc8', '#5c9dff', '#b45cff'] },
};

const resolve = (k) => (k && typeof k === 'object' ? k : BG_PRESETS[k]);

export const presetCss = (id) => {
  const p = resolve(id);
  if (!p) return '';
  const ready = thumbUrls.get(typeof id === 'string' ? id : JSON.stringify(id));
  if (ready) return `url("${ready}")`;
  if (p.kind === 'waves') return `linear-gradient(160deg, transparent 30%, ${p.cols[0][0]} 31%, ${p.cols[0][1]} 45%, transparent 46%, transparent 55%, ${p.cols[2][0]} 56%, ${p.cols[2][1]} 70%, transparent 71%), linear-gradient(135deg, ${p.base[0]}, ${p.base[1]})`;
  if (p.kind === 'rays') return `linear-gradient(115deg, transparent 20%, ${p.cols[0]} 35%, transparent 50%, ${p.cols[1]} 62%, transparent 80%), ${p.base}`;
  if (p.kind === 'grid') return `radial-gradient(circle at 50% 110%, ${p.cols[0]}, transparent 70%), ${p.base}`;
  if (p.kind === 'prism') return `conic-gradient(from 200deg at 30% 70%, ${p.cols.join(', ')}, ${p.cols[0]})`;
  if (!p.blobs) return `linear-gradient(135deg, ${p.a}, ${p.b})`;
  return [...p.blobs.map(([x, y, r, c]) => `radial-gradient(circle at ${x * 100}% ${y * 100}%, ${c}, transparent ${Math.round(r * 100)}%)`), p.base].join(', ');
};

export const getBgImage = () => idb('readonly', (s) => s.get('recbg')).catch(() => null);
export const setBgImage = (blob) => idb('readwrite', (s) => s.put(blob, 'recbg'));

const isDark = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 110;
};

// Devuelve { bitmap, url } (ImageBitmap para el compositor, URL para el CSS) o null
export async function renderBackground(kind, W, H, { grain = false } = {}) {
  const cv = new OffscreenCanvas(W, H);
  const c = cv.getContext('2d');
  const p = resolve(kind);
  if (p?.kind) {
    ({ waves, rays, grid, prism })[p.kind](c, W, H, p);
    if (grain) filmGrain(c, W, H); else dither(c, W, H);
  } else if (p?.blobs) {
    mesh(c, W, H, p);
    if (grain) filmGrain(c, W, H); else dither(c, W, H);
  } else if (p) {
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, p.a);
    g.addColorStop(1, p.b);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    // luz suave arriba a la izquierda: da volumen sin llamar la atención
    const R = Math.hypot(W, H) * 0.75;
    const l = c.createRadialGradient(W * 0.18, H * 0.08, 0, W * 0.18, H * 0.08, R);
    l.addColorStop(0, `rgba(255, 255, 255, ${isDark(p.b) ? 0.07 : 0.22})`);
    l.addColorStop(1, 'rgba(255, 255, 255, 0)');
    c.fillStyle = l;
    c.fillRect(0, 0, W, H);
    dither(c, W, H);
  } else if (kind === 'image') {
    const blob = await getBgImage();
    if (!blob) return null;
    let img;
    try { img = await createImageBitmap(blob); } catch { return null; }
    const k = Math.max(W / img.width, H / img.height); // cubre todo el lienzo, centrada
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    img.close();
  } else return null;
  const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
  return { bitmap: cv.transferToImageBitmap(), url: URL.createObjectURL(blob) };
}

// Degradado de malla: las manchas se pintan a 1/8 con un desenfoque amplio y se amplían con filtro
// de alta calidad (un degradado no tiene detalle que perder: el resultado es idéntico a pintarlo
// a tamaño completo, en una fracción del tiempo incluso a 4K)
function mesh(c, W, H, p) {
  const w = Math.max(8, Math.ceil(W / 8)), h = Math.max(8, Math.ceil(H / 8));
  const m = Math.max(w, h);
  const a = new OffscreenCanvas(w, h);
  const x = a.getContext('2d');
  x.fillStyle = p.base;
  x.fillRect(0, 0, w, h);
  for (const [bx, by, br, col] of p.blobs) {
    const R = br * m;
    const g = x.createRadialGradient(bx * w, by * h, 0, bx * w, by * h, R);
    // caída suave (casi gaussiana): sin bordes visibles en la mancha
    for (const [t, k] of [[0, 1], [0.25, 0.86], [0.5, 0.5], [0.75, 0.16], [1, 0]]) g.addColorStop(t, withAlpha(col, k));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
  // el desenfoque oscurece los bordes (fuera hay transparencia): se desenfoca en un lienzo con
  // 3σ de margen, con la malla estirada hasta el borde, y se toma solo el centro
  const sig = m * 0.05, P = Math.ceil(sig * 3);
  const b = new OffscreenCanvas(w + 2 * P, h + 2 * P);
  const y = b.getContext('2d');
  y.filter = `blur(${sig.toFixed(1)}px)`;
  y.drawImage(a, 0, 0, w + 2 * P, h + 2 * P);
  y.filter = 'none';
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.drawImage(b, P, P, w, h, 0, 0, W, H);
}

const withAlpha = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${k})`;
};

// Ruido de ±1 nivel: el códec deja de dibujar escalones en los degradados largos
function dither(c, W, H) {
  const d = c.getImageData(0, 0, W, H);
  const a = d.data;
  let s = 0x9e3779b9;
  for (let i = 0; i < a.length; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const n = ((s & 3) - 1.5) * 0.9;
    a[i] += n; a[i + 1] += n; a[i + 2] += n;
  }
  c.putImageData(d, 0, 0);
}

// Muestra exacta de un fondo (para los botones): se pinta en pequeño con el mismo generador.
// Cuando está lista, presetCss la devuelve en lugar de la aproximación en CSS.
const thumbs = new Map();
const thumbUrls = new Map();
export function presetThumb(id, size = 192) {
  const key = typeof id === 'string' ? id : JSON.stringify(id);
  if (!thumbs.has(key)) {
    thumbs.set(key, renderBackground(id, size, size).then((art) => {
      if (!art) return '';
      art.bitmap.close();
      thumbUrls.set(key, art.url);
      return art.url;
    }).catch(() => ''));
  }
  return thumbs.get(key);
}
export const warmThumbs = () => Promise.all(Object.keys(BG_PRESETS).map((id) => presetThumb(id)));

// Grano de película: ruido monocromo fino (±5 niveles) que quita el aspecto «plano de computadora»
// a los degradados. Solo en fotos: en video el códec lo convierte en parpadeo.
function filmGrain(c, W, H) {
  const d = c.getImageData(0, 0, W, H);
  const a = d.data;
  let s = 0x2545f491;
  for (let i = 0; i < a.length; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const r1 = (s & 255) / 255;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const n = (r1 + (s & 255) / 255 - 1) * 10; // triangular: más natural que uniforme
    a[i] += n; a[i + 1] += n; a[i + 2] += n;
  }
  c.putImageData(d, 0, 0);
}

const linear = (c, x0, y0, x1, y1, stops) => {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((col, i) => g.addColorStop(i / Math.max(1, stops.length - 1), col));
  return g;
};

// Cintas de luz en diagonal (estilo fondo de pantalla de macOS): cada cinta lleva degradado a lo
// largo, sombreado de volumen, filo de luz arriba y sombra proyectada sobre la anterior
function waves(c, W, H, p) {
  const mn = Math.min(W, H), m = Math.max(W, H);
  c.fillStyle = linear(c, 0, 0, W, H, p.base);
  c.fillRect(0, 0, W, H);
  c.save();
  c.translate(W / 2, H / 2);
  c.rotate(-0.32);
  const L = m * 1.6, N = 96;
  p.cols.forEach(([c0, c1], i) => {
    const n = p.cols.length;
    const yc = (i / Math.max(1, n - 1) - 0.5) * mn * 1.25;
    const amp = mn * (0.12 + 0.05 * Math.sin(i * 1.9));
    const th = mn * (0.34 + 0.08 * Math.cos(i * 2.3));
    const fr = (1.15 + 0.27 * i) * Math.PI / L, ph = i * 1.37;
    const top = [], bot = [];
    for (let k = 0; k <= N; k++) {
      const x = -L / 2 + (L * k) / N;
      const y = yc + amp * Math.sin(x * fr + ph);
      top.push([x, y]);
      bot.push([x, y + th * (0.55 + 0.45 * Math.sin(x * fr * 0.63 + ph * 1.7))]);
    }
    const path = new Path2D();
    path.moveTo(...top[0]);
    for (const q of top) path.lineTo(...q);
    for (let k = N; k >= 0; k--) path.lineTo(...bot[k]);
    path.closePath();
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, .38)';
    c.shadowBlur = mn * 0.06;
    c.shadowOffsetY = mn * 0.02;
    c.fillStyle = linear(c, -L / 2, 0, L / 2, 0, [c0, c1, c0]);
    c.fill(path);
    c.restore();
    c.save();
    c.clip(path);
    // volumen: luz arriba, sombra abajo
    c.fillStyle = linear(c, 0, yc - amp, 0, yc + amp + th, ['rgba(255,255,255,.28)', 'rgba(255,255,255,0)', 'rgba(0,0,0,.28)']);
    c.fillRect(-L / 2, yc - amp - th, L, amp * 2 + th * 3);
    c.restore();
    c.save();
    c.beginPath();
    c.moveTo(...top[0]);
    for (const q of top) c.lineTo(...q);
    c.strokeStyle = 'rgba(255, 255, 255, .45)';
    c.lineWidth = Math.max(1, mn * 0.0025);
    c.filter = `blur(${Math.max(0.5, mn * 0.0012)}px)`;
    c.stroke();
    c.restore();
  });
  c.restore();
  // viñeta suave para que el centro respire
  const v = c.createRadialGradient(W / 2, H / 2, mn * 0.2, W / 2, H / 2, m * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.22)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
}

// Haces de luz que entran por una esquina (estilo Raycast): se pintan a 1/4 con desenfoque amplio
// y se suman en modo «lighter»; encima, un núcleo fino y brillante por haz
function rays(c, W, H, p) {
  const mn = Math.min(W, H), m = Math.max(W, H);
  c.fillStyle = p.base;
  c.fillRect(0, 0, W, H);
  const q = 4, w = Math.ceil(W / q), h = Math.ceil(H / q);
  const lo = new OffscreenCanvas(w, h), x = lo.getContext('2d');
  x.globalCompositeOperation = 'lighter';
  const ox = -w * 0.08, oy = -h * 0.12, len = Math.hypot(w, h) * 1.3;
  p.cols.forEach((col, i) => {
    const ang = 0.5 + i * 0.16, wid = 0.05 + 0.035 * ((i * 7) % 3);
    const g = x.createLinearGradient(ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
    g.addColorStop(0, withAlpha(col, 0.95));
    g.addColorStop(0.55, withAlpha(col, 0.35));
    g.addColorStop(1, withAlpha(col, 0));
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(ox, oy);
    x.lineTo(ox + Math.cos(ang - wid) * len, oy + Math.sin(ang - wid) * len);
    x.lineTo(ox + Math.cos(ang + wid) * len, oy + Math.sin(ang + wid) * len);
    x.closePath();
    x.fill();
  });
  const glow = x.createRadialGradient(ox, oy, 0, ox, oy, Math.max(w, h) * 0.6);
  glow.addColorStop(0, withAlpha(p.cols[0], 0.8));
  glow.addColorStop(1, withAlpha(p.cols[0], 0));
  x.fillStyle = glow;
  x.fillRect(0, 0, w, h);
  const P = Math.ceil(mn / q * 0.06);
  const b = new OffscreenCanvas(w + 2 * P, h + 2 * P), y = b.getContext('2d');
  y.filter = `blur(${(mn / q * 0.02).toFixed(1)}px)`;
  y.drawImage(lo, P, P);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.imageSmoothingQuality = 'high';
  c.drawImage(b, P, P, w, h, 0, 0, W, H);
  // núcleos brillantes
  const OX = ox * q, OY = oy * q, LEN = len * q;
  p.cols.forEach((col, i) => {
    const ang = 0.5 + i * 0.16;
    const g = c.createLinearGradient(OX, OY, OX + Math.cos(ang) * LEN, OY + Math.sin(ang) * LEN);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(0.5, withAlpha(col, 0.25));
    g.addColorStop(1, withAlpha(col, 0));
    c.strokeStyle = g;
    c.lineWidth = Math.max(1, mn * 0.003);
    c.filter = `blur(${Math.max(0.6, mn * 0.0015)}px)`;
    c.beginPath();
    c.moveTo(OX, OY);
    c.lineTo(OX + Math.cos(ang) * LEN, OY + Math.sin(ang) * LEN);
    c.stroke();
  });
  c.restore();
}

// Rejilla fina sobre fondo oscuro con un resplandor que sube desde abajo (estilo landing de producto)
function grid(c, W, H, p) {
  const mn = Math.min(W, H), m = Math.max(W, H);
  c.fillStyle = p.base;
  c.fillRect(0, 0, W, H);
  const glow = (gx, gy, r, col, a) => {
    const g = c.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, withAlpha(col, a));
    g.addColorStop(0.45, withAlpha(col, a * 0.35));
    g.addColorStop(1, withAlpha(col, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  };
  glow(W * 0.5, H * 1.05, m * 0.9, p.cols[0], 1);
  glow(W * 0.5, H * 1.02, m * 0.35, '#ffffff', 0.35);
  glow(W * 0.1, -H * 0.12, m * 0.6, p.cols[1], 0.6);
  const lay = new OffscreenCanvas(W, H), x = lay.getContext('2d');
  const step = mn / 13;
  x.strokeStyle = 'rgba(255, 255, 255, .17)';
  x.lineWidth = Math.max(1, mn / 1100);
  x.beginPath();
  for (let gx = (W / 2) % step; gx < W; gx += step) { x.moveTo(Math.round(gx) + 0.5, 0); x.lineTo(Math.round(gx) + 0.5, H); }
  for (let gy = H % step; gy < H; gy += step) { x.moveTo(0, Math.round(gy) + 0.5); x.lineTo(W, Math.round(gy) + 0.5); }
  x.stroke();
  // puntos en los cruces
  x.fillStyle = 'rgba(255, 255, 255, .45)';
  const r = Math.max(0.8, mn / 700);
  for (let gx = (W / 2) % step; gx < W; gx += step) for (let gy = H % step; gy < H; gy += step) { x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill(); }
  // se desvanece hacia los bordes
  x.globalCompositeOperation = 'destination-in';
  const mk = x.createRadialGradient(W / 2, H * 0.75, 0, W / 2, H * 0.75, m * 0.85);
  mk.addColorStop(0, 'rgba(0,0,0,1)');
  mk.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = mk;
  x.fillRect(0, 0, W, H);
  c.drawImage(lay, 0, 0);
}

// Prisma holográfico: degradado cónico muy difuminado + reflejos diagonales
function prism(c, W, H, p) {
  const mn = Math.min(W, H);
  const w = Math.max(8, Math.ceil(W / 8)), h = Math.max(8, Math.ceil(H / 8)), m = Math.max(w, h);
  const a = new OffscreenCanvas(w, h), x = a.getContext('2d');
  const g = x.createConicGradient(-0.6, w * 0.32, h * 0.72);
  [...p.cols, p.cols[0]].forEach((col, i, arr) => g.addColorStop(i / (arr.length - 1), col));
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  const v = x.createRadialGradient(w * 0.32, h * 0.72, 0, w * 0.32, h * 0.72, m * 1.1);
  v.addColorStop(0, 'rgba(255,255,255,.35)');
  v.addColorStop(0.35, 'rgba(255,255,255,0)');
  v.addColorStop(1, withAlpha(p.base, 0.85));
  x.fillStyle = v;
  x.fillRect(0, 0, w, h);
  const sig = m * 0.045, P = Math.ceil(sig * 3);
  const b = new OffscreenCanvas(w + 2 * P, h + 2 * P), y = b.getContext('2d');
  y.filter = `blur(${sig.toFixed(1)}px)`;
  y.drawImage(a, 0, 0, w + 2 * P, h + 2 * P);
  c.imageSmoothingQuality = 'high';
  c.drawImage(b, P, P, w, h, 0, 0, W, H);
  // reflejos de vidrio
  c.save();
  c.globalCompositeOperation = 'soft-light';
  for (let i = 0; i < 3; i++) {
    const cx = W * (0.25 + i * 0.28);
    c.fillStyle = linear(c, cx - mn * 0.12, 0, cx + mn * 0.12, 0, ['rgba(255,255,255,0)', 'rgba(255,255,255,.9)', 'rgba(255,255,255,0)']);
    c.save();
    c.translate(cx, H / 2);
    c.rotate(0.5);
    c.fillRect(-mn * 0.12, -H, mn * 0.24, H * 2);
    c.restore();
  }
  c.restore();
}
