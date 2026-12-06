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

test('mp4: preserva discontinuidades tfdt en video (stts) y audio (elst)', () => {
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

console.log(`\nTodo verificado: ${passed} comprobaciones en verde.`);
