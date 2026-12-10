/* Paredes por puntos: cálculo puro, sin navegador ni THREE (se prueba con node: editor/pruebas/prueba_paredes_calc.mjs).
   window.OOParedesCalc. Lo usan paredes.ts (dividir), paredes_puntos.ts (modo Editar puntos de las paredes) y anclajes.ts (puertas y
   ventanas en su pared). Pensado para pasar tal cual a Rust (nucleo/src/operaciones/paredes.rs) con el mismo contrato que calc.rs:

     calcular({calc, …}) → {ok: true, paredes, aberturas, avisos, …} | {ok: false, error}   (nunca lanza)

   - calc 'pared_mover_extremo': {id, datos, cual: 0|1, p: [x, z], aberturas} → paredes [{id, datos}]; las aberturas conservan la distancia
     al extremo que no se mueve (medida a lo largo de la pared, también si es curva).
   - calc 'pared_partir': {id, datos, u (m desde el inicio, a lo largo de la pared) | p: [x, z], ids: [id nuevo], aberturas}
     → paredes [{id, datos}, {id: ids[0], datos}]; una pared curva se parte en dos arcos del mismo círculo. Cada abertura queda en el
     tramo que le toca (campo `muro` y `soporte` al día) y en el mismo sitio del mundo.
   - calc 'pared_curvar': {id, datos, flecha | p: [x, z], aberturas}; la flecha (m, con signo: + hacia la normal
     (sin g, cos g)) se limita a casi media circunferencia; paredes [{id, datos}]. Las aberturas guardan su posición relativa a lo largo de la pared.
   - calc 'pared_quitar_punto': {paredes: [{id, datos}, {id, datos}], aberturas} → paredes [{id, datos}] (la primera, recta, de un
     extremo libre al otro) y quitar: [id de la segunda]; sus aberturas pasan a la que queda.

   Aberturas: [{id, tipo, datos}] (puerta, ventana o hueco con `datos.muro` = id de su pared); se devuelven solo las que cambian, con
   los datos completos. Ids nuevos: los da quien llama. Unidades: metros y grados; giroY gira el marco local con
   [x·c + z·s, −x·s + z·c]; el eje de la pared es su X local y x1, z1, x2, z2 son sus extremos. Redondeo a mm al final. */
(function () {
  'use strict';
  const DEG = Math.PI / 180, MARCO = 0.08, MIN = 0.1, JUNTO = 0.05;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const num = (v: any, d = 0) => (isFinite(+v) && v !== null && v !== '' ? +v : d);
  const tb = (t: any) => String(t || '').split(':')[0];
  const ABERTURAS = ['puerta', 'ventana', 'hueco'];
  const ARTICULO: any = { puerta: 'La puerta', ventana: 'La ventana', hueco: 'El hueco' };
  const clon = (o: any) => JSON.parse(JSON.stringify(o));
  type P2 = number[];

  /* ---------- la pared como segmento (y como arco si tiene curva) ---------- */
  function seg(d: any) {
    const g = num(d.giroY) * DEG, ux = Math.cos(g), uz = -Math.sin(g), L = num(d.sx), x = num(d.x), z = num(d.z);
    return { a: [x - ux * L / 2, z - uz * L / 2], b: [x + ux * L / 2, z + uz * L / 2], ux, uz, L, x, z, g };
  }
  /** flecha válida para una cuerda L (0 si es casi recta) */
  const flechaPara = (f: number, L: number) => { if (!(L > MIN) || !(Math.abs(f) >= 0.01)) return 0; return Math.sign(f) * Math.min(Math.abs(f), L / 2 * 0.98); };
  /** datos con estos extremos (centro, largo, giro y x1…z2); la curva se conserva si cabe */
  function desdeExtremos(d: any, a: P2, b: P2, curva?: number) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), n = Object.assign({}, d);
    n.x = (a[0] + b[0]) / 2; n.z = (a[1] + b[1]) / 2; n.sx = Math.max(0.05, L); n.giroY = Math.atan2(-dz, dx) / DEG;
    const f = flechaPara(curva == null ? num(d.curva) : curva, n.sx); if (f) n.curva = f; else delete n.curva;
    return n;
  }
  function redondear(d: any) {
    const n = Object.assign({}, d); for (const k of ['x', 'y', 'z', 'sx', 'sy', 'sz', 'giroY', 'curva']) if (n[k] != null) n[k] = r3(+n[k]);
    const g = num(n.giroY) * DEG, L = num(n.sx) / 2;
    n.x1 = r3(n.x - Math.cos(g) * L); n.z1 = r3(n.z + Math.sin(g) * L); n.x2 = r3(n.x + Math.cos(g) * L); n.z2 = r3(n.z - Math.sin(g) * L);
    return n;
  }
  /** arco de la pared curva en su marco local (centro del círculo en (0, zc)); null si es recta */
  function arco(d: any) {
    const L = num(d.sx), f = flechaPara(num(d.curva), L); if (!f) return null;
    const af = Math.abs(f), R = (L * L / 4 + f * f) / (2 * af), sg = Math.sign(f), zc = sg * (af - R), th = Math.asin(Math.min(1, L / 2 / R));
    return { R, sg, zc, th, f };
  }
  const aMundo = (d: any, lx: number, lz: number): P2 => { const g = num(d.giroY) * DEG, c = Math.cos(g), s = Math.sin(g); return [num(d.x) + lx * c + lz * s, num(d.z) - lx * s + lz * c]; };
  const aLocal = (d: any, X: number, Z: number): P2 => { const g = num(d.giroY) * DEG, c = Math.cos(g), s = Math.sin(g), dx = X - num(d.x), dz = Z - num(d.z); return [dx * c - dz * s, dx * s + dz * c]; };
  /** largo real (a lo largo del arco si es curva) */
  function largo(d: any) { const ar = arco(d); return ar ? 2 * ar.R * ar.th : num(d.sx); }
  /** coordenada s (m a lo largo de la pared, 0 = centro) de un punto del mundo */
  function sDe(d: any, X: number, Z: number) {
    const [lx, lz] = aLocal(d, X, Z), ar = arco(d); if (!ar) return lx;
    return ar.R * cl(Math.atan2(lx, ar.sg * (lz - ar.zc)), -ar.th, ar.th);
  }
  /** punto del mundo y giro (de la tangente) en la coordenada s */
  function enS(d: any, s: number) {
    const ar = arco(d); if (!ar) { const p = aMundo(d, s, 0); return { x: p[0], z: p[1], giro: num(d.giroY) }; }
    const ph = s / ar.R, p = aMundo(d, ar.R * Math.sin(ph), ar.zc + ar.sg * ar.R * Math.cos(ph));
    return { x: p[0], z: p[1], giro: num(d.giroY) + Math.atan2(ar.sg * Math.sin(ph), Math.cos(ph)) / DEG };
  }
  const medioAncho = (b: string, x: any) => (b === 'hueco' ? Math.max(0.05, num(x.sx, 1)) / 2 : num(x.sx, 0.9) / 2 + MARCO);
  const normAng = (g: number) => { let v = ((g % 360) + 360) % 360; if (v > 180) v -= 360; return r3(v); };

  /** pone una abertura sobre su pared en la coordenada s (o donde esté): dentro de su largo y de su alto, mirando como la pared */
  function pegar(W: any, b: string, x0: any, s?: number) {
    const x = Object.assign({}, x0), avisos: string[] = [], Lr = largo(W);
    let u = s == null ? sDe(W, num(x.x), num(x.z)) : s; const lim = Lr / 2 - medioAncho(b, x) - 0.02;
    if (lim < 0) {
      const max = r3(Lr - 0.04 - (b === 'hueco' ? 0 : 2 * MARCO));
      if (max >= 0.3) { x.sx = max; avisos.push((ARTICULO[b] || 'La abertura') + ' no cabía en su pared (' + r3(Lr) + ' m): se estrechó a ' + max + ' m.'); }
      else avisos.push((ARTICULO[b] || 'La abertura') + ' no cabe en su pared (' + r3(Lr) + ' m).');
      u = 0;
    } else u = cl(u, -lim, lim);
    const p = enS(W, u); x.x = r3(p.x); x.z = r3(p.z); x.y = r3(num(W.y)); x.sz = r3(num(W.sz, 0.2)); x.muro_alto = r3(num(W.sy, 2.6));
    const dg = (num(x.giroY) - p.giro) * DEG; if (Math.abs(Math.sin(dg)) > 0.02) x.giroY = normAng(Math.cos(dg) >= 0 ? p.giro : p.giro + 180); /* mira como la pared (o al revés, si ya lo hacía) */
    const alto = num(W.sy, 2.6), al = b === 'puerta' ? 0 : num(x.alfeizar), techoH = alto - al - (b === 'hueco' ? 0 : MARCO + 0.02);
    if (num(x.sy) > techoH + 1e-3) { avisos.push((ARTICULO[b] || 'La abertura') + ' era más alta que su pared: se ajustó a ' + r3(Math.max(0.3, techoH)) + ' m.'); x.sy = r3(Math.max(0.3, techoH)); }
    return { datos: x, avisos };
  }
  /** la pared pasó de Wo a Wn: la abertura conserva su distancia al extremo que no se movió (al centro si se movió entera) */
  function reubicar(Wo: any, Wn: any, b: string, x: any) {
    const so = seg(Wo), sn = seg(Wn), Lo = largo(Wo), Ln = largo(Wn), s = sDe(Wo, num(x.x), num(x.z));
    const fijoIni = Math.hypot(so.a[0] - sn.a[0], so.a[1] - sn.a[1]) < 0.003, fijoFin = Math.hypot(so.b[0] - sn.b[0], so.b[1] - sn.b[1]) < 0.003;
    let sN = s;
    if (Math.abs(Lo - Ln) > 1e-4) { if (fijoIni && !fijoFin) sN = s + Lo / 2 - Ln / 2; else if (fijoFin && !fijoIni) sN = s - Lo / 2 + Ln / 2; else if (fijoIni && fijoFin) sN = s * Ln / (Lo || 1); }
    const r = pegar(Wn, b, x, sN);
    const lim = Ln / 2 - medioAncho(b, x) - 0.02; if (lim >= 0 && Math.abs(sN) > lim + 1e-6) r.avisos.push((ARTICULO[b] || 'La abertura') + ' se corrió para seguir dentro de la pared.');
    return r;
  }
  const cambia = (a: any, b: any) => JSON.stringify(a) !== JSON.stringify(b);
  const deLaPared = (abs: any[], id: any) => (Array.isArray(abs) ? abs : []).filter((a: any) => a && a.datos && ABERTURAS.includes(tb(a.tipo)) && a.datos.muro === id);

  /* ---------- operaciones ---------- */
  function moverExtremo(x: any) {
    const d = x.datos, s = seg(d), p = x.p; if (!Array.isArray(p) || !isFinite(+p[0]) || !isFinite(+p[1])) return { ok: false, error: 'Falta el punto nuevo (p: [x, z]).' };
    const cual = +x.cual === 1 ? 1 : 0, otro = cual === 0 ? s.b : s.a;
    if (Math.hypot(p[0] - otro[0], p[1] - otro[1]) < MIN) return { ok: false, error: 'La pared quedaría de menos de 10 cm.' };
    const n = cual === 0 ? desdeExtremos(d, p, s.b) : desdeExtremos(d, s.a, p), avisos: string[] = [], abs: any[] = [];
    for (const a of deLaPared(x.aberturas, x.id)) { const r = reubicar(d, n, tb(a.tipo), a.datos); avisos.push(...r.avisos); if (cambia(r.datos, a.datos)) abs.push({ id: a.id, tipo: a.tipo, datos: r.datos }); }
    return { ok: true, paredes: [{ id: x.id, datos: redondear(n) }], aberturas: abs, avisos };
  }

  function partir(x: any) {
    const d = x.datos, Lr = largo(d), nid = Array.isArray(x.ids) ? x.ids[0] : null;
    if (nid == null) return { ok: false, error: 'Falta el id de la pared nueva (ids: [id]).' };
    let sc: number; // coordenada s del corte (0 = centro)
    if (Array.isArray(x.p)) sc = sDe(d, +x.p[0], +x.p[1]); else if (isFinite(+x.u)) sc = +x.u - Lr / 2; else sc = 0;
    if (sc < -Lr / 2 + MIN || sc > Lr / 2 - MIN) return { ok: false, error: 'Demasiado cerca de un extremo: el punto nuevo tiene que quedar a más de 10 cm.' };
    const propias = deLaPared(x.aberturas, x.id).map((a: any) => ({ a, s: sDe(d, num(a.datos.x), num(a.datos.z)), h: medioAncho(tb(a.tipo), a.datos) }));
    const dentro = propias.find(q => Math.abs(q.s - sc) < q.h + 0.02);
    if (dentro) return { ok: false, error: 'Ahí hay ' + (ARTICULO[tb(dentro.a.tipo)] || 'una abertura').toLowerCase() + ': parte la pared a un lado.' };
    const ar = arco(d), ini = enS(d, -Lr / 2), cor = enS(d, sc), fin = enS(d, Lr / 2);
    const f = (ds: number) => (ar ? ar.sg * ar.R * (1 - Math.cos(ds / ar.R / 2)) : 0);
    const d1 = desdeExtremos(d, [ini.x, ini.z], [cor.x, cor.z], f(sc + Lr / 2)), d2 = desdeExtremos(d, [cor.x, cor.z], [fin.x, fin.z], f(Lr / 2 - sc));
    const abs: any[] = [], avisos: string[] = [];
    for (const q of propias) {
      const segunda = q.s > sc, W = segunda ? d2 : d1, s = segunda ? q.s - (sc + (Lr / 2 - sc) / 2) : q.s - (sc - (sc + Lr / 2) / 2);
      const r = pegar(W, tb(q.a.tipo), q.a.datos, s); avisos.push(...r.avisos);
      if (segunda) { r.datos.muro = nid; r.datos.soporte = { tipo: 'pared', id: nid }; }
      if (cambia(r.datos, q.a.datos)) abs.push({ id: q.a.id, tipo: q.a.tipo, datos: r.datos });
    }
    return { ok: true, paredes: [{ id: x.id, datos: redondear(d1) }, { id: nid, datos: redondear(d2) }], aberturas: abs, avisos, largos: [r3(sc + Lr / 2), r3(Lr / 2 - sc)] };
  }

  function curvar(x: any) {
    const d = x.datos, s = seg(d); let f: number;
    if (Array.isArray(x.p)) f = (+x.p[0] - s.x) * -s.uz + (+x.p[1] - s.z) * s.ux; else f = num(x.flecha);
    const n = Object.assign({}, d), ff = flechaPara(f, s.L); if (ff) n.curva = ff; else delete n.curva;
    const Lo = largo(d), Ln = largo(n), abs: any[] = [], avisos: string[] = [];
    for (const a of deLaPared(x.aberturas, x.id)) { const so = sDe(d, num(a.datos.x), num(a.datos.z)), r = pegar(n, tb(a.tipo), a.datos, so * Ln / (Lo || 1)); avisos.push(...r.avisos); if (cambia(r.datos, a.datos)) abs.push({ id: a.id, tipo: a.tipo, datos: r.datos }); }
    const ar = arco(n);
    return { ok: true, paredes: [{ id: x.id, datos: redondear(n) }], aberturas: abs, avisos, flecha: r3(ff), radio: ar ? r3(ar.R) : null, largo: r3(Ln) };
  }

  function quitarPunto(x: any) {
    const ps = Array.isArray(x.paredes) ? x.paredes : []; if (ps.length !== 2) return { ok: false, error: 'Quitar un punto une dos paredes: pasa las dos (paredes: [{id, datos}, {id, datos}]).' };
    const [P1, P2] = ps, s1 = seg(P1.datos), s2 = seg(P2.datos); let par: any = null;
    for (const [c1, f1] of [[s1.a, s1.b], [s1.b, s1.a]]) for (const [c2, f2] of [[s2.a, s2.b], [s2.b, s2.a]]) if (!par && Math.hypot(c1[0] - c2[0], c1[1] - c2[1]) < JUNTO) par = { comun: c1, a: f1, b: f2, primero: c1 === s1.b };
    if (!par) return { ok: false, error: 'Las dos paredes tienen que compartir ese punto.' };
    if (Math.abs(num(P1.datos.y) - num(P2.datos.y)) > 0.3) return { ok: false, error: 'Las paredes están a distinta altura.' };
    const a = par.primero ? par.a : par.b, b = par.primero ? par.b : par.a; // conserva el sentido de la primera
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < MIN) return { ok: false, error: 'La pared que queda mediría menos de 10 cm.' };
    const n = desdeExtremos(P1.datos, a, b, 0), abs: any[] = [], avisos: string[] = [];
    for (const [P, ab] of [[P1, deLaPared(x.aberturas, P1.id)], [P2, deLaPared(x.aberturas, P2.id)]] as any[]) for (const q of ab) {
      const w = enS(P.datos, sDe(P.datos, num(q.datos.x), num(q.datos.z))), r = pegar(n, tb(q.tipo), Object.assign({}, q.datos, { x: w.x, z: w.z })); avisos.push(...r.avisos);
      if (P === P2) { r.datos.muro = P1.id; r.datos.soporte = { tipo: 'pared', id: P1.id }; }
      if (cambia(r.datos, q.datos)) abs.push({ id: q.id, tipo: q.tipo, datos: r.datos });
    }
    return { ok: true, paredes: [{ id: P1.id, datos: redondear(n) }], quitar: [P2.id], aberturas: abs, avisos, punto: par.comun.map(r3) };
  }

  const OPS: any = { pared_mover_extremo: moverExtremo, pared_partir: partir, pared_curvar: curvar, pared_quitar_punto: quitarPunto };
  function calcular(x: any) {
    try {
      if (!x || !OPS[x.calc]) return { ok: false, error: 'Cálculo desconocido: ' + (x && x.calc) + '.' };
      if (x.calc !== 'pared_quitar_punto' && (!x.datos || typeof x.datos !== 'object')) return { ok: false, error: 'Faltan los datos de la pared.' };
      return OPS[x.calc](clon(x));
    } catch (e: any) { return { ok: false, error: 'No se pudo calcular: ' + (e && e.message) }; }
  }

  (window as any).OOParedesCalc = { calcular, seg, desdeExtremos, redondear, arco, largo, sDe, enS, pegar, reubicar, flechaPara };
})();
