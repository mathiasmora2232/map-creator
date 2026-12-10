/* La versión de la interfaz de motor.wasm sale de un solo sitio: motor/src/lib.rs (pub const VERSION). Falla si:
   - algún archivo que carga motor.wasm (editor/src, editor/lib, sitio/src) fija la versión a mano en vez de usar __VERSION_MOTOR__;
   - lo compilado (sitio/js, editor/js, si existe) espera otra versión que lib.rs;
   - editor/wasm/motor.wasm (si existe) devuelve otra version();
   - la imagen de Docker no copia lib.rs a la etapa que compila el TypeScript.
   Sin dependencias: node scripts/prueba_version_motor.mjs (también en api/Dockerfile y en .github/workflows/version_motor.yml). */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const raiz = fileURLToPath(new URL('..', import.meta.url));
let mal = 0; const ok = (c, t) => { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; };
const leer = (p) => readFileSync(join(raiz, p), 'utf8');
const m = /pub const VERSION: u32 = (\d+);/.exec(leer('motor/src/lib.rs'));
ok(!!m, 'motor/src/lib.rs tiene «pub const VERSION: u32 = N;»');
const V = m ? Number(m[1]) : NaN;
console.log('versión de la interfaz: ' + V);

function archivos(dir, fin) { const out = []; if (!existsSync(join(raiz, dir))) return out;
  for (const n of readdirSync(join(raiz, dir))) { const p = join(dir, n); if (statSync(join(raiz, p)).isDirectory()) out.push(...archivos(p, fin)); else if (fin.some((f) => p.endsWith(f)) && !p.endsWith('.d.ts')) out.push(p); }
  return out; }

/* 1. el código fuente: quien carga motor.wasm o mira version() usa __VERSION_MOTOR__ y no un número */
const fuentes = [...archivos('editor/src', ['.ts']), ...archivos('editor/lib', ['.ts']), ...archivos('sitio/src', ['.ts'])];
const cargan = fuentes.filter((p) => { const t = leer(p); return /WebAssembly\.instantiate|\.version\(\)/.test(t) && /motor\.wasm/.test(t); });
ok(cargan.length >= 2, 'encuentra los que cargan motor.wasm: ' + cargan.map((p) => relative('.', p)).join(', '));
for (const p of cargan) {
  const t = leer(p);
  const fijo = /VERSION_INTERFAZ\s*=\s*\d+|version\(\)\s*[!=]==?\s*\d+/.exec(t);
  ok(!fijo && t.includes('__VERSION_MOTOR__'), p + ': usa __VERSION_MOTOR__' + (fijo ? ' (tiene «' + fijo[0] + '»)' : ''));
}
const build = leer('scripts/build.mjs');
ok(/motor\/src\/lib\.rs/.test(build) && /__VERSION_MOTOR__/.test(build), 'scripts/build.mjs inyecta __VERSION_MOTOR__ desde motor/src/lib.rs');

/* 2. lo compilado, si está */
const compilados = [...archivos('editor/js', ['.js']), ...archivos('sitio/js', ['.js'])].filter((p) => /motor\.wasm/.test(leer(p)) && /version/.test(leer(p)));
for (const p of compilados) {
  const t = leer(p), espera = /VERSION_INTERFAZ\s*=\s*(\d+)/.exec(t);
  if (!espera && !t.includes('__VERSION_MOTOR__')) continue;   // minificado o sin comprobación de versión: lo cubre el código fuente
  ok(!!espera && Number(espera[1]) === V, p + ': compilado para la versión ' + (espera ? espera[1] : '__VERSION_MOTOR__ sin sustituir'));
}
if (!compilados.length) console.log('(sin compilar: npm run build para comprobar también sitio/js y editor/js)');

/* 3. el .wasm, si está */
const wasm = join(raiz, 'editor/wasm/motor.wasm');
if (existsSync(wasm)) {
  try { const { instance } = await WebAssembly.instantiate(readFileSync(wasm), {}); ok(instance.exports.version() === V, 'editor/wasm/motor.wasm devuelve version() = ' + instance.exports.version()); }
  catch (e) { ok(false, 'editor/wasm/motor.wasm se carga: ' + e.message); }
} else console.log('(sin editor/wasm/motor.wasm: se compila con npm run build)');

/* 4. la imagen: la etapa web necesita lib.rs para compilar */
if (existsSync(join(raiz, 'api/Dockerfile'))) {   // dentro de la imagen no está: allí la prueba corre en la propia etapa web
  const df = leer('api/Dockerfile'), web = df.slice(df.indexOf('AS web'), df.indexOf('FROM', df.indexOf('AS web')));
  ok(/COPY motor\/src\/lib\.rs/.test(web), 'api/Dockerfile copia motor/src/lib.rs a la etapa web');
}

console.log('fallos=' + mal); process.exit(mal ? 1 : 0);
