/* Prototipo del modelo de escalera nuevo (para las capturas del diseño). Sin THREE: devuelve un plan (tramos y descansos) y piezas.
   Marco: Y arriba, la escalera sale del origen hacia +X; izquierda = -Z. */
const r3 = (v) => Math.round(v * 1000) / 1000;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const izqDe = (d) => [d[1], -d[0]];

/* ---------- plan: peldaños, tramos, descansos ---------- */
export function planear(p) {
  const H = p.alto, cmax = p.contrahuellaMax || 0.18;
  const n = Math.max(2, Math.ceil(H / cmax - 1e-6)), c = H / n;
  const h = p.huella || Math.max(0.25, Math.min(0.32, 0.63 - 2 * c));
  const W = p.ancho || 1.0, s = p.giro === 'der' ? -1 : 1, ojo = p.ojo ?? 0.12;
  const tramos = [];
  if (p.forma === 'L' || p.forma === 'U') { const n1 = Math.ceil(n / 2); tramos.push(n1, n - n1); }
  else if (n > 16 && p.descanso !== false) { const n1 = Math.ceil(n / 2); tramos.push(n1, n - n1); }
  else tramos.push(n);
  let o = [0, 0], d = [1, 0], y = 0; const seg = [];
  tramos.forEach((nt, i) => {
    seg.push({ k: 'tramo', o, d, y0: y, n: nt, c, h, W }); o = add(o, d, (nt - 1) * h); y += nt * c;
    if (i === tramos.length - 1) return;
    const L = izqDe(d);
    if (p.forma === 'L') { seg.push({ k: 'descanso', tipo: 'L', o, d, s, y, W }); o = add(add(o, d, W / 2), L, s * W / 2); d = [L[0] * s, L[1] * s]; }
    else if (p.forma === 'U') { seg.push({ k: 'descanso', tipo: 'U', o, d, s, y, W, ojo }); o = add(add(o, d, 0), L, s * (W + ojo)); d = [-d[0], -d[1]]; }
    else { const Ld = Math.max(W, 1.0); seg.push({ k: 'descanso', tipo: 'recto', o, d, y, W, Ld }); o = add(o, d, Ld); }
  });
  return { n, c: r3(c), h: r3(h), W, seg, comodidad: r3(2 * c + h) };
}

/* bordes izquierdo y derecho del recorrido (puntos [x, y, z] a la altura de pisar; post = esquina con poste) */
export function bordes(plan, met = 0.05) {
  const izq = [], der = [];
  for (const g of plan.seg) {
    const L = izqDe(g.d), hw = g.W / 2 - met;
    if (g.k === 'tramo') {
      const fin = add(g.o, g.d, (g.n - 1) * g.h);
      for (const [lst, sg] of [[izq, 1], [der, -1]]) {
        const a = add(g.o, L, sg * hw), b = add(fin, L, sg * hw);
        lst.push({ p: [a[0], g.y0 + g.c, a[1]], ini: true, tramo: g });
        lst.push({ p: [b[0], g.y0 + g.n * g.c, b[1]], fin: true, tramo: g });
      }
    } else if (g.tipo === 'recto') {
      for (const [lst, sg] of [[izq, 1], [der, -1]]) { const a = add(add(g.o, g.d, g.Ld), L, sg * hw); lst.push({ p: [a[0], g.y, a[1]], post: false }); }
    } else {
      const s = g.s, ext = g.tipo === 'L' ? g.W : 0; /* lado exterior: -s */
      const lstExt = s > 0 ? der : izq, sgE = -s;
      const far = add(g.o, g.d, g.W - met);
      if (g.tipo === 'L') {
        const c1 = add(far, L, sgE * hw); lstExt.push({ p: [c1[0], g.y, c1[1]], post: true });
      } else {
        const c1 = add(far, L, sgE * hw), c2 = add(far, L, s * (g.W / 2 + g.ojo + g.W - met));
        lstExt.push({ p: [c1[0], g.y, c1[1]], post: true }); lstExt.push({ p: [c2[0], g.y, c2[1]], post: true });
      }
    }
  }
  return { izq, der };
}

/* ---------- piezas ---------- */
export function piezas(plan, est) {
  const out = [], P = (o) => out.push(o);
  const caja = (c, s, rot, mat) => P({ t: 'caja', c, s, rot, mat });
  const barra = (a, b, r, mat, cuad) => P({ t: 'barra', a, b, r, mat, cuad });
  const bola = (c, r, mat) => P({ t: 'bola', c, r, mat });
  const prisma = (o, u, pts, gros, mat) => P({ t: 'prisma', o, u, pts, gros, mat }); /* polígono [s, y] en el plano vertical (o, u), grueso hacia los dos lados */
  const ang = (d) => Math.atan2(-d[1], d[0]);
  const M = est.mat;
  /* peldaños y estructura */
  for (const g of plan.seg) {
    const L = izqDe(g.d), rot = ang(g.d);
    if (g.k === 'tramo') {
      const nar = est.nariz ?? 0.025;
      for (let k = 0; k < g.n - 1; k++) {
        const yT = g.y0 + (k + 1) * g.c, cx = add(g.o, g.d, k * g.h + g.h / 2);
        if (est.estructura === 'macizo') continue;
        const e = est.grosorHuella || 0.04, ext = est.estructura === 'volado' ? 0 : 0.01;
        const m = add(cx, g.d, -nar / 2);
        caja([m[0], yT - e / 2, m[1]], [g.h + nar, e, g.W - (est.estructura === 'zancas' ? 0.08 : 0) + ext], rot, M.huella);
        if (est.estructura === 'metal') { const b = add(cx, g.d, -g.h / 2 - nar + 0.003); caja([b[0], yT - 0.03, b[1]], [0.006, 0.06, g.W - 0.02], rot, M.huella); }
        if (est.contrahuella === 'cerrada') { const b = add(cx, g.d, -g.h / 2 + 0.012); caja([b[0], yT - e - (g.c - e) / 2, b[1]], [0.02, g.c - e, g.W - 0.09], rot, M.contra || M.huella); }
      }
      if (est.contrahuella === 'cerrada') { const b = add(g.o, g.d, (g.n - 1) * g.h + 0.012); const yT = g.y0 + g.n * g.c; caja([b[0], yT - (g.c) / 2 - 0.02, b[1]], [0.02, g.c - 0.04, g.W - 0.09], rot, M.contra || M.huella); }
      const len = (g.n - 1) * g.h;
      if (est.estructura === 'macizo') {
        /* perfil dentado con losa inclinada (garganta 15 cm) o macizo hasta el suelo */
        const pts = [[0, g.y0]]; for (let k = 0; k < g.n; k++) { pts.push([k * g.h, g.y0 + (k + 1) * g.c]); if (k < g.n - 1) pts.push([(k + 1) * g.h, g.y0 + (k + 1) * g.c]); }
        if (est.hastaSuelo || g.y0 < 0.01) { pts.push([len, 0]); pts.push([0, 0]); }
        else { const t = 0.16 / Math.cos(Math.atan(g.c / g.h)); pts.push([len, g.y0 + g.n * g.c - t - g.c]); pts.push([0, g.y0 - t]); }
        prisma(g.o, g.d, pts, g.W / 2, M.huella);
        if (est.narizMarcada) for (let k = 0; k < g.n - 1; k++) { const m = add(g.o, g.d, k * g.h + 0.01); caja([m[0], g.y0 + (k + 1) * g.c - 0.012, m[1]], [0.03, 0.025, g.W + 0.004], rot, M.nariz); }
      }
      if (est.estructura === 'zancas' || est.estructura === 'metal') {
        const alto = est.estructura === 'metal' ? 0.25 : 0.28, gro = est.estructura === 'metal' ? 0.012 : 0.045, hw = g.W / 2 - gro / 2;
        const tg = g.c / g.h, ab = alto / Math.cos(Math.atan(tg)), top = (s) => g.y0 + g.c + s * tg + 0.05, bot = (s) => top(s) - ab;
        const s0 = -g.h * 0.75, s1 = len + 0.03;
        let pts = [[s0, Math.max(g.y0, bot(s0))], [s0, top(s0)], [s1, top(s1)], [s1, bot(s1)]];
        if (bot(s0) < g.y0) { const sx = s0 + (g.y0 - bot(s0)) / tg; pts = [[s0, g.y0], [s0, top(s0)], [s1, top(s1)], [s1, bot(s1)], [sx, g.y0]]; }
        for (const sg of [-1, 1]) prisma(add(g.o, L, sg * hw), g.d, pts, gro / 2, M.zanca);
      }
      if (est.estructura === 'central') {
        const tg = g.c / g.h; const a = add(g.o, g.d, -0.1), b = add(g.o, g.d, len + 0.05);
        barra([a[0], g.y0 + g.c - 0.12 - 0.1 * tg, a[1]], [b[0], g.y0 + g.n * g.c - 0.12, b[1]], 0.16, M.zanca, true);
        for (let k = 0; k < g.n - 1; k++) { const m = add(g.o, g.d, k * g.h + g.h / 2); caja([m[0], g.y0 + (k + 1) * g.c - 0.06, m[1]], [0.06, 0.06, 0.6], rot, M.zanca); }
      }
      if (est.estructura === 'volado') { /* pletina oculta en la pared: nada; sombra de anclaje */ }
    } else {
      /* descanso */
      const poly = g.tipo === 'recto' ? [add(g.o, L, g.W / 2), add(g.o, L, -g.W / 2), add(add(g.o, g.d, g.Ld), L, -g.W / 2), add(add(g.o, g.d, g.Ld), L, g.W / 2)]
        : g.tipo === 'L' ? [add(g.o, L, -g.s * g.W / 2), add(g.o, L, g.s * g.W / 2), add(add(g.o, g.d, g.W), L, g.s * g.W / 2), add(add(g.o, g.d, g.W), L, -g.s * g.W / 2)]
        : [add(g.o, L, -g.s * g.W / 2), add(g.o, L, g.s * (g.W * 1.5 + g.ojo)), add(add(g.o, g.d, g.W), L, g.s * (g.W * 1.5 + g.ojo)), add(add(g.o, g.d, g.W), L, -g.s * g.W / 2)];
      const e = est.estructura === 'macizo' ? (est.hastaSuelo ? g.y : 0.18) : est.estructura === 'metal' ? 0.012 : (est.grosorHuella || 0.04) + 0.02;
      P({ t: 'losa', poly, y0: g.y - e, y1: g.y, mat: M.huella });
      if (est.estructura !== 'macizo' || !est.hastaSuelo) { /* pilares bajo el descanso */
        const cx = poly.reduce((s, q) => s + q[0], 0) / 4, cz = poly.reduce((s, q) => s + q[1], 0) / 4;
        for (const q of poly) { const pq = [q[0] + (cx - q[0]) * 0.08, q[1] + (cz - q[1]) * 0.08]; const r = est.estructura === 'metal' ? 0.08 : 0.1; caja([pq[0], (g.y - e) / 2, pq[1]], [r, g.y - e, r], ang(g.d), M.zanca || M.huella); }
        if (est.estructura === 'metal' || est.estructura === 'zancas') for (let i = 0; i < 4; i++) { const a = poly[i], b = poly[(i + 1) % 4]; barra([a[0], g.y - e - 0.06, a[1]], [b[0], g.y - e - 0.06, b[1]], 0.12, M.zanca, true); }
      }
    }
  }
  /* barandas */
  const bs = bordes(plan, est.metidoBaranda ?? 0.05);
  for (const [lado, lst] of [['izq', bs.izq], ['der', bs.der]]) {
    const b = est.baranda[lado]; if (!b || b === 'ninguna') continue;
    baranda(out, lst, b, est);
  }
  for (const [lado, lst] of [['izq', bs.izq], ['der', bs.der]]) if (est.pasamanosPared === lado) pasamanosPared(out, lst, est, lado, plan);
  return out;
}

const HR = 0.9;
function pasamanosPared(out, lst, est, lado, plan) {
  const sg = lado === 'izq' ? 1 : -1, M = est.mat;
  const met = est.metidoBaranda ?? 0.05, k0 = met - 0.075; /* el pasamanos queda a 7,5 cm de la cara de la pared */
  const pts = lst.map((q, i) => { const g = q.tramo || (lst[i - 1] && lst[i - 1].tramo) || plan.seg[0], L = izqDe(g.d); return [q.p[0] + L[0] * sg * k0, q.p[1] + HR, q.p[2] + L[1] * sg * k0]; });
  for (let i = 0; i < pts.length - 1; i++) out.push({ t: 'barra', a: pts[i], b: pts[i + 1], r: 0.045, mat: M.pasamanos });
  pts.forEach((p) => out.push({ t: 'bola', c: p, r: 0.0225, mat: M.pasamanos }));
  for (let i = 0; i < pts.length - 1; i++) { const n = Math.max(2, Math.ceil(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]) / 1.1) + 1);
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, p = pts[i].map((v, j) => v + (pts[i + 1][j] - v) * t), g = lst[i].tramo || plan.seg[0], L = izqDe(g.d);
      out.push({ t: 'barra', a: [p[0], p[1] - 0.02, p[2]], b: [p[0], p[1] - 0.06, p[2]], r: 0.014, mat: M.pasamanos }); out.push({ t: 'barra', a: [p[0], p[1] - 0.06, p[2]], b: [p[0] + L[0] * sg * 0.075, p[1] - 0.06, p[2] + L[1] * sg * 0.075], r: 0.014, mat: M.pasamanos });
      out.push({ t: 'barra', a: [p[0] + L[0] * sg * 0.075, p[1] - 0.06, p[2] + L[1] * sg * 0.075], b: [p[0] + L[0] * sg * 0.085, p[1] - 0.06, p[2] + L[1] * sg * 0.085], r: 0.06, mat: M.pasamanos }); } }
}

export function barandaPublica(out, lst, tipo, est) { return baranda(out, lst, tipo, est); }
function baranda(out, lst, tipo, est) {
  const M = est.mat, P = (o) => out.push(o);
  const top = lst.map((q) => [q.p[0], q.p[1] + HR, q.p[2]]);
  const seg = (i) => [lst[i], lst[i + 1]];
  const lerp = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
  /* pasamanos continuo con uniones redondeadas */
  const rail = (pts, r, mat, cuad) => { for (let i = 0; i < pts.length - 1; i++) P({ t: 'barra', a: pts[i], b: pts[i + 1], r, mat, cuad }); if (!cuad) pts.forEach((p) => P({ t: 'bola', c: p, r: r / 2, mat })); };
  /* remate: prolonga 30 cm en horizontal en los extremos (salvo con poste de arranque) */
  const ext = (pts, largo) => { const a = pts[0], b = pts[1], dx = a[0] - b[0], dz = a[2] - b[2], l = Math.hypot(dx, dz) || 1; const z = pts[pts.length - 1], y = pts[pts.length - 2], ex = z[0] - y[0], ez = z[2] - y[2], le = Math.hypot(ex, ez) || 1;
    return [[a[0] + dx / l * largo, a[1], a[2] + dz / l * largo], ...pts, [z[0] + ex / le * largo, z[1], z[2] + ez / le * largo]]; };
  const postes = () => lst.map((q, i) => ({ q, i })).filter(({ q, i }) => i === 0 || i === lst.length - 1 || q.post || (q.fin && lst[i + 1] && lst[i + 1].post === undefined && false));
  const yPisa = (q0, q1, t) => { /* altura de la huella bajo el punto t del tramo (escalonada) */
    const g = q0.tramo; if (!g || !q1.tramo || q0.tramo !== q1.tramo) return lerp(q0.p, q1.p, t)[1];
    const k = Math.min(g.n - 2, Math.max(0, Math.floor(t * (g.n - 1)))); return g.y0 + (k + 1) * g.c; };
  if (tipo === 'madera') {
    const pts = top; rail(pts.map((p) => [p[0], p[1], p[2]]), 0.065, M.pasamanos, true);
    for (const { q } of postes()) { const y0 = q.p[1] - (q.ini ? 0 : 0); P({ t: 'caja', c: [q.p[0], y0 + (HR + 0.12) / 2, q.p[2]], s: [0.09, HR + 0.12, 0.09], rot: 0, mat: M.poste }); P({ t: 'caja', c: [q.p[0], y0 + HR + 0.14, q.p[2]], s: [0.11, 0.04, 0.11], rot: 0, mat: M.poste }); }
    balaustres(out, lst, 0.035, M.balaustre, true, yPisa, 0.11, 0.06);
  } else if (tipo === 'barrotes') {
    const pts = ext(top, 0.3); rail(pts, 0.042, M.pasamanos);
    remate(out, pts, 0.042, M.pasamanos);
    rail(lst.map((q) => [q.p[0], q.p[1] + 0.1, q.p[2]]), 0.03, M.metal, true);
    for (const { q } of postes()) P({ t: 'barra', a: [q.p[0], q.p[1], q.p[2]], b: [q.p[0], q.p[1] + HR, q.p[2]], r: 0.04, mat: M.metal, cuad: true });
    balaustres(out, lst, 0.014, M.metal, false, (q0, q1, t) => lerp(q0.p, q1.p, t)[1] + 0.1, 0.11, 0.03);
  } else if (tipo === 'vidrio') {
    for (let i = 0; i < lst.length - 1; i++) { const [a, b] = seg(i); const la = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]); if (la < 0.05) continue;
      const u = [(b.p[0] - a.p[0]) / la, (b.p[2] - a.p[2]) / la], gap = 0.02;
      P({ t: 'prisma', o: [a.p[0], a.p[2]], u, pts: [[gap, a.p[1] - 0.06], [la - gap, b.p[1] - 0.06], [la - gap, b.p[1] + HR - 0.03], [gap, a.p[1] + HR - 0.03]], gros: 0.006, mat: M.vidrio});
      P({ t: 'prisma', o: [a.p[0], a.p[2]], u, pts: [[0, a.p[1] - 0.1], [la, b.p[1] - 0.1], [la, b.p[1] - 0.02], [0, a.p[1] - 0.02]], gros: 0.025, mat: M.metal}); /* perfil de base */
    }
    const pts = ext(top, 0.0); rail(pts, 0.04, M.pasamanos, true);
  } else if (tipo === 'cables') {
    const pts = ext(top, 0.3); rail(pts, 0.042, M.pasamanos); remate(out, pts, 0.042, M.pasamanos);
    for (let i = 0; i < lst.length - 1; i++) { const [a, b] = seg(i), la = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]), n = Math.max(1, Math.ceil(la / 1.1));
      for (let k = 0; k <= n; k++) { if (k === 0 && i > 0) continue; const p = lerp(a.p, b.p, k / n); P({ t: 'barra', a: [p[0], p[1], p[2]], b: [p[0], p[1] + HR - 0.02, p[2]], r: 0.045, mat: M.metal, cuad: true }); }
      for (let y = 0.1; y < HR - 0.06; y += 0.08) P({ t: 'barra', a: [a.p[0], a.p[1] + y, a.p[2]], b: [b.p[0], b.p[1] + y, b.p[2]], r: 0.005, mat: M.cable });
    }
  } else if (tipo === 'muro') {
    for (let i = 0; i < lst.length - 1; i++) { const [a, b] = seg(i); const la = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]); if (la < 0.05) continue;
      const u = [(b.p[0] - a.p[0]) / la, (b.p[2] - a.p[2]) / la], g0 = a.tramo ? a.tramo.y0 : a.p[1];
      const bajo = (est.hastaSuelo || g0 < 0.01) ? 0 : Math.min(a.p[1], b.p[1]) - 0.4;
      P({ t: 'prisma', o: [a.p[0], a.p[2]], u, pts: [[-0.05, bajo], [la + 0.05, bajo], [la + 0.05, b.p[1] + HR - 0.05], [-0.05, a.p[1] + HR - 0.05]], gros: 0.075, mat: M.muro});
      P({ t: 'prisma', o: [a.p[0], a.p[2]], u, pts: [[-0.08, a.p[1] + HR - 0.05], [la + 0.08, b.p[1] + HR - 0.05], [la + 0.08, b.p[1] + HR], [-0.08, a.p[1] + HR]], gros: 0.1, mat: M.remate});
    }
  }
}
function remate(out, pts, r, mat) { /* extremos que bajan y se curvan (no cortados) */
  for (const [a, b] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) { const q = [a[0], a[1] - 0.12, a[2]]; out.push({ t: 'barra', a, b: q, r, mat }); out.push({ t: 'bola', c: q, r: r / 2, mat }); void b; }
}
function balaustres(out, lst, r, mat, cuad, yPisa, paso, deTop) {
  for (let i = 0; i < lst.length - 1; i++) {
    const a = lst[i], b = lst[i + 1], la = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]); if (la < 0.1) continue;
    const g = a.tramo && b.tramo === a.tramo ? a.tramo : null;
    const ts = []; if (g) { for (let k = 0; k < g.n - 1; k++) { ts.push((k + 0.25) / (g.n - 1)); ts.push((k + 0.75) / (g.n - 1)); } }
    else { const n = Math.max(1, Math.round(la / paso)); for (let k = 1; k < n; k++) ts.push(k / n); }
    for (const t of ts) { const x = a.p[0] + (b.p[0] - a.p[0]) * t, z = a.p[2] + (b.p[2] - a.p[2]) * t, yr = a.p[1] + (b.p[1] - a.p[1]) * t + HR - deTop;
      const y0 = g ? (() => { const k = Math.min(g.n - 2, Math.floor(t * (g.n - 1))); return g.y0 + (k + 1) * g.c; })() : yPisa(a, b, t);
      out.push({ t: 'barra', a: [x, y0, z], b: [x, yr, z], r, mat, cuad }); }
  }
}

/* ---------- balcón (y terraza, pasarela, almena): losa pegada a la pared, bordes abiertos con baranda o parapeto ---------- */
export function balcon(b) {
  /* marco: la pared es el plano x = 0, el balcón sale hacia +X; ancho a lo largo de Z; y = nivel del piso interior */
  const W = b.ancho, F = b.fondo, y = b.y, e = b.grosor || 0.18, met = 0.05, M = b.est.mat, out = [];
  out.push({ t: 'losa', poly: [[0, -W / 2], [F, -W / 2], [F, W / 2], [0, W / 2]], y0: y - e, y1: y, mat: M.losa || M.huella });
  if (b.mensulas) for (let z = -W / 2 + 0.4; z <= W / 2 - 0.39; z += (W - 0.8) / Math.max(1, Math.round((W - 0.8) / 1.2))) /* ménsulas de piedra */
    out.push({ t: 'prisma', o: [0, z], u: [1, 0], pts: [[0, y - e], [F * 0.75, y - e], [F * 0.75, y - e - 0.12], [0.12, y - e - 0.55], [0, y - e - 0.55]], gros: 0.09, mat: M.mensula || M.losa });
  const lst = [[met, -W / 2 + met], [F - met, -W / 2 + met], [F - met, W / 2 - met], [met, W / 2 - met]].map((q, i) => ({ p: [q[0], y, q[1]], post: true, extremo: i === 0 || i === 3 }));
  const est = Object.assign({}, b.est, { hastaSuelo: false });
  if (b.est.baranda === 'almenas') almenas(out, lst, M, y);
  else balconBaranda(out, lst, b.est.baranda, est);
  return out;
}
function balconBaranda(out, lst, tipo, est) { const plan = { seg: [] }; void plan; return barandaPublica(out, lst, tipo, est); }
function almenas(out, lst, M, y) {
  for (let i = 0; i < lst.length - 1; i++) { const a = lst[i].p, b = lst[i + 1].p, la = Math.hypot(b[0] - a[0], b[2] - a[2]), u = [(b[0] - a[0]) / la, (b[2] - a[2]) / la];
    out.push({ t: 'prisma', o: [a[0], a[2]], u, pts: [[-0.15, y - 0.2], [la + 0.15, y - 0.2], [la + 0.15, y + 0.95], [-0.15, y + 0.95]], gros: 0.15, mat: M.muro });
    const n = Math.max(1, Math.round(la / 1.0)); for (let k = 0; k < n; k++) { const s0 = la * k / n + 0.05, s1 = s0 + la / n * 0.5;
      out.push({ t: 'prisma', o: [a[0], a[2]], u, pts: [[s0, y + 0.95], [s1, y + 0.95], [s1, y + 1.45], [s0, y + 1.45]], gros: 0.15, mat: M.muro }); }
    out.push({ t: 'prisma', o: [a[0], a[2]], u, pts: [[-0.2, y + 0.9], [la + 0.2, y + 0.9], [la + 0.2, y + 0.97], [-0.2, y + 0.97]], gros: 0.19, mat: M.remate }); }
}
