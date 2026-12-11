#!/usr/bin/env node
/* Versiones y Novedades de Map Creator (CHANGELOG.md, guía en docs/VERSIONES.md).
   Uso:
     node scripts/novedades.mjs borrador [--version X.Y.Z] [--escribir]
         Junta los PRs fusionados en main que todavía no están en production y arma el borrador de la versión nueva
         (secciones Agregado, Cambiado, Arreglado, Eliminado, Seguridad). Con --escribir lo pone arriba en CHANGELOG.md con la marca
         «borrador» y pone la misma versión en package.json: revísalo, reescribe los textos para usuarios y quita la marca antes de publicar.
     node scripts/novedades.mjs comprobar [--base origin/production]
         Formato correcto, sin borrador, package.json con la misma versión y versión mayor que la de la base (la usa el flujo de
         GitHub en los PR a production). El paso único de 1.x a 0.x se acepta (ver versionBase).
     node scripts/novedades.mjs json        Versión actual en JSON ({version, fecha, commit, notas}).
     node scripts/novedades.mjs reportar    Manda la versión a StellarCode si hay STELLARCODE_VERSIONES_URL y STELLARCODE_TOKEN;
                                            si faltan, avisa y sale bien (su API de versiones todavía no existe).
   `leer` es gemela de api/app/novedades.py (misma salida; api/pruebas/prueba_novedades.py lo comprueba). */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const raiz = fileURLToPath(new URL('..', import.meta.url));
export const ARCHIVO = join(raiz, 'CHANGELOG.md');
export const SECCIONES = ['Agregado', 'Cambiado', 'Arreglado', 'Eliminado', 'Seguridad'];
export const MARCA_BORRADOR = '<!-- borrador:';
const RE_VERSION = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})\s*$/;
const RE_PUNTO = /^\*\*(.+?)\*\*\s*(.*)$/;

/** Versiones publicadas, de la más nueva a la más vieja (igual que novedades.leer en Python). */
export function leer(texto) {
  const versiones = [];
  let actual = null, seccion = null;
  for (let linea of texto.split(/\r?\n/)) {
    linea = linea.trimEnd();
    if (linea.startsWith('## ')) {
      const m = RE_VERSION.exec(linea);
      actual = m ? { version: m[1], fecha: m[2], secciones: [] } : null;
      if (actual) versiones.push(actual);
      seccion = null;
    } else if (!actual) continue;
    else if (linea.startsWith('### ')) {
      const nombre = linea.slice(4).trim();
      seccion = SECCIONES.includes(nombre) ? { nombre, puntos: [] } : null;
      if (seccion) actual.secciones.push(seccion);
    } else if (seccion && linea.startsWith('- ')) {
      const t = linea.slice(2).replace(/<!--.*?-->/g, '').trim(), m = RE_PUNTO.exec(t);
      seccion.puntos.push(m ? { titulo: m[1], texto: m[2] } : { titulo: '', texto: t });
    }
  }
  return versiones;
}

export const comparar = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/* Paso de 1.x a 0.x (roadmap oficial, 2026-12-11): la 1.N.p de antes es ahora la 0.N.p. Vale una sola vez: solo si la base no tiene
   ninguna 0.x y el CHANGELOG nuevo trae la última de la base renumerada, con la misma fecha. Así la 1.0 de verdad no lo dispara.
   Devuelve la versión con la que hay que comparar (la renumerada, o la de la base tal cual). */
export function versionBase(viejas, nuevas) {
  const ultima = viejas[0];
  if (!ultima) return null;
  const [ma, mi, pa] = ultima.version.split('.').map(Number);
  if (ma !== 1 || viejas.some(v => v.version.startsWith('0.'))) return ultima.version;
  const renumerada = `0.${mi}.${pa}`;
  return nuevas.some(v => v.version === renumerada && v.fecha === ultima.fecha) ? renumerada : ultima.version;
}

/* package.json lleva el mismo número que el CHANGELOG (un solo número de versión; el motor tiene el suyo en motor/src/lib.rs). */
export const ARCHIVO_PAQUETE = join(raiz, 'package.json');
const versionPaquete = () => JSON.parse(readFileSync(ARCHIVO_PAQUETE, 'utf8')).version;
function escribirVersionPaquete(version) {
  for (const f of ['package.json', 'package-lock.json']) {
    const ruta = join(raiz, f);
    let t;
    try { t = readFileSync(ruta, 'utf8'); } catch { continue; }
    const js = JSON.parse(t);
    js.version = version;
    if (js.packages?.['']) js.packages[''].version = version;
    writeFileSync(ruta, JSON.stringify(js, null, 2) + '\n');
  }
}

/** Errores de formato (lista vacía = bien). */
export function errores(texto) {
  const e = [], lineas = texto.split(/\r?\n/);
  if (texto.includes(MARCA_BORRADOR)) e.push('Hay un borrador sin revisar (quita la línea «<!-- borrador: … -->» cuando los textos estén listos).');
  let dentro = false, anterior = null, puntos = 0;
  const cerrar = (v) => { if (v && puntos === 0) e.push(`La versión ${v} no tiene ningún punto.`); puntos = 0; };
  lineas.forEach((l, i) => {
    const n = i + 1;
    if (l.startsWith('## ')) {
      cerrar(dentro && anterior);
      const m = RE_VERSION.exec(l);
      if (!m) { if (!/^## \[Sin publicar\]/.test(l)) e.push(`Línea ${n}: el encabezado tiene que ser «## [X.Y.Z] - AAAA-MM-DD»: ${l}`); dentro = false; return; }
      if (anterior && comparar(m[1], anterior) >= 0) e.push(`Línea ${n}: ${m[1]} tiene que ser menor que ${anterior} (de la más nueva a la más vieja).`);
      if (Number.isNaN(Date.parse(m[2] + 'T00:00:00Z'))) e.push(`Línea ${n}: fecha no válida ${m[2]}.`);
      anterior = m[1]; dentro = true;
    } else if (dentro && l.startsWith('### ') && !SECCIONES.includes(l.slice(4).trim())) {
      e.push(`Línea ${n}: sección «${l.slice(4).trim()}»; solo valen ${SECCIONES.join(', ')}.`);
    } else if (dentro && l.startsWith('- ')) puntos++;
  });
  cerrar(dentro && anterior);
  if (!leer(texto).length) e.push('No hay ninguna versión publicada.');
  return e;
}

const git = (...a) => execFileSync('git', ['-C', raiz, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gh = (...a) => execFileSync('gh', a, { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const commitCorto = () => { try { return (process.env.OO_COMMIT || git('rev-parse', '--short=7', 'HEAD')).slice(0, 7); } catch { return ''; } };

/* Clasificación aproximada por el título y la descripción del PR: el borrador siempre se revisa a mano. */
export function seccionDe(pr) {
  const t = `${pr.title}\n${pr.body || ''}`.toLowerCase(), titulo = pr.title.toLowerCase();
  if (/segur|permis|sesi[oó]n|oauth|cifra|token|contraseña|vulnera/.test(titulo)) return 'Seguridad';
  if (/^(hotfix|arregl|corrig|fix)|\barreglo|\bcorrige|\bfalla|\berror\b/.test(titulo)) return 'Arreglado';
  if (/\b(quita|elimina|retira|borra)\b/.test(titulo)) return 'Eliminado';
  if (/\b(mejora|cambia|más rápido|rendimiento|renueva|rediseñ)/.test(titulo) || /rendimiento/.test(t)) return 'Cambiado';
  return 'Agregado';
}

/* Primera frase útil de la descripción (sin títulos, listas de pruebas ni la firma). */
function resumen(body) {
  for (const l of (body || '').split(/\r?\n/)) {
    const s = l.replace(/^[-*>\s]+/, '').replace(/[`*]/g, '').trim();
    if (!s || s.startsWith('#') || s.startsWith('🤖') || /^(pruebas?|tests?|resumen|summary)\b/i.test(s) || s.startsWith('|')) continue;
    return s.length > 220 ? s.slice(0, 217).replace(/\s+\S*$/, '') + '…' : s;
  }
  return '';
}

/** PRs de main que faltan en production (los ya listados en «main: #…» del CHANGELOG no cuentan). */
function prsPendientes(texto, base, rama) {
  try { git('fetch', '-q', 'origin', 'main', 'production'); } catch { /* sin red: con lo que haya */ }
  const log = git('log', `${base}..${rama}`, '--first-parent', '--merges', '--format=%s');
  const ya = new Set([...texto.matchAll(/main:([^·>]*)/g)].flatMap(m => [...m[1].matchAll(/#(\d+)/g)].map(x => Number(x[1]))));
  return [...new Set([...log.matchAll(/Merge pull request #(\d+)/g)].map(m => Number(m[1])))].filter(n => !ya.has(n)).sort((a, b) => a - b);
}

function borrador() {
  const texto = readFileSync(ARCHIVO, 'utf8');
  if (texto.includes(MARCA_BORRADOR)) { console.error('Ya hay un borrador en CHANGELOG.md: revísalo o bórralo antes de hacer otro.'); process.exit(1); }
  const base = arg('--base') || 'origin/production', rama = arg('--rama') || 'origin/main';
  const nums = prsPendientes(texto, base, rama);
  if (!nums.length) { console.log(`No hay PRs en ${rama} que falten en ${base}: nada que publicar.`); return; }
  const prs = nums.map(n => ({ number: n, ...JSON.parse(gh('pr', 'view', String(n), '--json', 'title,body')) }));
  const grupos = Object.fromEntries(SECCIONES.map(s => [s, []]));
  for (const pr of prs) grupos[seccionDe(pr)].push(pr);
  const ultima = leer(texto)[0]?.version || '0.0.0';
  const [ma, mi, pa] = ultima.split('.').map(Number);
  const soloArreglos = !grupos.Agregado.length && !grupos.Cambiado.length && !grupos.Eliminado.length;
  const version = arg('--version') || (soloArreglos ? `${ma}.${mi}.${pa + 1}` : `${ma}.${mi + 1}.0`);
  if (!/^\d+\.\d+\.\d+$/.test(version) || comparar(version, ultima) <= 0) { console.error(`La versión ${version} tiene que ser mayor que ${ultima}.`); process.exit(1); }
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);   // fecha de Ecuador (UTC−5)
  const bloque = [`## [${version}] - ${hoy}`,
    `${MARCA_BORRADOR} reescribe cada punto para usuarios (qué notan, sin nombres técnicos), junta lo pequeño y quita esta línea -->`,
    `<!-- production: · main: ${nums.map(n => '#' + n).join(' ')} -->`];
  for (const s of SECCIONES) {
    if (!grupos[s].length) continue;
    bloque.push(`### ${s}`);
    for (const pr of grupos[s]) { const r = resumen(pr.body); bloque.push(`- **${pr.title.replace(/\*/g, '')}.**${r ? ' ' + r : ''} <!-- PR #${pr.number} -->`); }
  }
  const salida = bloque.join('\n') + '\n';
  if (process.argv.includes('--escribir')) {
    const i = texto.search(/^## \[/m);
    writeFileSync(ARCHIVO, i < 0 ? texto.trimEnd() + '\n\n' + salida : texto.slice(0, i) + salida + '\n' + texto.slice(i));
    escribirVersionPaquete(version);
    console.log(`Borrador de la versión ${version} escrito en CHANGELOG.md (${nums.length} PR). Revísalo, quita la marca «borrador» y haz commit.`);
  } else console.log(salida);
}

function comprobar() {
  const texto = readFileSync(ARCHIVO, 'utf8'), e = errores(texto);
  const base = arg('--base');
  if (base) {
    let viejo = '';
    try { viejo = git('show', `${base}:CHANGELOG.md`); } catch { /* la base todavía no tiene CHANGELOG */ }
    const antes = viejo ? versionBase(leer(viejo), leer(texto)) : null, ahora = leer(texto)[0]?.version;
    if (antes && ahora && comparar(ahora, antes) <= 0) e.push(`La versión no subió: ${base} ya tiene la ${antes}. Genera el borrador con «npm run novedades».`);
  }
  const actual = leer(texto)[0]?.version, paquete = versionPaquete();
  if (actual && paquete !== actual) e.push(`package.json dice ${paquete} y el CHANGELOG ${actual}: tienen que coincidir.`);
  if (e.length) { console.error('CHANGELOG.md:\n- ' + e.join('\n- ')); process.exit(1); }
  console.log(`CHANGELOG.md bien: versión ${leer(texto)[0].version}.`);
}

export function datosVersion() {
  const v = leer(readFileSync(ARCHIVO, 'utf8'))[0];
  return { proyecto: 'map-creator', version: v.version, fecha: v.fecha, commit: commitCorto(), notas: v.secciones };
}

/* Punto preparado para StellarCode: cuando su API de versiones exista, basta con definir en GitHub la variable
   STELLARCODE_VERSIONES_URL y el secreto STELLARCODE_TOKEN (el paso «Reportar versión» de deploy.yml los pasa). El contrato
   exacto lo fija su API: hoy se manda {proyecto, version, fecha, commit, notas, entorno} con «Authorization: Bearer». */
async function reportar() {
  const url = process.env.STELLARCODE_VERSIONES_URL, token = process.env.STELLARCODE_TOKEN;
  const datos = { ...datosVersion(), entorno: process.env.OO_ENTORNO || 'production' };
  if (!url || !token) { console.log(`StellarCode sin configurar: no se reporta la versión ${datos.version} (falta STELLARCODE_VERSIONES_URL o STELLARCODE_TOKEN).`); return; }
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(datos) });
  if (!r.ok) { console.error(`StellarCode respondió ${r.status}: ${(await r.text()).slice(0, 300)}`); process.exit(1); }
  console.log(`Versión ${datos.version} reportada a StellarCode.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const orden = process.argv[2];
  if (orden === 'borrador') borrador();
  else if (orden === 'comprobar') comprobar();
  else if (orden === 'json') console.log(JSON.stringify(datosVersion(), null, 2));
  else if (orden === 'reportar') await reportar();
  else if (orden === 'leer') console.log(JSON.stringify(leer(readFileSync(process.argv[3] || ARCHIVO, 'utf8'))));
  else { console.error('Uso: node scripts/novedades.mjs borrador|comprobar|json|reportar|leer'); process.exit(2); }
}
