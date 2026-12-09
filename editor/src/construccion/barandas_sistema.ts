/* Barandas como sistema propio (escaleras nuevas, descansos, balcones, terrazas, pasarelas y almenas). window.OOBarandas.
   OOBarandas.ruta(out, Mf, tramos, cfg) añade a `out` las piezas de una baranda que sigue una línea quebrada:
   - tramos: [{ a: [x, y, z], b: [x, y, z], base?: (f 0..1) → y }] seguidos (b de uno = a del siguiente). `a`/`b` son el borde por donde
     se camina (en una escalera, la línea de narices); `base` da la altura del apoyo (la huella del peldaño) para los barrotes.
   - cfg: { estilo, alto (m sobre la línea), color, pasamanos (color del pasamanos), dentro: [nx, nz] (hacia donde se camina),
     prolongar: [inicio, fin] (30 cm en horizontal con remate hacia abajo), postes: true }
   Estilos: barrotes, madera (balaustres y postes gruesos con capitel), vidrio (paneles, perfil de base y pasamanos), cables, tubo
   (postes y dos travesaños), muro (muro bajo con albardilla), almenas (muro con merlones), pared (pasamanos de pared con soportes).
   Medidas: hueco entre barrotes ≤ 10 cm, postes de arranque, de esquina y de llegada, postes intermedios cada ≤ 1,2 m. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OOEscaleras) return;
  const H = OOEscaleras._h, A = E.api, T = A.THREE, M4 = T.Matrix4;
  const { caja, barra, perfil, mul, tras, rotY, tono } = H;
  const v3 = (p: number[], dy = 0) => [p[0], p[1] + dy, p[2]];
  const lerp = (a: number[], b: number[], f: number) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const largoH = (a: number[], b: number[]) => Math.hypot(b[0] - a[0], b[2] - a[2]);

  const ESTILOS = ['barrotes', 'madera', 'vidrio', 'cables', 'tubo', 'muro', 'almenas', 'pared'];
  const ALTO: Record<string, number> = { muro: 1.0, almenas: 1.05, pared: 0.9 };

  /* panel inclinado (paralelogramo) del tramo a→b, de y0 a y1 sobre la línea, centrado a `desv` de la línea hacia dentro */
  function panel(out: any[], Mf: any, a: number[], b: number[], y0: number, y1: number, grosor: number, color: string, dentro: number[], desv: number, transp?: boolean) {
    const L = largoH(a, b); if (L < 0.02) return;
    const ang = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
    const M = mul(Mf.clone(), tras(a[0] + dentro[0] * desv, 0, a[2] + dentro[1] * desv), rotY(ang));
    const dy = b[1] - a[1];
    const pz: any = perfil(M, [[0, a[1] + y0], [L, a[1] + dy + y0], [L, a[1] + dy + y1], [0, a[1] + y1]], -grosor / 2, grosor / 2, color);
    if (transp) pz.t = true; out.push(pz);
  }
  /* postes en el tramo: en los extremos (si toca) y cada `paso` metros */
  function puntosPostes(L: number, paso: number) { const n = Math.max(1, Math.ceil(L / paso - 1e-6)); const out = []; for (let k = 0; k <= n; k++) out.push(k / n); return out; }

  function ruta(out: any[], Mf: any, tramos: any[], cfg: any) {
    const est = cfg.estilo; if (!est || est === 'ninguna' || !tramos.length) return;
    const ab = +cfg.alto || ALTO[est] || 0.9, col = cfg.color || '#3a3f44', cp = cfg.pasamanos || col, dn = cfg.dentro || [0, 1];
    const ini = tramos[0].a, fin = tramos[tramos.length - 1].b;
    const sube = (t: any) => Math.abs(t.b[1] - t.a[1]) > 0.02;
    /* pasamanos continuo: sobre cada tramo y las prolongaciones con remate */
    const pasamanos = (g: number, y: number, color: string, desv = 0) => {
      const off = (p: number[]) => [p[0] + dn[0] * desv, p[1], p[2] + dn[1] * desv];
      for (const t of tramos) out.push(barra(Mf, v3(off(t.a), y), v3(off(t.b), y), g, color));
      const pro = cfg.prolongar || [false, false];
      const t0 = tramos[0], t1 = tramos[tramos.length - 1];
      if (pro[0] && sube(t0)) { const L = largoH(t0.a, t0.b) || 1, ux = (t0.a[0] - t0.b[0]) / L, uz = (t0.a[2] - t0.b[2]) / L, p = off(ini), q = [p[0] + ux * 0.3, p[1], p[2] + uz * 0.3];
        out.push(barra(Mf, v3(p, y), v3(q, y), g, color)); out.push(barra(Mf, v3(q, y + g / 2), v3(q, y - 0.1), g, color)); }
      if (pro[1] && sube(t1)) { const L = largoH(t1.a, t1.b) || 1, ux = (t1.b[0] - t1.a[0]) / L, uz = (t1.b[2] - t1.a[2]) / L, p = off(fin), q = [p[0] + ux * 0.3, p[1], p[2] + uz * 0.3];
        out.push(barra(Mf, v3(p, y), v3(q, y), g, color)); out.push(barra(Mf, v3(q, y + g / 2), v3(q, y - 0.1), g, color)); }
    };
    const baseDe = (t: any, f: number) => (t.base ? t.base(f) : t.a[1] + (t.b[1] - t.a[1]) * f);
    /* postes: arranque, esquinas y llegada más gruesos (y con capitel en madera), intermedios cada `paso` */
    const postes = (paso: number, g: number, gFuerte: number, capitel?: boolean, colP?: string) => {
      tramos.forEach((t, i) => {
        const L = largoH(t.a, t.b);
        for (const f of puntosPostes(L, paso)) {
          if (f === 0 && i > 0) continue; /* la esquina ya la puso el tramo anterior */
          const p = lerp(t.a, t.b, f), extremo = f === 0 || f === 1, gg = extremo ? gFuerte : g, y0 = baseDe(t, Math.min(1, Math.max(0, f)));
          const top = p[1] + ab + (extremo && capitel ? 0.08 : 0);
          out.push(caja(Mf, [p[0], (y0 + top) / 2, p[2]], [gg, top - y0, gg], colP || col));
          if (extremo && capitel) out.push(caja(Mf, [p[0], top + 0.02, p[2]], [gg + 0.03, 0.04, gg + 0.03], tono(colP || col, 0.85)));
        }
      });
    };
    const barrotes = (sep: number, g: number, color: string, desde: number) => {
      for (const t of tramos) {
        const L = largoH(t.a, t.b), n = Math.max(1, Math.ceil(L / sep));
        for (let k = 1; k < n; k++) { const f = k / n, p = lerp(t.a, t.b, f), y0 = baseDe(t, f) + desde; out.push(barra(Mf, [p[0], y0, p[2]], [p[0], p[1] + ab - 0.02, p[2]], g, color)); }
      }
    };

    if (est === 'muro' || est === 'almenas') {
      const g = 0.18, desv = -g / 2 + 0.02, cm = cfg.colorMuro || col;
      for (const t of tramos) {
        /* el muro baja hasta el apoyo (en una escalera, por debajo de la línea de narices) */
        const bajo = sube(t) ? -0.35 : Math.min(0, baseDe(t, 0) - t.a[1]) - 0.02;
        panel(out, Mf, t.a, t.b, bajo, ab, g, cm, dn, desv);
        /* albardilla: un poco más ancha */
        panel(out, Mf, t.a, t.b, ab, ab + 0.05, g + 0.06, tono(cm, 1.08), dn, desv);
        if (est === 'almenas') {
          /* merlones de 50 cm con almenas de 45 cm; en pendiente quedan escalonados (techo plano, base sobre la albardilla) */
          const L = largoH(t.a, t.b), anchoM = 0.5, hueco = 0.45, n = Math.max(1, Math.floor((L + hueco) / (anchoM + hueco)));
          const sobra = L - (n * anchoM + (n - 1) * hueco), ang = Math.atan2(-(t.b[2] - t.a[2]), t.b[0] - t.a[0]);
          const Ms = mul(Mf.clone(), tras(t.a[0] + dn[0] * desv, 0, t.a[2] + dn[1] * desv), rotY(ang)), dy = t.b[1] - t.a[1];
          for (let k = 0; k < n; k++) {
            const x0 = sobra / 2 + k * (anchoM + hueco), x1 = x0 + anchoM, yb = t.a[1] + ab + 0.05 + dy * Math.min(x0, x1) / L, yb2 = t.a[1] + ab + 0.05 + dy * Math.max(x0, x1) / L;
            const bajo = Math.min(yb, yb2) - 0.02, alto = Math.max(yb, yb2) + (Math.abs(dy) > 0.02 ? 0.32 : 0.5);
            out.push(caja(Ms, [(x0 + x1) / 2, (bajo + alto) / 2, 0], [anchoM, alto - bajo, g], tono(cm, 0.96)));
          }
        }
      }
      for (let i = 1; i < tramos.length; i++) { /* esquina: dado para tapar la junta */ const p = tramos[i].a; out.push(caja(Mf, [p[0] + dn[0] * desv, p[1] + (ab - 0.3) / 2 + 0.15, p[2] + dn[1] * desv], [g, ab + 0.3, g], cm)); }
      if (cfg.pasamanos) { /* pasamanos de acero en la cara de dentro, sobre soportes */
        const d = 0.07; pasamanos(0.045, 0.9, cfg.pasamanos, d);
        for (const t of tramos) for (const f of puntosPostes(largoH(t.a, t.b), 1.2)) { const p = lerp(t.a, t.b, f); out.push(barra(Mf, [p[0] + dn[0] * 0.01, p[1] + 0.86, p[2] + dn[1] * 0.01], [p[0] + dn[0] * d, p[1] + 0.86, p[2] + dn[1] * d], 0.02, cfg.pasamanos)); }
      }
      return;
    }
    if (est === 'pared') {
      const d = 0.07; pasamanos(0.045, ab, cp, d);
      for (const t of tramos) for (const f of puntosPostes(largoH(t.a, t.b), 1.2)) { const p = lerp(t.a, t.b, f); out.push(barra(Mf, [p[0], p[1] + ab - 0.06, p[2]], [p[0] + dn[0] * d, p[1] + ab - 0.02, p[2] + dn[1] * d], 0.018, cp)); }
      return;
    }
    if (est === 'madera') {
      postes(1.2, 0.07, 0.11, true, cfg.colorPostes || tono(col, 0.9));
      barrotes(0.11, 0.035, cfg.colorBalaustres || col, cfg.escalon ? 0 : 0.06);
      if (!cfg.escalon) pasamanos(0.05, 0.06, col);
      pasamanos(0.075, ab, cp === col ? tono(col, 0.8) : cp);
      return;
    }
    if (est === 'vidrio') {
      for (const t of tramos) {
        /* perfil de base (U de aluminio) y el vidrio encima */
        const y0 = sube(t) ? -0.02 : 0;
        panel(out, Mf, t.a, t.b, y0, y0 + 0.1, 0.06, tono(col, 1.2), dn, 0);
        panel(out, Mf, t.a, t.b, y0 + 0.1, ab - 0.04, 0.016, '#bfe3f0', dn, 0, true);
      }
      pasamanos(0.05, ab, cp);
      return;
    }
    if (est === 'cables') {
      postes(1.2, 0.045, 0.055);
      for (const f of [0.16, 0.32, 0.48, 0.64, 0.8]) pasamanos(0.008, ab * f, '#9aa3a9');
      pasamanos(0.05, ab, cp);
      return;
    }
    if (est === 'tubo') {
      postes(1.2, 0.045, 0.055);
      pasamanos(0.03, ab * 0.36, col); pasamanos(0.03, ab * 0.68, col);
      pasamanos(0.05, ab, cp);
      return;
    }
    /* barrotes (por defecto) */
    postes(1.5, 0.045, 0.06);
    barrotes(0.11, 0.018, col, cfg.escalon ? 0 : 0.06);
    if (!cfg.escalon) pasamanos(0.03, 0.06, col);
    pasamanos(0.05, ab, cp);
  }

  /* Baranda alrededor de una losa plana: lados abiertos de un polígono (pts [x, z], altura y). `abiertos[i]` = el lado i → i+1 lleva
     baranda. Las esquinas entre lados abiertos seguidos van juntas (una sola ruta con poste de esquina). */
  function contorno(out: any[], Mf: any, pts: number[][], y: number, abiertos: boolean[], cfg: any) {
    const n = pts.length; if (n < 3) return;
    /* sentido del polígono para saber hacia dónde queda «dentro» */
    let area = 0; for (let i = 0; i < n; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % n]; area += x0 * z1 - x1 * z0; }
    const sg = area > 0 ? 1 : -1;
    const rutas: number[][] = []; let actual: number[] | null = null;
    /* empieza en un lado cerrado para no cortar una ruta que da la vuelta */
    let k0 = abiertos.findIndex((v) => !v); if (k0 < 0) k0 = 0;
    for (let j = 0; j < n; j++) { const i = (k0 + j + (abiertos.every(Boolean) ? 0 : 1)) % n; if (abiertos[i]) { if (!actual) { actual = []; rutas.push(actual); } actual.push(i); } else actual = null; }
    for (const r of rutas) {
      const tramos = r.map((i) => ({ a: [pts[i][0], y, pts[i][1]], b: [pts[(i + 1) % n][0], y, pts[(i + 1) % n][1]] }));
      const porTramo = (i: number) => { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % n], L = Math.hypot(x1 - x0, z1 - z0) || 1; return [-(z1 - z0) / L * sg, (x1 - x0) / L * sg]; };
      /* cada lado con su «dentro» (importa en muros, almenas y vidrio): se dibuja lado a lado salvo los estilos de postes y barrotes */
      if (['muro', 'almenas', 'vidrio', 'pared'].includes(cfg.estilo)) for (let q = 0; q < r.length; q++) ruta(out, Mf, [tramos[q]], Object.assign({}, cfg, { dentro: porTramo(r[q]) }));
      else ruta(out, Mf, tramos, Object.assign({}, cfg, { dentro: porTramo(r[0]) }));
    }
  }

  window.OOBarandas = { ESTILOS, ALTO, ruta, contorno, panel };
  void M4;
})();
