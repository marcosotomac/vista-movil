// Fondos para los formatos fijos (9:16, 1:1, 16:9): degradados sobrios o una imagen propia.
// Se pinta una sola vez al tamaño del video; el compositor y el CSS del área grabada usan la
// misma imagen, así el margen capturado alrededor del dispositivo empalma sin costura.
import { idbStore } from './ui.js';

const idb = idbStore('vm-media');

export const BG_PRESETS = {
  niebla: { name: 'Niebla', a: '#f2f4f8', b: '#c6cfdb' },
  arena: { name: 'Arena', a: '#f7eee3', b: '#d5b998' },
  salvia: { name: 'Salvia', a: '#e8efe6', b: '#a1b9a6' },
  oceano: { name: 'Océano', a: '#2d4f74', b: '#0b1827' },
  grafito: { name: 'Grafito', a: '#4b4b50', b: '#19191b' },
};

export const presetCss = (id) => {
  const p = BG_PRESETS[id];
  return p ? `linear-gradient(135deg, ${p.a}, ${p.b})` : '';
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
  if (p) {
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
