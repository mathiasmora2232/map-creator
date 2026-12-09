/* Cuentas de la construcción sin navegador: node editor/pruebas/prueba_construir.mjs
   Menú (una sola opción marcada), recorte de losas, sombras y huecos de escalera en losas y techos. */
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const raiz = fileURLToPath(new URL('../', import.meta.url));
let mal = 0;
const ok = (c, t, x) => { if (!c) mal++; console.log((c ? '✓ ' : '✗ ') + t + (c ? '' : '  → ' + JSON.stringify(x))); };
const w = {}; w.window = w;
const ctx = vm.createContext(Object.assign(w, { console, Math, document: { addEventListener() {} } }));
const correr = (js) => vm.runInContext(js, ctx);
correr(esbuild.transformSync(readFileSync(raiz + 'src/nucleo/menu.ts', 'utf8'), { loader: 'ts' }).code);
correr(esbuild.buildSync({ entryPoints: [raiz + 'lib/recorte.ts'], bundle: true, format: 'iife', write: false }).outputFiles[0].text);

/* A2: el menú real de Construir */
const texto = readFileSync(raiz + 'src/nucleo/editor.ts', 'utf8');
const items = vm.runInNewContext(texto.match(/id: 'construir'.*?items: (\[[\s\S]*?\]) \},\n/)[1]).map((it) => (Array.isArray(it) ? { h: it[0], n: it[1] } : it));
for (const f of ['plano', 'dos_aguas']) items.push({ h: 'cubierta', forma: f, n: f });
for (const e of ['tubos', 'pretil']) items.push({ h: 'baranda', estilo: e, n: e });
items.push({ h: 'plataforma', preset: 'a', n: 'a' }, { h: 'plataforma', preset: 'b', n: 'b' }, { n: 'Caracol', fn: () => 0 }, { h: 'escalera', n: 'Escalera' });
const e = (h, p, u = -1) => { const j = w.OOMenu.elegido(items, h, p, u); return j < 0 ? null : items[j].n; };
ok(items.filter((i) => i.h === 'pared').length === 7, 'el menú tiene 7 paredes, con el muro bajo (antes se marcaban todas)');
ok(e('pared', { pared: { preset: '' } }) === 'Pared' && e('pared', { pared: { preset: 'reja' } }) === 'Reja' && e('pared', { pared: { preset: 'tabique' } }) === 'Tabique de oficina', 'solo la pared elegida');
ok(e('habitacion', { habitacion: { modo: 'rect' } }) === 'Habitación' && e('habitacion', { habitacion: { modo: 'edificio' } }) === 'Edificio', 'solo la habitación elegida');
ok(e('cubierta', { cubierta: { forma: 'dos_aguas' } }) === 'dos_aguas', 'solo la cubierta elegida');
ok(e('plataforma', {}, items.findIndex((i) => i.n === 'b')) === 'b', 'solo la plataforma elegida');
ok(e('escalera', { escalera: { forma: 'caracol' } }, items.findIndex((i) => i.n === 'Caracol')) !== null, 'escaleras: una marcada como mucho');
ok(e('sel', {}) === null, 'nada marcado sin herramienta');

/* recorte de losas */
const R = w.OORecorte, caja = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], area = (a) => Math.abs(a.reduce((s, p, i) => { const q = a[(i + 1) % a.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const queda = (c, hs) => R.losa(c, hs).reduce((s, l) => s + area(l.pts) - l.agujeros.reduce((t, a) => t + area(a), 0), 0), cerca = (a, b) => Math.abs(a - b) < 1e-3, L = caja(0, 0, 10, 10);
ok(cerca(queda(L, [caja(2, 2, 4, 4)]), 96), 'un hueco normal');
ok(cerca(queda(L, [caja(2, 2, 4, 4), caja(3, 3, 5, 5)]), 93) && R.losa(L, [caja(2, 2, 4, 4), caja(3, 3, 5, 5)])[0].agujeros.length === 1, 'huecos que se montan (escalera en L, escalones)');
ok(cerca(queda(L, [caja(0, 2, 2, 4)]), 96) && cerca(queda(L, [caja(-1, 2, 2, 4)]), 96), 'hueco pegado al borde o que se sale');
ok(R.losa(L, [caja(4, -1, 6, 11)]).length === 2 && cerca(queda(L, [caja(4, -1, 6, 11)]), 80), 'hueco que parte la losa');
ok(cerca(queda(L, Array.from({ length: 15 }, (_, i) => caja(1 + i * .25, 1, 1.3 + i * .25, 2))), 100 - 3.8), '15 escalones seguidos');
ok(R.seTocan(caja(0, 0, 10, 1), caja(4, -5, 5, 5)) && !R.seTocan(caja(0, 0, 1, 1), caja(1, 0, 2, 1)), 'se cruzan sin tener esquinas dentro; y tocarse no es cruzarse');

/* A1: margen de las sombras */
const S = w.OOSombras;
for (const [s, t] of [[18, 2048], [40, 2048], [100, 4096]]) { const a = S.ajuste(s, t); ok(a.margen < 0.07 && Math.abs(a.sesgo * (a.lejos - 1)) < 0.07, `sombras: margen ${(a.margen * 100).toFixed(1)} cm con ${s} m (antes 47 cm; una pared tiene 15)`); }
const d = { x: -.45, y: .8, z: .38 }, n = Math.hypot(d.x, d.y, d.z); for (const k in d) d[k] /= n;
const p1 = S.anclar({ x: 5, y: 1, z: 3 }, d, .04); ok(Math.hypot(p1.x - 5, p1.y - 1, p1.z - 3) < .04, 'sombras: el centro se ancla a menos de un píxel');

/* paredes de la IA: los extremos que casi se tocan se juntan (mismos casos que unir_extremos en api/pruebas/prueba_espacio.py) */
const U = (t, f) => JSON.parse(JSON.stringify(w.OOUnionParedes.unirExtremos(t, f)));
let u = U([[0, 0, 4, 0, 0], [4.12, 0.05, 4, 3, 0], [4, 3, 0, 3.2, 0], [0, 3, 0.03, 0.02, 0]], []);
ok(u[1][0] === 4 && u[1][1] === 0 && u[3][2] === 0 && u[3][3] === 0, 'paredes: los extremos a menos de 30 cm se juntan', u);
ok(u[2][2] === 0 && u[2][3] === 3.2 && u[3][0] === 0 && u[3][1] === 3.2, 'paredes: se encadenan con la anterior de la misma llamada', u);
u = U([[2, 0.2, 2, 3, 0]], [[0, 0, 4, 0, 0]]);
ok(u[0][0] === 2 && u[0][1] === 0, 'paredes: unión en T con una que ya estaba', u);
u = U([[0, 0, 4, 0, 0], [0, 1, 4, 1, 3]], []);
ok(JSON.stringify(u[1]) === '[0,1,4,1,3]', 'paredes: a otra altura no se juntan', u);
u = U([[0, 0, 4, 0, 0], [5, 0, 8, 0, 0]], []);
ok(u[1][0] === 5, 'paredes: un paso de 1 m no se cierra', u);

console.log('\nFallos:', mal); process.exit(mal ? 1 : 0);
