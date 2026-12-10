/* Mallas de las piezas: gemela de api/app/mallas.py (mismas fórmulas y el mismo orden de vértices; api/pruebas/prueba_mallas.py compara
   las dos). Si cambias una, cambia la otra. Tamaño 1 y centradas; la pieza las escala con `tamano`. */
import type { Detalle, Pieza, V3 } from '../tipos';

type P2 = [number, number];
export type Malla = [V3[], V3[], V3[]];

const SEG: Record<Detalle, number> = { basico: 12, medio: 24, alto: 40 };
const FILAS: Record<Detalle, number> = { basico: 8, medio: 12, alto: 20 };
const BISEL: Record<Detalle, number> = { basico: 0, medio: 1, alto: 2 };
const TRAMO: Record<Detalle, number> = { basico: 3, medio: 6, alto: 10 };
const ANILLO: Record<Detalle, number> = { basico: 16, medio: 28, alto: 44 };
const PLIEGUE = Math.cos(40 * Math.PI / 180), TAU = Math.PI * 2;
const { sin, cos, min, max, abs, hypot, sqrt, floor, PI } = Math;

function norm(x: number, y: number, z: number): V3 { const l = sqrt(x * x + y * y + z * z) || 1; return [x / l, y / l, z / l]; }
function aUnidad(v: V3[], n: V3[], s: V3): [V3[], V3[]] {
  return [v.map((p): V3 => [p[0] / s[0], p[1] / s[1], p[2] / s[2]]), n.map(q => norm(q[0] * s[0], q[1] * s[1], q[2] * s[2]))];
}

function caja(s: V3, bisel: number, det: Detalle): Malla {
  const h: V3 = [s[0] / 2, s[1] / 2, s[2] / 2];
  let pasos = BISEL[det], r = min(bisel, min(h[0], h[1], h[2]) * 0.98);
  if (r <= 1e-5 || pasos === 0) { pasos = 0; r = 0; }
  const corr: number[] = [];
  for (let k = pasos; k > 0; k--) corr.push(Math.tan(PI / 4 * k / pasos) * r);
  const v: V3[] = [], n: V3[] = [], t: V3[] = [];
  const ejes = [0, 1, 2].map(k => { const i = h[k] - r; return [...corr.map(c => -i - c), -i, i, ...corr.slice().reverse().map(c => i + c)]; });
  for (const [k, sg] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const a = (k + 1) % 3, b = (k + 2) % 3, ua = ejes[a], ub = ejes[b], base = v.length;
    for (const x of ua) for (const y of ub) {
      const p: V3 = [0, 0, 0]; p[k] = sg * h[k]; p[a] = x; p[b] = y;
      if (r > 0) {
        const q = p.map((c, j) => max(-(h[j] - r), min(h[j] - r, c))), d = norm(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        v.push([q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r]); n.push(d);
      } else { v.push(p); const nn: V3 = [0, 0, 0]; nn[k] = sg; n.push(nn); }
    }
    const w = ub.length;
    for (let i = 0; i < ua.length - 1; i++) for (let j = 0; j < w - 1; j++) {
      const A = base + i * w + j, B = base + (i + 1) * w + j, C = B + 1, D = A + 1;
      if (sg > 0) t.push([A, B, C], [A, C, D]); else t.push([A, C, B], [A, D, C]);
    }
  }
  return [...aUnidad(v, n, s), t];
}

const area = (Q: P2[]): number => Q.reduce((a, p, i) => { const q = Q[(i + 1) % Q.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);

function torno(perfil: P2[], seg: number): Malla {
  const P = perfil.map((q): P2 => [q[0], q[1]]), u = P[P.length - 1];
  const cerrado = abs(P[0][0] - u[0]) < 1e-6 && abs(P[0][1] - u[1]) < 1e-6 && P.length > 3;
  if (area(cerrado ? P : [...P, [0, u[1]], [0, P[0][1]]]) < 0) P.reverse();
  if (!cerrado) {
    if (P[0][0] > 1e-6) P.unshift([0, P[0][1]]);
    if (P[P.length - 1][0] > 1e-6) P.push([0, P[P.length - 1][1]]);
  }
  const nt: P2[] = [];
  for (let i = 0; i < P.length - 1; i++) { const dr = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l = hypot(dr, dy) || 1; nt.push([dy / l, -dr / l]); }
  const v: V3[] = [], n: V3[] = [], t: V3[] = [], m = nt.length;
  for (let i = 0; i < m; i++) {
    if (abs(P[i + 1][0] - P[i][0]) < 1e-9 && abs(P[i + 1][1] - P[i][1]) < 1e-9) continue;
    const ext = [[0, i - 1], [1, i + 1]].map(([lado, o]): [P2, P2] => {
      const otro = cerrado ? (o + m) % m : o; let nn = nt[i];
      if (otro >= 0 && otro < m && nt[i][0] * nt[otro][0] + nt[i][1] * nt[otro][1] > PLIEGUE) {
        const a = nt[i][0] + nt[otro][0], b = nt[i][1] + nt[otro][1], l = hypot(a, b) || 1; nn = [a / l, b / l];
      }
      return [P[i + lado], nn];
    });
    const base = v.length;
    for (let j = 0; j <= seg; j++) {
      const a = TAU * j / seg, c = cos(a), s = sin(a);
      for (const [[r, y], nn] of ext) { v.push([r * c, y, r * s]); n.push([nn[0] * c, nn[1], nn[0] * s]); }
    }
    for (let j = 0; j < seg; j++) {
      const A = base + 2 * j, B = A + 2;
      if (ext[1][0][0] > 1e-6) t.push([A, A + 1, B + 1]);
      if (ext[0][0][0] > 1e-6) t.push([A, B + 1, B]);
    }
  }
  return [v, n, t];
}

function perfilBisel(r0: number, r1: number, b: number, by: number, pasos: number): P2[] {
  if (b <= 1e-6 || pasos === 0) return [[r0, -0.5], [r1, 0.5]];
  const P: P2[] = [], m = pasos * 2;
  for (let k = 0; k <= m; k++) { const a = PI / 2 * k / m; P.push([max(0, r0 - b + b * sin(a)), -0.5 + by - by * cos(a)]); }
  if (r1 > b) for (let k = 0; k <= m; k++) { const a = PI / 2 * k / m; P.push([r1 - b + b * cos(a), 0.5 - by + by * sin(a)]); }
  else P.push([r1, 0.5]);
  return P;
}

function bulto(p: V3, k: number, sem: number, suelo: number | null): V3 {
  const [x, y, z] = p, s = sem * 1.7;
  const f = (sin(5.1 * x + 1.3 * s) * cos(4.3 * z - 0.7 * s) + sin(6.7 * y + 2.1 * s + 2 * x) + 0.6 * sin(11.3 * x + 9.1 * z + s) * cos(10.1 * y - s)) / 2.6;
  const e = 1 + k * f;
  return [x * e, suelo === null ? y * e : y <= suelo + 1e-9 ? y : suelo + (y - suelo) * e, z * e];
}

function suaves(v: V3[], t: V3[], resp: V3[]): V3[] {
  const ac = new Map<string, V3>(), red = (x: number): number => floor(x * 1e5 + 0.5) + 0, clave = (p: V3): string => red(p[0]) + ',' + red(p[1]) + ',' + red(p[2]);
  for (const [a, b, c] of t) {
    const A = v[a], B = v[b], C = v[c], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const p of [A, B, C]) {
      const k = clave(p); let q = ac.get(k); if (!q) { q = [0, 0, 0]; ac.set(k, q); }
      q[0] += nn[0]; q[1] += nn[1]; q[2] += nn[2];
    }
  }
  return v.map((p, i) => { const q = ac.get(clave(p)); return q && q[0] * q[0] + q[1] * q[1] + q[2] * q[2] > 1e-24 ? norm(q[0], q[1], q[2]) : norm(resp[i][0], resp[i][1], resp[i][2]); });
}

function esfera(mitad: boolean, det: Detalle, irregular: number, semilla: number): Malla {
  const seg = SEG[det], an = FILAS[det], filas = mitad ? floor(an / 2) : an;
  let v: V3[] = [], n: V3[] = []; const t: V3[] = [];
  for (let j = 0; j <= filas; j++) {
    const th = mitad ? (PI / 2) * j / filas : PI * j / an;
    for (let i = 0; i <= seg; i++) {
      const ph = TAU * (i % seg) / seg, x = sin(th) * cos(ph), y = cos(th), z = sin(th) * sin(ph);
      v.push(mitad ? [0.5 * x, y - 0.5, 0.5 * z] : [0.5 * x, 0.5 * y, 0.5 * z]); n.push(mitad ? [x, y / 2, z] : [x, y, z]);
    }
  }
  for (let j = 0; j < filas; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = (j + 1) * (seg + 1) + i;
    if (j > 0) t.push([a, a + 1, b + 1]);
    if (mitad || j < filas - 1) t.push([a, b + 1, b]);
  }
  if (irregular > 0) { v = v.map(p => bulto(p, irregular, semilla, mitad ? -0.5 : null)); n = suaves(v, t, n); }
  else n = n.map(q => norm(q[0], q[1], q[2]));
  if (mitad) {
    const ult = filas * (seg + 1), c0 = v.length;
    v.push([0, -0.5, 0]); n.push([0, -1, 0]);
    for (let i = 0; i < seg; i++) { v.push(v[ult + i]); n.push([0, -1, 0]); }
    for (let i = 0; i < seg; i++) t.push([c0, c0 + 1 + i, c0 + 1 + (i + 1) % seg]);
  }
  return [v, n, t];
}

function triangular(P: P2[]): V3[] {
  const idx = P.map((_, i) => i), out: V3[] = [];
  const cruz = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  while (idx.length > 3) {
    let hecho = false;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[(k + idx.length - 1) % idx.length], j = idx[k], m = idx[(k + 1) % idx.length], a = P[i], b = P[j], c = P[m];
      if (cruz(a, b, c) <= 1e-12) continue;
      if (idx.some(q => q !== i && q !== j && q !== m && cruz(a, b, P[q]) >= -1e-12 && cruz(b, c, P[q]) >= -1e-12 && cruz(c, a, P[q]) >= -1e-12)) continue;
      out.push([i, j, m]); idx.splice(k, 1); hecho = true; break;
    }
    if (!hecho) idx.shift();
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

function extrusion(perfil: P2[], s: V3, bisel: number, det: Detalle, duro = false): Malla {
  const P = perfil.map(([a, b]): P2 => [a * s[0], b * s[1]]);
  if (area(P) < 0) P.reverse();
  const m = P.length, d = s[2] / 2, b = BISEL[det] === 0 ? 0 : min(bisel, d * 0.9, min(s[0], s[1]) * 0.12);
  const na = P.map((p, i): P2 => { const q = P[(i + 1) % m], x = q[0] - p[0], y = q[1] - p[1], l = hypot(x, y) || 1; return [y / l, -x / l]; });
  const Q = P.map((p, i): P2 => {
    const a = na[(i + m - 1) % m], c = na[i], x = a[0] + c[0], y = a[1] + c[1], l = hypot(x, y);
    if (l < 1e-6) return p;
    const k = min(2, 2 / l) * b / l; return [p[0] - x * k, p[1] - y * k];
  });
  const v: V3[] = [], n: V3[] = [], t: V3[] = [];
  let anillos: [P2[], number][] = [[P, -d + b], [P, d - b]];
  if (b > 1e-6) anillos = [[Q, -d], ...anillos, [Q, d]];
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m; let n0 = na[i], n1 = na[i];
    if (!duro) for (const [cual, o] of [[0, (i + m - 1) % m], [1, j]]) if (na[i][0] * na[o][0] + na[i][1] * na[o][1] > PLIEGUE) {
      const w = norm(na[i][0] + na[o][0], na[i][1] + na[o][1], 0); if (cual) n1 = [w[0], w[1]]; else n0 = [w[0], w[1]];
    }
    for (let a = 0; a < anillos.length - 1; a++) {
      const [A, za] = anillos[a], [B, zb] = anillos[a + 1], nz = b > 1e-6 && a === 0 ? -1 : b > 1e-6 && a === anillos.length - 2 ? 1 : 0, base = v.length;
      v.push([A[i][0], A[i][1], za], [A[j][0], A[j][1], za], [B[j][0], B[j][1], zb], [B[i][0], B[i][1], zb]);
      n.push(norm(n0[0], n0[1], nz), norm(n1[0], n1[1], nz), norm(n1[0], n1[1], nz), norm(n0[0], n0[1], nz));
      t.push([base, base + 1, base + 2], [base, base + 2, base + 3]);
    }
  }
  const tapa = b > 1e-6 ? Q : P, tr = triangular(tapa);
  for (const [z, sg] of [[d, 1], [-d, -1]]) {
    const base = v.length;
    for (const q of tapa) { v.push([q[0], q[1], z]); n.push([0, 0, sg]); }
    for (const [a, c, e] of tr) t.push(sg > 0 ? [base + a, base + c, base + e] : [base + a, base + e, base + c]);
  }
  return [...aUnidad(v, n, s), t];
}

function curva(P: V3[], pasos: number, cerrado: boolean): V3[] {
  if (P.length < 3 || pasos < 2) return P.slice();
  const out: V3[] = [], m = P.length, en = (k: number): V3 => cerrado ? P[(k + m) % m] : P[max(0, min(m - 1, k))];
  for (let i = 0; i < (cerrado ? m : m - 1); i++) {
    const a = en(i - 1), b = en(i), c = en(i + 1), d = en(i + 2);
    for (let k = 0; k < pasos; k++) {
      const u = k / pasos;
      out.push([0, 1, 2].map(q => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u * u * u)) as V3);
    }
  }
  if (!cerrado) out.push(P[m - 1]);
  return out;
}

function tubo(camino: V3[], s: V3, radio: number, det: Detalle, recto: boolean): Malla {
  let P = camino.map((a): V3 => [a[0] * s[0], a[1] * s[1], a[2] * s[2]]);
  const u = P[P.length - 1], cerrado = P.length > 3 && [0, 1, 2].every(k => abs(P[0][k] - u[k]) < 1e-6);
  if (cerrado) P = P.slice(0, -1);
  const C = recto ? P.slice() : curva(P, TRAMO[det], cerrado), m = C.length, seg = max(6, floor(SEG[det] / 2));
  const tang = C.map((_, i) => { const a = cerrado ? C[(i + m - 1) % m] : C[max(0, i - 1)], b = cerrado ? C[(i + 1) % m] : C[min(m - 1, i + 1)]; return norm(b[0] - a[0], b[1] - a[1], b[2] - a[2]); });
  let T = tang[0]; const ref: V3 = abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let dt = ref[0] * T[0] + ref[1] * T[1] + ref[2] * T[2], N = norm(ref[0] - dt * T[0], ref[1] - dt * T[1], ref[2] - dt * T[2]);
  const v: V3[] = [], n: V3[] = [], t: V3[] = [], w = seg + 1;
  for (let i = 0; i < m; i++) {
    T = tang[i]; dt = N[0] * T[0] + N[1] * T[1] + N[2] * T[2]; N = norm(N[0] - dt * T[0], N[1] - dt * T[1], N[2] - dt * T[2]);
    const B = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
    for (let j = 0; j <= seg; j++) {
      const a = TAU * (j % seg) / seg, c = cos(a), q = sin(a), d: V3 = [N[0] * c + B[0] * q, N[1] * c + B[1] * q, N[2] * c + B[2] * q];
      v.push([C[i][0] + d[0] * radio, C[i][1] + d[1] * radio, C[i][2] + d[2] * radio]); n.push(d);
    }
  }
  for (let i = 0; i < (cerrado ? m : m - 1); i++) for (let j = 0; j < seg; j++) { const A = i * w + j, B = ((i + 1) % m) * w + j; t.push([A, A + 1, B + 1], [A, B + 1, B]); }
  if (!cerrado) for (const [i, sg] of [[0, -1], [m - 1, 1]]) {
    const base = v.length, nn: V3 = [tang[i][0] * sg, tang[i][1] * sg, tang[i][2] * sg];
    v.push(C[i]); n.push(nn);
    for (let j = 0; j < seg; j++) { v.push(v[i * w + j]); n.push(nn); }
    for (let j = 0; j < seg; j++) { const a = base + 1 + j, b = base + 1 + (j + 1) % seg; t.push(sg > 0 ? [base, a, b] : [base, b, a]); }
  }
  return [...aUnidad(v, n, s), t];
}

function pchip(xs: number[], ys: number[], x: number): number {
  const m = xs.length, h: number[] = [], d: number[] = [];
  for (let i = 0; i < m - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const g = [d[0]];
  for (let i = 1; i < m - 1; i++) g.push(d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  g.push(d[m - 2]);
  let i = 0; while (i < m - 2 && x > xs[i + 1]) i++;
  const u = (x - xs[i]) / h[i];
  return ys[i] * (1 + 2 * u) * (1 - u) ** 2 + g[i] * h[i] * u * (1 - u) ** 2 + ys[i + 1] * u * u * (3 - 2 * u) + g[i + 1] * h[i] * u * u * (u - 1);
}

function loft(S: number[][], det: Detalle, recto: boolean): Malla {
  const xs = S.map(a => a[0]), z: number[] = [], pasos = recto ? 1 : TRAMO[det], K = ANILLO[det], w = K + 1;
  for (let i = 0; i < xs.length - 1; i++) for (let k = 0; k < pasos; k++) z.push(xs[i] + (xs[i + 1] - xs[i]) * k / pasos);
  z.push(xs[xs.length - 1]);
  const v: V3[] = [], t: V3[] = [], pot = (c: number, e: number): number => abs(c) > 1e-12 ? Math.sign(c) * abs(c) ** e : 0;
  for (const zz of z) {
    const a = recto ? S[xs.includes(zz) ? xs.indexOf(zz) : S.length - 1] : [zz, ...[1, 2, 3, 4, 5].map(k => pchip(xs, S.map(q => q[k]), zz))];
    const [, an, y0, y1, es, re] = a, e = 2 / (2 + (1 - re) * 8);
    for (let j = 0; j <= K; j++) {
      const th = TAU * (j % K) / K, x = pot(cos(th), e), y = pot(sin(th), e);
      v.push([0.5 * an * x * (1 + (es - 1) * (y + 1) / 2), (y0 + y1) / 2 + (y1 - y0) / 2 * y - 0.5, zz - 0.5]);
    }
  }
  for (let i = 0; i < z.length - 1; i++) for (let j = 0; j < K; j++) { const A = i * w + j, B = (i + 1) * w + j; t.push([A, A + 1, B + 1], [A, B + 1, B]); }
  const n = suaves(v, t, v.map((): V3 => [0, 0, 1]));
  for (const [i, sg] of [[0, -1], [z.length - 1, 1]]) {
    const base = v.length, ani = v.slice(i * w, i * w + K);
    v.push([0, ani.reduce((a, p) => a + p[1], 0) / K, z[i] - 0.5], ...ani);
    for (let j = 0; j <= K; j++) n.push([0, 0, sg]);
    for (let j = 0; j < K; j++) { const a = base + 1 + j, b = base + 1 + (j + 1) % K; t.push(sg > 0 ? [base, a, b] : [base, b, a]); }
  }
  return [v, n, t];
}

/** Modificador espejo de una malla editable: por cada eje de `simetria` (x, y, z, en ese orden) añade la mitad reflejada en el plano 0;
    quita los polígonos que están sobre el plano. Igual que poligonos_espejo en mallas.py. */
export function poligonosEspejo(V0: V3[], F0: number[][], simetria: string): [V3[], number[][]] {
  let V = V0.map((q): V3 => [q[0], q[1], q[2]]), F = F0.map(f => f.slice());
  ['x', 'y', 'z'].forEach((eje, k) => {
    if (!simetria.includes(eje)) return;
    F = F.filter(f => !f.every(i => abs(V[i][k]) < 1e-6));
    const n = V.length;
    V = V.concat(V.map((q): V3 => q.map((c, j) => j === k ? -c : c) as V3));
    F = F.concat(F.map(f => f.slice().reverse().map(i => i + n)));
  });
  return [V, F];
}

/** Forma «malla»: vértices en el cubo unidad y polígonos (índices, antihorario desde fuera). Caras planas con la normal de Newell y
    triangulación en abanico. Gemela de malla() en mallas.py. */
export function malla(V0: V3[], F0: number[][], simetria: string): Malla {
  const [V, F] = poligonosEspejo(V0, F0, simetria), v: V3[] = [], n: V3[] = [], t: V3[] = [];
  for (const f of F) {
    let nx = 0, ny = 0, nz = 0;
    f.forEach((a, j) => {
      const p = V[a], q = V[f[(j + 1) % f.length]];
      nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]);
    });
    const nn = norm(nx, ny, nz), base = v.length;
    for (const i of f) { v.push(V[i]); n.push(nn); }
    for (let j = 1; j < f.length - 1; j++) t.push([base, base + j, base + j + 1]);
  }
  return [v, n, t];
}

const UNO: V3 = [1, 1, 1];
const menos = (P: number[][] | undefined): number[][] => (P || []).map(a => a.map(x => x - 0.5));

/** Lo que distingue una malla de otra (para no calcularla dos veces). */
export function clave(p: Pieza): string {
  const b = p.bisel || 0, metros = p.forma === 'tubo' || (b > 0 && ['caja', 'cilindro', 'cono', 'extrusion'].includes(p.forma));
  return JSON.stringify([p.forma, p.detalle, p.arriba, b, p.irregular, p.semilla, p.radio, p.recto, p.perfil, p.camino, p.secciones, metros ? p.tamano : 0,
    p.forma === 'malla' ? [p.vertices, p.poligonos, p.simetria] : 0]);
}

export function unitaria(p: Pieza): Malla {
  const det = p.detalle || 'medio', s = p.tamano, b = p.bisel || 0, irr = p.irregular || 0, sem = p.semilla || 0;
  switch (p.forma) {
    case 'caja': return caja(b > 0 ? s : UNO, b, det);
    case 'cilindro': case 'cono': {
      const r1 = p.forma === 'cono' ? 0 : 0.5 * (p.arriba ?? 1), lim = min(0.45 * 0.5, (r1 || 0.5) * 0.9);
      const bx = min(b / s[0], b / s[2], lim), by = min(b / s[1], 0.45);
      return torno(perfilBisel(0.5, r1, min(bx, 0.22), by, BISEL[det]), SEG[det]);
    }
    case 'esfera': case 'cupula': return esfera(p.forma === 'cupula', det, irr, sem);
    case 'prisma': return extrusion([[-0.5, -0.5], [0.5, -0.5], [0, 0.5]], UNO, 0, 'basico', true);
    case 'torno': {
      let [v, n, t] = torno((p.perfil || []).map(([r, y]): P2 => [0.5 * r, y - 0.5]), SEG[det]);
      if (irr > 0) { v = v.map(q => bulto(q, irr, sem, -0.5)); n = suaves(v, t, n); }
      return [v, n, t];
    }
    case 'extrusion': return extrusion(menos(p.perfil) as P2[], b > 0 ? s : UNO, b, det);
    case 'tubo': return tubo(menos(p.camino) as V3[], s, p.radio ?? 0.02, det, !!p.recto);
    case 'malla': return malla((p.vertices || []) as V3[], p.poligonos || [], p.simetria || '');
    default: return loft(p.secciones || [], det, !!p.recto);
  }
}

/* ───────────── texturas: coordenadas por proyección (gemela de uv_textura en api/app/mallas.py) ───────────── */
export const CARAS = ['derecha', 'izquierda', 'arriba', 'abajo', 'frente', 'atras'] as const;   // +x −x +y −y +z −z
export type Cara = typeof CARAS[number];
export interface AjusteTextura { escala: number; giro: number; mover: [number, number] }

function ejeMayor(w: V3): number {   // en un empate (con margen, por el redondeo) gana el primero, igual que _eje_mayor en mallas.py
  let k = 0;
  for (const i of [1, 2]) if (Math.abs(w[i]) > Math.abs(w[k]) + 1e-9) k = i;
  return k;
}

export function caraDe(n: V3, s: V3): Cara {
  const w: V3 = [n[0] / s[0], n[1] / s[1], n[2] / s[2]], k = ejeMayor(w);
  return CARAS[2 * k + (w[k] >= 0 ? 0 : 1)];
}

export function uvTextura(v: V3, n: V3, s: V3, t: AjusteTextura): [number, number] {
  const q: V3 = [v[0] * s[0], v[1] * s[1], v[2] * s[2]], w: V3 = [n[0] / s[0], n[1] / s[1], n[2] / s[2]], k = ejeMayor(w), sg = w[k] >= 0 ? 1 : -1;
  let [u, vv] = k === 0 ? [-sg * q[2], q[1]] : k === 1 ? [q[0], -sg * q[2]] : [sg * q[0], q[1]];
  const a = t.giro * Math.PI / 180, c = Math.cos(a), si = Math.sin(a);
  [u, vv] = [u * c - vv * si, u * si + vv * c];
  return [u / t.escala + t.mover[0], vv / t.escala + t.mover[1]];
}
