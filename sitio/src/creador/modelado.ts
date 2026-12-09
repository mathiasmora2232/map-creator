/* Modelado tipo Blender sobre la forma «malla» (docs/DISENO_PIEZAS.md): funciones puras, sin three.js, para probarlas en node
   (sitio/pruebas/prueba_modelado.mjs).

   La pieza guarda los vértices en el cubo unidad (`vertices`, −0,5…0,5) y los escala con `tamano`. Para operar con medidas exactas se
   pasa a metros locales (`desdePieza`: vértice × tamano, sin girar ni mover) y al terminar se vuelve (`aPieza`): la caja nueva da el
   tamano y el centro se corrige con el giro. Con `simetria`, en esos ejes el centro no se mueve (el plano del espejo sigue en 0).

   Selección: caras = índices de polígonos; aristas = pares de índices de vértices; vértices = índices. */
import type { Pieza, V3 } from '../tipos';
import { unitaria, poligonosEspejo } from './mallas';

export interface Edit { V: V3[]; F: number[][] }
export type Arista = [number, number];

const EPS = 1e-6;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const largo = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unidad = (a: V3): V3 => { const l = largo(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0]; };
const clave = (a: number, b: number) => a < b ? a + ',' + b : b + ',' + a;

export class ErrorModelado extends Error {}

/** Normal de Newell de un polígono (sin normalizar: su largo es el doble del área). */
export function normalCara(V: V3[], f: number[]): V3 {
  let x = 0, y = 0, z = 0;
  f.forEach((a, j) => {
    const p = V[a], q = V[f[(j + 1) % f.length]];
    x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]);
  });
  return [x, y, z];
}
export function centroCara(V: V3[], f: number[]): V3 {
  return mul(f.reduce((s, i) => add(s, V[i]), [0, 0, 0] as V3), 1 / f.length);
}

/* ───────────── giro (Euler XYZ en grados, como three.js y modelos.py) ───────────── */
export function matriz(g: V3 | undefined): number[][] {
  const [x, y, z] = (g || [0, 0, 0]).map(a => a * Math.PI / 180);
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [[c * e, -c * f, d], [af + be * d, ae - bf * d, -b * c], [bf - ae * d, be + af * d, a * c]];
}
const aplicar = (m: number[][], v: V3): V3 => [dot(m[0] as V3, v), dot(m[1] as V3, v), dot(m[2] as V3, v)];

/* ───────────── pieza ↔ metros locales ───────────── */
export function desdePieza(p: Pieza): Edit {
  if (p.forma !== 'malla') throw new ErrorModelado('Primero convierte la pieza a malla.');
  const s = p.tamano;
  return { V: (p.vertices || []).map((q): V3 => [q[0] * s[0], q[1] * s[1], q[2] * s[2]]), F: (p.poligonos || []).map(f => f.slice()) };
}

/** Quita vértices sin usar y polígonos degenerados (menos de 3 vértices distintos). */
export function limpiar(e: Edit): Edit {
  const F = e.F.map(f => f.filter((i, j) => i !== f[(j + 1) % f.length])).filter(f => new Set(f).size >= 3);
  // conserva el orden de los vértices (la selección del creador va por índice): solo se quitan los que nadie usa
  const usado = new Set<number>(); for (const f of F) for (const i of f) usado.add(i);
  const nuevo = new Map<number, number>(), V: V3[] = [];
  e.V.forEach((v, i) => { if (usado.has(i)) { nuevo.set(i, V.length); V.push(v); } });
  return { V, F: F.map(f => f.map(i => nuevo.get(i) as number)) };
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5 || 0;

/** Vuelve a la pieza: tamano = caja de los vértices, centro corregido con el giro, vértices en el cubo unidad. */
export function aPieza(p: Pieza, e0: Edit, simetria = p.simetria || ''): Pieza {
  const e = limpiar(e0);
  if (!e.F.length) throw new ErrorModelado('La malla se quedó sin caras.');
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of e.V) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  const c: V3 = [0, 0, 0], s: V3 = [0, 0, 0];
  'xyz'.split('').forEach((eje, k) => {
    if (simetria.includes(eje)) { c[k] = 0; s[k] = 2 * Math.max(Math.abs(lo[k]), Math.abs(hi[k])); } else { c[k] = (lo[k] + hi[k]) / 2; s[k] = hi[k] - lo[k]; }
    s[k] = Math.max(s[k], 0.002);
  });
  const desp = aplicar(matriz(p.giro), c);
  const q: Pieza = { ...p, forma: 'malla', tamano: s.map(x => Math.round(x * 1e4) / 1e4) as V3, centro: add(p.centro, desp).map(x => Math.round(x * 1e4) / 1e4) as V3 };
  q.vertices = e.V.map(v => [r5((v[0] - c[0]) / q.tamano[0]), r5((v[1] - c[1]) / q.tamano[1]), r5((v[2] - c[2]) / q.tamano[2])].map(x => Math.max(-0.5, Math.min(0.5, x))));
  q.poligonos = e.F;
  if (simetria) q.simetria = simetria; else delete q.simetria;
  for (const k of ['perfil', 'camino', 'secciones', 'radio', 'arriba', 'irregular', 'semilla', 'recto', 'bisel', 'caras'] as const) delete q[k];
  return q;
}

/* ───────────── convertir cualquier forma ───────────── */
/** Suelda vértices en la misma posición (tolerancia en las mismas unidades que V). */
export function soldar(e: Edit, tol = 1e-5): Edit {
  const mapa = new Map<string, number>(), V: V3[] = [], idx: number[] = [];
  e.V.forEach(v => {
    const k = v.map(x => Math.round(x / tol)).join(',');
    let i = mapa.get(k);
    if (i === undefined) { i = V.length; mapa.set(k, i); V.push(v); }
    idx.push(i);
  });
  return limpiar({ V, F: e.F.map(f => f.map(i => idx[i])) });
}

/** Junta pares de triángulos coplanares que forman un cuadrilátero convexo (para que el corte en bucle encuentre anillos). */
export function aQuads(e: Edit): Edit {
  const F = e.F.map(f => f.slice()), usado = new Set<number>(), por = new Map<string, number[]>();
  F.forEach((f, i) => { if (f.length === 3) f.forEach((a, j) => { const k = clave(a, f[(j + 1) % 3]); (por.get(k) || por.set(k, []).get(k) as number[]).push(i); }); });
  const out: number[][] = [];
  F.forEach((f, i) => {
    if (usado.has(i)) return;
    if (f.length !== 3) { out.push(f); return; }
    const n1 = unidad(normalCara(e.V, f));
    let mejor: number[] | null = null, otra = -1, recta = Infinity;
    for (let j = 0; j < 3; j++) {
      const a = f[j], b = f[(j + 1) % 3], c = f[(j + 2) % 3];
      for (const g of por.get(clave(a, b)) || []) {
        if (g === i || usado.has(g)) continue;
        const h = F[g], d = h.find(x => x !== a && x !== b) as number;
        if (dot(n1, unidad(normalCara(e.V, h))) < 1 - 1e-6) continue;
        const q = [a, d, b, c];                          // a→b en f; en h va b→a, así que d entra entre a y b
        const n = q.map((x, k) => cross(sub(e.V[q[(k + 1) % 4]], e.V[x]), sub(e.V[q[(k + 3) % 4]], e.V[x])));
        if (!n.every(m => dot(m, n1) < 0 || largo(m) < 1e-12) && !n.every(m => dot(m, n1) > 0)) continue;
        // preferir el par que da el cuadrilátero más «rectangular» (diagonal compartida más larga)
        const diag = -largo(sub(e.V[a], e.V[b]));
        if (diag < recta) { recta = diag; mejor = q; otra = g; }
      }
    }
    if (mejor) { usado.add(i); usado.add(otra); out.push(mejor); } else { usado.add(i); out.push(f); }
  });
  return { V: e.V, F: out };
}

/** Cualquier pieza → malla editable con el mismo aspecto (la caja da 6 quads exactos). */
export function convertir(p: Pieza): Pieza {
  if (p.forma === 'malla') return p;
  let V: V3[], F: number[][];
  if (p.forma === 'caja' && !(p.bisel && p.bisel > 0)) {
    V = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) V.push([x, y, z]);
    F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  } else {
    const [v, , t] = unitaria(p);
    const e = aQuads(soldar({ V: v.map(q => [q[0], q[1], q[2]] as V3), F: t.map(x => [x[0], x[1], x[2]]) }));
    V = e.V; F = e.F;
  }
  const s = p.tamano;
  return aPieza({ ...p, forma: 'malla' }, { V: V.map((q): V3 => [q[0] * s[0], q[1] * s[1], q[2] * s[2]]), F }, '');
}

/* ───────────── aristas y vecinos ───────────── */
export function aristas(e: Edit): Arista[] {
  const vistas = new Set<string>(), out: Arista[] = [];
  for (const f of e.F) f.forEach((a, j) => { const b = f[(j + 1) % f.length], k = clave(a, b); if (!vistas.has(k)) { vistas.add(k); out.push([a, b]); } });
  return out;
}
function carasDeArista(e: Edit): Map<string, number[]> {
  const m = new Map<string, number[]>();
  e.F.forEach((f, i) => f.forEach((a, j) => { const k = clave(a, f[(j + 1) % f.length]); (m.get(k) || m.set(k, []).get(k) as number[]).push(i); }));
  return m;
}
/** Pone las caras nuevas en el mismo sentido que sus vecinas (cada arista compartida, en sentidos opuestos). */
function orientar(e: Edit, nuevas: number[]) {
  const dirigida = new Map<string, number>();
  e.F.forEach((f, i) => { if (!nuevas.includes(i)) f.forEach((a, j) => dirigida.set(a + '>' + f[(j + 1) % f.length], i)); });
  const pendientes = nuevas.slice();
  for (let vuelta = 0; vuelta < 4 && pendientes.length; vuelta++) {
    for (let k = pendientes.length - 1; k >= 0; k--) {
      const f = e.F[pendientes[k]];
      let voto = 0;
      f.forEach((a, j) => { const b = f[(j + 1) % f.length]; if (dirigida.has(a + '>' + b)) voto--; if (dirigida.has(b + '>' + a)) voto++; });
      if (voto === 0 && vuelta < 3) continue;
      if (voto < 0) f.reverse();
      f.forEach((a, j) => dirigida.set(a + '>' + f[(j + 1) % f.length], pendientes[k]));
      pendientes.splice(k, 1);
    }
  }
}

/* ───────────── operaciones ───────────── */

/** Extruir caras (como región) `d` metros a lo largo de su normal (negativo hacia dentro). Las caras elegidas se mueven y se cierran
    los lados. Devuelve la malla y las caras que quedan elegidas (las mismas, ya movidas). */
export function extruir(e0: Edit, caras: number[], d: number): { e: Edit; caras: number[] } {
  if (!caras.length) throw new ErrorModelado('Elige una o más caras para extruir.');
  if (!isFinite(d) || Math.abs(d) < 1e-5) throw new ErrorModelado('La distancia de extruir no puede ser 0.');
  const e: Edit = { V: e0.V.slice(), F: e0.F.map(f => f.slice()) }, sel = new Set(caras);
  // dirección por vértice: la media de las normales de sus caras elegidas, con largo para que cada cara avance d exacto
  const normales = new Map<number, V3>();
  for (const i of sel) normales.set(i, unidad(normalCara(e.V, e.F[i])));
  const dir = new Map<number, V3>();
  for (const i of sel) for (const v of e.F[i]) dir.set(v, add(dir.get(v) || [0, 0, 0], normales.get(i) as V3));
  for (const [v, s] of dir) {
    const n = unidad(s);
    // si la media se aleja de las normales (esquinas), alarga para que cada cara avance d en su normal
    let k = 1;
    for (const i of sel) if (e.F[i].includes(v)) k = Math.max(k, 1 / Math.max(0.2, dot(n, normales.get(i) as V3)));
    dir.set(v, mul(n, d * Math.min(k, 3)));
  }
  // bordes de la región: aristas que solo pertenecen a una cara elegida (en el sentido de esa cara)
  const cuenta = new Map<string, number>();
  for (const i of sel) e.F[i].forEach((a, j) => { const k = clave(a, e.F[i][(j + 1) % e.F[i].length]); cuenta.set(k, (cuenta.get(k) || 0) + 1); });
  const nuevo = new Map<number, number>();
  for (const v of dir.keys()) { nuevo.set(v, e.V.length); e.V.push(add(e.V[v], dir.get(v) as V3)); }
  const lados: number[][] = [];
  for (const i of sel) {
    const f = e.F[i];
    f.forEach((a, j) => { const b = f[(j + 1) % f.length]; if (cuenta.get(clave(a, b)) === 1) lados.push([a, b, nuevo.get(b) as number, nuevo.get(a) as number]); });
    e.F[i] = f.map(v => nuevo.get(v) as number);
  }
  e.F.push(...lados);
  return { e, caras };
}

/** Biselar (chaflán) aristas con un ancho exacto en metros, medido sobre cada cara vecina. */
export function biselar(e0: Edit, sel: Arista[], ancho: number): Edit {
  if (!sel.length) throw new ErrorModelado('Elige una o más aristas para biselar.');
  if (!(ancho > 1e-5)) throw new ErrorModelado('El ancho del bisel tiene que ser mayor que 0.');
  let e: Edit = { V: e0.V.slice(), F: e0.F.map(f => f.slice()) };
  const segmentos = sel.map(([a, b]) => [e.V[a], e.V[b]] as [V3, V3]);
  for (const [A, B] of segmentos) {
    const ar = buscarArista(e, A, B);
    if (!ar) continue;          // ya la tapó un bisel anterior
    e = biselarUna(e, ar[0], ar[1], ancho);
  }
  return e;
}

/** La arista de la malla que está sobre el segmento AB (o sobre un trozo de él, si un bisel anterior la acortó). */
function buscarArista(e: Edit, A: V3, B: V3): Arista | null {
  const ab = sub(B, A), L = largo(ab), u = unidad(ab);
  let mejor: Arista | null = null, dmin = Infinity;
  for (const [a, b] of aristas(e)) {
    const p = e.V[a], q = e.V[b];
    const dist = (x: V3) => { const t = Math.max(0, Math.min(L, dot(sub(x, A), u))); return largo(sub(x, add(A, mul(u, t)))); };
    if (Math.abs(Math.abs(dot(unidad(sub(q, p)), u)) - 1) > 1e-4) continue;
    const dd = dist(p) + dist(q);
    if (dd < dmin) { dmin = dd; mejor = [a, b]; }
  }
  return dmin < 1e-4 ? mejor : null;
}

function biselarUna(e: Edit, a: number, b: number, w: number): Edit {
  const porArista = carasDeArista(e), fs = porArista.get(clave(a, b)) || [];
  if (fs.length !== 2) throw new ErrorModelado('Solo se biselan aristas entre dos caras (no bordes abiertos).');
  // F1 recorre a→b, F2 recorre b→a
  const sentido = (f: number[], x: number, y: number) => f.some((v, j) => v === x && f[(j + 1) % f.length] === y);
  const [F1, F2] = sentido(e.F[fs[0]], a, b) ? fs : [fs[1], fs[0]];
  const V = e.V, F = e.F.map(f => f.slice());
  const vecino = (f: number[], v: number, paso: number) => f[(f.indexOf(v) + paso + f.length) % f.length];
  // en cada cara, el punto nuevo de cada extremo va por su otra arista, a `w` metros
  const sobre = (v: number, hacia: number) => {
    const d = sub(V[hacia], V[v]), L = largo(d);
    if (L <= w + 1e-6) throw new ErrorModelado('El bisel (' + w + ' m) es más ancho que una arista vecina (' + Math.round(L * 1000) / 1000 + ' m).');
    return add(V[v], mul(d, w / L));
  };
  const pA1 = vecino(F[F1], a, -1), pB1 = vecino(F[F1], b, 1), pA2 = vecino(F[F2], a, 1), pB2 = vecino(F[F2], b, -1);
  const nv = (p: V3) => { V.push(p); return V.length - 1; };
  const a1 = nv(sobre(a, pA1)), b1 = nv(sobre(b, pB1)), a2 = nv(sobre(a, pA2)), b2 = nv(sobre(b, pB2));
  F[F1] = F[F1].flatMap(v => v === a ? [a1] : v === b ? [b1] : [v]);
  F[F2] = F[F2].flatMap(v => v === a ? [a2] : v === b ? [b2] : [v]);
  const nuevas: number[] = [];
  F.push([a1, a2, b2, b1]); nuevas.push(F.length - 1);
  // las otras caras de cada extremo: el punto viejo se cambia por los nuevos que caen en sus aristas
  for (const [v, x1, p1, x2, p2] of [[a, a1, pA1, a2, pA2], [b, b1, pB1, b2, pB2]]) {
    const otras = F.map((f, i) => i).filter(i => i !== F1 && i !== F2 && F[i].includes(v));
    let queda = false;
    for (const i of otras) {
      const f = F[i], j = f.indexOf(v), prev = f[(j - 1 + f.length) % f.length], next = f[(j + 1) % f.length];
      const pon: number[] = [];
      const de = (q: number) => q === p1 ? x1 : q === p2 ? x2 : -1;
      if (de(prev) >= 0) pon.push(de(prev));
      if (de(prev) < 0 || de(next) < 0) { pon.push(v); queda = true; }
      if (de(next) >= 0) pon.push(de(next));
      F[i] = [...f.slice(0, j), ...pon, ...f.slice(j + 1)];
    }
    if (queda) { F.push([x1, v, x2]); nuevas.push(F.length - 1); }   // esquinas de más de 3 caras: un triángulo cierra el hueco
  }
  const out = { V, F };
  orientar(out, nuevas);
  return limpiar(out);
}

/** Corte en bucle: parte el anillo de cuadriláteros que cruza la arista elegida. `t` (0–1) es dónde va el corte a lo largo de las
    aristas del anillo, medido desde el primer vértice de la arista elegida; con `cortes` > 1 se reparten iguales y t no cuenta. */
export function cortarBucle(e0: Edit, arista: Arista, t = 0.5, cortes = 1): { e: Edit; nuevas: Arista[] } {
  if (!(t > 0 && t < 1)) throw new ErrorModelado('La posición del corte va entre 0 y 1 (sin incluirlos).');
  cortes = Math.max(1, Math.min(32, Math.round(cortes)));
  const e: Edit = { V: e0.V.slice(), F: e0.F.map(f => f.slice()) }, porArista = carasDeArista(e);
  if (!porArista.has(clave(arista[0], arista[1]))) throw new ErrorModelado('Esa arista no existe.');
  // anillo: aristas (desde, hasta) paralelas, en el mismo sentido, y los quads que las unen
  const anillo: Arista[] = [arista], quads: number[] = [];
  const vistas = new Set<string>([clave(arista[0], arista[1])]);
  let cerrado = false;
  for (const lado of [0, 1]) {
    let [u, v] = arista, prevCara = -1;
    if (lado === 1) {
      const fs = porArista.get(clave(u, v)) || [];
      if (fs.length < 2) break;
      prevCara = quads[0] ?? -1;
      if (prevCara < 0) prevCara = fs[0];
    }
    for (let n = 0; n < 4000; n++) {
      const fs = (porArista.get(clave(u, v)) || []).filter(i => i !== prevCara && !quads.includes(i));
      const q = fs.find(i => e.F[i].length === 4);
      if (q === undefined) break;
      const f = e.F[q], i = f.indexOf(u), sig = f[(i + 1) % 4] === v ? 1 : -1;
      const u2 = f[(i - sig + 4) % 4], v2 = f[(i + 2 * sig + 4) % 4];   // la arista de enfrente, paralela a u→v
      quads.push(q);
      if (vistas.has(clave(u2, v2))) { cerrado = true; break; }
      vistas.add(clave(u2, v2));
      if (lado === 0) anillo.push([u2, v2]); else anillo.unshift([u2, v2]);
      [u, v] = [u2, v2]; prevCara = q;
    }
    if (cerrado) break;
  }
  if (!quads.length) throw new ErrorModelado('Esa arista no toca ningún cuadrilátero: el corte en bucle necesita caras de 4 lados.');
  // puntos nuevos de cada arista del anillo
  const puntos = new Map<string, number[]>();    // clave → índices, ordenados de anillo[k][0] a anillo[k][1]
  const nuevas: Arista[] = [];
  for (const [p, q] of anillo) {
    const ids: number[] = [];
    for (let c = 1; c <= cortes; c++) {
      const s = cortes === 1 ? t : c / (cortes + 1);
      e.V.push(add(e.V[p], mul(sub(e.V[q], e.V[p]), s))); ids.push(e.V.length - 1);
    }
    puntos.set(p + '>' + q, ids);
  }
  const de = (x: number, y: number): number[] | null => {
    const a = puntos.get(x + '>' + y); if (a) return a;
    const b = puntos.get(y + '>' + x); return b ? b.slice().reverse() : null;
  };
  const partidos = new Set(quads);
  // partir cada quad del anillo en cortes+1 quads
  for (const qi of quads) {
    const f = e.F[qi];
    let k = 0;
    for (; k < 4; k++) if (de(f[k], f[(k + 1) % 4]) && de(f[(k + 3) % 4], f[(k + 2) % 4])) break;
    const [p0, p1, p2, p3] = [f[k], f[(k + 1) % 4], f[(k + 2) % 4], f[(k + 3) % 4]];
    const m01 = [p0, ...(de(p0, p1) as number[]), p1], m32 = [p3, ...(de(p3, p2) as number[]), p2];
    const trozos: number[][] = [];
    for (let c = 0; c <= cortes; c++) trozos.push([m01[c], m01[c + 1], m32[c + 1], m32[c]]);
    e.F[qi] = trozos[0];
    e.F.push(...trozos.slice(1));
    for (let c = 1; c <= cortes; c++) nuevas.push([m01[c], m32[c]]);
  }
  // las demás caras que tocan una arista del anillo (los extremos de un anillo abierto) reciben los puntos nuevos
  e.F.forEach((f, i) => {
    if (partidos.has(i) || i >= e0.F.length) return;
    const out: number[] = [];
    f.forEach((a, j) => { out.push(a); const extra = de(a, f[(j + 1) % f.length]); if (extra) out.push(...extra); });
    e.F[i] = out;
  });
  return { e, nuevas };
}

/** Mover vértices una distancia exacta (metros, en ejes locales de la pieza). */
export function mover(e: Edit, verts: number[], d: V3): Edit {
  const s = new Set(verts);
  return { V: e.V.map((v, i) => s.has(i) ? add(v, d) : v), F: e.F };
}

/** Escalar los vértices elegidos alrededor de su centro (factor por eje). */
export function escalar(e: Edit, verts: number[], k: V3): Edit {
  const s = new Set(verts), c = medidas(e, verts).centro;
  return { V: e.V.map((v, i) => s.has(i) ? [c[0] + (v[0] - c[0]) * k[0], c[1] + (v[1] - c[1]) * k[1], c[2] + (v[2] - c[2]) * k[2]] as V3 : v), F: e.F };
}

/** Caja de unos vértices (o de todos): tamaño y centro en metros locales. */
export function medidas(e: Edit, verts?: number[]): { tamano: V3; centro: V3 } {
  const lista = verts && verts.length ? verts.map(i => e.V[i]) : e.V;
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of lista) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  if (!lista.length) return { tamano: [0, 0, 0], centro: [0, 0, 0] };
  return { tamano: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], centro: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
}

/** Vértices de unas caras o aristas. */
export function verticesDe(e: Edit, caras: number[] = [], ars: Arista[] = []): number[] {
  const s = new Set<number>();
  for (const i of caras) for (const v of e.F[i] || []) s.add(v);
  for (const [a, b] of ars) { s.add(a); s.add(b); }
  return [...s];
}

/* ───────────── simetría, unir y separar (con piezas enteras) ───────────── */

/** Aplica el modificador espejo: la mitad reflejada pasa a ser malla de verdad y la costura queda soldada. */
export function aplicarSimetria(p: Pieza): Pieza {
  if (p.forma !== 'malla' || !p.simetria) return p;
  const e = desdePieza(p), [V, F] = poligonosEspejo(e.V, e.F, p.simetria);
  return aPieza(p, soldar({ V, F }), '');
}

/** Activa o quita la simetría en un eje. Al activarla se borra la mitad negativa (la que se va a reflejar) y se aplana la costura. */
export function alternarSimetria(p: Pieza, eje: 'x' | 'y' | 'z'): Pieza {
  const k = 'xyz'.indexOf(eje), actual = p.simetria || '';
  const e = desdePieza(p);
  if (actual.includes(eje)) { const [V, F] = poligonosEspejo(e.V, e.F, eje); return aPieza(p, soldar({ V, F }), actual.replace(eje, '')); }
  // los vértices que cruzan el plano quedan en él; las caras del lado negativo se quitan
  const F = e.F.filter(f => centroCara(e.V, f)[k] > -EPS);
  if (!F.length) throw new ErrorModelado('No queda nada del lado positivo del eje ' + eje + ': mueve la malla antes de activar la simetría.');
  const V = e.V.map((v): V3 => { const q: V3 = [v[0], v[1], v[2]]; if (q[k] < 0) q[k] = 0; return q; });
  const sim = 'xyz'.split('').filter(x => x === eje || actual.includes(x)).join('');
  return aPieza(p, { V, F }, sim);
}

/** Pieza en el espacio del modelo (giro y centro aplicados), como malla en metros. */
function aMundo(p: Pieza): Edit {
  const m = convertir(p), q = m.simetria ? aplicarSimetria(m) : m, e = desdePieza(q), R = matriz(q.giro);
  return { V: e.V.map(v => add(aplicar(R, v), q.centro)), F: e.F };
}

/** Unir piezas en una malla (toma color y material de la primera). */
export function unir(ps: Pieza[]): Pieza {
  if (ps.length < 2) throw new ErrorModelado('Elige al menos dos piezas para unirlas.');
  const V: V3[] = [], F: number[][] = [];
  for (const p of ps) { const e = aMundo(p), base = V.length; V.push(...e.V); F.push(...e.F.map(f => f.map(i => i + base))); }
  const { pieza: _p, ...resto } = ps[0];
  return aPieza({ ...resto, forma: 'malla', centro: [0, 0, 0], giro: [0, 0, 0], tamano: [1, 1, 1], nombre: ps[0].nombre || 'Malla unida' }, { V, F }, '');
}

/** Grupos de caras conectadas (comparten algún vértice). */
export function partesSueltas(e: Edit): number[][] {
  const padre = e.V.map((_, i) => i);
  const raiz = (i: number): number => { while (padre[i] !== i) { padre[i] = padre[padre[i]]; i = padre[i]; } return i; };
  for (const f of e.F) for (const v of f) padre[raiz(v)] = raiz(f[0]);
  const grupos = new Map<number, number[]>();
  e.F.forEach((f, i) => { const r = raiz(f[0]); (grupos.get(r) || grupos.set(r, []).get(r) as number[]).push(i); });
  return [...grupos.values()];
}

/** Separar: con caras elegidas, esas caras salen a otra pieza; sin ellas, cada parte suelta es una pieza. */
export function separar(p: Pieza, caras: number[] = []): Pieza[] {
  const m = p.simetria ? aplicarSimetria(p) : p, e = desdePieza(m);
  const grupos = caras.length ? [caras, e.F.map((_, i) => i).filter(i => !caras.includes(i))].filter(g => g.length) : partesSueltas(e);
  if (grupos.length < 2) throw new ErrorModelado(caras.length ? 'Elige solo parte de las caras para separarlas.' : 'La malla es de una sola parte: elige las caras que quieres separar.');
  return grupos.map((g, k) => aPieza({ ...m, nombre: (p.nombre || 'Malla') + (k ? ' ' + (k + 1) : '') }, { V: e.V, F: g.map(i => e.F[i]) }, ''));
}
