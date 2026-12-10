/* Escaleras nuevas, sin navegador: node editor/pruebas/prueba_escaleras.mjs
   - Reglas que nunca se rompen (contrahuella, huella, 2c + h, tramos de ≤ 16, n·c = desnivel) con todos los presets, formas y alturas.
   - Datos absurdos → escalera válida (normalizar).
   - Colocar: la última huella termina en el punto pedido.
   - Solucionador: sin nada alrededor sale recta; con una pared en medio propone otras formas; encerrada explica cuánto hace falta;
     se pega a una pared paralela cercana y marca ese lado.
   - Gemela: api/app/escalera_plan.py da los mismos números (python3). */
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const raiz = fileURLToPath(new URL('../', import.meta.url));
let mal = 0;
const ok = (c, t, x) => { if (!c) mal++; console.log((c ? '✓ ' : '✗ ') + t + (c ? '' : '  → ' + JSON.stringify(x))); };
const w = {}; w.window = w;
const ctx = vm.createContext(Object.assign(w, { console, Math }));
vm.runInContext(esbuild.transformSync(readFileSync(raiz + 'src/construccion/escalera_plan.ts', 'utf8'), { loader: 'ts' }).code, ctx);
const P = w.OOEscaleraPlan;

/* 1. reglas */
let malas = [];
for (const preset of Object.keys(P.PRESETS)) for (const forma of ['recta', 'L', 'U', 'caracol']) for (const giro of ['izq', 'der']) for (let H = 0.2; H <= 12; H += 0.37) {
  const d = P.normalizar({ preset, forma, giro, alto: H, ancho: P.PRESETS[preset].ancho }), p = P.plan(d), cMax = P.PRESETS[preset].cMax || 0.18;
  const rs = p.tramos.map((t) => t.r), suma = forma === 'caracol' ? p.n : rs.reduce((a, b) => a + b, 0);
  const fallos = [];
  if (p.c > cMax + 1e-3 || p.c > 0.19) fallos.push('c=' + p.c);
  if (Math.abs(p.n * p.c - d.alto) > p.n * 0.0005 + 0.002) fallos.push('n·c≠alto');
  if (suma !== p.n) fallos.push('tramos no suman n');
  if (forma !== 'caracol' && (p.h < 0.25 - 1e-6 || p.h > 0.33)) fallos.push('h=' + p.h);
  if (rs.some((r) => r > P.MAX_TRAMO)) fallos.push('tramo de ' + Math.max(...rs));
  if (forma === 'caracol' && p.c * 2 * Math.PI / p.paso < 2.1 - 1e-3) fallos.push('altura libre del caracol ' + (p.c * 2 * Math.PI / p.paso).toFixed(2));
  if (!(d.sx > 0 && d.sz > 0)) fallos.push('caja');
  if (fallos.length) malas.push([preset, forma, giro, H.toFixed(2), fallos.join(', ')]);
}
ok(!malas.length, 'reglas: contrahuella ≤ 18 cm (o la del preset), n·c = desnivel, huella 25–32 cm, tramos ≤ 16, caracol con 2,1 m libres', malas.slice(0, 5));
const alta = P.plan(P.normalizar({ forma: 'recta', alto: 4.5 }));
ok(alta.tramos.length === 2 && alta.descansos.length === 1 && alta.descansos[0].tipo === 'recto', 'una recta de 4,5 m lleva un descanso (2 tramos de ' + alta.tramos.map((t) => t.r) + ')');
const cmd = P.plan(P.normalizar({ forma: 'recta', alto: 2.8 }));
ok(cmd.n === 16 && Math.abs(cmd.c - 0.175) < 1e-6 && Math.abs(cmd.h - 0.28) < 1e-6, '2,8 m: 16 peldaños de 17,5 × 28 cm (2c + h = 63)', [cmd.n, cmd.c, cmd.h]);
ok(P.revisar(P.normalizar({ forma: 'recta', alto: 2.8 })).length === 0, 'una escalera normal no tiene avisos de comodidad');

/* 2. datos absurdos */
const raro = P.normalizar({ forma: 'zigzag', alto: -5, ancho: 0.1, corte: 99, ojo: -3, giro: 'arriba', cMax: 0.5 });
const pr = P.plan(raro);
ok(raro.forma === 'recta' && raro.alto >= 0.15 && raro.ancho >= 0.6 && pr.c <= 0.19 && raro.giro === 'izq', 'datos absurdos → escalera válida', raro);
const u = P.plan(P.normalizar({ forma: 'U', alto: 3, corte: 99, ojo: -3 }));
ok(u.tramos.every((t) => t.r >= 1) && u.ojo >= 0, 'U con corte y ojo fuera de rango → tramos ≥ 1 y ojo ≥ 0', u.tramos.map((t) => t.r));
const c = P.plan(P.normalizar({ forma: 'caracol', alto: 3, ancho: 0.6, cMax: 0.12 }));
ok(c.c * 2 * Math.PI / c.paso >= 2.1 - 1e-3, 'caracol estrecho y con contrahuella baja: se ensancha para dejar la altura libre', [c.W, c.paso]);

/* 3. colocar: termina en E */
const finMundo = (d) => { const p = P.plan(d); return P.aMundo(d, P.pieDe(d), p.fin); };
let lejos = [];
for (const forma of ['recta', 'L', 'U', 'caracol']) for (const ang of [0, 37, 90, 200]) {
  const dir = [Math.cos(ang * Math.PI / 180), -Math.sin(ang * Math.PI / 180)], E = [3.2, -1.7];
  const d = P.colocar({ forma, alto: 2.9, giro: ang > 100 ? 'der' : 'izq' }, E, dir), f = finMundo(d);
  if (Math.hypot(f[0] - E[0], f[1] - E[1]) > 0.02) lejos.push([forma, ang, f]);
}
ok(!lejos.length, 'colocar: la escalera termina en el punto pedido (recta, L, U y caracol, en cualquier rumbo)', lejos);

/* 4. solucionador */
const libre = P.proponer({ S: [0, 0], E: [4.5, 0], y: 0, alto: 2.8, preset: 'madera' }, { obst: [] });
ok(libre.ok && libre.propuestas[0].forma === 'recta' && libre.propuestas[0].mueve < 0.05, 'sin nada alrededor y con sitio: recta, sin mover la salida', libre.propuestas.map((p) => p.nombre + ' ' + p.mueve));
const muro = { pts: P.rectObj(2, 0, 0.2, 8, 0), pared: true, nombre: 'Pared de prueba' };
const conMuro = P.proponer({ S: [0, 0], E: [4.5, 0], y: 0, alto: 2.8, preset: 'madera', forma: 'recta' }, { obst: [muro] });
ok(conMuro.ok && conMuro.propuestas.every((p) => p.forma !== 'recta') && conMuro.descartadas.some((p) => p.forma === 'recta' && /Pared de prueba/.test(p.motivo)), 'una pared en medio: la recta se descarta (con el motivo) y se proponen otras', conMuro.propuestas.map((p) => p.nombre));
const caja4 = [P.rectObj(0, -1.5, 8, 0.2, 0), P.rectObj(0, 1.5, 8, 0.2, 0), P.rectObj(-1.5, 0, 0.2, 8, 0), P.rectObj(5.5, 0, 0.2, 8, 0)].map((pts) => ({ pts, pared: true }));
const encerrada = P.proponer({ S: [0, 0], E: [1, 0], y: 0, alto: 2.8, preset: 'madera' }, { obst: caja4.concat([{ pts: P.rectObj(2.5, 0, 0.2, 8, 0), pared: true }]) });
ok(!encerrada.ok && /necesita \d/.test(encerrada.motivo), 'encerrada: no crea nada y dice cuánto espacio hace falta', encerrada.motivo);
const fuera = P.proponer({ S: [0, 0], E: [4.5, 0], y: 0, alto: 2.8, preset: 'madera', forma: 'recta' }, { obst: [], piso: [[-0.2, -1], [2, -1], [2, 1], [-0.2, 1]] });
ok(fuera.descartadas.some((p) => p.forma === 'recta' && /se sale del piso/.test(p.motivo)), 'una escalera que no cabe en el piso de salida se descarta', fuera.descartadas.map((p) => p.motivo));
/* pegarse: pared paralela a 20 cm del lado izquierdo (−Z del pie cuando sube hacia +X) */
const pared = { pts: P.rectObj(2.2, -0.5 - 0.2 - 0.075, 6, 0.15, 0), pared: true };
const pegada = P.proponer({ S: [0, 0], E: [4.48, 0], y: 0, alto: 2.8, preset: 'madera', forma: 'recta' }, { obst: [pared] });
const p0 = pegada.propuestas[0];
ok(p0 && p0.datos.paredes.izq && !p0.datos.paredes.der && Math.abs(p0.datos.z - -0.2) < 0.02, 'se pega a una pared paralela a 20 cm y ese lado queda «pared»', p0 && [p0.datos.paredes, p0.datos.z]);

/* 5. gemela de Python */
const casos = [];
let sem = 7; const azar = () => (sem = (sem * 16807) % 2147483647) / 2147483647;
const presets = Object.keys(P.PRESETS), formas = ['recta', 'L', 'U', 'caracol'];
for (let i = 0; i < 240; i++) {
  const d = { preset: presets[i % presets.length], forma: formas[(i >> 3) % 4], giro: azar() < 0.5 ? 'izq' : 'der', alto: +(0.2 + azar() * 9).toFixed(2), ancho: +(0.5 + azar() * 2).toFixed(2), giroY: +(azar() * 360 - 180).toFixed(1) };
  if (i % 5 === 0) d.corte = Math.floor(azar() * 12); if (i % 7 === 0) d.ojo = +(azar() * 0.6).toFixed(2); if (i % 11 === 0) d.cMax = 0.15;
  casos.push(i % 2 ? { op: 'colocar', d, E: [+(azar() * 10).toFixed(2), +(azar() * 10).toFixed(2)], dir: [Math.cos(i), Math.sin(i)] } : { op: 'normalizar', d, pie: [+(azar() * 10).toFixed(2), 1.5] });
}
const py = spawnSync('python3', [raiz + '../api/app/escalera_plan.py'], { input: JSON.stringify(casos), encoding: 'utf8' });
if (py.status !== 0) ok(false, 'la gemela de Python corre', py.stderr);
else {
  const r = JSON.parse(py.stdout), dif = [];
  casos.forEach((k, i) => {
    const t = k.op === 'colocar' ? P.colocar(JSON.parse(JSON.stringify(k.d)), k.E, k.dir) : P.conPie(P.normalizar(JSON.parse(JSON.stringify(k.d))), k.pie);
    for (const c of ['n', 'contrahuella', 'huella', 'sx', 'sz', 'x', 'z', 'giroY', 'ancho', 'alto']) if (Math.abs((+t[c] || 0) - (+r[i][c] || 0)) > 0.0015) { dif.push([i, c, t[c], r[i][c], k]); break; }
  });
  ok(!dif.length, 'la gemela de Python (escalera_plan.py) da lo mismo en ' + casos.length + ' casos', dif.slice(0, 3));
}
/* 6. llegada: la última huella toca el borde del piso de arriba y queda a su nivel (informe de Unity, punto 9: hueco de 13 cm en la
   escalera de la Capilla). Galería: losa a 2,8 m que empieza 13 cm más allá de donde termina la escalera. */
{
  const d0 = P.colocar({ v: 2, preset: 'castillo', forma: 'recta', y: 0, alto: 2.8, ancho: 1.2 }, [5, 0], [1, 0]);
  const gal = (x0, y) => ({ id: 'galeria', y, pts: [[x0, -3], [x0 + 4, -3], [x0 + 4, 3], [x0, 3]] });
  const r = P.llegada(d0, [gal(5.13, 2.8)]);
  ok(r && Math.abs(r.hueco - 0.13) < 0.011 && r.desnivel === 0, 've el hueco de 13 cm hasta el borde de la galería', r && [r.hueco, r.desnivel]);
  ok(r && P.llegada(r.datos, [gal(5.13, 2.8)]) === null, 'recolocada, la escalera llega al borde (no queda hueco)');
  ok(P.llegada(d0, [gal(5, 2.8)]) === null && P.llegada(d0, [gal(4.9, 2.8)]) === null, 'si ya llega (o la losa la tapa) no cambia nada');
  const rv = P.llegada(d0, [gal(5, 2.93)]);
  ok(rv && rv.hueco === 0 && Math.abs(rv.desnivel - 0.13) < 1e-6 && Math.abs(rv.datos.alto - 2.93) < 1e-6 && P.llegada(rv.datos, [gal(5, 2.93)]) === null,
    'el último peldaño 13 cm por debajo de la galería: sube el alto hasta el piso', rv && [rv.hueco, rv.desnivel, rv.datos.alto]);
  ok(rv && rv.datos.contrahuella <= 0.18 + 1e-6, 'recolocada, sigue cumpliendo la contrahuella máxima', rv && rv.datos.contrahuella);
  ok(P.llegada(d0, [gal(5.8, 2.8)]) === null && P.llegada(d0, [gal(5.1, 4)]) === null, 'un piso a más de 60 cm (en planta o en altura) no es su llegada');
  /* gemela */
  const casosL = [];
  for (let i = 0; i < 80; i++) {
    const d = P.colocar({ v: 2, preset: presets[i % presets.length], forma: formas[i % 4], giro: i % 3 ? 'izq' : 'der', y: +(azar() * 2).toFixed(2), alto: +(1 + azar() * 4).toFixed(2), ancho: +(0.8 + azar()).toFixed(2) },
      [+(azar() * 10).toFixed(2), +(azar() * 10).toFixed(2)], [Math.cos(i * 0.7), Math.sin(i * 0.7)]);
    const P2 = P.plan(d), pie = P.pieDe(d), g = d.giroY * Math.PI / 180, tl = P2.forma === 'caracol' ? [-Math.sin(P2.angFin), P2.s * Math.cos(P2.angFin)] : P2.uFin;
    const dir = [tl[0] * Math.cos(g) + tl[1] * Math.sin(g), -tl[0] * Math.sin(g) + tl[1] * Math.cos(g)], F = P.aMundo(d, pie, P2.fin), gap = +(azar() * 0.5).toFixed(2), b = F.map((v, k) => v + dir[k] * gap);
    const pts = [[-1, -2], [3, -2], [3, 2], [-1, 2]].map(([a, c]) => [b[0] + dir[0] * (a + 1) - dir[1] * c, b[1] + dir[1] * (a + 1) + dir[0] * c]);
    casosL.push({ op: 'llegada', d, pisos: [{ id: 'p', y: d.y + d.alto + +(azar() * 0.8 - 0.4).toFixed(2), pts }] });
  }
  const pyL = spawnSync('python3', [raiz + '../api/app/escalera_plan.py'], { input: JSON.stringify(casosL), encoding: 'utf8' });
  if (pyL.status !== 0) ok(false, 'la gemela de Python corre (llegada)', pyL.stderr);
  else {
    const rL = JSON.parse(pyL.stdout), difL = [];
    let hechos = 0;
    casosL.forEach((k, i) => {
      const t = P.llegada(JSON.parse(JSON.stringify(k.d)), k.pisos), q = rL[i];
      if (!t || !q) { if (!!t !== !!q) difL.push([i, t, q]); return; }
      hechos++;
      for (const c of ['hueco', 'desnivel']) if (Math.abs(t[c] - q[c]) > 0.0015) { difL.push([i, c, t[c], q[c]]); return; }
      for (const c of ['x', 'z', 'giroY', 'alto', 'n']) if (Math.abs(t.datos[c] - q.datos[c]) > 0.0015) { difL.push([i, c, t.datos[c], q.datos[c]]); return; }
    });
    ok(!difL.length && hechos > 20, 'llegada: la gemela de Python da lo mismo en ' + casosL.length + ' casos (' + hechos + ' con hueco o desnivel)', difL.slice(0, 3));
  }
}
console.log(mal ? mal + ' fallos' : 'todo bien');
process.exit(mal ? 1 : 0);
