#!/usr/bin/env node
// Verificación sin dependencias: sintaxis JS, manifest.json, pruebas unitarias puras e higiene.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('1. Verificando sintaxis JS y manifest.json...');
const jsFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js')).sort();
assert.ok(jsFiles.length >= 20, 'Se esperaban los módulos principales de la extensión');
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const isMod = /^\s*(import|export)\b/m.test(src);
  const r = spawnSync(process.execPath, isMod ? ['--input-type=module', '--check'] : ['--check'], {
    input: src,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `Error de sintaxis en ${f}:\n${r.stderr}`);
}
test(`Sintaxis válida en ${jsFiles.length} archivos .js`, () => {});

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
test('manifest.json válido (MV3, iconos y service worker existentes)', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(ROOT, iconPath)), `Falta icono: ${iconPath}`);
  }
});

console.log('2. Verificando higiene del código...');
test('Sin console.log, TODO ni FIXME en archivos de producción', () => {
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(/\b(console\.log|TODO|FIXME)\b/.test(src), false, `Encontrado debug/TODO en ${f}`);
  }
});

console.log('3. Ejecutando pruebas unitarias de módulos puros...');
const timeline = await import(path.join(ROOT, 'timeline.js'));
const mp4 = await import(path.join(ROOT, 'mp4.js'));
const keyhud = await import(path.join(ROOT, 'keyhud.js'));
const devices = await import(path.join(ROOT, 'devices.js'));

test('timeline: segmentos con cortes al borde (A=0) y cortes intermedios', () => {
  const edge = timeline.segmentsOf({ A: 0, B: 10, cuts: [{ a: 0, b: 2 }], idle: [], speedOn: false });
  assert.equal(edge.length, 1);
  assert.equal(edge[0].s0, 2);
  assert.equal(edge[0].s1, 10);
  assert.equal(timeline.needsRender(edge, []), false);

  const mid = timeline.segmentsOf({ A: 0, B: 10, cuts: [{ a: 3, b: 5 }], idle: [], speedOn: false });
  assert.equal(mid.length, 2);
  assert.equal(timeline.outDuration(mid), 8);
  assert.equal(timeline.needsRender(mid, []), true);
});

test('timeline: detección de pausas 4× y zoom suave sin bordes negros', () => {
  const idle = timeline.detectIdle([0.2, 5.5], 6.0);
  assert.ok(idle.length >= 1);
  const segs = timeline.segmentsOf({ A: 0, B: 6, cuts: [], idle, speedOn: true });
  assert.ok(timeline.outDuration(segs) < 5);

  const z = timeline.zoomAt([{ a: 1, b: 3, scale: 2, x: 0.95, y: 0.95 }], 2);
  assert.equal(z.scale, 2);
  const crop = timeline.zoomCrop(z, 1080, 1920);
  assert.ok(crop.sx >= 0 && crop.sx + crop.sw <= 1080.001);
  assert.ok(crop.sy >= 0 && crop.sy + crop.sh <= 1920.001);
});

test('mp4: preserva discontinuidades tfdt (stts/elst) y alinea el video a la rejilla de 60 fps', () => {
  const dummy = new Uint8Array(4096);
  const mkTrack = (handler, ts, samples) => ({
    id: handler === 'vide' ? 1 : 2,
    timescale: ts,
    lang: 0x55c4,
    handler,
    width: handler === 'vide' ? 640 : 0,
    height: handler === 'vide' ? 480 : 0,
    hdlr: new Uint8Array([0, 0, 0, 33, 104, 100, 108, 114, 0, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from(handler), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    mediaHeader: new Uint8Array(handler === 'vide' ? [0, 0, 0, 20, 118, 109, 104, 100, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0, 16, 115, 109, 104, 100, 0, 0, 0, 0, 0, 0, 0, 0]),
    dinf: new Uint8Array([0, 0, 0, 36, 100, 105, 110, 102, 0, 0, 0, 28, 100, 114, 101, 102, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 12, 117, 114, 108, 32, 0, 0, 0, 1]),
    stsd: new Uint8Array([0, 0, 0, 24, 115, 116, 115, 100, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 8, 100, 117, 109, 121]),
    samples,
  });
  const parsed = {
    buffer: dummy.buffer,
    tracks: [
      mkTrack('vide', 1000, [
        { offset: 0, size: 100, dur: 40, dts: 5000, cto: 0, key: true },
        { offset: 100, size: 100, dur: 40, dts: 5040, cto: 0, key: false },
        { offset: 200, size: 100, dur: 40, dts: 6040, cto: 0, key: true },
      ]),
      mkTrack('soun', 48000, [
        { offset: 300, size: 64, dur: 1024, dts: 240000, cto: 0, key: true },
        { offset: 364, size: 64, dur: 1024, dts: 241024, cto: 0, key: true },
        { offset: 428, size: 64, dur: 1024, dts: 289920, cto: 0, key: true },
      ]),
    ],
  };
  assert.equal(mp4.originOf(parsed), 5);
  assert.ok(Math.abs(mp4.durationOf(parsed) - 1.08) < 0.001);
  const out = mp4.writeMp4(parsed);
  assert.ok(out.byteLength > 200);
  // Verifica que exista al menos una entrada elst vacía (-1) para el hueco de audio
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let foundEmptyEdit = false;
  for (let i = 0; i < out.byteLength - 16; i++) {
    if (out[i] === 0x65 && out[i + 1] === 0x6c && out[i + 2] === 0x73 && out[i + 3] === 0x74) {
      const count = dv.getUint32(i + 8);
      for (let k = 0; k < count; k++) {
        if (dv.getInt32(i + 16 + k * 12) === -1) foundEmptyEdit = true;
      }
    }
  }
  assert.equal(foundEmptyEdit, true, 'Falta edición vacía elst para el hueco de audio');

  // MediaRecorder sella con vaivén y a veces entrega dos frames juntos: salen en slots exactos de 1/60 s
  // y la pausa (pantalla quieta) se conserva como un único hueco múltiplo de la rejilla
  const jitter = [0, 490, 1010, 1495, 1512, 2600, 9000].map((dts, k) => ({ offset: k * 10, size: 10, dur: 500, dts, cto: 0, key: k === 0 }));
  const vfr = mp4.writeMp4({ buffer: dummy.buffer, tracks: [mkTrack('vide', 30000, jitter)] });
  const vv = new DataView(vfr.buffer, vfr.byteOffset, vfr.byteLength);
  let stts = null;
  for (let i = 4; i < vfr.byteLength - 8 && !stts; i++) {
    if (vfr[i] === 0x73 && vfr[i + 1] === 0x74 && vfr[i + 2] === 0x74 && vfr[i + 3] === 0x73) {
      const n = vv.getUint32(i + 8);
      stts = Array.from({ length: n }, (_, k) => [vv.getUint32(i + 12 + k * 8), vv.getUint32(i + 16 + k * 8)]);
    }
  }
  assert.deepEqual(stts, [[5, 500], [1, 6500], [1, 500]]);
});

test('keyhud: agrupa texto consecutivo y repeticiones de teclas especiales', () => {
  let latest = '';
  const hud = keyhud.createKeyHud((t) => { latest = t; });
  for (const ch of 'Hola') hud.push('char', ch);
  hud.push('special', '⌫');
  hud.push('special', '⌫');
  assert.equal(latest, 'Hola ⌫ ×2');
  hud.reset();
});

test('devices: catálogo sin IDs duplicados y todos los marcos definidos', () => {
  const ids = new Set();
  assert.ok(devices.DEVICES.length >= 10);
  for (const d of devices.DEVICES) {
    assert.ok(!ids.has(d.id), `ID duplicado: ${d.id}`);
    ids.add(d.id);
    assert.ok(devices.FRAMES[d.frame], `Marco inexistente: ${d.frame}`);
    assert.ok(d.w > 0 && d.h > 0);
  }
});

const motion = await import(path.join(ROOT, 'motion.js'));

test('motion: resorte exacto converge sin rebote y es estable con dt grande', () => {
  let x = 0, v = 0;
  for (let i = 0; i < 120; i++) {
    [x, v] = motion.springTo(x, v, 100, motion.CURSOR.GLIDE, 1 / 60);
    assert.ok(x <= 100 + 1e-9, 'críticamente amortiguado: no sobrepasa el objetivo');
  }
  assert.ok(Math.abs(100 - x) < 0.01);
  const [xb] = motion.springTo(0, 0, 100, motion.CURSOR.PRESS, 0.5);
  assert.ok(xb > 99 && xb <= 100);
});

test('motion: desenfoque solo con movimiento real, leve y con la dirección del paneo', () => {
  const W = 1080, H = 1920;
  const still = { z: 1.5, cx: 500, cy: 900 };
  assert.equal(motion.cameraBlur(still, { ...still }, 1 / 60, W, H), null);
  assert.equal(motion.cameraBlur(still, { ...still, cx: 520 }, 0.5, W, H), null, 'un salto tras una pausa no es movimiento');
  const pan = motion.cameraBlur(still, { ...still, cx: 506 }, 1 / 60, W, H);
  assert.ok(pan && pan.a === 0 && pan.bx < 0 && Math.abs(pan.by) < 1e-9, 'la cámara va a la derecha: el contenido se desplaza a la izquierda');
  assert.ok(Math.abs(pan.len - 4.5) < 1e-6, '6 px de cámara × zoom 1.5 × obturador 180°');
  const fast = motion.cameraBlur(still, { ...still, cx: 800 }, 1 / 60, W, H);
  assert.ok(Math.abs(fast.len - motion.BLUR_MAX * W) < 1e-6, 'estela limitada');
  const zoom = motion.cameraBlur({ z: 1, cx: W / 2, cy: H / 2 }, { z: 1.02, cx: W / 2, cy: H / 2 }, 1 / 60, W, H);
  assert.ok(zoom.a > 0 && Math.abs(zoom.a * W / 2 + zoom.bx) < 1e-6, 'acercamiento radial desde el centro');
  const crop = motion.cropCamera({ sx: 100, sy: 200, sw: 540, sh: 960 }, W);
  assert.deepEqual(crop, { z: 2, cx: 370, cy: 680 });
});

test('motion: dedo suavizado reaparece en su sitio, se pega al tocar y la onda sigue la curva de la interfaz', () => {
  const k = new motion.SmoothCursor();
  k.input('hover', 10, 10, 19, 0);
  assert.equal(k.x, 10);
  k.input('hover', 210, 10, 19, 0);
  k.step(16, 1 / 60);
  assert.ok(k.x > 10 && k.x < 210, 'se desliza, no salta');
  k.input('out', 0, 0, 0, 20);
  let t = 20;
  while (k.vis > 0) { t += 16; k.step(t, 1 / 60); }
  k.input('down', 600, 400, 19, t);
  assert.equal(k.x, 600, 'tras ocultarse aparece donde se toca');
  assert.equal(k.ripples.length, 1);
  let moving = true;
  for (let i = 0; i < 60 && moving; i++) { t += 16; moving = k.step(t, 1 / 60); }
  assert.equal(k.ripples.length, 0);
  assert.equal(motion.rippleEase(0), 0);
  assert.equal(motion.rippleEase(1), 1);
  let prev = 0;
  for (let i = 1; i <= 20; i++) { const e = motion.rippleEase(i / 20); assert.ok(e >= prev); prev = e; }
  assert.ok(motion.rippleEase(0.2) > 0.6, 'arranque rápido como cubic-bezier(.16, 1, .3, 1)');
});

const loud = await import(path.join(ROOT, 'loudness.js'));

test('loudness: BS.1770 mide 0 / −20 LUFS en senos de referencia y la compuerta ignora el silencio', () => {
  const sr = 48000, n = sr * 4;
  const sine = (amp) => new Float32Array(n).map((_, i) => amp * Math.sin((2 * Math.PI * 997 * i) / sr));
  for (const [amp, want] of [[1, 0], [0.1, -20]]) {
    const m = new loud.LoudnessMeter(sr, 2);
    const p = sine(amp);
    m.push([p, p], n);
    assert.ok(Math.abs(m.integrated() - want) < 0.05, `${amp} → ${m.integrated()}`);
  }
  const m = new loud.LoudnessMeter(sr, 1);
  const p = new Float32Array(n * 2);
  p.set(sine(0.1));                       // 4 s de tono y 4 s de silencio: el silencio no cuenta
  m.push([p], p.length);
  assert.ok(Math.abs(m.integrated() - -23.01) < 0.25, `mono con silencio → ${m.integrated()}`);
  assert.equal(new loud.LoudnessMeter(sr, 1).integrated(), -Infinity);
});

test('loudness: ganancia acotada y limitador sin retraso ni picos sobre −1 dBFS', () => {
  assert.equal(loud.normalizeGain(-40, 0.01), loud.MAX_BOOST);
  assert.equal(loud.normalizeGain(-16.2, 0.5), 0, 'ya está en su punto: no se recodifica');
  assert.equal(loud.normalizeGain(-Infinity, 0), 0);
  assert.ok(loud.normalizeGain(-8, 1) < -7.9, 'lo muy alto también se baja');
  const sr = 48000;
  const lim = new loud.Limiter(sr, 1, 12);
  const x = new Float32Array(sr).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr));
  const a = lim.process([x], sr), b = lim.flush();
  assert.equal(a.n + b.n, sr, 'misma cantidad de muestras');
  let peak = 0;
  for (let i = 0; i < a.n; i++) peak = Math.max(peak, Math.abs(a.planes[0][i]));
  assert.ok(peak <= 10 ** (loud.CEILING_DB / 20) + 1e-6);
  const l2 = new loud.Limiter(sr, 1, 0);
  const imp = new Float32Array(3000);
  imp[1000] = 0.5;
  const o = l2.process([imp], 3000);
  assert.equal(o.planes[0][1000], 0.5, 'alineado con la entrada y sin tocar lo que no pasa del techo');
});

console.log(`\nTodo verificado: ${passed} comprobaciones en verde.`);
