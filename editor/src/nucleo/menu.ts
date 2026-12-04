/* Editor del mapa: cuentas sin escena (se prueban con node, sin navegador: editor/pruebas/prueba_construir.mjs).
   OOMenu: qué opción de un menú se marca. OOSombras: lo que abarca y el margen de las sombras del sol. */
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
  window.OOSombras = { ajuste, anclar };
})();
