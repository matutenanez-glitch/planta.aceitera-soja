#!/usr/bin/env node
/**
 * Corre todas las pruebas automáticas (Playwright para Python, con Chromium).
 *
 *   npm test                    arma todo y corre todas las pruebas
 *   npm test -- --sin-armar     corre las pruebas sin volver a armar dist/
 *   npm test -- recepcion       solo las pruebas cuyo nombre contiene "recepcion"
 *
 * "Armar" es lo mismo que se hace para publicar: el CSS, la app en un solo archivo
 * (normal y de prueba), la versión de prueba web y el sitio de Vercel (dist/web).
 * Sale con código 1 si falla alguna comprobación. Requisitos en tests/README.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const filtros = args.filter((a) => !a.startsWith('--'));

const ARMADO = [
  ['scripts/build-css.mjs'],
  ['scripts/empaquetar.mjs'],
  ['scripts/empaquetar.mjs', '--prueba'],
  ['scripts/prueba-web.mjs'],
  ['scripts/prueba-web.mjs', '--claude', '--salida=dist/prueba-claude'],
  ['scripts/web.mjs'],
];

function correr(cmd, cmdArgs, opciones = {}) {
  return spawnSync(cmd, cmdArgs, { cwd: RAIZ, encoding: 'utf8', ...opciones });
}

// Python con Playwright: python3 (Linux/Mac), python o py (Windows).
const python = ['python3', 'python', 'py'].find((p) => correr(p, ['-c', 'import playwright']).status === 0);
if (!python) {
  console.error('✖ No encontré Python con Playwright. Instalalo con:\n    pip install playwright\n    python -m playwright install chromium');
  process.exit(1);
}

if (!args.includes('--sin-armar')) {
  for (const paso of ARMADO) {
    const r = correr(process.execPath, paso);
    if (r.status !== 0) {
      console.error(`✖ Falló node ${paso.join(' ')}\n${r.stdout}${r.stderr}`);
      process.exit(1);
    }
  }
  console.log('✔ armado (CSS, archivos únicos, prueba web, sitio de Vercel)');
}

const pruebas = fs.readdirSync(path.join(RAIZ, 'tests'))
  .filter((f) => /^test_.*\.py$/.test(f))
  .filter((f) => !filtros.length || filtros.some((t) => f.includes(t)))
  .sort();
if (!pruebas.length) {
  console.error('✖ Ninguna prueba coincide con ' + filtros.join(', '));
  process.exit(1);
}

let total = 0, bien = 0;
const fallidas = [];
for (const f of pruebas) {
  const inicio = Date.now();
  const r = correr(python, [path.join('tests', f)], {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    timeout: 10 * 60 * 1000,
  });
  const salida = `${r.stdout || ''}${r.stderr || ''}`;
  const m = salida.match(/(\d+)\/(\d+) OK\s*$/);
  const [ok, n] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  total += n; bien += ok;
  const segundos = ((Date.now() - inicio) / 1000).toFixed(0);
  if (r.status === 0 && m) {
    console.log(`✔ ${f.padEnd(34)} ${String(ok).padStart(3)}/${n}  (${segundos} s)`);
  } else {
    fallidas.push(f);
    console.log(`✖ ${f.padEnd(34)} ${m ? `${ok}/${n}` : 'no terminó'}  (${segundos} s)`);
    const detalle = salida.split('\n').filter((l) => l.startsWith('FAIL') || /Error|Traceback/.test(l));
    console.log((detalle.length ? detalle : salida.trim().split('\n').slice(-15)).map((l) => '    ' + l).join('\n'));
  }
}

console.log(`\n${bien}/${total} comprobaciones OK en ${pruebas.length} pruebas` + (fallidas.length ? ` — fallaron: ${fallidas.join(', ')}` : ''));
process.exit(fallidas.length ? 1 : 0);
