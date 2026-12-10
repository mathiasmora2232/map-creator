/* Catálogo de juego (docs/DISENO_UTILIZABLES_EFECTOS.md): categorías «Utilizables» (armas, vehículos, herramientas, llaves, consumibles,
   recogibles) y «Efectos» (luces, partículas, estela, decal, niebla, postprocesado), con el dibujo de cada uno.
   - Un utilizable del catálogo es `utilizable:<subtipo>`; sus datos de juego salen de la tabla (OOComponentes.TABLA.catalogo_utilizables)
     y se pueden cambiar en el objeto (props.utilizable, pestaña Juego). Sin utilizable, cualquier objeto es un prop.
   - Un efecto es `efecto:<id>` con datos.efecto (la clase) y datos.fx (sus campos); el tamaño de los volúmenes es sx/sy/sz. Aquí solo se
     dibuja su marca del editor (`ayuda`: no se exporta ni choca); el efecto en sí lo pinta escena/efectos.ts.
   scripts/catalogo.mjs también lo ejecuta (sin editor) para el catálogo del servidor. */
(function () {
  'use strict';
  const OO = window.OO, C = window.OOComponentes; if (!OO || !C) return;
  const B = (x?, y?, z?, sx?, sy?, sz?, c?, o?) => Object.assign({ f: 'b', p: [x, y, z], s: [sx, sy, sz], c }, o || {});
  const Cy = (x?, y?, z?, d?, h?, c?, o?) => Object.assign({ f: 'c', p: [x, y, z], s: [d, h, d], c }, o || {});
  const Sp = (x?, y?, z?, sx?, sy?, sz?, c?, o?) => Object.assign({ f: 's', p: [x, y, z], s: [sx, sy, sz], c }, o || {});
  const TX = Math.PI / 2; /* cilindros tumbados a lo largo de X o de Z */
  const UT = C.TABLA.catalogo_utilizables;

  /* ---------- categorías e items ---------- */
  const iComp = OO.CATEGORIAS.findIndex((c?) => c[0] === 'componentes');
  OO.CATEGORIAS.splice(iComp < 0 ? OO.CATEGORIAS.length : iComp, 0, ['utilizables', 'Utilizables'], ['efectos', 'Efectos']);
  const COLOR_UT = { espada: '#c9ccd1', hacha: '#8a8f96', pistola: '#2b2e33', rifle: '#3b3a35', escopeta: '#4a3a2a', arco: '#7a5230', baston_magico: '#6b4a8f', martillo: '#6b4f35', pico: '#6b4f35', linterna: '#d8b02a', llave: '#d4af37', botiquin: '#f2f2f2', pocion: '#c0392b', comida: '#c8823a', municion: '#4b5a2a', moneda: '#e3b23c', gema: '#3fb6d8', documento: '#efe9d8', coche: '#8a1f22', moto: '#1f3f8a', barca: '#8a6a3f' };
  for (const k in UT) { const t = UT[k].tam; OO.ITEMS.push({ id: 'utilizable_' + k, n: UT[k].n, cat: 'utilizables', tipo: 'utilizable:' + k, datos: { subtipo: k, sx: t[0], sy: t[1], sz: t[2], color: COLOR_UT[k] || '#999999' } }); }
  const EF: [string, string, string, any, number[]][] = [
    ['luz', 'Luz puntual', 'luz', {}, [0.3, 0.3, 0.3]], ['foco', 'Foco', 'foco', {}, [0.3, 0.3, 0.3]], ['area', 'Luz de área (panel)', 'area', {}, [1.2, 0.05, 0.6]],
    ['fuego', 'Fuego', 'particulas', { preset: 'fuego' }, [0.6, 0.6, 0.6]], ['humo', 'Humo', 'particulas', { preset: 'humo' }, [0.8, 0.8, 0.8]],
    ['chispas', 'Chispas', 'particulas', { preset: 'chispas' }, [0.4, 0.4, 0.4]], ['polvo', 'Polvo', 'particulas', { preset: 'polvo' }, [3, 1.5, 3]],
    ['magia', 'Magia', 'particulas', { preset: 'magia' }, [0.8, 1.2, 0.8]], ['estela', 'Estela', 'estela', {}, [0.3, 0.3, 0.3]],
    ['decal', 'Decal (mancha, grieta…)', 'decal', { imagen: 'mancha' }, [1.5, 0.4, 1.5]], ['niebla', 'Niebla local', 'niebla', {}, [8, 3, 8]],
    ['postpro', 'Volumen de postprocesado', 'postpro', { bloom: 0.8, vineta: 0.25 }, [10, 5, 10]]];
  for (const [id, n, clase, fx, t] of EF) OO.ITEMS.push({ id: 'efecto_' + id, n, cat: 'efectos', tipo: 'efecto:' + id, datos: { efecto: clase, fx: C.fx(clase, fx), sx: t[0], sy: t[1], sz: t[2] } });

  /* ---------- dibujo de los utilizables (ejes propios: +X al frente, y = 0 en el suelo; tumbados los que se llevan en la mano) ---------- */
  function base(sub?, c?) {
    switch (sub) {
      case 'espada': return [B(0.1, 0.03, 0, 0.8, 0.012, 0.06, '#d9dde2'), B(-0.31, 0.03, 0, 0.03, 0.03, 0.2, '#8a6a2a'), B(-0.4, 0.03, 0, 0.16, 0.035, 0.035, '#4a2f1a'), Sp(-0.49, 0.03, 0, 0.05, 0.05, 0.05, '#8a6a2a')];
      case 'hacha': return [Cy(0, 0.03, 0, 0.04, 0.8, '#6b4f35', { r: [0, 0, TX] }), B(0.33, 0.03, 0.08, 0.1, 0.03, 0.26, '#8a8f96')];
      case 'pistola': return [B(0.02, 0.1, 0, 0.2, 0.05, 0.035, c), B(-0.05, 0.05, 0, 0.05, 0.1, 0.03, '#1b1b1b')];
      case 'rifle': case 'escopeta': return [B(0.15, 0.15, 0, 0.6, 0.06, 0.05, c), Cy(0.42, 0.16, 0, 0.025, 0.3, '#1b1b1b', { r: [0, 0, TX] }), B(-0.32, 0.12, 0, 0.32, 0.09, 0.045, sub === 'escopeta' ? '#6b4a2a' : '#2a2a2a'), B(-0.02, 0.07, 0, 0.05, 0.1, 0.04, '#1b1b1b')];
      case 'arco': return [B(0, 0.6, 0, 0.04, 0.5, 0.04, c), B(0.06, 1.0, 0, 0.04, 0.4, 0.04, c, { r: [0, 0, -0.35] }), B(0.06, 0.2, 0, 0.04, 0.4, 0.04, c, { r: [0, 0, 0.35] }), B(0.12, 0.6, 0, 0.005, 1.15, 0.005, '#e8e2d0')];
      case 'baston_magico': return [Cy(0, 0.75, 0, 0.05, 1.5, c), Sp(0, 1.55, 0, 0.1, 0.1, 0.1, '#b47bff')];
      case 'martillo': return [Cy(0, 0.02, 0, 0.03, 0.3, '#6b4f35', { r: [0, 0, TX] }), B(0.14, 0.03, 0, 0.05, 0.05, 0.12, '#5b6168')];
      case 'pico': return [Cy(0, 0.03, 0, 0.04, 0.85, '#6b4f35', { r: [0, 0, TX] }), B(0.38, 0.03, 0, 0.05, 0.04, 0.45, '#5b6168')];
      case 'linterna': return [Cy(0, 0.025, 0, 0.045, 0.2, c, { r: [0, 0, TX] }), Cy(0.11, 0.025, 0, 0.055, 0.03, '#f5f0c8', { r: [0, 0, TX] })];
      case 'llave': return [Cy(-0.04, 0.005, 0, 0.04, 0.008, c), B(0.02, 0.005, 0, 0.08, 0.008, 0.01, c), B(0.05, 0.005, 0.01, 0.01, 0.008, 0.02, c)];
      case 'botiquin': return [B(0, 0.06, 0, 0.3, 0.12, 0.22, c), B(0, 0.121, 0, 0.12, 0.002, 0.035, '#d0021b'), B(0, 0.121, 0, 0.035, 0.002, 0.12, '#d0021b')];
      case 'pocion': return [Sp(0, 0.05, 0, 0.08, 0.08, 0.08, c, { t: true }), Cy(0, 0.12, 0, 0.025, 0.06, '#e8e2d0', { t: true }), Cy(0, 0.155, 0, 0.03, 0.012, '#7a5230')];
      case 'comida': return [Sp(0, 0.04, 0, 0.15, 0.08, 0.15, c)];
      case 'municion': return [B(0, 0.06, 0, 0.25, 0.12, 0.15, c), B(0, 0.121, 0, 0.1, 0.002, 0.05, '#d8b02a')];
      case 'moneda': return [Cy(0, 0.005, 0, 0.06, 0.01, c)];
      case 'gema': return [Sp(0, 0.08, 0, 0.12, 0.16, 0.12, c, { t: true })];
      case 'documento': return [B(0, 0.0025, 0, 0.21, 0.005, 0.3, c)];
      case 'coche': return OO.construir({ tipo: 'coche', datos: { subtipo: 'sedan', sx: 4.5, sy: 1.45, sz: 1.8, color: c } });
      case 'moto': return [B(0, 0.62, 0, 1.2, 0.3, 0.25, c), B(-0.2, 0.82, 0, 0.6, 0.1, 0.28, '#1b1b1b'), B(0.55, 0.9, 0, 0.08, 0.5, 0.06, '#5b6168'), B(0.6, 1.08, 0, 0.06, 0.04, 0.6, '#1b1b1b'),
        Cy(0.75, 0.32, 0, 0.64, 0.12, '#1b1b1b', { r: [TX, 0, 0] }), Cy(-0.75, 0.32, 0, 0.64, 0.14, '#1b1b1b', { r: [TX, 0, 0] })];
      case 'barca': return [B(0, 0.25, 0, 3.0, 0.5, 1.2, c), B(1.6, 0.35, 0, 0.5, 0.6, 0.6, c, { r: [0, 0, 0.3] }), B(0, 0.52, 0.58, 3.0, 0.08, 0.06, '#5a4428'), B(0, 0.52, -0.58, 3.0, 0.08, 0.06, '#5a4428'), B(-0.4, 0.45, 0, 0.3, 0.06, 1.1, '#5a4428'), B(0.7, 0.45, 0, 0.3, 0.06, 1.1, '#5a4428')];
    }
    return [B(0, 0.25, 0, 0.5, 0.5, 0.5, c)];
  }
  /* escala las piezas al tamaño del objeto (sx, sy, sz) respecto al de la tabla */
  function partesUtilizable(sub?, e?, col?) {
    const t = (UT[sub] && UT[sub].tam) || [0.5, 0.5, 0.5];
    const kx = (+e.sx || t[0]) / t[0], ky = (+e.sy || t[1]) / t[1], kz = (+e.sz || t[2]) / t[2];
    const ps = base(sub, e.color || col || '#999999');
    if (Math.abs(kx - 1) < 1e-6 && Math.abs(ky - 1) < 1e-6 && Math.abs(kz - 1) < 1e-6) return ps;
    return ps.map((p?) => Object.assign({}, p, { p: [p.p[0] * kx, p.p[1] * ky, p.p[2] * kz], s: [p.s[0] * kx, p.s[1] * ky, p.s[2] * kz] }));
  }

  /* ---------- marca de un efecto: icono o caja con aristas (solo en el editor) ---------- */
  const COLOR_EF = { estela: '#88ccff', luz: '#ffd34d', foco: '#ffd34d', area: '#fff2b0', particulas: '#ff8a2a', decal: '#b06a3a', niebla: '#a9b8c8', postpro: '#c46bff' };
  function aristas(sx?, sy?, sz?, c?) {
    const k = Math.max(0.02, Math.min(0.06, Math.max(sx, sy, sz) / 120)), a = [];
    for (const y of [0, sy]) for (const z of [-sz / 2, sz / 2]) a.push(B(0, y, z, sx, k, k, c, { ayuda: true }));
    for (const y of [0, sy]) for (const x of [-sx / 2, sx / 2]) a.push(B(x, y, 0, k, k, sz, c, { ayuda: true }));
    for (const x of [-sx / 2, sx / 2]) for (const z of [-sz / 2, sz / 2]) a.push(B(x, sy / 2, z, k, sy, k, c, { ayuda: true }));
    return a;
  }
  function partesEfecto(e?) {
    const clase = String(e.efecto || ''), c = COLOR_EF[clase] || '#ff00ff';
    const sx = Math.max(0.05, +e.sx || 1), sy = Math.max(0.01, +e.sy || 1), sz = Math.max(0.05, +e.sz || 1);
    if (clase === 'niebla' || clase === 'postpro' || clase === 'decal') return [B(0, sy / 2, 0, sx, sy, sz, c, { oculta: true, ayuda: true })].concat(aristas(sx, sy, sz, c));
    if (clase === 'area') return [B(0, 0, 0, sx, 0.03, sz, c, { ayuda: true }), B(0, -0.02, 0, sx * 0.9, 0.01, sz * 0.9, '#ffffff', { ayuda: true })];
    const r = clase === 'particulas' ? 0.1 : Math.max(0.12, Math.min(sx, sy, sz) * 0.5);   /* el emisor: un punto pequeño, no una bola del tamaño del área */
    const icono = [Sp(0, 0, 0, r, r, r, c, { ayuda: true })];
    if (clase === 'foco') icono.push(Cy(r * 0.7, 0, 0, r * 0.6, r * 0.8, '#3a3a3a', { ayuda: true, r: [0, 0, TX] }));
    if (clase === 'particulas') return icono.concat(aristas(sx * 0.5, 0.01, sz * 0.5, c));   /* área de salida: solo el contorno */
    return icono;
  }
  window.OOCatalogoJuego = { partesUtilizable, partesEfecto, COLOR_EF };
})();
