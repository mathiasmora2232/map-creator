/* Utilizables y efectos en TypeScript (sitio/src/componentes.ts) sin navegador: node sitio/pruebas/prueba_componentes.mjs
   Pasa los mismos casos de paridad que Rust (cargo test) y Python (api/pruebas/prueba_componentes.py): nucleo/src/casos_componentes.json. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'componentes-'));
execFileSync(join(RAIZ, 'node_modules', '.bin', 'esbuild'), [join(RAIZ, 'sitio/src/componentes.ts'), '--bundle', '--format=esm', '--outfile=' + join(dir, 'c.mjs')], { stdio: 'pipe' });
const C = await import(join(dir, 'c.mjs'));
rmSync(dir, { recursive: true, force: true });

let fallos = 0;
const ok = (c, t, det) => { if (!c) fallos++; console.log((c ? '✓ ' : '✗ ') + t + (!c && det !== undefined ? '  → ' + JSON.stringify(det) : '')); };

const { casos } = JSON.parse(readFileSync(join(RAIZ, 'nucleo/src/casos_componentes.json'), 'utf8'));
const calcular = (c) => c.que === 'utilizable' ? C.utilizable(c.entrada) : c.que === 'fx' ? C.fx(c.clase, c.entrada)
  : c.que === 'componentes' ? C.componentes(c.entrada) : C.utilizableDe(c.entrada.props, c.entrada.asset, c.entrada.catalogo);
for (const c of casos) {
  const r = calcular(c);
  ok(isDeepStrictEqual(JSON.parse(JSON.stringify(r)), c.sale), c.nombre, { sale: r, esperado: c.sale });
}
ok(casos.length >= 20, `${casos.length} casos`);
ok(C.utilizable({ clase: 'vehiculo' }).recoger === false, 'un vehículo no se recoge por defecto');
ok(C.deCatalogo('espada').clase === 'arma' && C.deCatalogo('nada') === null, 'utilizables del catálogo');
console.log('fallos=' + fallos);
process.exit(fallos ? 1 : 0);
