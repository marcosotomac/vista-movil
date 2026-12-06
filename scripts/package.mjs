#!/usr/bin/env node
// Empaqueta únicamente los archivos de ejecución de la extensión MV3 en un .zip limpio listo para distribución.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const outDir = path.join(ROOT, 'dist');
fs.mkdirSync(outDir, { recursive: true });

const zipName = `vista-movil-v${manifest.version}.zip`;
const zipPath = path.join(outDir, zipName);
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

const runtimeFiles = [
  'manifest.json',
  'simulator.html',
  'simulator.css',
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.js')).sort(),
  ...fs.readdirSync(path.join(ROOT, 'icons')).filter((f) => f.endsWith('.png')).sort().map((f) => `icons/${f}`),
];

const r = spawnSync('zip', ['-q', '-9', zipPath, ...runtimeFiles], { cwd: ROOT, encoding: 'utf8' });
if (r.status !== 0) {
  console.error('Error al crear zip:', r.stderr || r.stdout);
  process.exit(1);
}

const sizeKB = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`Paquete listo: dist/${zipName} (${sizeKB} KB, ${runtimeFiles.length} archivos)`);
