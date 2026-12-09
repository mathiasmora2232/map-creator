/* Balcón, terraza, pasarela y almena (objeto `balcon`). Comparte las barandas con las escaleras (OOBarandas). window.OOBalcones.
   Datos: variante 'balcon' | 'terraza' | 'pasarela' | 'almena', preset, x, z (origen del marco local), y (base de la losa), giroY,
     puntos (contorno en el marco local), abiertos[i] (el lado i → i+1 lleva baranda), grosor, dy (pasarela: lo que sube de punta a punta),
     muro (id de la pared de la que sale), sinLosa (terraza: solo baranda sobre una losa que ya existe), baranda { estilo, color, alto }.
   - Balcón: clic en una pared. Toma el nivel del piso interior que toca esa pared (o la base de la pared), entra hasta el eje de la pared
     (sin junta), se estira hasta las paredes o pisos que tenga a menos de 60 cm a los lados o delante (cierra los huecos), abre la puerta
     de salida (la ventana que haya pasa a puerta; en una pared de varias plantas, un vano) y pone baranda solo en los lados abiertos.
   - Terraza: clic en un piso, losa o techo plano: baranda (o parapeto) en los bordes que no tienen pared ni otro piso al lado.
   - Pasarela: clic en un borde y clic en otro: une los dos pisos (se pega a los dos bordes), baranda a los dos lados.
   - Almena: clic encima de una pared: merlones y parapeto en su coronación.
   API: OOBalcones.partes(e), desdePared(muroId, punto, opts), terraza(id, opts), pasarela(a, b, opts), almena(muroId, opts), crear(datos, extra). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OOBarandas || !window.OOEscaleras) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, nv = () => E.nuevos();
  const B = window.OOBarandas, H = OOEscaleras._h, { caja, perfil, mul, tras, rotY, tono } = H;
  if (window.OOEntidades && OOEntidades.ESTRUCTURA && !OOEntidades.ESTRUCTURA.includes('balcon')) OOEntidades.ESTRUCTURA.push('balcon');
  A.ICON.balcon = '<path d="M3 11h18M5 11v8M19 11v8M9 11v8M15 11v8M3 19h18M8 11V5h8v6"/>';

  const PRESETS: Record<string, any> = {
    moderno: { n: 'Moderno (vidrio)', losa: '#d8d4cc', grosor: 0.18, baranda: 'vidrio', colorBaranda: '#2f3438', mensulas: false },
    castillo: { n: 'Castillo (piedra)', losa: '#8d8679', grosor: 0.3, baranda: 'almenas', colorBaranda: '#7d776b', mensulas: true },
    clasico: { n: 'Clásico (balaustres)', losa: '#e6e0d4', grosor: 0.2, baranda: 'madera', colorBaranda: '#ece6d9', mensulas: true },
    industrial: { n: 'Industrial', losa: '#7b8186', grosor: 0.1, baranda: 'tubo', colorBaranda: '#2b2f33', mensulas: false },
    madera: { n: 'Madera', losa: '#8a6a4a', grosor: 0.12, baranda: 'madera', colorBaranda: '#6b4426', mensulas: false }
  };
  const VARIANTES = [['balcon', 'Balcón (desde una pared)'], ['terraza', 'Terraza (bordes de un piso o techo)'], ['pasarela', 'Pasarela (une dos bordes)'], ['almena', 'Almenas (encima de un muro)']];
  const preset = (d: any) => PRESETS[d.preset] || PRESETS.moderno;
  const I4 = () => new T.Matrix4();

  /* ---------- dibujo ---------- */
  function partes(e: any) {
    const pr = preset(e), out: any[] = [], g = Math.max(0.03, +e.grosor || pr.grosor), pts: number[][] = Array.isArray(e.puntos) ? e.puntos : [];
    const bd = e.baranda || {}, cfg = { estilo: bd.estilo || pr.baranda, color: bd.color || pr.colorBaranda, alto: +bd.alto || 0, colorMuro: bd.color || pr.colorBaranda };
    if (e.variante === 'almena') { almenas(out, e, pr); return out; }
    if (pts.length < 3) return [{ f: 'b', p: [0, g / 2, 0], s: [1, g, 1], c: pr.losa }];
    const abiertos = pts.map((_: any, i: number) => !!(e.abiertos && e.abiertos[i]));
    if (e.variante === 'pasarela' && Math.abs(+e.dy || 0) > 0.02) { pasarelaInclinada(out, e, pts, g, cfg, pr); return out; }
    if (!e.sinLosa) out.push({ f: 'poly', pts: pts.map((p) => [r3(p[0]), r3(p[1])]), y: 0, grosor: g, c: e.color || pr.losa });
    if (!e.sinLosa && pr.mensulas && e.variante === 'balcon') mensulas(out, e, pts, g, pr);
    if (!e.sinLosa && e.variante === 'pasarela') { /* vigas de borde bajo la losa */
      for (let i = 0; i < pts.length; i++) if (abiertos[i]) { const a = pts[i], b = pts[(i + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); out.push(caja(mul(I4(), tras((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2), rotY(ang)), [0, -0.12, 0], [L, 0.24, 0.12], tono(e.color || pr.losa, 0.8))); }
    }
    if (cfg.estilo !== 'ninguna') B.contorno(out, I4(), pts, e.sinLosa ? 0 : g, abiertos, cfg);
    return out;
  }
  /* ménsulas de piedra o molduradas bajo el borde de la pared (lado 0 del contorno), cada ~1 m */
  function mensulas(out: any[], e: any, pts: number[][], g: number, pr: any) {
    const a = pts[0], b = pts[1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.4) return;
    const F = Math.max(0.3, Math.abs(pts[2][1] - pts[1][1])), salida = Math.min(F * 0.7, 1.2), alto = Math.min(1.0, salida * 1.1);
    const n = Math.max(2, Math.round(L / 1.0) + 1);
    for (let k = 0; k < n; k++) {
      const x = a[0] + (b[0] - a[0]) * (0.08 + 0.84 * k / (n - 1)), zw = a[1];
      const M = mul(I4(), tras(x, 0, zw), rotY(-Math.PI / 2));
      out.push(perfil(M, [[0, 0.001], [salida, 0.001], [salida, -0.12], [salida * 0.35, -alto * 0.75], [0, -alto]], -0.1, 0.1, tono(e.color || pr.losa, 0.85)));
    }
  }
  function pasarelaInclinada(out: any[], e: any, pts: number[][], g: number, cfg: any, pr: any) {
    /* puntos: [[-L/2, -W/2], [L/2, -W/2], [L/2, W/2], [-L/2, W/2]] y sube dy de −X a +X */
    const L = Math.abs(pts[1][0] - pts[0][0]), W = Math.abs(pts[2][1] - pts[1][1]), dy = +e.dy;
    out.push(perfil(I4(), [[-L / 2, 0], [L / 2, dy], [L / 2, dy + g], [-L / 2, g]], -W / 2, W / 2, e.color || pr.losa));
    for (const s of [-1, 1]) {
      const z = s * (W / 2), tr = [{ a: [-L / 2, g, z], b: [L / 2, g + dy, z] }];
      B.ruta(out, I4(), tr, Object.assign({}, cfg, { dentro: [0, -s], prolongar: [false, false] }));
    }
  }
  function almenas(out: any[], e: any, pr: any) {
    const L = Math.max(0.5, +e.sx || 4), t = Math.max(0.2, +e.sz || 0.4), col = (e.baranda && e.baranda.color) || pr.colorBaranda;
    const grueso = t >= 0.8 ? 0.35 : t, zc = t >= 0.8 ? t / 2 - grueso / 2 : 0; /* muro grueso: parapeto en la cara de fuera (+Z) y camino de ronda detrás */
    out.push({ f: 'b', p: [0, 0.5, zc], s: [L, 1.0, grueso], c: col });
    const anchoM = 0.55, hueco = 0.45, n = Math.max(1, Math.floor((L + hueco) / (anchoM + hueco))), sobra = L - (n * anchoM + (n - 1) * hueco);
    for (let k = 0; k < n; k++) { const x = -L / 2 + sobra / 2 + k * (anchoM + hueco) + anchoM / 2; out.push({ f: 'b', p: [x, 1.0 + 0.3, zc], s: [anchoM, 0.6, grueso], c: tono(col, 0.95) }); }
  }

  /* ---------- geometría en planta ---------- */
  const aLocal = (d: any, [x, z]: number[]) => { const g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g), dx = x - d.x, dz = z - d.z; return [dx * c - dz * s, dx * s + dz * c]; };
  const aMundo = (d: any, [x, z]: number[]) => { const g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g); return [d.x + x * c + z * s, d.z - x * s + z * c]; };
  const dentro = (x: number, z: number, pts: number[][]) => window.OOEscaleraPlan.dentro(x, z, pts);
  function rectMuro(dd: any) { return window.OOEscaleraPlan.rectObj(+dd.x || 0, +dd.z || 0, +dd.sx || 1, Math.max(0.05, +dd.sz || 0.15), dd.giroY); }
  /* superficies pisables a la altura y (±tol): pisos, fundaciones, techos planos y otros balcones → polígonos en el mundo */
  function pisosA(y: number, tol: number, excluir?: string) {
    const out: any[] = [];
    for (const o of nv().values()) {
      if (o.id === excluir) continue; const b = tb(o.tipo);
      if (b === 'habitacion' || b === 'fundacion' || (b === 'techo' && (!o.datos.forma || o.datos.forma === 'plano'))) {
        const top = window.OOAnclajes ? OOAnclajes.tope(o.tipo, o.datos) : (+o.datos.y || 0); if (Math.abs(top - y) > tol) continue;
        const hu = window.OOAnclajes ? OOAnclajes.huella(o.tipo, o.datos) : null; if (hu && hu.length >= 3) out.push({ id: o.id, pts: hu, top });
      } else if (b === 'balcon' && o.datos.variante !== 'almena' && !o.datos.sinLosa) {
        const top = (+o.datos.y || 0) + (+o.datos.grosor || 0.2); if (Math.abs(top - y) > tol) continue;
        out.push({ id: o.id, pts: (o.datos.puntos || []).map((p: number[]) => aMundo(o.datos, p)), top });
      }
    }
    return out;
  }
  function murosEntre(y0: number, y1: number, excluir?: string) {
    const out: any[] = [];
    for (const o of nv().values()) { if (o.id === excluir || tb(o.tipo) !== 'muro') continue; const d = o.datos, a = +d.y || 0, b = a + (+d.sy || 2.5); if (b < y0 + 0.05 || a > y1) continue; out.push({ id: o.id, pts: rectMuro(d), d }); }
    return out;
  }
  /* primera t ∈ [0, max] desde p en la dirección v (marco local de d) que cae dentro de algún polígono (del mundo) */
  function alcance(d: any, p: number[], v: number[], max: number, polis: number[][][]) {
    for (let k = 0; k <= Math.round(max / 0.02); k++) { const t = k * 0.02, w = aMundo(d, [p[0] + v[0] * t, p[1] + v[1] * t]); if (polis.some((q) => dentro(w[0], w[1], q))) return t; }
    return null;
  }

  /* Balcón desde una pared: punto = donde se hizo clic (mundo), lado = hacia dónde sale (+1 / −1 respecto a la normal +Z de la pared) */
  function desdePared(muroId: string, punto: number[], opts?: any) {
    const o = nv().get(muroId); if (!o || tb(o.tipo) !== 'muro') return null; const w = o.datos, op = opts || {};
    const pr = PRESETS[op.preset] || PRESETS.moderno, g = (+w.giroY || 0) * DEG, ux = Math.cos(g), uz = -Math.sin(g), t = Math.max(0.05, +w.sz || 0.15);
    const nz = [-uz, ux]; /* normal de la pared (su +Z local en el mapa) */
    const lado = op.lado || (((punto[0] - w.x) * nz[0] + (punto[1] - w.z) * nz[1]) >= 0 ? 1 : -1), n = [nz[0] * lado, nz[1] * lado];
    const L = +w.sx || 3; let u = (punto[0] - w.x) * ux + (punto[1] - w.z) * uz;
    let ancho = Math.min(Math.max(0.8, +op.ancho || 2.4), L), fondo = Math.max(0.6, +op.fondo || 1.2);
    u = Math.max(-L / 2 + ancho / 2, Math.min(L / 2 - ancho / 2, u));
    /* nivel: el piso más alto del otro lado que toca la pared, por debajo de donde se hizo clic (+30 cm); si no hay, la base de la pared */
    const clicY = op.y != null ? +op.y : (+w.y || 0) + Math.min(+w.sy || 2.5, 1.5), dentroP = [w.x + ux * u - n[0] * (t / 2 + 0.35), w.z + uz * u - n[1] * (t / 2 + 0.35)];
    let nivel = +w.y || 0;
    if (op.nivel != null) nivel = +op.nivel;
    else for (const o2 of nv().values()) {
      const b = tb(o2.tipo); if (b !== 'habitacion' && b !== 'fundacion') continue;
      const top = OOAnclajes.tope(o2.tipo, o2.datos), hu = OOAnclajes.huella(o2.tipo, o2.datos); if (!hu || !dentro(dentroP[0], dentroP[1], hu)) continue;
      if (top >= (+w.y || 0) - 0.05 && top <= clicY + 0.3 && top > nivel) nivel = top;
    }
    const gro = Math.max(0.05, +op.grosor || pr.grosor);
    /* marco: origen en el eje de la pared, X a lo largo de la pared, +Z hacia fuera */
    const d: any = { variante: 'balcon', preset: op.preset || 'moderno', x: r3(w.x + ux * u), z: r3(w.z + uz * u), y: r3(nivel - gro), grosor: gro, giroY: r3(Math.atan2(n[0], n[1]) / DEG - 0), muro: muroId };
    /* giroY: el +Z local debe apuntar a n. rotY(θ) lleva +Z a (sen θ, cos θ) → θ = atan2(n.x, n.z) */
    let x0 = -ancho / 2, x1 = ancho / 2, F = fondo + t / 2;
    const muros = murosEntre(nivel, nivel + 1.2, muroId).map((m) => m.pts), pisos = pisosA(nivel, 0.15).map((p) => p.pts);
    const cerr = [true, false, false, false];
    /* lados: una pared a menos de 60 cm → se estira hasta ella y ese lado queda cerrado */
    const ladoX = (sg: number) => { const xs = sg > 0 ? x1 : x0; let mejor: number | null = null; for (const zz of [t / 2 + 0.15, F / 2 + t / 4, F - 0.1]) { const a = alcance(d, [xs, zz], [sg, 0], 0.6, muros); if (a == null) return null; mejor = mejor == null ? a : Math.min(mejor, a); } return mejor; };
    const ad = ladoX(1), ai = ladoX(-1);
    if (ad != null) { x1 += ad; cerr[1] = true; } if (ai != null) { x0 -= ai; cerr[3] = true; }
    /* delante: un piso a la misma altura o una pared a menos de 60 cm → se estira hasta él (cierra la franja abierta entre los dos) */
    let fr: number | null = null; for (const xx of [x0 + 0.15, (x0 + x1) / 2, x1 - 0.15]) { const a = alcance(d, [xx, F], [0, 1], 0.6, pisos.concat(muros)); if (a == null) { fr = null; break; } fr = fr == null ? a : Math.min(fr, a); }
    if (fr != null) { F += fr + (fr > 0 ? 0.05 : 0); cerr[2] = true; }
    d.puntos = [[x0, -t / 2], [x1, -t / 2], [x1, F], [x0, F]].map(([a, b]) => [r3(a), r3(b)]);
    d.abiertos = cerr.map((c) => !c); d.sx = r3(x1 - x0); d.sz = r3(F + t / 2); d.sy = r3(gro + 1.1); d.origen = 'base';
    if (op.baranda) d.baranda = { estilo: op.baranda };
    /* techo o alero encima: aviso si deja menos de 2,1 m */
    let libre: number | null = null; const c0 = aMundo(d, [(x0 + x1) / 2, F / 2]);
    for (const o2 of nv().values()) { if (tb(o2.tipo) !== 'techo') continue; const hu = OOAnclajes.huella(o2.tipo, o2.datos); if (!hu || !dentro(c0[0], c0[1], hu)) continue; const y = +o2.datos.y || 0; if (y > nivel + 0.3 && (libre == null || y - nivel < libre)) libre = y - nivel; }
    return { datos: d, nivel, salida: { muro: muroId, u, nivel, w }, libre, cerrados: cerr };
  }
  /* puerta de salida: la que ya haya en ese tramo de pared se queda; una ventana pasa a puerta; si la pared viene de más abajo, un vano */
  function docsSalida(s: any, ancho: number, estiloPuerta?: string) {
    const docs: any[] = [], w = s.w, g = (+w.giroY || 0) * DEG, ux = Math.cos(g), uz = -Math.sin(g);
    let hay = false, ventana: any = null;
    for (const o of nv().values()) {
      const b = tb(o.tipo); if ((b !== 'puerta' && b !== 'ventana' && b !== 'hueco') || o.datos.muro !== s.muro) continue;
      const u = (o.datos.x - w.x) * ux + (o.datos.z - w.z) * uz; if (Math.abs(u - s.u) > ancho / 2) continue;
      const base = (+w.y || 0) + (b === 'puerta' ? 0 : +o.datos.alfeizar || 0); if (Math.abs(base - s.nivel) < 0.25) { hay = true; break; }
      if (b === 'ventana' && Math.abs((+w.y || 0) + (+o.datos.alfeizar || 0) - s.nivel) < 1.6) ventana = { o, u };
    }
    if (hay) return { docs, que: 'ya había salida' };
    const u = ventana ? ventana.u : s.u, alturaMuro = +w.sy || 2.5, sobre = s.nivel - (+w.y || 0);
    if (ventana) docs.push({ id: ventana.o.docId, data: null });
    const comun: any = { x: r3(w.x + ux * u), z: r3(w.z + uz * u), giroY: +w.giroY || 0, sz: +w.sz || 0.15, muro: s.muro, muro_alto: alturaMuro };
    if (sobre < 0.1) {
      const id = A.nuevoId(); docs.push({ id, data: A.docNuevo(id, 'puerta', Object.assign(comun, { y: +w.y || 0, sx: 0.9, sy: Math.min(2.1, alturaMuro - 0.1), alfeizar: 0, color: '#5d666b', hoja: '#4a555a', estilo: estiloPuerta || 'vidrio_aluminio' }), { props: { nombre: 'Salida al balcón' } }) });
      return { docs, que: ventana ? 'la ventana pasó a puerta' : 'puerta nueva' };
    }
    if (alturaMuro - sobre < 2.0) return { docs, que: 'sin salida: la pared no da para una puerta' };
    const id = A.nuevoId(); docs.push({ id, data: A.docNuevo(id, 'hueco', Object.assign(comun, { y: +w.y || 0, sx: 1.0, sy: 2.1, alfeizar: r3(sobre) }), { props: { nombre: 'Salida al balcón' } }) });
    return { docs, que: ventana ? 'la ventana pasó a vano de salida' : 'vano de salida' };
  }

  /* Terraza: baranda en los bordes abiertos de una losa (los que no tienen pared encima ni otro piso al lado) */
  function terraza(id: string, opts?: any) {
    const o = nv().get(id); if (!o) return null; const b = tb(o.tipo); if (!['habitacion', 'fundacion', 'techo', 'balcon'].includes(b)) return null;
    const op = opts || {}, top = b === 'balcon' ? (+o.datos.y || 0) + (+o.datos.grosor || 0.2) : OOAnclajes.tope(o.tipo, o.datos);
    const hu: number[][] = b === 'balcon' ? (o.datos.puntos || []).map((p: number[]) => aMundo(o.datos, p)) : OOAnclajes.huella(o.tipo, o.datos); if (!hu || hu.length < 3) return null;
    const cx = hu.reduce((s, p) => s + p[0], 0) / hu.length, cz = hu.reduce((s, p) => s + p[1], 0) / hu.length;
    const d: any = { variante: 'terraza', preset: op.preset || 'moderno', x: r3(cx), z: r3(cz), y: r3(top), giroY: 0, sinLosa: true, grosor: 0.05, piso: id };
    d.puntos = hu.map(([x, z]) => [r3(x - cx), r3(z - cz)]);
    const muros = murosEntre(top, top + 0.9).map((m) => m.pts), pisos = pisosA(top, 0.2, id).map((p) => p.pts);
    d.abiertos = d.puntos.map((a: number[], i: number) => {
      const bq = d.puntos[(i + 1) % d.puntos.length], m = [cx + (a[0] + bq[0]) / 2, cz + (a[1] + bq[1]) / 2], L = Math.hypot(bq[0] - a[0], bq[1] - a[1]) || 1;
      const nrm = [(bq[1] - a[1]) / L, -(bq[0] - a[0]) / L]; /* una normal del lado; se prueban los dos sentidos */
      for (const s of [1, -1]) { const p = [m[0] + nrm[0] * 0.04 * s, m[1] + nrm[1] * 0.04 * s]; if (muros.some((q) => dentro(p[0], p[1], q))) return false; }
      /* otro piso al lado (por fuera del polígono) a la misma altura: no es borde */
      for (const s of [1, -1]) { const p = [m[0] + nrm[0] * 0.15 * s, m[1] + nrm[1] * 0.15 * s]; if (!dentro(p[0], p[1], hu) && pisos.some((q) => dentro(p[0], p[1], q))) return false; }
      return true;
    });
    const xs = d.puntos.map((p: number[]) => p[0]), zs = d.puntos.map((p: number[]) => p[1]);
    d.sx = r3(Math.max(...xs) - Math.min(...xs)); d.sz = r3(Math.max(...zs) - Math.min(...zs)); d.sy = 1.1; d.origen = 'base';
    if (op.baranda) d.baranda = { estilo: op.baranda };
    return { datos: d };
  }
  /* Pasarela entre dos puntos (mundo, con su altura): se alarga hasta tocar el borde de los pisos de las dos puntas */
  function pasarela(a: number[], b: number[], opts?: any) {
    const op = opts || {}, pr = PRESETS[op.preset] || PRESETS.moderno, W = Math.max(0.6, +op.ancho || 1.5), gro = Math.max(0.05, +op.grosor || pr.grosor);
    const dx = b[0] - a[0], dz = b[2] - a[2], L0 = Math.hypot(dx, dz); if (L0 < 0.3) return null;
    const ux = dx / L0, uz = dz / L0;
    /* cada punta entra 15 cm en su piso (sin junta) */
    const ext = (p: number[], s: number) => { const ps = pisosA(p[1], 0.2).map((q) => q.pts); let k = 0; while (k < 60) { const x = p[0] - ux * s * 0.02 * k, z = p[2] - uz * s * 0.02 * k; if (!ps.some((q) => dentro(x, z, q))) break; k++; } return Math.max(0, k * 0.02 - 0.15); };
    const ea = ext(a, -1), eb = ext(b, 1);
    const A0 = [a[0] + ux * ea, a[2] + uz * ea], B0 = [b[0] - ux * eb, b[2] - uz * eb], L = Math.max(0.3, Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) + 0.3);
    const dy = r3(b[1] - a[1]);
    const d: any = { variante: 'pasarela', preset: op.preset || 'moderno', x: r3((A0[0] + B0[0]) / 2), z: r3((A0[1] + B0[1]) / 2), y: r3(Math.min(a[1], a[1]) - gro), giroY: r3(Math.atan2(-uz, ux) / DEG), grosor: gro, dy: Math.abs(dy) > 0.02 ? dy : 0 };
    d.puntos = [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(([x, z]) => [r3(x), r3(z)]);
    d.abiertos = [true, false, true, false]; d.sx = r3(L); d.sz = r3(W); d.sy = r3(gro + 1.1 + Math.abs(dy)); d.origen = 'base';
    if (op.baranda) d.baranda = { estilo: op.baranda };
    return { datos: d };
  }
  function almena(muroId: string, opts?: any) {
    const o = nv().get(muroId); if (!o || tb(o.tipo) !== 'muro') return null; const w = o.datos, op = opts || {};
    const d: any = { variante: 'almena', preset: op.preset || 'castillo', x: w.x, z: w.z, y: r3((+w.y || 0) + (+w.sy || 2.5)), giroY: r3((+w.giroY || 0) + (op.lado === -1 ? 180 : 0)), sx: +w.sx || 4, sz: Math.max(0.2, +w.sz || 0.4), sy: 1.6, origen: 'base', muro: muroId };
    if (op.color) d.baranda = { color: op.color };
    return { datos: d };
  }
  /* lado de fuera de una pared en u: el que no tiene piso a la altura de la pared (si los dos o ninguno, +Z) */
  function ladoFuera(w: any, u: number) {
    const g = (+w.giroY || 0) * DEG, ux = Math.cos(g), uz = -Math.sin(g), nz = [-uz, ux], t = Math.max(0.05, +w.sz || 0.15), y0 = +w.y || 0, y1 = y0 + (+w.sy || 2.5);
    const conPiso = (s: number) => { const p = [w.x + ux * u + nz[0] * s * (t / 2 + 0.5), w.z + uz * u + nz[1] * s * (t / 2 + 0.5)]; return [...nv().values()].some((o: any) => { const b = tb(o.tipo); if (b !== 'habitacion' && b !== 'fundacion') return false; const top = OOAnclajes.tope(o.tipo, o.datos); if (top < y0 - 0.05 || top > y1) return false; const hu = OOAnclajes.huella(o.tipo, o.datos); return hu && dentro(p[0], p[1], hu); }); };
    const a = conPiso(1), b = conPiso(-1); return a && !b ? -1 : 1;
  }
  /* pedido del asistente (construir.balcones): { tipo, pared (id), u, lado ('fuera' | 'izq' | 'der'), nivel, ancho, fondo, preset, baranda, piso, desde, hasta }
     → { datos, extra (docs de la puerta), que } o { error }. Mismas reglas que con la herramienta; gemela simple: datos_balcon de plataforma.py */
  function pedido(t: any) {
    const tipo = ['balcon', 'terraza', 'pasarela', 'almena'].includes(t.tipo) ? t.tipo : 'balcon', o: any = { preset: PRESETS[t.preset] ? t.preset : (tipo === 'almena' ? 'castillo' : 'moderno'), ancho: t.ancho, fondo: t.fondo, baranda: t.baranda || undefined, grosor: t.grosor };
    const porId = (v: any) => { const k = String(v || ''); return nv().get(k) || nv().get(k.replace(/^n/, '')); }; /* el id tal cual o con la «n» del editor delante */
    const pared = () => { const m = porId(t.pared); return m && tb(m.tipo) === 'muro' ? m : null; };
    if (tipo === 'balcon' || tipo === 'almena') {
      const m = pared(); if (!m) return { error: '«pared» tiene que ser el id n… de una pared o el número de una pared de esta llamada' }; const w = m.datos;
      const u = Math.max(-(+w.sx || 1) / 2, Math.min((+w.sx || 1) / 2, +t.u || 0)), g = (+w.giroY || 0) * DEG, ux = Math.cos(g), uz = -Math.sin(g);
      const lado = t.lado === 'izq' ? 1 : t.lado === 'der' ? -1 : ladoFuera(w, u);
      if (tipo === 'almena') { const r = almena(m.id, { preset: o.preset, lado }); return r ? { datos: r.datos, extra: [], que: 'almenas' } : { error: 'no se pudo' }; }
      const nz = [-uz, ux], punto = [w.x + ux * u + nz[0] * lado, w.z + uz * u + nz[1] * lado];
      const r = desdePared(m.id, punto, Object.assign(o, { lado, nivel: Number.isFinite(+t.nivel) && t.nivel != null ? +t.nivel : undefined, y: (+w.y || 0) + (+w.sy || 2.5) }));
      if (!r) return { error: 'no se pudo poner el balcón en esa pared' };
      const s = t.puerta === false ? { docs: [], que: 'sin puerta' } : docsSalida(r.salida, r.datos.sx);
      return { datos: r.datos, extra: s.docs, que: s.que, libre: r.libre };
    }
    if (tipo === 'terraza') { const pz = porId(t.piso); const r = pz ? terraza(pz.id, o) : null; return r ? { datos: r.datos, extra: [], que: 'terraza' } : { error: '«piso» tiene que ser el id n… de un piso, losa, fundación o techo plano' }; }
    const P3 = (v: any) => Array.isArray(v) && v.length === 3 && v.every((x: any) => Number.isFinite(+x)) ? v.map(Number) : null, a = P3(t.desde), b = P3(t.hasta);
    if (!a || !b) return { error: 'la pasarela necesita desde y hasta como [x, y, z] (y = cara de arriba de cada piso)' };
    const r = pasarela(a, b, o); return r ? { datos: r.datos, extra: [], que: 'pasarela' } : { error: 'las dos puntas están demasiado cerca' };
  }
  function crear(datos: any, extra?: any[], etiqueta?: string) {
    const id = A.nuevoId(); const nombre = { balcon: 'Balcón', terraza: 'Terraza', pasarela: 'Pasarela', almena: 'Almenas' }[datos.variante as string] || 'Balcón';
    A.guardar([{ id, data: A.docNuevo(id, 'balcon', datos, { props: { nombre } }) }].concat(extra || []), { etiqueta: 'Crear ' + nombre.toLowerCase() });
    return id;
  }

  /* ---------- herramienta ---------- */
  A.params.balcon = Object.assign({ variante: 'balcon', preset: 'moderno', ancho: 2.4, fondo: 1.2, baranda: '' }, (() => { try { return JSON.parse(localStorage.getItem('oo-balcon') || 'null') || {}; } catch (e) { return {}; } })());
  const guardarP = () => { try { localStorage.setItem('oo-balcon', JSON.stringify(A.params.balcon)); } catch (e) { /* sin almacenamiento */ } };
  function herramienta() {
    let primero: any = null;
    const P = () => A.params.balcon, opts = () => ({ preset: P().preset, ancho: P().ancho, fondo: P().fondo, baranda: P().baranda || undefined });
    const muroBajo = (e: any) => { const h = A.pickEvento(e); if (!h || h.key[0] !== 'n') return null; const o = nv().get(h.key.slice(1)); return o && tb(o.tipo) === 'muro' ? { h, o } : null; };
    function calcular(e: any): any {
      const v = P().variante, h = A.pickEvento(e); if (!h) return null;
      if (v === 'balcon') { const m = muroBajo(e); if (!m || Math.abs(m.h.normal.y) > 0.5) return null; return desdePared(m.o.id, [m.h.point.x, m.h.point.z], Object.assign(opts(), { y: m.h.point.y, lado: undefined })); }
      if (v === 'almena') { const m = muroBajo(e); if (!m || m.h.normal.y < 0.5) return null; const w = m.o.datos, g = (+w.giroY || 0) * DEG, nz = [Math.sin(g), Math.cos(g)], cam = A.camP.position; return almena(m.o.id, { preset: P().preset, lado: ((cam.x - w.x) * nz[0] + (cam.z - w.z) * nz[1]) >= 0 ? 1 : -1 }); }
      if (v === 'terraza') { if (h.key[0] !== 'n' || h.normal.y < 0.6) return null; return terraza(h.key.slice(1), opts()); }
      if (v === 'pasarela') { if (h.normal.y < 0.6) return null; const p = [h.point.x, h.point.y, h.point.z]; return primero ? pasarela(primero, p, opts()) : { soloPunto: p }; }
      return null;
    }
    return {
      n: 'Balcón', ic: 'balcon',
      pista: 'Balcón: clic en una pared. Terraza: clic en un piso o techo plano. Pasarela: clic en un borde y clic en el otro. Almenas: clic encima de un muro.',
      opciones: () => { primero = null; },
      move: (e: any) => { const r = calcular(e); if (r && r.datos) { A.mostrarPrevia('balcon', r.datos); A.etqVivas = r.libre != null && r.libre < 2.1 ? [{ p: new V3(r.datos.x, r.nivel + 2.3, r.datos.z), t: 'Alero a ' + A.fmt(r.libre) + ' m' }] : []; } else A.limpiarPrevia(); },
      up: (e: any, mov: number) => {
        if (mov > 6) return; const r = calcular(e); if (!r) { A.pista('Aquí no: ' + { balcon: 'haz clic en la cara de una pared.', terraza: 'haz clic encima de un piso, losa o techo plano.', pasarela: 'haz clic encima de un piso o borde.', almena: 'haz clic encima de un muro.' }[P().variante as string]); return; }
        if (r.soloPunto) { primero = r.soloPunto; A.punto3D(new V3(primero[0], primero[1], primero[2])); A.pista('Ahora clic en el otro borde.'); return; }
        A.limpiarPrevia(); A.etqVivas = []; primero = null;
        let extra: any[] = [], nota = '';
        if (r.salida) { const s = docsSalida(r.salida, r.datos.sx, undefined); extra = s.docs; nota = ' (' + s.que + ')'; }
        const id = crear(r.datos, extra); if (id) A.seleccionar(['n' + id], { sinTab: true });
        A.pista({ balcon: 'Balcón', terraza: 'Terraza', pasarela: 'Pasarela', almena: 'Almenas' }[r.datos.variante as string] + ' listo' + nota + (r.libre != null && r.libre < 2.1 ? '. Ojo: el alero queda a ' + A.fmt(r.libre) + ' m.' : '.'));
      },
      fin: () => { primero = null; A.limpiarPrevia(); A.etqVivas = []; },
      panel: () => {
        const p = P();
        const cards = Object.entries(PRESETS).map(([k, v]: [string, any]) => `<button class="muestra${p.preset === k ? ' on' : ''}" data-balc-preset="${k}" title="${A.esc(v.n)}" style="display:flex;flex-direction:column;align-items:center;gap:2px"><span style="display:block;width:46px;height:30px;border-radius:5px;background:linear-gradient(180deg,${v.colorBaranda} 0 45%,${v.losa} 45% 100%)"></span><span>${A.esc(v.n)}</span></button>`).join('');
        return `<div class="campos">${H.opc('balc', 'variante', 'Qué', p.variante, VARIANTES)}</div><div class="muestras" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${cards}</div><div class="campos">${p.variante === 'balcon' ? H.num('balc', 'ancho', 'Ancho (m)', p.ancho) + H.num('balc', 'fondo', 'Fondo (m)', p.fondo) : p.variante === 'pasarela' ? H.num('balc', 'ancho', 'Ancho (m)', p.ancho) : ''}${p.variante !== 'almena' ? H.opc('balc', 'baranda', 'Baranda', p.baranda || '', [['', 'La del preset']].concat(window.OOEscaleraPlan.BARANDAS)) : ''}</div>`;
      }
    };
  }
  E.agregarHerramientaPropia('balcon', herramienta());
  E.agregarHerramienta('construir', { h: 'balcon', n: 'Balcón, terraza o pasarela' });
  document.addEventListener('click', (e: any) => { const b = e.target.closest && e.target.closest('[data-balc-preset]'); if (!b) return; A.params.balcon.preset = b.dataset.balcPreset; guardarP(); if (A.renderPanel) A.renderPanel(); });
  document.addEventListener('change', (e: any) => {
    const el = e.target; if (!el.dataset) return;
    if (el.dataset.balc) { const k = el.dataset.balc; A.params.balcon[k] = el.type === 'number' ? (parseFloat(el.value) || 0) : el.value; if (k === 'variante' && el.value === 'almena') A.params.balcon.preset = 'castillo'; guardarP(); if (k === 'variante' && A.renderPanel) A.renderPanel(); return; }
    if (el.dataset.balci) { const o = sel(); if (!o) return; const k = el.dataset.balci; const v = el.type === 'number' ? parseFloat(el.value) : el.value; const c: any = {}; if (k === 'estilo' || k === 'color') c.baranda = Object.assign({}, o.datos.baranda || {}, { [k]: v }); else c[k] = v; cambiar(o.id, c); }
  });

  /* ---------- inspector ---------- */
  function sel() { if (A.sel.length !== 1 || A.sel[0][0] !== 'n') return null; const o = nv().get(A.sel[0].slice(1)); return o && tb(o.tipo) === 'balcon' ? o : null; }
  function cambiar(id: string, c: any) { const o = nv().get(id); if (!o) return; const v = o.datos; o.datos = Object.assign({}, v, c); const doc = A.docActualizado(o); o.datos = v; if (doc) A.guardar([doc], { etiqueta: 'Cambiar balcón' }); }
  E.on('panel', () => {
    const o = sel(); const cont = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!o || !cont) return; const d = o.datos, pr = preset(d), bd = d.baranda || {};
    const div = document.createElement('div');
    div.innerHTML = `<details class="sec" open data-sec="balcon"><summary>${A.esc({ balcon: 'Balcón', terraza: 'Terraza', pasarela: 'Pasarela', almena: 'Almenas' }[d.variante as string] || 'Balcón')}</summary><div class="campos">
      ${H.opc('balci', 'preset', 'Preset', d.preset, Object.entries(PRESETS).map(([k, v]: [string, any]) => [k, v.n]))}
      ${d.variante !== 'almena' ? H.opc('balci', 'estilo', 'Baranda', bd.estilo || pr.baranda, window.OOEscaleraPlan.BARANDAS) : ''}
      <label class="campo"><span>Color de la baranda</span><input type="color" data-balci="color" value="${A.esc(bd.color || pr.colorBaranda)}"></label>
      ${d.abiertos ? `<p class="ayuda">Baranda en ${d.abiertos.filter(Boolean).length} de ${d.abiertos.length} lados (los otros tocan una pared u otro piso).</p>` : ''}</div></details>`;
    const ref = cont.querySelector('[data-sec="transform"]'), s = div.firstElementChild as HTMLElement; if (ref && ref.nextSibling) cont.insertBefore(s, ref.nextSibling); else cont.appendChild(s);
  });

  window.OOBalcones = { PRESETS, VARIANTES, partes, desdePared, docsSalida, ladoFuera, terraza, pasarela, almena, crear, pedido };
})();
