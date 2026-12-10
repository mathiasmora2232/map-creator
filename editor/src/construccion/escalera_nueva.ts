/* Escalera nueva (objeto `escalera` con `v: 2`): dibujo, herramienta, asas e inspector. Las cuentas están en escalera_plan.ts
   (OOEscaleraPlan) y las barandas en barandas_sistema.ts (OOBarandas). Las escaleras viejas (sin `v`) se siguen dibujando con
   escaleras.ts y sus módulos; el inspector de una vieja ofrece «Pasar a la escalera nueva».

   Herramienta Construir → Escalera:
   1. Se elige un preset (tarjetas) y, si se quiere, la forma (auto = la que quepa).
   2. Clic en la salida y clic en la llegada. Si la llegada es un piso, una plataforma o una losa más alta, el desnivel sale de ahí y la
      escalera termina justo en su borde (o donde se hizo clic, si se sale desde debajo de esa losa). Si no, sube la altura del panel.
   3. El solucionador prueba recta, L, U y caracol contra las paredes y el piso de salida. Si la pedida cabe, se crea; si no, aparecen
      tarjetas con las que caben (con vista previa al pasar el ratón); si no cabe ninguna, explica cuánto espacio hace falta.
   Nunca se crea una escalera imposible: normalizar impone contrahuella, huella, tramos de ≤ 16 y anchos mínimos.
   Asas: salida (mover), llegada (girar; en la recta, estirar dentro de 25–32 cm de huella), ancho, descanso (L/U: dónde gira) y alto.
   API: OOEscaleraNueva.maneja(d), crear(datos), proponer(pedido), entorno(y0, alto, pisoId), deVieja(d), partes, huellas. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OOEscaleras || !window.OOEscaleraPlan || !window.OOBarandas) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, nv = () => E.nuevos();
  const PL = window.OOEscaleraPlan, B = window.OOBarandas, H = OOEscaleras._h;
  const { caja, barra, perfil, mul, tras, rotY, tono } = H;
  const PRESETS = PL.PRESETS;

  const maneja = (d: any) => !!d && +d.v === 2;
  const preset = (d: any) => PRESETS[d.preset] || PRESETS.madera;

  /* baranda de un lado: la del dato, o la del preset; si el lado está contra una pared, lo que el preset pone en la pared */
  function barandaDe(d: any, lado: 'izq' | 'der') {
    const pr = preset(d), dl = d.baranda && d.baranda[lado];
    if (dl && dl.estilo) return { estilo: dl.estilo, color: dl.color || pr.colorBaranda, alto: +dl.alto || 0 };
    if (d.paredes && d.paredes[lado]) return { estilo: pr.pared || 'ninguna', color: pr.colorBaranda, alto: 0 };
    return { estilo: d.alto < 0.45 ? 'ninguna' : pr.baranda, color: pr.colorBaranda, alto: +pr.altoBaranda || 0 };
  }

  /* ---------- dibujo ---------- */
  function partes(e: any, col: string, M0: any) {
    const d = PL.normalizar(Object.assign({}, e)), P = PL.plan(d), pr = preset(d), out: any[] = [];
    const est = d.estructura || pr.estructura || 'maciza', abierta = d.abierta == null ? !!pr.abierta : !!d.abierta;
    const c0 = d.color || col || pr.color, ce = d.colorEstructura || pr.colorEstructura || tono(c0, 0.75), cc = d.colorContra || pr.colorContra || tono(c0, 1.08);
    if (P.forma === 'caracol') { caracol(out, d, P, c0, ce); return out; }
    const W = P.W, c = P.c, h = P.h;
    const lm = (M: any) => M.toArray();
    for (const tr of P.tramos) {
      if (tr.t <= 0) continue;
      const Mt = mul(M0.clone(), tras(tr.o[0], 0, tr.o[1]), rotY(Math.atan2(-tr.u[1], tr.u[0])));
      const y0 = tr.y0, t = tr.t, L = t * h, nariz = 0.025;
      if (est === 'rellena' || est === 'maciza') {
        const pts: number[][] = [[0, est === 'rellena' ? 0 : Math.max(0, y0 - 0.18)]];
        for (let k = 0; k < t; k++) { const x = k * h, top = y0 + (k + 1) * c; pts.push([x, top - 0.035], [x - nariz, top - 0.035], [x - nariz, top]); pts.push([x + h, top]); }
        if (est === 'rellena') pts.push([L, 0]);
        else {
          const yb = y0 + t * c - 0.2, pend = c / h; pts.push([L, yb]);
          const xb = L - (yb - Math.max(0, y0 - 0.18)) / pend; if (xb > 0) pts.push([xb, Math.max(0, y0 - 0.18)]);
        }
        pts[0][0] = Math.min(pts[0][0], 0); if (pts.length > 1 && pts[1][0] === 0 && pts[0][1] > pts[1][1]) pts[0][1] = pts[1][1];
        out.push(perfil(Mt, pts, -W / 2, W / 2, c0));
      } else {
        const g = est === 'volada' ? 0.08 : est === 'metal' ? 0.03 : 0.045;
        for (let k = 0; k < t; k++) {
          const top = y0 + (k + 1) * c;
          out.push(caja(Mt, [k * h + h / 2 - nariz / 2, top - g / 2, 0], [h + nariz, g, est === 'zancas' || est === 'metal' ? W - 0.02 : W], c0));
          if (!abierta && c - g > 0.02) out.push(caja(Mt, [k * h + 0.012, top - g - (c - g) / 2, 0], [0.02, c - g, W - 0.06], cc));
          if (est === 'metal') out.push(caja(Mt, [k * h + h / 2, top - g - 0.015, 0], [h * 0.8, 0.03, 0.04], ce)); /* refuerzo bajo la chapa */
        }
        /* zancas: perfil inclinado bajo los peldaños (de lado), a ras de las narices */
        const zanca = (z: number, grueso: number, canto: number, bajar: number) => {
          const yIni = y0 + c - bajar, yFin = y0 + t * c - bajar, pend = c / h;
          const pts = [[-nariz, y0], [-nariz, Math.min(yIni + 0.04, y0 + c + 0.04)], [Math.max(0, L - h), yFin + 0.04], [L, yFin + 0.04], [L, yFin - canto]];
          const xb = L - (yFin - canto - y0) / pend; pts.push(xb > 0 ? [xb, y0] : [0, yFin - canto - L * pend]);
          if (xb <= 0) pts.push([-nariz, yFin - canto - L * pend]);
          out.push(perfil(Mt, pts, z - grueso / 2, z + grueso / 2, ce));
        };
        if (est === 'zancas') for (const z of [-W / 2 + 0.025, W / 2 - 0.025]) zanca(z, 0.05, 0.26, 0);
        else if (est === 'metal') for (const z of [-W / 2 + 0.01, W / 2 - 0.01]) zanca(z, 0.02, 0.22, 0);
        else if (est === 'zanca_central') zanca(0, 0.2, 0.22, g + 0.01);
        else if (est === 'volada') { /* pletina empotrada del lado de la pared (o del izquierdo) */
          const lado = d.paredes && d.paredes.der ? 1 : -1; out.push(perfil(Mt, [[0, y0 + c - 0.1], [Math.max(0, L - h), y0 + t * c - 0.1], [L, y0 + t * c - 0.1], [L, y0 + t * c - 0.02], [Math.max(0, L - h), y0 + t * c - 0.02], [0, y0 + c - 0.02]], lado * W / 2 - 0.01, lado * W / 2 + 0.01, ce));
        }
        if (y0 > 0.05 && est !== 'volada') out.push(caja(Mt, [0.05, y0 / 2, 0], [0.08, y0, Math.min(0.3, W)], ce)); /* apoyo bajo el arranque de un tramo alto */
      }
    }
    /* descansos: losa (maciza hasta el suelo o con pilares) */
    for (const ds of P.descansos) {
      const gro = est === 'rellena' ? ds.y : est === 'maciza' ? Math.min(ds.y, 0.2) : est === 'metal' ? 0.05 : 0.1;
      out.push({ f: 'poly', pts: ds.pts.map((p: number[]) => [r3(p[0]), r3(p[1])]), y: r3(ds.y - gro), grosor: Math.max(0.02, gro), c: c0, lm: lm(M0) });
      if (est !== 'rellena' && ds.y - gro > 0.3) for (const p of esquinasAfuera(ds, P)) out.push(caja(M0, [p[0], (ds.y - gro) / 2, p[1]], [0.1, ds.y - gro, 0.1], ce));
    }
    /* barandas por lado: rutas continuas que pasan por los descansos */
    for (const lado of ['izq', 'der'] as const) {
      const bd = barandaDe(d, lado); if (bd.estilo === 'ninguna') continue;
      const rt = rutaLado(P, lado === 'izq' ? -1 : 1);
      const cfg = { estilo: bd.estilo, color: bd.color, alto: bd.alto || 0, pasamanos: est === 'rellena' && bd.estilo === 'muro' ? pr.pasamanos : (pr.pasamanosColor || undefined), dentro: rt.dentro, prolongar: [true, true], escalon: true };
      B.ruta(out, M0, rt.tramos, cfg);
    }
    return out;
  }
  /* esquinas de un descanso que no tocan ningún tramo (para los pilares) */
  function esquinasAfuera(ds: any, P: any) {
    const ins = 0.06, cx = ds.pts.reduce((s: number, p: number[]) => s + p[0], 0) / 4, cz = ds.pts.reduce((s: number, p: number[]) => s + p[1], 0) / 4;
    return ds.pts.map((p: number[]) => { const dx = cx - p[0], dz = cz - p[1], L = Math.hypot(dx, dz) || 1; return [p[0] + dx / L * ins * 1.4, p[1] + dz / L * ins * 1.4]; })
      .filter((p: number[]) => !P.tramos.some((tr: any) => tr.t > 0 && PL.dentro(p[0], p[1], ensanchar(rectT(tr), 0.02))));
  }
  const rectT = (tr: any) => { const u = tr.u, v = [-u[1], u[0]], L = tr.t * tr.h, W = tr.W; return [[0, -W / 2], [L, -W / 2], [L, W / 2], [0, W / 2]].map(([l, w]) => [tr.o[0] + u[0] * l + v[0] * w, tr.o[1] + u[1] * l + v[1] * w]); };
  const ensanchar = (pts: number[][], m: number) => { const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length; return pts.map(([x, z]) => { const dx = x - cx, dz = z - cz, L = Math.hypot(dx, dz) || 1; return [x + dx / L * m, z + dz / L * m]; }); };

  /* Ruta de la baranda de un lado (σ = −1 izquierda, 1 derecha) en el marco del pie: tramos inclinados por la línea de narices y lados
     planos de los descansos (en la L y la U el lado de fuera rodea el descanso; el de dentro cruza el ojo de la U). */
  function rutaLado(P: any, sg: number) {
    const e = P.W / 2 - 0.05, tramos: any[] = [], c = P.c, h = P.h;
    const pt = (o: number[], u: number[], l: number, w: number, y: number) => { const v = [-u[1], u[0]]; return [o[0] + u[0] * l + v[0] * w, y, o[1] + u[1] * l + v[1] * w]; };
    const unir = (a: number[], b: number[], base?: any) => { const ult = tramos[tramos.length - 1]; if (ult && Math.hypot(ult.b[0] - a[0], ult.b[2] - a[2]) + Math.abs(ult.b[1] - a[1]) > 1e-3) tramos.push({ a: ult.b, b: a }); if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 1e-3 || Math.abs(b[1] - a[1]) > 1e-3) tramos.push({ a, b, base }); };
    P.tramos.forEach((tr: any, i: number) => {
      const ult = i === P.tramos.length - 1, y0 = tr.y0;
      if (tr.t > 0) {
        /* de la primera a la última nariz; en los tramos con descanso, hasta el borde del descanso (sigue la pendiente) */
        const xFin = ult ? (tr.t - 1) * h : tr.t * h, yFin = ult ? y0 + tr.t * c : y0 + (tr.t + 1) * c;
        const a = pt(tr.o, tr.u, 0, sg * e, y0 + c), b = tr.t === 1 && ult ? pt(tr.o, tr.u, h * 0.9, sg * e, y0 + c) : pt(tr.o, tr.u, xFin, sg * e, yFin);
        unir(a, b, (f: number) => { const x = f * Math.max(xFin, 0); const k = Math.min(tr.t - 1, Math.floor(x / h + 1e-6)); return y0 + (k + 1) * c; });
      }
      const ds = P.descansos[i]; if (!ds || ult) return;
      const p = [tr.o[0] + tr.u[0] * tr.t * h, tr.o[1] + tr.u[1] * tr.t * h], u = tr.u, y = ds.y;
      if (ds.tipo === 'recto') { const Ld = Math.hypot(ds.pts[1][0] - ds.pts[0][0], ds.pts[1][1] - ds.pts[0][1]); unir(pt(p, u, 0, sg * e, y), pt(p, u, Ld, sg * e, y)); }
      else if (ds.tipo === 'L') {
        if (sg === ds.s) unir(pt(p, u, 0, sg * e, y), pt(p, u, P.W / 2 - e, sg * e, y)); /* dentro: la esquina */
        else { const far = P.W / 2 + e; unir(pt(p, u, 0, sg * e, y), pt(p, u, far, sg * e, y)); unir(pt(p, u, far, sg * e, y), pt(p, u, far, ds.s * e, y)); unir(pt(p, u, far, ds.s * e, y), pt(p, u, P.W / 2, ds.s * e, y)); }
      } else {
        const off = P.W + ds.ojo;
        if (sg === ds.s) { if (ds.ojo > 0.04) unir(pt(p, u, 0, sg * e, y), pt(p, u, 0, ds.s * (off - e), y)); }
        else { const far = P.W / 2 + e; unir(pt(p, u, 0, sg * e, y), pt(p, u, far, sg * e, y)); unir(pt(p, u, far, sg * e, y), pt(p, u, far, ds.s * (off + e), y)); unir(pt(p, u, far, ds.s * (off + e), y), pt(p, u, 0, ds.s * (off + e), y)); }
      }
    });
    /* «dentro» = hacia el eje del primer tramo */
    const u0 = P.tramos[0].u, v0 = [-u0[1], u0[0]];
    return { tramos, dentro: [-v0[0] * sg, -v0[1] * sg] };
  }
  /* caracol: columna, peldaños en abanico, baranda exterior en hélice con un barrote por peldaño */
  function caracol(out: any[], d: any, P: any, c0: string, ce: string) {
    const s = P.s, R = P.R, col = P.col, a = P.paso, c = P.c, n = P.n, ab = 0.9, gro = d.estructura === 'metal' ? 0.04 : 0.06;
    const pto = (th: number, r: number) => [r3(Math.cos(th) * r), r3(s * Math.sin(th) * r)];
    out.push({ f: 'c', p: [0, (P.H + ab) / 2, 0], s: [col * 2, P.H + ab, col * 2], c: ce });
    const bd = barandaDe(d, 'der'), bc = bd.color || '#2b2f33';
    let prev: number[] | null = null;
    for (let k = 0; k < n; k++) {
      const a0 = k * a, a1 = (k + 1) * a, y = (k + 1) * c, sub = Math.max(3, Math.round(a / (6 * DEG)));
      const pts: number[][] = []; for (let i = 0; i <= sub; i++) pts.push(pto(a0 + (a1 - a0) * i / sub, R)); pts.push(pto(a1, col * 0.9), pto(a0, col * 0.9));
      out.push({ f: 'poly', pts, y: r3(y - gro), grosor: gro, c: c0 });
      if (bd.estilo !== 'ninguna') {
        const m = (a0 + a1) / 2, p = pto(m, R - 0.05), top = [p[0], y + ab, p[1]];
        out.push(barra(new T.Matrix4(), [p[0], y, p[1]], top, 0.018, bc));
        if (prev) out.push(barra(new T.Matrix4(), prev, top, 0.05, bc));
        prev = top;
      }
    }
  }
  function huellas(d: any, w: any) { return PL.plan(d).huellas.map((hh: number[][]) => hh.map(w)); }
  function caja_(d: any) { return PL.normalizar(d); }
  function desfase(d: any) { return PL.desfase(d); }

  /* ---------- entorno para el solucionador ---------- */
  function entorno(y0: number, alto: number, pisoId?: string | null, excluir?: string | null) {
    const obst: any[] = [];
    for (const o of nv().values()) {
      if (o.id === excluir) continue; const b = tb(o.tipo), dd = o.datos;
      if (b === 'muro') {
        const ya = +dd.y || 0, yb = ya + (+dd.sy || 2.5); if (yb < y0 + 0.3 || ya > y0 + alto - 0.1) continue;
        obst.push({ pts: PL.rectObj(+dd.x || 0, +dd.z || 0, +dd.sx || 1, Math.max(0.05, +dd.sz || 0.15), dd.giroY), pared: true, id: o.id, nombre: (o.props && o.props.nombre) || 'una pared' });
      } else if (b === 'escalera' || b === 'rampa') {
        try { for (const hh of OOEscaleras.huellas(o.tipo, dd)) obst.push({ pts: hh, id: o.id, nombre: 'otra escalera' }); } catch (err) { /* sin huella */ }
      }
    }
    let piso = null;
    if (pisoId) { const o = nv().get(pisoId); if (o && window.OOAnclajes) { const hu = OOAnclajes.huella(o.tipo, o.datos); if (hu && hu.length >= 3) piso = hu; } }
    return { obst, piso };
  }
  /* huella en planta de lo clicado arriba (piso, plataforma, fundación o la caja de cualquier objeto) */
  function huellaDe(key: string) {
    if (key && key[0] === 'n') { const o = nv().get(key.slice(1)); if (o && window.OOAnclajes) { const hu = OOAnclajes.huella(o.tipo, o.datos); if (hu && hu.length >= 3) return hu; } }
    const bx = A.cajaEntidad(key); if (!bx || bx.isEmpty()) return null;
    return [[bx.min.x, bx.min.z], [bx.max.x, bx.min.z], [bx.max.x, bx.max.z], [bx.min.x, bx.max.z]];
  }
  /* donde el segmento S→Q entra en el polígono (si S está fuera); si no, Q */
  function borde(S: number[], Q: number[], pol: number[][] | null) {
    if (!pol || PL.dentro(S[0], S[1], pol)) return Q;
    let tMin = 1;
    for (let i = 0; i < pol.length; i++) {
      const a = pol[i], b = pol[(i + 1) % pol.length], rx = Q[0] - S[0], rz = Q[1] - S[1], sx = b[0] - a[0], sz = b[1] - a[1], den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) continue;
      const t = ((a[0] - S[0]) * sz - (a[1] - S[1]) * sx) / den, u = ((a[0] - S[0]) * rz - (a[1] - S[1]) * rx) / den;
      if (t > 1e-4 && t <= 1 && u >= -1e-6 && u <= 1 + 1e-6) tMin = Math.min(tMin, t);
    }
    return [r3(S[0] + (Q[0] - S[0]) * tMin), r3(S[1] + (Q[1] - S[1]) * tMin)];
  }
  /* datos de partida de una escalera con un preset (los de la herramienta si no se da): estructura, colores, ancho y baranda */
  function datosPedido(presetK?: string, deHerramienta?: boolean) {
    const P = A.params.escalera2, k = PRESETS[presetK as string] ? presetK as string : (PRESETS[P.preset] ? P.preset : 'madera'), pr = PRESETS[k];
    const d: any = { v: 2, preset: k, estructura: pr.estructura, abierta: pr.abierta, color: pr.color, ancho: pr.ancho };
    if (deHerramienta) { if (+P.ancho > 0) d.ancho = +P.ancho; if (P.baranda) d.baranda = { izq: { estilo: P.baranda }, der: { estilo: P.baranda } }; }
    return d;
  }
  /* pedido: { S, E, y, alto, preset, forma, datos?, obst?, pisoId?, excluir?, deHerramienta? } */
  function proponer(pedido: any) {
    const env = entorno(pedido.y || 0, pedido.alto, pedido.pisoId || null, pedido.excluir || null);
    if (Array.isArray(pedido.obst)) env.obst.push(...pedido.obst);
    return PL.proponer(Object.assign({}, pedido, { datos: Object.assign(datosPedido(pedido.preset, pedido.deHerramienta), pedido.datos || {}) }), env);
  }
  /* pisos a los que puede llegar una escalera: losas de habitaciones, fundaciones, techos planos y balcones (planta exacta y cara de arriba) */
  function pisosLlegada(excluir?: string | null) {
    const out: any[] = [];
    if (!window.OOAnclajes) return out;
    for (const o of nv().values()) {
      if (o.id === excluir) continue; const b = tb(o.tipo), d = o.datos;
      if (!(b === 'habitacion' || b === 'fundacion' || b === 'balcon' || (b === 'techo' && (!d.forma || d.forma === 'plano')))) continue;
      const hu = OOAnclajes.huella(o.tipo, d); if (!hu || hu.length < 3) continue;
      /* cara de arriba donde se pisa (la misma de revisor_obra.ts y de pisos_llegada en espacio.py) */
      const y = b === 'techo' ? (+d.y || 0) + (d.grosor != null && isFinite(+d.grosor) ? +d.grosor : 0.15) : b === 'balcon' ? (+d.y || 0) + (+d.grosor || 0.2) : OOAnclajes.tope(o.tipo, d);
      out.push({ id: o.id, pts: hu, y, nombre: (o.props && o.props.nombre) || A.nombreTipo(o.tipo) });
    }
    return out;
  }
  function crear(datos: any, etiqueta?: string) {
    let d = PL.normalizar(Object.assign({ giroY: 0, v: 2, preset: 'madera' }, datos)); if (d.pie) { PL.conPie(d, d.pie); delete d.pie; }
    /* el solucionador cierra el hueco con el borde del piso de llegada (y lo pone a su nivel) */
    const r = PL.llegada(d, pisosLlegada());
    if (r) { d = r.datos; A.pista('La escalera se ajustó para llegar al borde del piso' + (r.hueco ? ' (había ' + Math.round(r.hueco * 100) + ' cm de hueco)' : '') + (Math.abs(r.desnivel) > 0.02 ? ' y a su altura (' + (r.desnivel > 0 ? '+' : '') + Math.round(r.desnivel * 100) + ' cm)' : '') + '.'); }
    return A.crearNuevo('escalera', d, { props: { nombre: 'Escalera' } }, { etiqueta: etiqueta || 'Crear escalera' });
  }

  /* ---------- herramienta ---------- */
  A.params.escalera2 = Object.assign({ preset: 'madera', forma: 'auto', ancho: 0, altoLibre: 2.8, baranda: '' }, (() => { try { return JSON.parse(localStorage.getItem('oo-escalera2') || 'null') || {}; } catch (e) { return {}; } })());
  const guardarP = () => { try { localStorage.setItem('oo-escalera2', JSON.stringify(A.params.escalera2)); } catch (e) { /* sin almacenamiento */ } };
  let tarjetas: HTMLElement | null = null;
  function quitarTarjetas() { if (tarjetas) { tarjetas.remove(); tarjetas = null; } }
  function mostrarTarjetas(res: any, al: (p: any) => void) {
    quitarTarjetas(); const div = document.createElement('div'); tarjetas = div;
    div.className = 'oo-esc-tarjetas';
    div.style.cssText = 'position:absolute;left:50%;bottom:86px;transform:translateX(-50%);display:flex;gap:8px;z-index:40;background:rgba(24,27,31,.92);padding:10px;border-radius:10px;color:#fff;font:13px system-ui;max-width:92%;flex-wrap:wrap';
    div.innerHTML = `<div style="width:100%;margin-bottom:4px">La forma pedida no cabe. Elige otra:</div>` + res.propuestas.map((p: any, i: number) => `<button data-esc-prop="${i}" style="background:#2d333a;color:#fff;border:1px solid #4a525b;border-radius:8px;padding:8px 10px;cursor:pointer;text-align:left"><b>${A.esc(p.nombre)}</b><br><small>${A.esc(p.medidas)} · ${p.datos.n} peldaños</small></button>`).join('') + `<button data-esc-prop="x" style="background:none;color:#ccc;border:0;cursor:pointer">Cancelar</button>`;
    div.addEventListener('mouseover', (e: any) => { const b = e.target.closest('[data-esc-prop]'); if (b && b.dataset.escProp !== 'x') A.mostrarPrevia('escalera', res.propuestas[+b.dataset.escProp].datos); });
    div.addEventListener('click', (e: any) => { const b = e.target.closest('[data-esc-prop]'); if (!b) return; const k = b.dataset.escProp; quitarTarjetas(); A.limpiarPrevia(); if (k !== 'x') al(res.propuestas[+k]); });
    (A.vistaEl || document.body).appendChild(div);
  }
  function herramienta() {
    let pie: any = null, pieKey: string | null = null, ultimo: any = null;
    const arriba = (e: any) => { const h = A.pickEvento(e); return h && h.normal.y > 0.6 ? h : null; };
    /* pedido a partir de la salida y del punto/objeto de la llegada */
    function pedidoEntre(a: any, b: any, hit: any) {
      const P = A.params.escalera2; let H = r3((hit ? hit.point.y : b.y) - a.y), Q = [b.x, b.z];
      if (hit && H >= 0.1) Q = borde([a.x, a.z], [hit.point.x, hit.point.z], huellaDe(hit.key));
      if (H < 0.1) H = Math.max(0.15, +P.altoLibre || 2.8);
      return { S: [a.x, a.z], E: Q, y: a.y, alto: H, preset: P.preset, forma: P.forma, deHerramienta: true, pisoId: pieKey && pieKey[0] === 'n' ? pieKey.slice(1) : null, datos: { y: r3(a.y) } };
    }
    function etiqueta(res: any, ped: any) {
      if (!res.ok) return 'No cabe: ' + res.motivo;
      const p = res.propuestas[0], d = p.datos; return d.n + ' peldaños de ' + A.fmt(d.contrahuella * 100, 1) + ' × ' + A.fmt(d.huella * 100, 0) + ' cm · ' + p.nombre + ' · ' + p.medidas + (ped.forma !== 'auto' && p.forma !== ped.forma ? ' (la pedida no cabe)' : '');
    }
    return {
      n: 'Escalera', ic: 'escalera',
      pista: 'Elige un preset. Clic en la salida y clic en la llegada (otro piso, una plataforma o una losa): la escalera calcula los peldaños, termina en el borde y prueba la forma que quepa. Esc cancela.',
      opciones: () => { pie = null; quitarTarjetas(); },
      move: (e: any) => {
        if (!pie) return; const inf = A.inferir(e, pie); if (!inf) return; const hit = arriba(e);
        const ped = pedidoEntre(pie, inf.p, hit), res = proponer(ped); ultimo = { ped, res };
        if (res.ok) A.mostrarPrevia('escalera', res.propuestas[0].datos); else { const m = res.descartadas[0]; if (m) A.mostrarPrevia('escalera', m.datos, true); }
        A.etqVivas = [{ p: new V3(pie.x, pie.y + ped.alto + 0.6, pie.z), t: etiqueta(res, ped) }];
      },
      up: (e: any, mov: number) => {
        if (mov > 6) return; const inf = A.inferir(e, pie); if (!inf) return;
        if (!pie) { quitarTarjetas(); pie = inf.p.clone(); const h = A.pickEvento(e); pieKey = h && h.normal.y > 0.6 ? h.key : null; A.punto3D(pie); return; }
        const hit = arriba(e), ped = pedidoEntre(pie, inf.p, hit), res = proponer(ped);
        pie = null; A.limpiarPrevia(); A.etqVivas = []; A.ocultarInferencia();
        const hacer = (p: any) => { const id = crear(p.datos); if (id) { A.seleccionar(['n' + id], { sinTab: true }); A.pista(p.nombre + ': ' + p.datos.n + ' peldaños de ' + A.fmt(p.datos.contrahuella * 100, 1) + ' cm.' + (p.mueve > 0.3 ? ' La salida se movió ' + A.fmt(p.mueve) + ' m para terminar en el borde.' : '')); } };
        if (!res.ok) { A.pista(res.motivo); return; }
        const pedida = ped.forma !== 'auto' ? ped.forma : null, p0 = res.propuestas[0];
        if (pedida && p0.forma !== pedida) mostrarTarjetas(res, hacer); else hacer(p0);
      },
      fin: () => { pie = null; A.limpiarPrevia(); A.etqVivas = []; quitarTarjetas(); },
      panel: () => {
        const P = A.params.escalera2;
        const cards = Object.entries(PRESETS).map(([k, v]: [string, any]) => `<button class="muestra${P.preset === k ? ' on' : ''}" data-esc2-preset="${k}" title="${A.esc(v.n)}" style="display:flex;flex-direction:column;align-items:center;gap:2px"><span style="display:block;width:46px;height:30px;border-radius:5px;background:linear-gradient(135deg,${v.color} 0 55%,${v.colorBaranda} 55% 100%)"></span><span>${A.esc(v.n)}</span></button>`).join('');
        return `<div class="muestras" style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${cards}</div><div class="campos">${H.opc('esc2', 'forma', 'Forma', P.forma, PL.FORMAS)}${H.num('esc2', 'ancho', 'Ancho (m; 0 = el del preset)', P.ancho || 0)}${H.num('esc2', 'altoLibre', 'Altura si no hay nada arriba (m)', P.altoLibre)}${H.opc('esc2', 'baranda', 'Baranda', P.baranda || '', [['', 'La del preset']].concat(PL.BARANDAS))}</div><p class="ayuda">Para tramos a medida: Construir → «Escalera libre» o «Escalón por escalón».</p>`;
      }
    };
  }
  E.agregarHerramientaPropia('escalera', herramienta());
  document.addEventListener('click', (e: any) => {
    const b = e.target.closest && e.target.closest('[data-esc2-preset]'); if (!b) return;
    A.params.escalera2.preset = b.dataset.esc2Preset; guardarP(); if (A.renderPanel) A.renderPanel();
  });
  document.addEventListener('change', (e: any) => {
    const el = e.target; if (!el.dataset || !el.dataset.esc2) return; const k = el.dataset.esc2;
    A.params.escalera2[k] = el.type === 'number' ? (parseFloat(el.value) || 0) : el.value; guardarP();
  });

  /* ---------- inspector ---------- */
  function sel() { if (A.sel.length !== 1 || A.sel[0][0] !== 'n') return null; const o = nv().get(A.sel[0].slice(1)); return o && tb(o.tipo) === 'escalera' ? o : null; }
  function cambiar(id: string, c: any, etq?: string) { return OOEscaleras.cambiar(id, c, etq || 'Cambiar escalera'); }
  /* escalera vieja → nueva (mismo pie, desnivel, ancho y forma; el estilo pasa a un preset parecido) */
  function deVieja(d: any) {
    const est = d.estilo || 'maciza', mapa: Record<string, string> = { maciza: d.estiloBaranda === 'muro' ? 'concreto' : 'madera', zanca: 'industrial', zanca_central: 'oficina', flotante: 'flotante', madera: 'madera', metalica: 'industrial' };
    const forma = ['recta', 'L', 'U', 'caracol'].includes(d.forma) ? d.forma : 'recta', presetK = forma === 'caracol' ? 'caracol' : (mapa[est] || 'madera'), pr = PRESETS[presetK];
    const pie = forma === 'caracol' ? [+d.x || 0, +d.z || 0] : OOEscaleras.pieDe(OOEscaleras.normalizar(Object.assign({}, d)));
    const lados: any = {};
    for (const [s, k] of [[-1, 'izq'], [1, 'der']] as [number, string][]) { const ac = d.barandaLados ? d.barandaLados[k] : null; const v = d.barandas || 'ninguna'; const estB = ac ? ac.estilo : (v === 'ambas' || v === k ? (d.estiloBaranda || 'tubo') : 'ninguna'); lados[k] = { estilo: estB === 'tubo' ? 'tubo' : estB, color: (ac && ac.color) || d.colorBaranda || pr.colorBaranda }; void s; }
    const nd: any = { v: 2, preset: presetK, forma, giro: d.giro === 'der' ? 'der' : 'izq', y: +d.y || 0, giroY: +d.giroY || 0, alto: +d.alto || 2.8, ancho: +d.ancho || pr.ancho, estructura: pr.estructura, abierta: pr.abierta, color: d.color || pr.color, baranda: lados };
    if (d.sinHueco) nd.sinHueco = true;
    PL.normalizar(nd); PL.conPie(nd, pie); return nd;
  }
  E.on('panel', () => {
    const o = sel(); const cont = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!o || !cont) return; const d = o.datos;
    const div = document.createElement('div');
    if (!maneja(d)) {
      if (['libre', 'peldanos'].includes(d.forma)) return;
      div.innerHTML = `<details class="sec" open data-sec="escalera2"><summary>Escalera nueva</summary><div class="campos"><p class="ayuda" style="margin:0 0 6px">Esta escalera es del sistema anterior. La nueva calcula las barandas por lado, los descansos y nunca queda imposible.</p><div class="fila"><button data-esc2-a="convertir">Pasar a la escalera nueva</button></div></div></details>`;
    } else {
      const P = PL.plan(d), avisos = PL.revisar(d), pr = preset(d), bi = barandaDe(d, 'izq'), bdr = barandaDe(d, 'der');
      const color = (k: string, v: string) => `<label class="campo"><span>${k === 'color' ? 'Color' : 'Color de la estructura'}</span><input type="color" data-esc2i="${k}" value="${A.esc(v)}"></label>`;
      const lado = (k: string, n: string, b: any) => `<label class="campo ancho"><span>Baranda ${n}</span><select data-esc2i="baranda.${k}.estilo">${PL.BARANDAS.map(([x, t]: string[]) => `<option value="${x}"${b.estilo === x ? ' selected' : ''}>${A.esc(t)}</option>`).join('')}</select></label>${b.estilo !== 'ninguna' ? `<label class="campo"><span>Color</span><input type="color" data-esc2i="baranda.${k}.color" value="${A.esc(b.color || '#2b2f33')}"></label>` : ''}`;
      div.innerHTML = `<details class="sec" open data-sec="escalera2"><summary>Escalera</summary><div class="campos">
        <p class="ayuda" style="margin:0 0 6px">${d.n} peldaños · contrahuella ${A.fmt(P.c * 100, 1)} cm · huella ${A.fmt(P.h * 100, 1)} cm · 2c + h = ${A.fmt((2 * P.c + P.h) * 100, 1)} cm · sube ${A.fmt(d.alto)} m${P.tramos.length > 1 ? ' · ' + P.tramos.length + ' tramos' : ''}${avisos.length ? '<br>⚠ ' + avisos.map((a: any) => A.esc(a.texto)).join(' ') : ''}</p>
        ${H.opc('esc2i', 'preset', 'Preset', d.preset, Object.entries(PRESETS).map(([k, v]: [string, any]) => [k, v.n]))}
        ${H.opc('esc2i', 'forma', 'Forma', d.forma, PL.FORMAS.slice(1))}${d.forma === 'recta' ? '' : H.opc('esc2i', 'giro', 'Gira hacia', d.giro, [['izq', 'La izquierda'], ['der', 'La derecha']])}
        ${H.num('esc2i', 'alto', 'Desnivel (m)', d.alto)}${H.num('esc2i', 'ancho', 'Ancho (m)', d.ancho)}
        ${d.forma === 'U' ? H.num('esc2i', 'ojo', 'Ojo entre tramos (m)', d.ojo == null ? 0.1 : d.ojo) : ''}
        ${H.opc('esc2i', 'estructura', 'Estructura', d.estructura || pr.estructura, PL.ESTRUCTURAS)}${H.chk('esc2i', 'abierta', 'Contrahuella abierta', d.abierta == null ? pr.abierta : d.abierta)}
        ${color('color', d.color || pr.color)}${color('colorEstructura', d.colorEstructura || pr.colorEstructura)}
        ${lado('izq', 'izquierda', bi)}${lado('der', 'derecha', bdr)}
        <details><summary>Avanzado</summary>${H.num('esc2i', 'cMax', 'Contrahuella máxima (m)', d.cMax || pr.cMax || 0.18, 0.005)}${H.num('esc2i', 'huellaObj', 'Huella fija (m; 0 = 2c + h)', d.huellaObj || 0, 0.005)}${H.chk('esc2i', 'huecoAuto', 'Abrir huecos en pisos y techos', !d.sinHueco)}</details>
        <div class="fila"><button data-esc2-a="ajustar">Ajustar el desnivel al piso de arriba</button></div></div></details>`;
    }
    const ref = cont.querySelector('[data-sec="transform"]'), secc = div.firstElementChild as HTMLElement; if (ref && ref.nextSibling) cont.insertBefore(secc, ref.nextSibling); else cont.appendChild(secc);
  });
  document.addEventListener('change', (e: any) => {
    const el = e.target; if (!el.dataset || !el.dataset.esc2i) return; const o = sel(); if (!o) return; const k = el.dataset.esc2i;
    let v: any = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value; if (el.type === 'number' && !isFinite(v)) return;
    if (k.startsWith('baranda.')) { const [, lado, que] = k.split('.'); const b = JSON.parse(JSON.stringify(o.datos.baranda || {})); b.izq = b.izq || barandaDe(o.datos, 'izq'); b.der = b.der || barandaDe(o.datos, 'der'); b[lado][que] = v; cambiar(o.id, { baranda: b }, 'Baranda de la escalera'); return; }
    if (k === 'huecoAuto') { cambiar(o.id, { sinHueco: v ? undefined : true }); return; }
    if (k === 'preset') { const pr = PRESETS[v]; cambiar(o.id, { preset: v, estructura: pr.estructura, abierta: pr.abierta, color: pr.color, colorEstructura: undefined, baranda: undefined }, 'Preset de escalera: ' + pr.n); return; }
    if (k === 'forma' && v === 'caracol') { cambiar(o.id, { forma: v, preset: o.datos.preset }); return; }
    cambiar(o.id, { [k]: v });
  });
  document.addEventListener('click', (e: any) => {
    const b = e.target.closest && e.target.closest('[data-esc2-a]'); if (!b) return; const o = sel(); if (!o) return;
    if (b.dataset.esc2A === 'ajustar') OOEscaleras.ajustarArriba(o.id);
    if (b.dataset.esc2A === 'convertir') { const nd = deVieja(o.datos); const v = o.datos; o.datos = nd; const doc = A.docActualizado(o); o.datos = v; if (doc) A.guardar([doc], { etiqueta: 'Pasar a la escalera nueva' }); }
  });

  /* ---------- asas ---------- */
  if (window.OOAsas) OOAsas.registrar(() => {
    const o = sel(); if (!o || !maneja(o.datos)) return null;
    const d = PL.normalizar(Object.assign({}, o.datos)), P = PL.plan(d), y0 = +d.y || 0, pie = PL.pieDe(d), out: any[] = [];
    let nd: any = null; const ver = (x: any) => { nd = PL.normalizar(x); A.mostrarPrevia('escalera', nd); };
    const fin = { soltar: () => { A.limpiarPrevia(); if (nd) { const c: any = {}; for (const k of ['x', 'z', 'giroY', 'alto', 'ancho', 'huellaObj', 'corte']) if (nd[k] !== o.datos[k]) c[k] = nd[k]; nd = null; if (Object.keys(c).length) cambiar(o.id, c, 'Ajustar la escalera'); } }, cancelar: () => { nd = null; A.limpiarPrevia(); } };
    const W = (p: number[]) => PL.aMundo(d, pie, p);
    if (P.forma === 'caracol') {
      out.push(Object.assign({ id: 'esc-pie', tipo: 'plano', color: 0xf57c1f, inferir: true, titulo: 'Arrastra para mover la escalera', pos: new V3(pie[0], y0 + 0.1, pie[1]), mover: (p: any) => ver(PL.conPie(Object.assign({}, d), [p.x, p.z])) }, fin));
      const r = W([P.R, 0]);
      out.push(Object.assign({ id: 'esc-ancho', tipo: 'plano', color: 0x8e44ad, titulo: 'Arrastra para cambiar el ancho', pos: new V3(r[0], y0 + 0.1, r[1]), mover: (p: any) => { const x = Object.assign({}, d, { ancho: r3(Math.max(0.6, Math.min(2, Math.hypot(p.x - pie[0], p.z - pie[1]) - 0.1))) }); ver(PL.conPie(x, pie)); } }, fin));
    } else {
      out.push(Object.assign({ id: 'esc-pie', tipo: 'plano', color: 0xf57c1f, inferir: true, titulo: 'Arrastra para mover la salida', pos: new V3(pie[0], y0 + 0.1, pie[1]), mover: (p: any) => ver(PL.conPie(Object.assign({}, d), [p.x, p.z])) }, fin));
      const f = W(P.fin);
      out.push(Object.assign({ id: 'esc-fin', tipo: 'plano', color: 0x2e9e5b, titulo: P.forma === 'recta' ? 'Arrastra para girar y estirar (huella 25–32 cm)' : 'Arrastra para girar', pos: new V3(f[0], y0 + d.alto, f[1]),
        mover: (p: any) => {
          const dx = p.x - pie[0], dz = p.z - pie[1], L = Math.hypot(dx, dz); if (L < 0.3) return;
          const angP = Math.atan2(-dz, dx) / DEG, angF = Math.atan2(-P.fin[1], P.fin[0]) / DEG, x: any = Object.assign({}, d, { giroY: r3(angP - angF) });
          if (P.forma === 'recta' && P.tramos.length === 1) x.huellaObj = r3(Math.max(0.25, Math.min(0.32, L / d.n)));
          ver(PL.conPie(x, pie));
        } }, fin));
      const tr0 = P.tramos[0], mid = W([tr0.o[0] + tr0.u[0] * Math.max(0.2, tr0.t * P.h / 2) - tr0.u[1] * P.W / 2, tr0.o[1] + tr0.u[1] * Math.max(0.2, tr0.t * P.h / 2) + tr0.u[0] * P.W / 2]);
      out.push(Object.assign({ id: 'esc-ancho', tipo: 'plano', color: 0x8e44ad, titulo: 'Arrastra para cambiar el ancho', pos: new V3(mid[0], y0 + 0.1, mid[1]),
        mover: (p: any) => { const g = (+d.giroY || 0) * DEG, ax = [Math.cos(g), -Math.sin(g)], dist = Math.abs((p.x - pie[0]) * -ax[1] + (p.z - pie[1]) * ax[0]); ver(PL.conPie(Object.assign({}, d, { ancho: r3(Math.max(0.6, Math.min(3, dist * 2))) }), pie)); } }, fin));
      if (P.forma === 'L' || P.forma === 'U') {
        const ds = P.descansos.find((x: any) => x.tipo === P.forma) || P.descansos[0];
        if (ds) { const cx = ds.pts.reduce((s: number, q: number[]) => s + q[0], 0) / 4, cz = ds.pts.reduce((s: number, q: number[]) => s + q[1], 0) / 4, c = W([cx, cz]);
          out.push(Object.assign({ id: 'esc-descanso', tipo: 'plano', color: 0xd4a017, titulo: 'Arrastra para cambiar dónde gira', pos: new V3(c[0], y0 + ds.y + 0.05, c[1]),
            mover: (p: any) => { const g = (+d.giroY || 0) * DEG, ax = [Math.cos(g), -Math.sin(g)], l = (p.x - pie[0]) * ax[0] + (p.z - pie[1]) * ax[1]; const corte = Math.max(1, Math.min(d.n - 1, Math.round(l / P.h) + 1)); ver(PL.conPie(Object.assign({}, d, { corte }), pie)); } }, fin)); }
      }
    }
    out.push(Object.assign({ id: 'esc-alto', tipo: 'vertical', color: 0x1f6feb, titulo: 'Arrastra para cambiar cuánto sube', pos: new V3(+d.x || 0, y0 + d.alto + 0.4, +d.z || 0),
      mover: (p: any) => ver(PL.conPie(Object.assign({}, d, { alto: r3(Math.max(0.15, Math.min(30, p.y - y0 - 0.4))) }), pie)) }, fin));
    return out;
  });

  window.OOEscaleraNueva = { pisosLlegada, maneja, caja: caja_, desfase, partes, huellas, crear, proponer, entorno, borde, deVieja, barandaDe, rutaLado };
})();
