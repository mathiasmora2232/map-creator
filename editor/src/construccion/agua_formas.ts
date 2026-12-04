/* Formas del agua (piscina, estanque, lago) y de los caminos. Va antes de nucleo/editor.js, que lee OO.construir al cargar; las
   herramientas y el panel están en agua.ts. API: OOAguaFormas.partesAgua(datos), partesCamino(datos), contorno(clase, tamano). */
(function () {
  'use strict';
  const OO = window.OO; if (!OO) return;
  const T = window.THREE, B = OO.B, r3 = (v?) => Math.round(v * 1000) / 1000, tb = (t?) => String(t || '').split(':')[0];
  const oscuro = (hex?, k?) => { const c = new T.Color(hex || '#888888'); c.multiplyScalar(k); return '#' + c.getHexString(); };
  const CLASES = {
    piscina: { n: 'Piscina', borde: 0.35, profundidad: 1.5, colorAgua: '#3fa7d6', colorBorde: '#e7e2d6', tam: [8, 4] },
    estanque: { n: 'Estanque', borde: 0.4, profundidad: 0.8, colorAgua: '#3d7f86', colorBorde: '#8c8a83', tam: [5, 3.5] },
    lago: { n: 'Lago', borde: 2, profundidad: 3, colorAgua: '#2f6f9a', colorBorde: '#cdbb8e', tam: [24, 16] }
  };
  const ACABADOS = { grava: ['Grava', '#a39e94'], piedra: ['Piedra', '#8f8a80'], madera: ['Tablas de madera', '#9a7350'], tierra: ['Tierra', '#8a6e50'], adoquin: ['Adoquín', '#9e8e7d'] };
  /* contorno típico: rectángulo para la piscina; forma suave e irregular para estanques y lagos */
  function contorno(clase?, tam?) {
    const [w, d] = tam || CLASES[clase].tam;
    if (clase === 'piscina') return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
    const n = clase === 'lago' ? 16 : 10, out = [];
    for (let i = 0; i < n; i++) { const a = -i / n * Math.PI * 2, k = 1 + 0.12 * Math.sin(i * 2.7) + 0.08 * Math.cos(i * 1.3); out.push([r3(Math.cos(a) * w / 2 * k), r3(Math.sin(a) * d / 2 * k)]); }
    return out;
  }
  /* contorno hacia afuera `g` metros (sirve para polígonos sin entrantes muy fuertes) */
  function ensanchar(pts?, g?) {
    let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } const o = s > 0 ? -1 : 1;
    return pts.map((p?, i?) => {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
      const n1 = norm([p[1] - a[1], a[0] - p[0]]), n2 = norm([b[1] - p[1], p[0] - b[0]]), m = norm([n1[0] + n2[0], n1[1] + n2[1]]), c = Math.max(0.35, m[0] * n1[0] + m[1] * n1[1]);
      return [r3(p[0] + o * m[0] * g / c), r3(p[1] + o * m[1] * g / c)];
    });
  }
  function norm(v?) { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; }
  function partesAgua(e?) {
    const c = CLASES[e.clase] ? e.clase : 'piscina', K = CLASES[c], pts = Array.isArray(e.puntos) && e.puntos.length >= 3 ? e.puntos : contorno(c), g = Math.max(0, +e.borde >= 0 ? +e.borde : K.borde);
    const agua = e.colorAgua || K.colorAgua, borde = e.colorBorde || K.colorBorde, out: any[] = [];
    if (g > 0) out.push({ f: 'poly', pts: ensanchar(pts, g), y: 0, grosor: c === 'lago' ? 0.03 : 0.08, c: borde });
    out.push({ f: 'poly', pts, y: c === 'lago' ? 0.031 : 0.081, grosor: 0.01, c: oscuro(agua, 0.45) }); /* fondo oscuro: da sensación de hondo */
    out.push({ f: 'poly', pts, y: c === 'lago' ? 0.05 : 0.1, grosor: 0.01, c: agua, t: true });
    if (c === 'estanque') { /* piedras alrededor */
      const anillo = ensanchar(pts, g / 2); let k = 0;
      for (let i = 0; i < anillo.length; i++) { const a = anillo[i], b = anillo[(i + 1) % anillo.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 0.45));
        for (let j = 0; j < n; j++) { const t = j / n, s = 0.28 + 0.12 * Math.abs(Math.sin(k++ * 2.3)); out.push({ f: 's', p: [a[0] + (b[0] - a[0]) * t, 0.08, a[1] + (b[1] - a[1]) * t], s: [s * 1.3, s * 0.7, s], c: k % 3 ? borde : '#77756f' }); } }
    }
    if (c === 'piscina' && pts.length === 4) { /* escalerilla en un lado */
      const a = pts[0], b = pts[1], u = norm([b[0] - a[0], b[1] - a[1]]), m = [(a[0] + b[0]) / 2 + u[0] * 0.8, (a[1] + b[1]) / 2 + u[1] * 0.8], n = [-u[1], u[0]];
      for (const s of [-0.25, 0.25]) out.push({ f: 'c', p: [m[0] + u[0] * s + n[0] * 0.15, 0.45, m[1] + u[1] * s + n[1] * 0.15], s: [0.04, 0.7, 0.04], c: '#c9ced3' });
    }
    return out;
  }
  function partesCamino(e?) {
    const pts = Array.isArray(e.puntos) ? e.puntos : [], w = Math.max(0.3, +e.ancho || 1.2), ac = ACABADOS[e.acabado] ? e.acabado : 'grava', col = e.color || ACABADOS[ac][1], out: any[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.01) continue; const ang = Math.atan2(-dz, dx);
      if (ac === 'madera') { const n = Math.max(1, Math.round(L / 0.18)); for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; out.push(B(a[0] + dx * t, 0.03, a[1] + dz * t, L / n - 0.025, 0.04, w, j % 2 ? col : oscuro(col, 0.9), { r: [0, ang, 0] })); } }
      else if (ac === 'piedra') { const n = Math.max(1, Math.round(L / 0.7)); for (let j = 0; j < n; j++) { const t = (j + 0.5) / n, s = 0.5 + 0.08 * Math.sin(j * 1.7); out.push({ f: 'c', p: [a[0] + dx * t, 0.025, a[1] + dz * t], s: [Math.min(w, s), 0.05, Math.min(w, s) * 0.85], c: j % 2 ? col : '#7d786f' }); } }
      else out.push(B(a[0] + dx / 2, 0.015, a[1] + dz / 2, L, 0.03, w, col, { r: [0, ang, 0] }));
      if (ac !== 'piedra' && ac !== 'madera' && i > 0) out.push({ f: 'c', p: [a[0], 0.015, a[1]], s: [w, 0.03, w], c: col }); /* codo redondo */
    }
    return out;
  }
  const previo = OO.construir;
  OO.construir = function (o?) { const b = tb(String((o && o.tipo) || '')); if (b === 'agua') return partesAgua((o && o.datos) || {}); if (b === 'camino') return partesCamino((o && o.datos) || {}); return previo(o); };

  window.OOAguaFormas = { partesAgua, partesCamino, contorno, CLASES, ACABADOS };
})();
