// Teclas en pantalla para el video: agrupa lo que se escribe en una sola línea
// («hola mundo ⏎», «⌘C», «⌫ ×3») y se desvanece tras una pausa.
export const KEY_HOLD = 1500;   // ms visibles desde la última tecla
export const KEY_FADE = 280;    // ms de desvanecido
const MAX = 30;                 // caracteres visibles; lo más antiguo se recorta con «…»

export function createKeyHud(onChange) {
  let tokens = [];   // { kind, k, n }
  let last = 0;

  const text = () => {
    const parts = [];
    for (const t of tokens) {
      if (t.kind === 'char') parts.push({ s: t.k, run: true });
      else parts.push({ s: t.n > 1 ? `${t.k} ×${t.n}` : t.k, run: false });
    }
    // lo escrito va junto; las teclas especiales y combinaciones, separadas por un espacio fino
    let out = '';
    parts.forEach((p, i) => {
      if (i && !(p.run && parts[i - 1].run)) out += ' ';
      out += p.s;
    });
    if (!out.trim()) out = '␣';
    const g = [...out];
    return g.length > MAX ? '…' + g.slice(g.length - MAX + 1).join('') : out;
  };

  return {
    push(kind, k) {
      const now = performance.now();
      if (now - last > KEY_HOLD + KEY_FADE) tokens = [];
      last = now;
      const prev = tokens[tokens.length - 1];
      if (kind === 'char' && prev?.kind === 'char') prev.k += k;
      else if (kind !== 'char' && prev && prev.kind === kind && prev.k === k) prev.n++;
      else tokens.push({ kind, k, n: 1 });
      if (tokens.length > 12) tokens = tokens.slice(-12);
      onChange(text());
    },
    reset() { tokens = []; last = 0; },
  };
}
