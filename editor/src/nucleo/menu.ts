/* Editor del mapa: cuentas sin escena (se prueban con node, sin navegador: editor/pruebas/prueba_construir.mjs).
   OOMenu: qué opción de un menú se marca. OOSombras: lo que abarca y el margen de las sombras del sol.
   OOUnionParedes.unirExtremos: junta los extremos de las paredes que hace la IA (gemela de `unir_extremos` en api/app/plataforma.py). */
(function () {
  'use strict';
  /* Qué opción del menú queda marcada: como mucho una. Varias comparten herramienta (Pared, Tabique, Reja…) y se distinguen por su
     variante: se compara con los ajustes actuales de la herramienta y, si coinciden varias, manda la última que se eligió. */
  const VARIANTES = ['preset', 'modo', 'guia', 'material', 'forma', 'estilo'];
  function elegido(items?, h?, params?, usado?) {
    const p = (params && params[h]) || {}; let mejor = -1, puntos = -1;
    items.forEach((it?, j?) => {
      if (!it) return;
      if (it.h !== h) { if (it.fn && j === usado && 0.5 > puntos) { mejor = j; puntos = 0.5; } return; }
      let n = 0;
      for (const k of VARIANTES) {
        if (it[k] == null) { if (k === 'preset' && p.preset) return; continue; } /* «Pared» a secas no es un tabique */
        if (k in p) { if ((p[k] || '') !== it[k]) return; n += 2; }
        else if (j !== usado) return; /* la herramienta no guarda esa variante: solo cuenta si se acaba de elegir */
      }
      if (j === usado) n += 1;
      if (n > puntos) { mejor = j; puntos = n; }
    });
    return mejor;
  }
  /* Sombras: S = medio lado de lo que abarca (m), tam = píxeles del mapa. El margen va en metros y según el tamaño de un píxel; antes era
     fijo y con 790 m de fondo salía de 47 cm: más que una pared o una losa, y la luz se colaba por las juntas y los techos finos. */
  function ajuste(S?, tam?) {
    const texel = 2 * S / tam, lejos = Math.round(S * 4 + 120), margen = Math.min(0.06, 0.008 + texel * 0.35);
    return { texel, lejos, margen, sesgo: -margen / (lejos - 1), normal: Math.min(0.08, texel * 0.8) };
  }
  function anclar(t?, dir?, texel?) {
    /* ejes de la cámara de sombras (mira a lo largo de -dir con Y arriba) */
    const l = Math.hypot(dir.x, dir.z) || 1, ex = { x: dir.z / l, y: 0, z: -dir.x / l }, ey = { x: dir.y * ex.z, y: dir.z * ex.x - dir.x * ex.z, z: -dir.y * ex.x };
    const salto = (e?) => { const v = t.x * e.x + t.y * e.y + t.z * e.z; return Math.round(v / texel) * texel - v; }, a = salto(ex), b = salto(ey);
    return { x: t.x + ex.x * a + ey.x * b, y: t.y + ex.y * a + ey.y * b, z: t.z + ex.z * a + ey.z * b };
  }
  window.OOMenu = { elegido };

  /* Paredes que casi se tocan (huecos de milímetros o de unos centímetros, uniones en T que no llegan): cada extremo nuevo se pega al
     extremo más cercano (de una pared que ya existía o de otra de la misma llamada) a menos de `tol`; si no hay ninguno, al cuerpo de la
     pared más cercana (unión en T). Solo entre paredes a la misma altura (±0,3 m). tramos y fijos: [x1, z1, x2, z2, y].
     Devuelve los tramos nuevos ajustados. Mismas cuentas que `unir_extremos` (plataforma.py): si cambias una, cambia la otra. */
  function unirExtremos(tramos?, fijos?, tol = 0.3) {
    const T = tramos.map((t?) => t.slice()), F = fijos || [];
    const pegado = T.map(() => [false, false]);
    const cerca = (y1?, y2?) => Math.abs(y1 - y2) <= 0.3;
    for (let i = 0; i < T.length; i++) for (let k = 0; k < 2; k++) {
      const x = T[i][2 * k], z = T[i][2 * k + 1], y = T[i][4]; let mejor = null, dm = tol;
      for (const f of F) for (let q = 0; q < 2; q++) { if (!cerca(f[4], y)) continue; const d = Math.hypot(f[2 * q] - x, f[2 * q + 1] - z); if (d < dm) { dm = d; mejor = [f[2 * q], f[2 * q + 1]]; } }
      for (let j = 0; j < i; j++) for (let q = 0; q < 2; q++) { if (!cerca(T[j][4], y)) continue; const d = Math.hypot(T[j][2 * q] - x, T[j][2 * q + 1] - z); if (d < dm) { dm = d; mejor = [T[j][2 * q], T[j][2 * q + 1]]; } }
      if (mejor) { T[i][2 * k] = mejor[0]; T[i][2 * k + 1] = mejor[1]; pegado[i][k] = true; }
    }
    /* uniones en T: el extremo suelto se pega al cuerpo de la pared más cercana */
    const todos = () => F.map((f?) => [f, -1]).concat(T.map((t?, j?) => [t, j]));
    for (let i = 0; i < T.length; i++) for (let k = 0; k < 2; k++) {
      if (pegado[i][k]) continue;
      const x = T[i][2 * k], z = T[i][2 * k + 1], y = T[i][4]; let mejor = null, dm = tol;
      for (const [s, j] of todos()) {
        if (j === i || !cerca(s[4], y)) continue;
        const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz; if (L2 < 1e-6) continue;
        const t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2; if (t <= 0.01 || t >= 0.99) continue;
        const px = s[0] + dx * t, pz = s[1] + dz * t, d = Math.hypot(px - x, pz - z); if (d < dm) { dm = d; mejor = [px, pz]; }
      }
      if (mejor) { T[i][2 * k] = mejor[0]; T[i][2 * k + 1] = mejor[1]; }
    }
    return T.map((t?, i?) => (Math.hypot(t[2] - t[0], t[3] - t[1]) < 0.05 ? tramos[i].slice() : t.map((v?, j?) => (j < 4 ? Math.round(v * 1000) / 1000 : v))));
  }
  window.OOUnionParedes = { unirExtremos };
  window.OOSombras = { ajuste, anclar };
})();
