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
};

export const presetCss = (id) => {
  const p = BG_PRESETS[id];
  if (!p) return '';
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
export async function renderBackground(kind, W, H) {
  const cv = new OffscreenCanvas(W, H);
  const c = cv.getContext('2d');
  const p = BG_PRESETS[kind];
  if (p?.blobs) {
    mesh(c, W, H, p);
    dither(c, W, H);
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
