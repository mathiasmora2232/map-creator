/* Paredes por puntos, sin navegador: node editor/pruebas/prueba_paredes_calc.mjs [--grabar]
   Comprueba las cuentas de OOParedesCalc (paredes_calc.ts): mover un extremo, partir (recta y curva), curvar y quitar un punto, con
   puertas y ventanas que se quedan en su sitio del mundo. Los casos (entrada → salida) quedan en casos_paredes_calc.json: sirven de
   paridad para la versión en Rust (nucleo/src/operaciones). --grabar los reescribe con la salida de hoy. */
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const raiz = fileURLToPath(new URL('../', import.meta.url));
let mal = 0;
const ok = (c, t, x) => { if (!c) mal++; console.log((c ? '✓ ' : '✗ ') + t + (c ? '' : '  → ' + JSON.stringify(x))); };
const w = {}; w.window = w;
vm.runInContext(esbuild.transformSync(readFileSync(raiz + 'src/construccion/paredes_calc.ts', 'utf8'), { loader: 'ts' }).code, vm.createContext(Object.assign(w, { console, Math, JSON })));
const C = w.OOParedesCalc;
const cerca = (a, b, t = 0.002) => Math.abs(a - b) <= t;
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/* una pared de 10 m de (0,0) a (10,0), 2,6 de alto, con una puerta a 3 m del inicio y una ventana a 7 m */
const W = { x: 5, y: 0, z: 0, giroY: 0, sx: 10, sy: 2.6, sz: 0.2 };
const puerta = { id: 'dp', tipo: 'puerta', datos: { x: 3, y: 0, z: 0, giroY: 0, sx: 0.9, sy: 2.1, sz: 0.2, muro: 'w1', muro_alto: 2.6 } };
const ventana = { id: 'dv', tipo: 'ventana', datos: { x: 7, y: 0, z: 0, giroY: 0, sx: 1.2, sy: 1.2, alfeizar: 0.9, sz: 0.2, muro: 'w1', muro_alto: 2.6 } };
const casos = [];
const caso = (nombre, entrada) => { const salida = C.calcular(entrada); casos.push({ nombre, entrada, salida }); return salida; };

/* 1. mover el extremo final: la puerta (a 3 m del inicio fijo) no se mueve */
let r = caso('mover extremo final 4 m más lejos', { calc: 'pared_mover_extremo', id: 'w1', datos: W, cual: 1, p: [14, 0], aberturas: [puerta, ventana] });
ok(r.ok && cerca(r.paredes[0].datos.sx, 14) && cerca(r.paredes[0].datos.x1, 0) && cerca(r.paredes[0].datos.x2, 14), 'mover extremo: largo 14 y extremos al día', r);
ok(r.aberturas.length === 0, 'mover extremo: puerta y ventana se quedan en su sitio (no cambian)', r.aberturas);
r = caso('mover extremo inicial: gira la pared', { calc: 'pared_mover_extremo', id: 'w1', datos: W, cual: 0, p: [2, -6], aberturas: [puerta] });
const pq = r.aberturas[0]?.datos;
ok(r.ok && pq && cerca(dist([pq.x, pq.z], [10, 0]), 7) && cerca(Math.abs(Math.sin((pq.giroY - r.paredes[0].datos.giroY) * Math.PI / 180)), 0, 1e-3), 'mover extremo inicial: la puerta sigue a 7 m del extremo fijo y mira como la pared', r);
ok(!C.calcular({ calc: 'pared_mover_extremo', id: 'w1', datos: W, cual: 1, p: [0.05, 0] }).ok, 'mover extremo sobre el otro: error claro');

/* 2. partir una pared recta en 5 m: la ventana pasa a la nueva y no se mueve */
r = caso('partir recta en el centro', { calc: 'pared_partir', id: 'w1', datos: W, u: 5, ids: ['w2'], aberturas: [puerta, ventana] });
ok(r.ok && r.paredes.length === 2 && cerca(r.paredes[0].datos.sx, 5) && cerca(r.paredes[1].datos.sx, 5) && cerca(r.paredes[1].datos.x1, 5), 'partir: dos tramos de 5 m que se tocan', r);
const v2 = r.aberturas.find((a) => a.id === 'dv');
ok(v2 && v2.datos.muro === 'w2' && v2.datos.soporte.id === 'w2' && cerca(v2.datos.x, 7) && cerca(v2.datos.z, 0), 'partir: la ventana pasa a la pared nueva en el mismo sitio', r.aberturas);
ok(!r.aberturas.find((a) => a.id === 'dp'), 'partir: la puerta del primer tramo no cambia');
const enPuerta = C.calcular({ calc: 'pared_partir', id: 'w1', datos: W, u: 3.1, ids: ['w2'], aberturas: [puerta] });
ok(!enPuerta.ok && /puerta/.test(enPuerta.error), 'partir dentro de la puerta: no deja y dice por qué', enPuerta);
ok(!C.calcular({ calc: 'pared_partir', id: 'w1', datos: W, u: 0.05, ids: ['w2'] }).ok, 'partir pegado a un extremo: error');
ok(!C.calcular({ calc: 'pared_partir', id: 'w1', datos: W, u: 5 }).ok, 'partir sin id nuevo: error (los ids los da quien llama)');

/* 3. curvar: la flecha sale del punto arrastrado; puertas y ventanas sobre el arco, mirando como la tangente */
r = caso('curvar 2 m hacia la normal', { calc: 'pared_curvar', id: 'w1', datos: W, p: [5, 2], aberturas: [puerta, ventana] });
const dC = r.paredes?.[0]?.datos;
ok(r.ok && cerca(dC.curva, 2) && cerca(r.radio, 7.25) && r.largo > 10, 'curvar: flecha 2 m, radio 7,25 m y el largo crece', r);
const ar = C.arco(dC);
for (const a of r.aberturas) {
  const [cx, cz] = [5, ar.zc]; /* centro del círculo en el mundo (giro 0: local = mundo desplazado) */
  ok(cerca(Math.hypot(a.datos.x - cx, a.datos.z - cz), ar.R, 0.003), 'curvar: ' + a.id + ' queda sobre el arco', a);
}
ok(r.aberturas.length === 2, 'curvar: las dos aberturas se recolocan', r.aberturas);
const pc = r.aberturas.find((a) => a.id === 'dp').datos;
ok(pc.x < 5 && pc.giroY < -5, 'curvar: la puerta sigue del lado del inicio y gira con la tangente', pc);
const tope = C.calcular({ calc: 'pared_curvar', id: 'w1', datos: W, flecha: 50 });
ok(tope.ok && cerca(tope.paredes[0].datos.curva, 4.9), 'curvar: la flecha se limita a casi media circunferencia', tope);
const recta = C.calcular({ calc: 'pared_curvar', id: 'w1', datos: dC, flecha: 0.004 });
ok(recta.ok && recta.paredes[0].datos.curva == null, 'curvar casi 0: vuelve a recta (sin campo curva)', recta);

/* 4. partir una pared curva: dos arcos del mismo círculo, que se tocan y conservan el largo */
const Wc = Object.assign({}, W, { curva: 2 }), pC = Object.assign({}, puerta, { datos: pc }), vC = Object.assign({}, ventana, { datos: r.aberturas.find((a) => a.id === 'dv').datos });
r = caso('partir curva por la mitad del arco', { calc: 'pared_partir', id: 'w1', datos: Wc, u: C.largo(Wc) / 2, ids: ['w2'], aberturas: [pC, vC] });
ok(r.ok, 'partir curva: se puede', r);
const [a1, a2] = r.paredes.map((p) => p.datos);
ok(cerca(C.largo(a1) + C.largo(a2), C.largo(Wc), 0.004), 'partir curva: los dos arcos suman el largo', [C.largo(a1), C.largo(a2), C.largo(Wc)]);
ok(cerca(a1.x2, a2.x1) && cerca(a1.z2, a2.z1) && cerca(a1.x2, 5) && cerca(a1.z2, 2), 'partir curva: se tocan en lo alto del arco (5, 2)', [a1, a2]);
ok(cerca(C.arco(a1).R, C.arco(Wc).R, 0.01) && cerca(C.arco(a2).R, C.arco(Wc).R, 0.01), 'partir curva: mismo radio', [C.arco(a1).R, C.arco(a2).R]);
const vC2 = r.aberturas.find((a) => a.id === 'dv');
ok(vC2 && vC2.datos.muro === 'w2' && cerca(vC2.datos.x, vC.datos.x) && cerca(vC2.datos.z, vC.datos.z) && cerca(vC2.datos.giroY, vC.datos.giroY, 0.01), 'partir curva: la ventana pasa al segundo arco sin moverse', [vC2, vC]);

/* 5. quitar el punto entre dos paredes: queda una recta de extremo a extremo; las aberturas de la segunda pasan a la primera */
const A1 = { id: 'w1', datos: { x: 2.5, y: 0, z: 0, giroY: 0, sx: 5, sy: 2.6, sz: 0.2 } }, A2 = { id: 'w2', datos: { x: 7.5, y: 0, z: 0.5, giroY: -11.31, sx: 5.099, sy: 2.6, sz: 0.2 } };
const v3 = { id: 'dv', tipo: 'ventana', datos: Object.assign({}, ventana.datos, { x: 7.5, z: 0.5, giroY: -11.31, muro: 'w2' }) };
r = caso('quitar el punto entre dos paredes', { calc: 'pared_quitar_punto', paredes: [A1, A2], aberturas: [puerta, v3].map((a) => a.id === 'dp' ? Object.assign({}, a, { datos: Object.assign({}, a.datos, { muro: 'w1' }) }) : a) });
ok(r.ok && r.quitar[0] === 'w2' && cerca(r.paredes[0].datos.x1, 0) && cerca(r.paredes[0].datos.x2, 10) && cerca(r.paredes[0].datos.z2, 1), 'quitar punto: una pared de (0,0) a (10,1)', r);
const v4 = r.aberturas.find((a) => a.id === 'dv');
ok(v4 && v4.datos.muro === 'w1' && dist([v4.datos.x, v4.datos.z], [7.5, 0.5]) < 0.3, 'quitar punto: la ventana pasa a la pared que queda, casi donde estaba', v4);
ok(!C.calcular({ calc: 'pared_quitar_punto', paredes: [A1, { id: 'w3', datos: { x: 20, z: 5, sx: 2 } }] }).ok, 'quitar punto sin punto común: error');
ok(!C.calcular({ calc: 'nada' }).ok && !C.calcular(null).ok, 'cálculo desconocido: error, sin excepciones');

/* 6. casos de paridad: la salida de hoy tiene que coincidir con la grabada */
const fich = raiz + 'pruebas/casos_paredes_calc.json';
if (process.argv.includes('--grabar') || !existsSync(fich)) { writeFileSync(fich, JSON.stringify(casos, null, 1) + '\n'); console.log('casos grabados: ' + casos.length); }
else { const g = JSON.parse(readFileSync(fich, 'utf8')); for (const c of g) ok(JSON.stringify(C.calcular(c.entrada)) === JSON.stringify(c.salida), 'paridad: ' + c.nombre); }

console.log(mal ? `fallos=${mal}` : 'fallos=0');
process.exit(mal ? 1 : 0);
