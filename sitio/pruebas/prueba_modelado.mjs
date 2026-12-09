/* Modelado del creador (sitio/src/creador/modelado.ts) sin navegador: node sitio/pruebas/prueba_modelado.mjs
   Cada operación deja la malla cerrada, con las caras hacia fuera y las medidas exactas que se pidieron. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'modelado-'));
execFileSync(join(RAIZ, 'node_modules', '.bin', 'esbuild'), [join(RAIZ, 'sitio/src/creador/modelado.ts'), '--bundle', '--format=esm', '--outfile=' + join(dir, 'm.mjs')], { stdio: 'pipe' });
const M = await import(join(dir, 'm.mjs'));

let fallos = 0;
const ok = (c, t, det) => { if (!c) fallos++; console.log((c ? '✓ ' : '✗ ') + t + (!c && det !== undefined ? '  → ' + JSON.stringify(det) : '')); };
const cerca = (a, b, tol = 1e-3) => Math.abs(a - b) < tol;
const cercaV = (a, b, tol = 1e-3) => a.every((x, i) => cerca(x, b[i], tol));

/** cerrada y orientada: cada arista dirigida aparece una vez y su contraria también, una vez */
function cerrada(e) {
  const dir = new Map();
  for (const f of e.F) f.forEach((a, j) => { const k = a + '>' + f[(j + 1) % f.length]; dir.set(k, (dir.get(k) || 0) + 1); });
  for (const [k, n] of dir) { const [a, b] = k.split('>'); if (n !== 1 || dir.get(b + '>' + a) !== 1) return k; }
  return true;
}
function volumen(e) {
  let v = 0;
  for (const f of e.F) for (let j = 1; j < f.length - 1; j++) {
    const a = e.V[f[0]], b = e.V[f[j]], c = e.V[f[j + 1]];
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return v / 6;
}
const caja = (extra = {}) => ({ forma: 'caja', centro: [0, 0.5, 0], tamano: [1, 1, 1], color: '#888888', ...extra });
const caraHacia = (e, eje, sg) => e.F.findIndex(f => { const n = M.normalCara(e.V, f), l = Math.hypot(...n); return n[eje] * sg / l > 0.999; });

// ── convertir ──
let p = M.convertir(caja({ tamano: [2, 1, 0.5] }));
let e = M.desdePieza(p);
ok(p.forma === 'malla' && e.V.length === 8 && e.F.length === 6 && e.F.every(f => f.length === 4), 'convertir: la caja da 8 vértices y 6 quads');
ok(cerrada(e) === true && cerca(volumen(e), 1), 'convertir: cerrada y hacia fuera (volumen 2 × 1 × 0,5 = 1)', [cerrada(e), volumen(e)]);
ok(cercaV(p.tamano, [2, 1, 0.5]) && cercaV(p.centro, [0, 0.5, 0]), 'convertir: mismo tamaño y centro');
const cil = M.convertir({ forma: 'cilindro', centro: [0, 0, 0], tamano: [1, 2, 1], color: '#888888', detalle: 'basico' });
const ec = M.desdePieza(cil);
ok(cerrada(ec) === true && ec.F.some(f => f.length === 4) && cerca(volumen(ec), Math.PI * 0.25 * 2, 0.15), 'convertir: un cilindro queda cerrado, con quads en el costado', [cerrada(ec), volumen(ec)]);

// ── extruir ──
e = M.desdePieza(M.convertir(caja()));
let arriba = caraHacia(e, 1, 1);
let r = M.extruir(e, [arriba], 0.5);
let q = M.aPieza(M.convertir(caja()), r.e);
ok(cerrada(r.e) === true && r.e.F.length === 10 && cerca(volumen(r.e), 1.5), 'extruir 0,5 m la cara de arriba: cerrada, 4 lados nuevos, volumen 1,5', [cerrada(r.e), r.e.F.length, volumen(r.e)]);
ok(cercaV(q.tamano, [1, 1.5, 1]) && cercaV(q.centro, [0, 0.75, 0]), 'extruir: la pieza mide 1,5 m de alto exactos y su base no se mueve', [q.tamano, q.centro]);
r = M.extruir(e, [arriba], -0.3);
ok(cerrada(r.e) === true && cerca(volumen(r.e), 0.7), 'extruir hacia dentro (−0,3 m)', volumen(r.e));
r = M.extruir(e, [caraHacia(e, 1, 1), caraHacia(e, 0, 1)], 0.2);
ok(cerrada(r.e) === true && volumen(r.e) > 1.2, 'extruir dos caras vecinas como región: cerrada', [cerrada(r.e), volumen(r.e)]);
let girada = M.convertir(caja({ giro: [0, 0, 90], centro: [0, 0, 0] }));
let eg = M.desdePieza(girada);
let qg = M.aPieza(girada, M.extruir(eg, [caraHacia(eg, 1, 1)], 1).e);
ok(cercaV(qg.centro, [-0.5, 0, 0]) && cercaV(qg.tamano, [1, 2, 1]), 'extruir con la pieza girada 90°: el centro se corrige con el giro', [qg.centro, qg.tamano]);
let err = ''; try { M.extruir(e, [], 1); } catch (x) { err = x.message; }
ok(/Elige/.test(err), 'extruir sin caras: mensaje claro');

// ── biselar ──
e = M.desdePieza(M.convertir(caja()));
const ar = M.aristas(e).find(([a, b]) => e.V[a][1] > 0 && e.V[b][1] > 0 && e.V[a][2] > 0 && e.V[b][2] > 0);   // arriba-delante
let b1 = M.biselar(e, [ar], 0.1);
ok(cerrada(b1) === true && b1.F.length === 7 && cerca(volumen(b1), 1 - 0.005), 'biselar una arista 0,1 m: cerrada, una cara más, quita 0,1×0,1/2', [cerrada(b1), b1.F.length, volumen(b1)]);
const chaflan = b1.F.find(f => f.length === 4 && Math.abs(M.normalCara(b1.V, f)[1]) > 0.1 && Math.abs(M.normalCara(b1.V, f)[2]) > 0.1);
ok(chaflan && cerca(Math.hypot(...[0, 1, 2].map(k => b1.V[chaflan[0]][k] - b1.V[chaflan[1]][k])), Math.SQRT2 * 0.1), 'biselar: el chaflán mide 0,1 m sobre cada cara');
const arribas = M.aristas(e).filter(([a, b]) => e.V[a][1] > 0 && e.V[b][1] > 0);
let b4 = M.biselar(e, arribas, 0.1);
ok(cerrada(b4) === true && volumen(b4) < 0.985 && volumen(b4) > 0.97, 'biselar las 4 aristas de arriba: cerrada', [cerrada(b4), volumen(b4)]);
err = ''; try { M.biselar(e, [ar], 1.2); } catch (x) { err = x.message; }
ok(/más ancho/.test(err), 'bisel más ancho que la cara: mensaje claro', err);

// ── corte en bucle ──
e = M.desdePieza(M.convertir(caja()));
const vert = M.aristas(e).find(([a, b]) => e.V[a][0] < 0 && e.V[b][0] < 0 && e.V[a][2] < 0 && e.V[b][2] < 0);   // arista vertical
let c = M.cortarBucle(e, vert, 0.25);
ok(cerrada(c.e) === true && c.e.F.length === 10 && c.e.V.length === 12 && cerca(volumen(c.e), 1), 'corte en bucle: 4 quads más, cerrada, mismo volumen', [cerrada(c.e), c.e.F.length, c.e.V.length]);
const alto = e.V[vert[0]][1] + (e.V[vert[1]][1] - e.V[vert[0]][1]) * 0.25;
ok(c.nuevas.length === 4 && c.e.V.slice(8).every(v => cerca(v[1], alto)), 'corte en bucle: el anillo va a 0,25 de la arista elegida', alto);
c = M.cortarBucle(e, vert, 0.5, 3);
ok(cerrada(c.e) === true && c.e.F.length === 18 && cerca(volumen(c.e), 1), 'corte en bucle con 3 cortes', [cerrada(c.e), c.e.F.length]);
let ext = M.extruir(c.e, [caraHacia(c.e, 0, 1)], 0.2);
ok(cerrada(ext.e) === true, 'extruir después de cortar: sigue cerrada');
let bc = M.biselar(c.e, [c.nuevas[0]], 0.05);
ok(cerrada(bc) === true, 'biselar una arista del corte (esquinas de 4 caras): cerrada', cerrada(bc));
const conTri = M.desdePieza(M.convertir({ forma: 'prisma', centro: [0, 0, 0], tamano: [1, 1, 2], color: '#888888' }));
const lateral = M.aristas(conTri).find(([a, b]) => Math.abs(conTri.V[a][2] - conTri.V[b][2]) > 1);
c = M.cortarBucle(conTri, lateral, 0.5);
ok(cerrada(c.e) === true && cerca(volumen(c.e), volumen(conTri)), 'corte en bucle en un prisma: los triángulos de las puntas reciben el punto', [cerrada(c.e)]);

// ── mover, medidas ──
e = M.desdePieza(M.convertir(caja()));
const top = M.verticesDe(e, [caraHacia(e, 1, 1)]);
let mv = M.mover(e, top, [0, 0.25, 0]);
ok(cerca(M.medidas(mv).tamano[1], 1.25) && cerca(M.medidas(mv, top).tamano[0], 1), 'mover la cara de arriba 0,25 m y medir', M.medidas(mv));
ok(cercaV(M.medidas(M.escalar(e, top, [0.5, 1, 0.5]), top).tamano, [0.5, 0, 0.5]), 'escalar lo elegido');

// ── simetría ──
let s = M.alternarSimetria(M.convertir(caja()), 'x');
let es = M.desdePieza(s);
ok(s.simetria === 'x' && cercaV(s.tamano, [1, 1, 1]) && es.F.length === 5 && es.V.every(v => v[0] > -1e-9), 'simetría x: queda la mitad positiva, mismo tamaño', [s.simetria, s.tamano, es.F.length]);
s = M.aPieza(s, M.extruir(es, [caraHacia(es, 0, 1)], 0.2).e);
ok(cercaV(s.tamano, [1.4, 1, 1]) && cerca(s.centro[0], 0), 'simetría: extruir el lado +x crece igual a los dos lados', [s.tamano, s.centro]);
let ap = M.aplicarSimetria(s);
let ea = M.desdePieza(ap);
ok(!ap.simetria && cerrada(ea) === true && ea.V.length === 20 && cerca(volumen(ea), 1.4), 'aplicar simetría: costura soldada (24 − 4 vértices), malla cerrada de 1,4 m', [cerrada(ea), ea.V.length, volumen(ea)]);
let quitar = M.alternarSimetria(s, 'x');
ok(!quitar.simetria && cerrada(M.desdePieza(quitar)) === true, 'quitar la simetría deja la malla entera');

// ── unir y separar ──
const u = M.unir([caja({ centro: [0, 0.5, 0] }), caja({ centro: [3, 0.5, 0], giro: [0, 45, 0] })]);
const eu = M.desdePieza(u);
ok(u.forma === 'malla' && eu.F.length === 12 && eu.V.length === 16 && cerca(u.tamano[0], 3.5 + Math.SQRT1_2, 1e-3) && cerrada(eu) === true, 'unir dos cajas (una girada) en una malla', [u.tamano, eu.F.length]);
const sep = M.separar(u);
ok(sep.length === 2 && cercaV(sep[1].centro, [3, 0.5, 0]) && cerca(sep[1].tamano[0], Math.SQRT2), 'separar por partes sueltas: vuelven las dos, en su sitio', sep.map(x => [x.centro, x.tamano]));
const sep2 = M.separar(M.convertir(caja()), [0]);
ok(sep2.length === 2 && M.desdePieza(sep2[0]).F.length === 1 && M.desdePieza(sep2[1]).F.length === 5, 'separar las caras elegidas');
err = ''; try { M.separar(M.convertir(caja())); } catch (x) { err = x.message; }
ok(/una sola parte/.test(err), 'separar una malla de una pieza sin elegir caras: mensaje claro');

// ── la malla resultante se ve igual: vértices dentro del cubo unidad ──
ok([p, q, s, u, ap].every(x => x.vertices.every(v => v.every(c => c >= -0.5 && c <= 0.5))), 'vértices siempre en el cubo unidad');

console.log(fallos ? `\n${fallos} fallos` : '\ntodo bien');
process.exit(fallos ? 1 : 0);
