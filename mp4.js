// Lee el MP4 fragmentado que produce MediaRecorder y escribe un MP4 normal (no fragmentado),
// opcionalmente recortado. No recodifica: copia las muestras y usa una lista de edición (elst)
// para que el corte sea exacto aunque el fotograma clave más cercano quede un poco antes.

function* boxes(v, start, end) {
  let o = start;
  while (o + 8 <= end) {
    let size = v.getUint32(o);
    const type = String.fromCharCode(v.getUint8(o + 4), v.getUint8(o + 5), v.getUint8(o + 6), v.getUint8(o + 7));
    let header = 8;
    if (size === 1) { size = Number(v.getBigUint64(o + 8)); header = 16; }
    else if (size === 0) size = end - o;
    if (size < header || o + size > end) return;
    yield { type, start: o, body: o + header, end: o + size };
    o += size;
  }
}

const find = (v, box, type) => {
  for (const b of boxes(v, box.body, box.end)) if (b.type === type) return b;
  return null;
};

export function parseFmp4(buffer) {
  const v = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  const tracks = new Map();
  const trex = new Map();

  for (const top of boxes(v, 0, v.byteLength)) {
    if (top.type === 'moov') {
      for (const b of boxes(v, top.body, top.end)) {
        if (b.type === 'trak') {
          const tkhd = find(v, b, 'tkhd');
          const mdia = find(v, b, 'mdia');
          const mdhd = find(v, mdia, 'mdhd');
          const hdlr = find(v, mdia, 'hdlr');
          const minf = find(v, mdia, 'minf');
          const stbl = find(v, minf, 'stbl');
          const tv = v.getUint8(tkhd.body);
          const id = v.getUint32(tkhd.body + (tv ? 20 : 12));
          const mv = v.getUint8(mdhd.body);
          const timescale = v.getUint32(mdhd.body + (mv ? 20 : 12));
          const lang = v.getUint16(mdhd.body + (mv ? 32 : 20));
          const handler = String.fromCharCode(...u8.subarray(hdlr.body + 8, hdlr.body + 12));
          const raw = (box) => (box ? u8.slice(box.start, box.end) : null);
          const mediaHeader = find(v, minf, handler === 'vide' ? 'vmhd' : 'smhd');
          tracks.set(id, {
            id, timescale, lang, handler,
            width: v.getUint32(tkhd.end - 8) / 65536,
            height: v.getUint32(tkhd.end - 4) / 65536,
            hdlr: raw(hdlr), mediaHeader: raw(mediaHeader), dinf: raw(find(v, minf, 'dinf')), stsd: raw(find(v, stbl, 'stsd')),
            samples: [],
          });
        } else if (b.type === 'mvex') {
          for (const t of boxes(v, b.body, b.end)) {
            if (t.type !== 'trex') continue;
            trex.set(v.getUint32(t.body + 4), {
              dur: v.getUint32(t.body + 12), size: v.getUint32(t.body + 16), flags: v.getUint32(t.body + 20),
            });
          }
        }
      }
    } else if (top.type === 'moof') {
      for (const traf of boxes(v, top.body, top.end)) {
        if (traf.type !== 'traf') continue;
        let tf = null, dts = null;
        let dataPos = null;
        for (const b of boxes(v, traf.body, traf.end)) {
          if (b.type === 'tfhd') {
            const flags = v.getUint32(b.body) & 0xffffff;
            const id = v.getUint32(b.body + 4);
            const d = trex.get(id) || { dur: 0, size: 0, flags: 0 };
            let o = b.body + 8;
            tf = { id, base: top.start, dur: d.dur, size: d.size, flags: d.flags };
            if (flags & 0x1) { tf.base = Number(v.getBigUint64(o)); o += 8; }
            if (flags & 0x2) o += 4;
            if (flags & 0x8) { tf.dur = v.getUint32(o); o += 4; }
            if (flags & 0x10) { tf.size = v.getUint32(o); o += 4; }
            if (flags & 0x20) { tf.flags = v.getUint32(o); o += 4; }
          } else if (b.type === 'tfdt') {
            dts = v.getUint8(b.body) ? Number(v.getBigUint64(b.body + 4)) : v.getUint32(b.body + 4);
          } else if (b.type === 'trun' && tf) {
            const track = tracks.get(tf.id);
            if (!track) continue;
            const ver = v.getUint8(b.body);
            const flags = v.getUint32(b.body) & 0xffffff;
            const count = v.getUint32(b.body + 4);
            let o = b.body + 8;
            if (flags & 0x1) { dataPos = tf.base + v.getInt32(o); o += 4; }
            else if (dataPos === null) dataPos = tf.base;
            let first = null;
            if (flags & 0x4) { first = v.getUint32(o); o += 4; }
            if (dts === null) {
              const last = track.samples.at(-1);
              dts = last ? last.dts + last.dur : 0;
            }
            for (let i = 0; i < count; i++) {
              let dur = tf.dur, size = tf.size, sflags = i === 0 && first !== null ? first : tf.flags, cto = 0;
              if (flags & 0x100) { dur = v.getUint32(o); o += 4; }
              if (flags & 0x200) { size = v.getUint32(o); o += 4; }
              if (flags & 0x400) { sflags = v.getUint32(o); o += 4; }
              if (flags & 0x800) { cto = ver ? v.getInt32(o) : v.getUint32(o); o += 4; }
              track.samples.push({ offset: dataPos, size, dur, dts, cto, key: !((sflags >> 16) & 1) });
              dataPos += size;
              dts += dur;
            }
          }
        }
      }
    }
  }
  const list = [...tracks.values()].filter((t) => t.samples.length);
  if (!list.length) throw new Error('El video no tiene muestras');
  return { buffer, tracks: list };
}

// Origen común de todas las pistas (s): audio y video conservan su desfase real
export const originOf = (parsed) => Math.min(...parsed.tracks.map((t) => t.samples[0].dts / t.timescale));

export const durationOf = (parsed) => {
  const o = originOf(parsed);
  return Math.max(...parsed.tracks.map((t) => (t.samples.at(-1).dts + t.samples.at(-1).dur) / t.timescale - o));
};

export function videoTrackOf(parsed) {
  return parsed.tracks.find((t) => t.handler === 'vide');
}

// Configuración de WebCodecs a partir del avcC guardado en stsd
export function decoderConfig(track) {
  const s = track.stsd;
  for (let i = 8; i < s.length - 8; i++) {
    if (s[i] === 0x61 && s[i + 1] === 0x76 && s[i + 2] === 0x63 && s[i + 3] === 0x43) { // 'avcC'
      const size = (s[i - 4] << 24) | (s[i - 3] << 16) | (s[i - 2] << 8) | s[i - 1];
      const desc = s.slice(i + 4, i - 4 + size);
      const hex = (n) => n.toString(16).padStart(2, '0');
      return { codec: `avc1.${hex(desc[1])}${hex(desc[2])}${hex(desc[3])}`, description: desc, codedWidth: track.width, codedHeight: track.height };
    }
  }
  return null;
}

// Muestras de vídeo necesarias para decodificar [start, end): desde el fotograma clave previo
export function videoSamples(parsed, start, end) {
  const t = videoTrackOf(parsed);
  const s = t.samples;
  const t0 = originOf(parsed) * t.timescale; // mismo eje de tiempo que el editor y writeMp4
  const a = t0 + start * t.timescale, b = t0 + end * t.timescale;
  let i = 0;
  for (let k = 0; k < s.length; k++) { if (s[k].dts <= a && s[k].key) i = k; if (s[k].dts > a) break; }
  const out = [];
  for (let k = i; k < s.length && s[k].dts < b; k++) {
    const x = s[k];
    out.push({ key: x.key, ts: Math.round(((x.dts - t0 + x.cto) / t.timescale) * 1e6), dur: Math.round((x.dur / t.timescale) * 1e6), data: parsed.buffer.slice(x.offset, x.offset + x.size) });
  }
  return out;
}

/* ---------- escritura ---------- */

const enc = new TextEncoder();
function box(type, ...parts) {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, size);
  out.set(enc.encode(type), 4);
  let o = 8;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function bytes(n, fill) {
  const b = new Uint8Array(n);
  const v = new DataView(b.buffer);
  fill(v);
  return b;
}
const full = (version, flags) => bytes(4, (v) => v.setUint32(0, (version << 24) | flags));
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

// Escribe un MP4 con las pistas recortadas a [start, end] segundos (start/end opcionales)
export function writeMp4(parsed, start = 0, end = Infinity) {
  const MOVIE_TS = 1000;
  const src = new Uint8Array(parsed.buffer);
  const tracks = [];
  const origin = originOf(parsed);
  for (const t of parsed.tracks) {
    const s = t.samples;
    const t0 = origin * t.timescale;
    const want = t0 + Math.max(0, start) * t.timescale;
    const a = Math.max(want, s[0].dts); // si la pista empieza después, el hueco va como edición vacía
    const b = Math.min(t0 + end * t.timescale, s.at(-1).dts + s.at(-1).dur);
    if (b <= a) continue;
    let i = 0;
    if (t.handler === 'vide') {
      for (let k = 0; k < s.length; k++) { if (s[k].dts <= a && s[k].key) i = k; if (s[k].dts > a) break; }
    } else {
      while (i < s.length - 1 && s[i].dts + s[i].dur <= a) i++;
    }
    let j = i;
    while (j < s.length && s[j].dts < b) j++;
    const picked = s.slice(i, j).map((x) => ({ ...x }));
    if (!picked.length) continue;
    if (t.handler === 'vide') {
      // MediaRecorder sella cada frame al recibirlo (±2 ms de vaivén). Se alinean a la rejilla de 1/60 s
      // desde el primero: los reproductores y ffmpeg leen 60 fps estables y no una cadencia de 90000 fps.
      const g = t.timescale / 60, d0 = picked[0].dts;
      for (let k = 1; k < picked.length; k++) {
        const dts = picked[k].dts, prev = picked[k - 1].dts;
        let nd = Math.round(d0 + Math.round((dts - d0) / g) * g);
        if (nd <= prev) nd = Math.round(prev + g);
        // dos frames que llegaron juntos se reparten en slots seguidos, con como mucho 33 ms de corrimiento
        picked[k].dts = Math.abs(nd - dts) <= g * 2 ? nd : Math.max(prev + 1, dts);
      }
      // en video VFR o con saltos de tfdt, cada fotograma permanece visible hasta el siguiente dts
      for (let k = 0; k < picked.length - 1; k++) {
        const delta = picked[k + 1].dts - picked[k].dts;
        if (delta > 0) picked[k].dur = delta;
      }
    }
    // ninguna muestra con duración 0: dos fotogramas con el mismo tiempo confunden a algunos reproductores
    for (let k = 0; k < picked.length; k++) {
      if (picked[k].dur > 0) continue;
      const prev = picked[k - 1];
      if (prev && prev.dur > 1) { prev.dur--; picked[k].dur = 1; } else picked[k].dur = 1;
    }
    // Construir lista de ediciones (elst): en audio, cualquier hueco de tfdt se preserva con ediciones vacías
    const edits = [];
    if (t.handler === 'soun') {
      let runStart = 0, mediaOff = 0, cursor = want;
      for (let k = 0; k < picked.length; k++) {
        const cur = picked[k], next = picked[k + 1];
        const gap = next ? next.dts - (cur.dts + cur.dur) : 0;
        const split = !next || gap > Math.max(1, cur.dur * 0.5);
        if (!split) continue;
        const rStartDts = picked[runStart].dts;
        const rEndDts = cur.dts + cur.dur;
        const ra = Math.max(a, rStartDts);
        const rb = Math.min(b, rEndDts);
        if (rb > ra) {
          const empty = Math.round(((ra - cursor) / t.timescale) * MOVIE_TS);
          if (empty > 0) edits.push([empty, -1]);
          const seg = Math.round(((rb - ra) / t.timescale) * MOVIE_TS);
          if (seg > 0) edits.push([seg, Math.max(0, Math.round(mediaOff + (ra - rStartDts)))]);
          cursor = rb;
        }
        for (let m = runStart; m <= k; m++) mediaOff += picked[m].dur;
        runStart = k + 1;
      }
    } else {
      const empty = Math.round(((a - want) / t.timescale) * MOVIE_TS);
      if (empty > 0) edits.push([empty, -1]);
      const mediaDur = picked.reduce((d, p) => d + p.dur, 0);
      const mediaTime = Math.max(0, Math.min(mediaDur - 1, Math.round(a - picked[0].dts)));
      const maxSeg = Math.round(((mediaDur - mediaTime) / t.timescale) * MOVIE_TS);
      const seg = Math.min(maxSeg, Math.round(((b - a) / t.timescale) * MOVIE_TS));
      if (seg > 0) edits.push([seg, mediaTime]);
    }
    const trackDur = edits.reduce((sum, [dur]) => sum + dur, 0);
    if (trackDur <= 0) continue;
    tracks.push({ t, picked, edits, trackDur });
  }
  if (!tracks.length) throw new Error('El recorte quedó vacío');
  const movieDur = Math.max(...tracks.map((x) => x.trackDur));

  const buildMoov = (offsets) => {
    const traks = tracks.map((x, n) => {
      const { t, picked, edits, trackDur } = x;
      const id = n + 1;
      const mediaDur = picked.reduce((d, p) => d + p.dur, 0);
      const audio = t.handler === 'soun';
      const tkhd = box('tkhd', full(0, 3), bytes(80, (v) => {
        v.setUint32(8, id);
        v.setUint32(16, trackDur);
        v.setUint16(32, audio ? 0x0100 : 0);
        MATRIX.forEach((m, k) => v.setUint32(36 + k * 4, m));
        v.setUint32(72, Math.round(t.width * 65536));
        v.setUint32(76, Math.round(t.height * 65536));
      }));
      const elst = box('edts', box('elst', full(0, 0), bytes(4 + edits.length * 12, (v) => {
        v.setUint32(0, edits.length);
        edits.forEach(([dur, time], k) => {
          v.setUint32(4 + k * 12, dur);
          v.setInt32(8 + k * 12, time);
          v.setUint32(12 + k * 12, 0x00010000);
        });
      })));
      const mdhd = box('mdhd', full(0, 0), bytes(20, (v) => {
        v.setUint32(8, t.timescale);
        v.setUint32(12, mediaDur);
        v.setUint16(16, t.lang);
      }));
      // stts por tramos de igual duración
      const runs = [];
      for (const p of picked) {
        const last = runs.at(-1);
        if (last && last[1] === p.dur) last[0]++; else runs.push([1, p.dur]);
      }
      const stts = box('stts', full(0, 0), bytes(4 + runs.length * 8, (v) => {
        v.setUint32(0, runs.length);
        runs.forEach(([c, d], k) => { v.setUint32(4 + k * 8, c); v.setUint32(8 + k * 8, d); });
      }));
      const keys = picked.map((p, k) => (p.key ? k + 1 : 0)).filter(Boolean);
      const stss = !audio && keys.length < picked.length
        ? box('stss', full(0, 0), bytes(4 + keys.length * 4, (v) => { v.setUint32(0, keys.length); keys.forEach((k, m) => v.setUint32(4 + m * 4, k)); }))
        : new Uint8Array(0);
      const hasCto = picked.some((p) => p.cto);
      const signed = picked.some((p) => p.cto < 0); // desfases negativos requieren ctts versión 1
      const ctts = hasCto
        ? box('ctts', full(signed ? 1 : 0, 0), bytes(4 + picked.length * 8, (v) => { v.setUint32(0, picked.length); picked.forEach((p, k) => { v.setUint32(4 + k * 8, 1); v.setInt32(8 + k * 8, p.cto); }); }))
        : new Uint8Array(0);
      const stsc = box('stsc', full(0, 0), bytes(16, (v) => { v.setUint32(0, 1); v.setUint32(4, 1); v.setUint32(8, picked.length); v.setUint32(12, 1); }));
      const stsz = box('stsz', full(0, 0), bytes(8 + picked.length * 4, (v) => { v.setUint32(4, picked.length); picked.forEach((p, k) => v.setUint32(8 + k * 4, p.size)); }));
      const stco = box('stco', full(0, 0), bytes(8, (v) => { v.setUint32(0, 1); v.setUint32(4, offsets[n]); }));
      const stbl = box('stbl', t.stsd, stts, stss, ctts, stsc, stsz, stco);
      const minf = box('minf', t.mediaHeader, t.dinf, stbl);
      return box('trak', tkhd, elst, box('mdia', mdhd, t.hdlr, minf));
    });
    const mvhd = box('mvhd', full(0, 0), bytes(96, (v) => {
      v.setUint32(8, MOVIE_TS);
      v.setUint32(12, movieDur);
      v.setUint32(16, 0x00010000);
      v.setUint16(20, 0x0100);
      MATRIX.forEach((m, k) => v.setUint32(32 + k * 4, m));
      v.setUint32(92, tracks.length + 1);
    }));
    return box('moov', mvhd, ...traks);
  };

  const ftyp = box('ftyp', enc.encode('isom'), bytes(4, (v) => v.setUint32(0, 0x200)), enc.encode('isomiso2avc1mp41'));
  const sizes = tracks.map((x) => x.picked.reduce((n, p) => n + p.size, 0));
  const mdatSize = 8 + sizes.reduce((a, b) => a + b, 0);
  const moovLen = buildMoov(tracks.map(() => 0)).length;
  let pos = ftyp.length + moovLen + 8;
  const offsets = sizes.map((n) => { const o = pos; pos += n; return o; });
  const moov = buildMoov(offsets);

  const out = new Uint8Array(ftyp.length + moov.length + mdatSize);
  out.set(ftyp, 0);
  out.set(moov, ftyp.length);
  let o = ftyp.length + moov.length;
  new DataView(out.buffer).setUint32(o, mdatSize);
  out.set(enc.encode('mdat'), o + 4);
  o += 8;
  for (const x of tracks) for (const p of x.picked) { out.set(src.subarray(p.offset, p.offset + p.size), o); o += p.size; }
  return out;
}

/* ---------- pistas nuevas (render con recodificación) ---------- */

// AudioDecoderConfig de una pista AAC: canales y frecuencia del mp4a, AudioSpecificConfig del esds
export function audioConfig(track) {
  const s = track.stsd;
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
  const at = (tag) => { for (let i = 8; i < s.length - 4; i++) if (s[i] === tag.charCodeAt(0) && s[i + 1] === tag.charCodeAt(1) && s[i + 2] === tag.charCodeAt(2) && s[i + 3] === tag.charCodeAt(3)) return i - 4; return -1; };
  const m = at('mp4a');
  const e = at('esds');
  if (m < 0 || e < 0) return null;
  const numberOfChannels = v.getUint16(m + 8 + 16);
  const sampleRate = v.getUint32(m + 8 + 24) >>> 16;
  // descriptores: 0x03 ES → 0x04 DecoderConfig → 0x05 DecoderSpecificInfo
  let o = e + 12;
  const end = e + v.getUint32(e);
  const len = () => { let n = 0, b; do { b = s[o++]; n = (n << 7) | (b & 0x7f); } while (b & 0x80); return n; };
  let asc = null;
  while (o < end && !asc) {
    const tag = s[o++];
    const n = len();
    if (tag === 0x03) { const flags = s[o + 2]; o += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x40 ? 1 + s[o + 3] : 0) + (flags & 0x20 ? 2 : 0); }
    else if (tag === 0x04) o += 13;
    else if (tag === 0x05) asc = s.slice(o, o + n);
    else o += n;
  }
  if (!asc) return null;
  return { codec: 'mp4a.40.2', sampleRate, numberOfChannels, description: asc };
}

const u16 = (n) => bytes(2, (v) => v.setUint16(0, n));
const u32 = (n) => bytes(4, (v) => v.setUint32(0, n));

// stsd con una entrada avc1 (avcC = description que entrega VideoEncoder)
export function avcStsd(avcC, width, height) {
  const entry = box('avc1',
    new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height),
    u32(0x00480000), u32(0x00480000), u32(0), u16(1), new Uint8Array(32), u16(0x18), bytes(2, (v) => v.setInt16(0, -1)),
    box('avcC', new Uint8Array(avcC)));
  return box('stsd', full(0, 0), u32(1), entry);
}

// stsd con una entrada mp4a (AAC-LC); asc = AudioSpecificConfig que entrega AudioEncoder
export function aacStsd(asc, channels, sampleRate, bitrate) {
  const d = (tag, ...parts) => {
    const n = parts.reduce((a, p) => a + p.length, 0);
    return new Uint8Array([tag, 0x80, 0x80, 0x80, n, ...parts.flatMap((p) => [...p])]);
  };
  const dsi = d(0x05, new Uint8Array(asc));
  const dcd = d(0x04, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(bitrate), u32(bitrate), dsi);
  const es = d(0x03, u16(0), new Uint8Array([0]), dcd, d(0x06, new Uint8Array([2])));
  const esds = box('esds', full(0, 0), es);
  const entry = box('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(channels), u16(16), u16(0), u16(0), u32(sampleRate * 65536), esds);
  return box('stsd', full(0, 0), u32(1), entry);
}
