/* Escaleras nuevas (objeto `escalera` con `v: 2`): cálculo puro, sin navegador ni THREE (se prueba con node:
   editor/pruebas/prueba_escaleras.mjs). window.OOEscaleraPlan. El dibujo, la herramienta y las asas están en escalera_nueva.ts.

   Marco local (el del pie): el pie es el origen, la escalera sube hacia +X, la izquierda es −Z y la derecha +Z. `giroY` (grados) gira
   ese marco en el mapa como cualquier objeto (0 = sube hacia +X del mapa). `x`, `z` son el centro de la caja en planta (como siempre),
   así que el pie se recupera con `desfase`.

   Reglas que nunca se rompen (normalizar las impone, venga el dato de donde venga):
   - contrahuella ≤ cMax del preset (18 cm; nunca más de 19), todas iguales: n = ceil(alto / cMax);
   - huella entre 25 y 32 cm y 2c + h lo más cerca posible de 63 cm (caracol: 22 cm en la línea de paso);
   - ningún tramo pasa de 16 peldaños: la recta se parte con descansos, la L y la U reparten;
   - ancho ≥ 0,6 m; ojo de la U entre 0 y 2 m; desnivel entre 0,15 y 30 m;
   - caracol: el paso angular deja ≥ 2,1 m de altura libre al dar la vuelta (si no cabe con ese ancho, el radio crece).

   Tramos: cada tramo tiene r contrahuellas; tiene r huellas si es el último (la última huella queda a ras del piso de arriba) y r − 1 si
   no (la última es el descanso). Descansos: recto (sigue), L (cuarto de vuelta) y U (media vuelta, con ojo). */
(function () {
  'use strict';
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const DEG = Math.PI / 180;

  /* Presets: forma (auto = la que quepa), estructura, contrahuella abierta, colores y barandas. `pared` = qué se pone en un lado pegado a
     una pared ('pared' = pasamanos de pared con soportes, 'ninguna'). `cMax`/`huella` cambian la comodidad (exteriores más tendidos). */
  const PRESETS: Record<string, any> = {
    madera: { n: 'Casa de madera', forma: 'auto', estructura: 'zancas', abierta: false, color: '#9a6b3f', colorContra: '#efeae0', colorEstructura: '#6e4a2c', baranda: 'madera', colorBaranda: '#6b4426', pared: 'pared', ancho: 1.0 },
    flotante: { n: 'Moderna flotante', forma: 'recta', estructura: 'volada', abierta: true, color: '#d9d2c5', colorEstructura: '#9b958a', baranda: 'vidrio', colorBaranda: '#2f3438', pared: 'pared', ancho: 1.0 },
    industrial: { n: 'Industrial', forma: 'auto', estructura: 'metal', abierta: true, color: '#7b8186', colorEstructura: '#3a3f44', baranda: 'barrotes', colorBaranda: '#2b2f33', pared: 'pared', ancho: 1.0 },
    concreto: { n: 'Exterior de concreto', forma: 'recta', estructura: 'rellena', abierta: false, color: '#b9b4aa', colorEstructura: '#a9a397', baranda: 'muro', colorBaranda: '#a9a397', pasamanos: '#3d4247', pared: 'ninguna', ancho: 1.6, cMax: 0.16, huella: 0.33 },
    caracol: { n: 'Caracol metálica', forma: 'caracol', estructura: 'metal', abierta: true, color: '#5b6166', colorEstructura: '#33383c', baranda: 'barrotes', colorBaranda: '#2b2f33', pared: 'ninguna', ancho: 0.8 },
    castillo: { n: 'Castillo (piedra)', forma: 'auto', estructura: 'rellena', abierta: false, color: '#8d8679', colorEstructura: '#7d776b', baranda: 'almenas', altoBaranda: 0.75, colorBaranda: '#7d776b', pared: 'ninguna', ancho: 1.2 },
    oficina: { n: 'Oficina', forma: 'auto', estructura: 'zanca_central', abierta: true, color: '#d6cfc0', colorEstructura: '#3f4549', baranda: 'cables', colorBaranda: '#2c3136', pared: 'pared', ancho: 1.2 },
    jardin: { n: 'Jardín / deck', forma: 'recta', estructura: 'zancas', abierta: true, color: '#8a6a4a', colorEstructura: '#6a4f36', baranda: 'tubo', colorBaranda: '#5a4632', pared: 'ninguna', ancho: 1.4, cMax: 0.17, huella: 0.32 }
  };
  const ESTRUCTURAS = [['maciza', 'Losa de concreto'], ['rellena', 'Maciza hasta el suelo'], ['zancas', 'Dos zancas'], ['zanca_central', 'Zanca central'], ['volada', 'Peldaños volados (en la pared)'], ['metal', 'Metal (chapa)']];
  const BARANDAS = [['ninguna', 'Sin baranda'], ['barrotes', 'Barrotes'], ['madera', 'Madera (balaustres)'], ['vidrio', 'Vidrio'], ['cables', 'Cables'], ['tubo', 'Tubo con travesaños'], ['muro', 'Muro bajo'], ['almenas', 'Almenas'], ['pared', 'Pasamanos de pared']];
  const FORMAS = [['auto', 'La que quepa'], ['recta', 'Recta'], ['L', 'En L'], ['U', 'En U'], ['caracol', 'De caracol']];

  const MAX_TRAMO = 16;
  function reglas(d: any) {
    const p = PRESETS[d.preset] || {};
    return { cMax: cl(+d.cMax || +p.cMax || 0.18, 0.12, 0.19), huella: +d.huellaObj || +p.huella || 0 };
  }
  /* peldaños para un desnivel: todas las contrahuellas iguales y ≤ cMax; la huella por 2c + h = 63 cm (o la del preset) */
  function peldanos(alto: number, rg?: any) {
    const R = rg || { cMax: 0.18, huella: 0 };
    const H = cl(+alto || 0, 0.15, 30), n = Math.max(1, Math.ceil(H / R.cMax - 1e-6)), c = H / n;
    const h = cl(R.huella || 0.63 - 2 * c, 0.25, 0.32);
    return { n, c, h, H };
  }
  /* reparto de n contrahuellas en tramos de ≤ 16 */
  function repartir(n: number, partes: number) { const out = []; let q = n; for (let k = partes; k > 0; k--) { const r = Math.round(q / k); out.push(r); q -= r; } return out; }

  /* ---------- plan: tramos y descansos en el marco local ---------- */
  function plan(d: any): any {
    const rg = reglas(d), { n, c, h, H } = peldanos(d.alto, rg), W = Math.max(0.6, +d.ancho || 1.0);
    const forma = ['recta', 'L', 'U', 'caracol'].includes(d.forma) ? d.forma : 'recta', s = d.giro === 'der' ? 1 : -1;
    if (forma === 'caracol') return planCaracol(d, n, c, H, W, s);
    let rs: number[], giros: string[];
    if (forma === 'recta' || n < 3) {
      const k = Math.ceil(n / MAX_TRAMO); rs = repartir(n, k); giros = rs.slice(1).map(() => 'recto');
    } else {
      const r1 = cl(Math.round(+d.corte) || Math.ceil(n / 2), 1, n - 1); const r2 = n - r1;
      /* si un lado pasa de 16 se parte en recto (escalera muy alta) */
      const a = repartir(r1, Math.ceil(r1 / MAX_TRAMO)), b = repartir(r2, Math.ceil(r2 / MAX_TRAMO));
      rs = a.concat(b); giros = a.slice(1).map(() => 'recto').concat([forma]).concat(b.slice(1).map(() => 'recto'));
    }
    const ojo = cl(+d.ojo >= 0 && d.ojo !== '' && d.ojo != null ? +d.ojo : 0.1, 0, 2), Ld = Math.max(W, 1.0);
    const tramos: any[] = [], descansos: any[] = [];
    let p = [0, 0], u = [1, 0], y = 0;
    const der = (v: number[]) => [-v[1], v[0]]; /* derecha de u en planta (u = +X → +Z) */
    for (let i = 0; i < rs.length; i++) {
      const ult = i === rs.length - 1, r = rs[i], t = ult ? r : r - 1;
      tramos.push({ o: [r3(p[0]), r3(p[1])], u: u.slice(), y0: y, r, t, h, c, W });
      p = [p[0] + u[0] * t * h, p[1] + u[1] * t * h]; y += r * c;
      if (ult) break;
      const v = der(u), g = giros[i];
      const rect = (a: number[], largo: number, z0: number, z1: number) => [[0, z0], [largo, z0], [largo, z1], [0, z1]].map(([l, w]) => [r3(a[0] + u[0] * l + v[0] * w), r3(a[1] + u[1] * l + v[1] * w)]);
      if (g === 'recto') { descansos.push({ pts: rect(p, Ld, -W / 2, W / 2), y: r3(y), tipo: 'recto', u: u.slice() }); p = [p[0] + u[0] * Ld, p[1] + u[1] * Ld]; }
      else if (g === 'L') {
        descansos.push({ pts: rect(p, W, -W / 2, W / 2), y: r3(y), tipo: 'L', u: u.slice(), s });
        p = [p[0] + u[0] * W / 2 + v[0] * s * W / 2, p[1] + u[1] * W / 2 + v[1] * s * W / 2]; u = [v[0] * s, v[1] * s];
      } else {
        const z0 = s > 0 ? -W / 2 : -(W + ojo) - W / 2, z1 = s > 0 ? W + ojo + W / 2 : W / 2;
        descansos.push({ pts: rect(p, W, z0, z1), y: r3(y), tipo: 'U', u: u.slice(), s, ojo });
        p = [p[0] + v[0] * s * (W + ojo), p[1] + v[1] * s * (W + ojo)]; u = [-u[0], -u[1]];
      }
    }
    const huellas = tramos.filter((tr) => tr.t > 0).map((tr) => rectTramo(tr)).concat(descansos.map((ds) => ds.pts));
    return Object.assign({ forma, n, c: r3(c), h: r3(h), H: r3(H), W, s, ojo, tramos, descansos, huellas, fin: [r3(p[0]), r3(p[1])], uFin: u }, limites(huellas));
  }
  function rectTramo(tr: any) {
    const u = tr.u, v = [-u[1], u[0]], L = tr.t * tr.h, W = tr.W;
    return [[0, -W / 2], [L, -W / 2], [L, W / 2], [0, W / 2]].map(([l, w]) => [r3(tr.o[0] + u[0] * l + v[0] * w), r3(tr.o[1] + u[1] * l + v[1] * w)]);
  }
  function limites(huellas: number[][][]) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const hh of huellas) for (const [x, z] of hh) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (!isFinite(x0)) { x0 = z0 = -0.5; x1 = z1 = 0.5; }
    return { caja: [r3(x0), r3(x1), r3(z0), r3(z1)] };
  }
  /* Caracol: centro en el pie, columna de 0,1 m de radio; sube girando hacia la izquierda (antihorario visto desde arriba) o la derecha.
     El primer peldaño arranca en el ángulo 0 (+X). Paso angular: 22 cm en la línea de paso (60 % del ancho) y ≥ 2,1 m de altura al dar la
     vuelta; si no caben los dos, se ensancha. */
  function planCaracol(d: any, n: number, c: number, H: number, W0: number, s: number) {
    const col = 0.1, aMax = c * 2 * Math.PI / 2.1; let W = W0, rw = col + W * 0.6, a = Math.max(0.22 / rw, 18 * DEG);
    if (a > aMax) { rw = 0.22 / aMax; W = (rw - col) / 0.6; a = aMax; }
    a = Math.min(a, aMax, 32 * DEG); const R = col + W, pts: number[][] = [];
    for (let k = 0; k < 20; k++) { const t = (k / 20) * 2 * Math.PI; pts.push([r3(Math.cos(t) * R), r3(Math.sin(t) * R)]); }
    /* punto (θ, r) = [r cos θ, s · r sen θ]: con s = −1 (izq) el centro queda a la izquierda de quien sube */
    const fin = n * a;
    return { forma: 'caracol', n, c: r3(c), h: r3(a * rw), H: r3(H), W: r3(W), s, R: r3(R), col, paso: a, tramos: [], descansos: [], huellas: [pts], fin: [r3(Math.cos(fin) * (R - 0.1)), r3(s * Math.sin(fin) * (R - 0.1))], angFin: fin, caja: [r3(-R), r3(R), r3(-R), r3(R)] };
  }

  /* ---------- normalizar: impone las reglas y deja n, contrahuella, huella y la caja ---------- */
  function normalizar(d: any) {
    d.v = 2; d.alto = r3(cl(+d.alto || 2.8, 0.15, 30)); d.ancho = r3(cl(+d.ancho || (PRESETS[d.preset] || {}).ancho || 1.0, 0.6, 4));
    if (!['recta', 'L', 'U', 'caracol'].includes(d.forma)) d.forma = 'recta';
    if (d.giro !== 'der') d.giro = 'izq';
    const P = plan(d);
    if (P.forma === 'caracol') d.ancho = r3(P.W);
    d.n = P.n; d.contrahuella = P.c; d.huella = P.h;
    const [x0, x1, z0, z1] = P.caja; d.sx = r3(x1 - x0); d.sz = r3(z1 - z0); d.sy = d.alto; d.origen = 'base';
    return d;
  }
  function desfase(d: any) { const P = plan(d), [x0, x1, z0, z1] = P.caja; return [r3((x0 + x1) / 2), r3((z0 + z1) / 2)]; }
  /* del marco local al mapa y al revés (giroY en grados, como el resto del editor) */
  function aMundo(d: any, pie: number[], [x, z]: number[]) { const g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g); return [r3(pie[0] + x * c + z * s), r3(pie[1] - x * s + z * c)]; }
  function pieDe(d: any) { const [ox, oz] = desfase(d), g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g); return [r3((+d.x || 0) - ox * c - oz * s), r3((+d.z || 0) + ox * s - oz * c)]; }
  function conPie(d: any, pie: number[]) { const [ox, oz] = desfase(d), g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g); d.x = r3(pie[0] + ox * c + oz * s); d.z = r3(pie[1] - ox * s + oz * c); return d; }
  function huellasMundo(d: any) { const P = plan(d), pie = pieDe(d); return P.huellas.map((hh: number[][]) => hh.map((p) => aMundo(d, pie, p))); }

  /* ---------- comodidad (para el revisor y el panel) ---------- */
  function revisar(d: any) {
    const P = plan(d), out: any[] = [], paso = 2 * P.c + P.h;
    if (P.c > 0.19 + 1e-6) out.push({ regla: 'contrahuella', clase: 'error', texto: 'Contrahuella de ' + (P.c * 100).toFixed(1) + ' cm (máx. 19).' });
    if (P.forma !== 'caracol' && (paso < 0.6 - 1e-6 || paso > 0.66 + 1e-6)) out.push({ regla: 'paso', clase: P.h <= 0.25 + 1e-6 || P.h >= 0.32 - 1e-6 ? 'dudoso' : 'error', texto: '2c + h = ' + (paso * 100).toFixed(1) + ' cm (cómodo: 60–66).' });
    for (const tr of P.tramos) if (tr.r > MAX_TRAMO) out.push({ regla: 'tramo', clase: 'error', texto: 'Un tramo de ' + tr.r + ' peldaños (máx. ' + MAX_TRAMO + ').' });
    return out;
  }

  /* ---------- geometría en planta para el solucionador ---------- */
  const resta = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1]];
  /* separación de ejes entre dos polígonos convexos: true si se solapan más de `tol` metros */
  function solapan(A: number[][], B: number[][], tol: number) {
    for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], e = resta(b, a), L = Math.hypot(e[0], e[1]); if (L < 1e-9) continue;
      const nx = -e[1] / L, nz = e[0] / L;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const p of A) { const t = p[0] * nx + p[1] * nz; a0 = Math.min(a0, t); a1 = Math.max(a1, t); }
      for (const p of B) { const t = p[0] * nx + p[1] * nz; b0 = Math.min(b0, t); b1 = Math.max(b1, t); }
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tol) return false;
    }
    return true;
  }
  function dentro(x: number, z: number, pts: number[][]) { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; }
  function distSeg(p: number[], a: number[], b: number[]) { const e = resta(b, a), L2 = e[0] * e[0] + e[1] * e[1]; const t = L2 ? cl(((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]) / L2, 0, 1) : 0; return Math.hypot(p[0] - a[0] - e[0] * t, p[1] - a[1] - e[1] * t); }
  function dentroCerca(x: number, z: number, pts: number[][], tol: number) { if (dentro(x, z, pts)) return true; for (let i = 0; i < pts.length; i++) if (distSeg([x, z], pts[i], pts[(i + 1) % pts.length]) <= tol) return true; return false; }
  /* rectángulo (4 puntos) de una pared u obstáculo: centro, largo, grueso y giro en grados */
  function rectObj(x: number, z: number, sx: number, sz: number, giroY: number) {
    const g = (+giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g);
    return [[-sx / 2, -sz / 2], [sx / 2, -sz / 2], [sx / 2, sz / 2], [-sx / 2, sz / 2]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
  }

  /* Coloca la escalera para que su última huella termine en `E` subiendo en la dirección `dir` (vector en planta). Devuelve los datos. */
  function colocar(base: any, E: number[], dir: number[]) {
    const d = normalizar(Object.assign({}, base)), P = plan(d);
    const angDir = Math.atan2(-dir[1], dir[0]); let angLoc: number, finL: number[];
    if (P.forma === 'caracol') {
      /* sale tangente por el borde: tangente del giro en el último peldaño = (−sen a, s·cos a) */
      const a = P.angFin, t = [-Math.sin(a), P.s * Math.cos(a)]; angLoc = Math.atan2(-t[1], t[0]); finL = P.fin;
    } else { angLoc = Math.atan2(-P.uFin[1], P.uFin[0]); finL = P.fin; }
    d.giroY = r3((angDir - angLoc) / DEG);
    const g = d.giroY * DEG, c = Math.cos(g), s = Math.sin(g);
    const pie = [E[0] - (finL[0] * c + finL[1] * s), E[1] - (-finL[0] * s + finL[1] * c)];
    return conPie(d, pie);
  }

  /* Pegarse a la pared: si un lado de un tramo recto corre paralelo a una pared a menos de 30 cm, la escalera se arrima (solo la recta)
     y ese lado queda «pared». Devuelve { izq, der } con true donde hay pared. */
  function pegar(d: any, obst: any[]) {
    const lados = { izq: false, der: false }; if (!obst || !obst.length || d.forma === 'caracol') return lados;
    const P = plan(d), pie = pieDe(d);
    let mover: number[] | null = null;
    for (const tr of P.tramos) {
      if (tr.t <= 0) continue; const L = tr.t * tr.h, u = tr.u, v = [-u[1], u[0]];
      for (const [lado, sg] of [['izq', -1], ['der', 1]] as [string, number][]) {
        const a = aMundo(d, pie, [tr.o[0] + v[0] * sg * tr.W / 2, tr.o[1] + v[1] * sg * tr.W / 2]);
        const b = aMundo(d, pie, [tr.o[0] + u[0] * L + v[0] * sg * tr.W / 2, tr.o[1] + u[1] * L + v[1] * sg * tr.W / 2]);
        const fuera = resta(aMundo(d, pie, [tr.o[0] + v[0] * sg * (tr.W / 2 + 1), tr.o[1] + v[1] * sg * (tr.W / 2 + 1)]), aMundo(d, pie, [tr.o[0] + v[0] * sg * tr.W / 2, tr.o[1] + v[1] * sg * tr.W / 2]));
        for (const o of obst) {
          if (!o.pared) continue; const R = o.pts;
          /* la cara de la pared más cercana a este lado: distancia de los puntos del lado al rectángulo, en la dirección de fuera */
          let gap = Infinity;
          for (const q of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]) {
            let tMin = Infinity; for (let k = 0; k <= 30; k++) { const t = k * 0.01; if (dentro(q[0] + fuera[0] * t, q[1] + fuera[1] * t, R)) { tMin = t; break; } }
            gap = Math.min(gap, tMin === Infinity ? Infinity : tMin); if (tMin === Infinity) { gap = Infinity; break; }
          }
          if (gap <= 0.3) { (lados as any)[lado] = true; if (P.tramos.length === 1 && gap > 0.005 && !mover) mover = [fuera[0] * gap, fuera[1] * gap]; }
        }
      }
    }
    if (mover) { d.x = r3(d.x + mover[0]); d.z = r3(d.z + mover[1]); }
    return lados;
  }

  /* Solucionador: de la salida S a la llegada E (borde del piso de arriba), con el desnivel ya medido. Prueba las formas que quepan y
     devuelve hasta 4 propuestas válidas ordenadas (la primera es la elegida en «auto»), o el motivo si no cabe nada.
     entorno: { obst: [{ pts, pared, id }] (rectángulos en planta, ya filtrados por altura), piso: puntos del piso donde arranca (opcional) } */
  function proponer(pedido: any, entorno?: any) {
    const env = entorno || {}, S = pedido.S, E = pedido.E, obst = env.obst || [];
    let dir = resta(E, S); const L = Math.hypot(dir[0], dir[1]); dir = L > 0.05 ? [dir[0] / L, dir[1] / L] : [1, 0];
    const preset = PRESETS[pedido.preset] ? pedido.preset : 'madera', pr = PRESETS[preset];
    const base = Object.assign({ v: 2, preset, estructura: pr.estructura, abierta: pr.abierta, color: pr.color, ancho: pr.ancho, y: pedido.y || 0 }, pedido.datos || {}, { alto: pedido.alto });
    const pedida = pedido.forma && pedido.forma !== 'auto' ? pedido.forma : (pr.forma && pr.forma !== 'auto' && !pedido.libre ? pr.forma : 'auto');
    const formas: any[] = [['recta', 'izq', 0], ['L', 'izq', 1], ['L', 'der', 1], ['U', 'izq', 1.6], ['U', 'der', 1.6], ['caracol', 'izq', 2.4]];
    const props: any[] = [], malas: any[] = [];
    for (const [forma, giro, coste0] of formas) {
      const d = colocar(Object.assign({}, base, { forma, giro }), E, dir);
      const hs = huellasMundo(d);
      const choca = obst.find((o: any) => hs.some((hh: number[][]) => solapan(hh, o.pts, 0.03)));
      let fuera = false;
      if (env.piso && env.piso.length >= 3) fuera = hs.some((hh: number[][]) => hh.some(([x, z]) => !dentroCerca(x, z, env.piso, 0.06)));
      const pieW = forma === 'caracol' ? [d.x, d.z] : pieDe(d), corre = Math.hypot(pieW[0] - S[0], pieW[1] - S[1]);
      const nombre = { recta: 'Recta', L: 'En L', U: 'En U', caracol: 'De caracol' }[forma as string] + (forma === 'L' || forma === 'U' ? (giro === 'der' ? ' (gira a la derecha)' : ' (gira a la izquierda)') : '');
      const medidas = r3(d.sx) + ' × ' + r3(d.sz) + ' m';
      const coste = coste0 + (forma === pedida ? -10 : 0) + (base.giro && giro !== base.giro && forma !== 'recta' ? 0.3 : 0) + corre * 0.4;
      const p = { forma, giro, datos: d, nombre, medidas, coste, mueve: r3(corre) };
      if (choca || fuera) malas.push(Object.assign(p, { motivo: choca ? 'choca con ' + (choca.nombre || 'una pared') : 'se sale del piso' })); else props.push(p);
    }
    props.sort((a, b) => a.coste - b.coste);
    for (const p of props) { const lados = pegar(p.datos, obst); p.datos.paredes = lados; }
    if (props.length) return { ok: true, propuestas: props.slice(0, 4), descartadas: malas };
    /* nada cabe: cuánto hace falta frente a lo que hay */
    const minimo = malas.reduce((m: any, p: any) => (!m || p.datos.sx * p.datos.sz < m.datos.sx * m.datos.sz ? p : m), null);
    return { ok: false, propuestas: [], descartadas: malas, motivo: 'No cabe ninguna forma: la más pequeña (' + minimo.nombre + ') necesita ' + minimo.medidas + (minimo.motivo ? ' y ' + minimo.motivo : '') + '. Libera espacio, baja el desnivel o usa un ancho menor.' };
  }

  /* Llegada (informe de Unity del 2026-12-10, punto 9): la última huella tiene que tocar el borde del piso de arriba y quedar a su nivel.
     pisos: [{ id, pts (planta en el mundo), y (cara de arriba) }]. Busca, desde el borde de salida de la escalera y hacia donde sube, un piso
     a menos de 60 cm y con su cara a ±60 cm de la última huella. null si ya llega (≤ 2 cm) o si no hay ninguno; si no,
     { id, hueco, desnivel, datos }: datos = la misma escalera movida lo que falta y con el alto del piso (el solucionador la recoloca con
     colocar, así los peldaños siguen cumpliendo las reglas). Gemela: llegada() de api/app/escalera_plan.py. */
  function llegada(d: any, pisos: any[]) {
    const P = plan(d), pie = pieDe(d), g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g);
    const tl = P.forma === 'caracol' ? [-Math.sin(P.angFin), P.s * Math.cos(P.angFin)] : P.uFin;
    const dir = [tl[0] * c + tl[1] * s, -tl[0] * s + tl[1] * c], F = aMundo(d, pie, P.fin), perp = [-dir[1], dir[0]];
    const ytop = (+d.y || 0) + (+d.alto || 0), m = Math.max(0, P.W / 2 - 0.1);
    const muestras = [F, [F[0] + perp[0] * m, F[1] + perp[1] * m], [F[0] - perp[0] * m, F[1] - perp[1] * m]];
    let mejor: any = null;
    for (const pi of pisos || []) {
      if (!pi || !Array.isArray(pi.pts) || pi.pts.length < 3) continue;
      const dv = r3(+pi.y - ytop); if (!(Math.abs(dv) <= 0.6)) continue;
      const ts = muestras.map((q) => { for (let k = -5; k <= 60; k++) { const t = k / 100; if (dentro(q[0] + dir[0] * t, q[1] + dir[1] * t, pi.pts)) return t; } return null; });
      if (ts[0] == null) continue;
      const hueco = ts[0] > 0.02 ? r3(ts[0]) : 0, nota = hueco + Math.abs(dv);
      if (!mejor || nota < mejor.nota) mejor = { id: pi.id, hueco, desnivel: dv, nota };
    }
    if (!mejor || (mejor.hueco <= 0.02 && Math.abs(mejor.desnivel) <= 0.02)) return null;
    const E = [F[0] + dir[0] * mejor.hueco, F[1] + dir[1] * mejor.hueco];
    const datos = colocar(Object.assign({}, d, { alto: r3((+d.alto || 0) + mejor.desnivel) }), E, dir);
    return { id: mejor.id, hueco: mejor.hueco, desnivel: mejor.desnivel, datos };
  }

  (window as any).OOEscaleraPlan = { PRESETS, ESTRUCTURAS, BARANDAS, FORMAS, MAX_TRAMO, peldanos, plan, normalizar, desfase, aMundo, pieDe, conPie, huellasMundo, revisar, colocar, pegar, proponer, llegada, solapan, dentro, rectObj };
})();
