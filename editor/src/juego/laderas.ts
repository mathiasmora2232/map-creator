/* Objetos de juego en laderas (informe de Unity del 2026-12-10, punto 8): una llave, un cofre o un enemigo en una cuesta de más de 40°
   no se alcanza caminando.
   - Aviso al colocarlo o moverlo ahí (pista abajo).
   - En la pestaña Juego del inspector, el aviso con «Bajar al punto caminable más cercano» (un paso de Deshacer).
   Las cuentas son las de `api/app/espacio.py` (rol_juego, pendiente, punto_caminable, en_ladera; MCP bajar_a_caminable): si cambias
   unas, cambia las otras. Las palabras de los roles son las de `nucleo/src/juego.rs`. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api;
  const LADERA_MAX = 40, CAMINABLE = 35;
  const ENEMIGOS = new Set(['zombi', 'zombie', 'esqueleto', 'caballero', 'hechicero', 'brujo', 'bruja', 'arquero', 'guardia', 'orco', 'goblin', 'trasgo',
    'arana', 'murcielago', 'fantasma', 'espectro', 'liche', 'lich', 'vampiro', 'lobo', 'rata', 'demonio', 'golem', 'necrofago',
    'soldado', 'bandido', 'monstruo', 'enemigo', 'prisionero', 'momia', 'gul']);
  const palabras = (s?) => new Set(String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean));
  const nombre = (o?) => A.nombreEntidades(['n' + o.id]);

  /* llave, cofre, jefe, enemigo, objetivo o utilizable; null si no parece de juego */
  function rolJuego(o?) {
    const t = String(o.tipo || ''), b = A.tipoBase(t);
    if (b === 'puerta' || b === 'ventana' || b === 'muro' || t.includes('puerta')) return null;
    if (b === 'utilizable') return 'utilizable';
    const w = palabras(nombre(o) + ' ' + t.split(':').pop());
    if (w.has('puerta') || w.has('porton')) return null;
    if (w.has('llave')) return 'llave';
    if (w.has('cofre') || w.has('tesoro') || w.has('arcon')) return 'cofre';
    if (w.has('jefe')) return 'jefe';
    for (const x of w) if (ENEMIGOS.has(x)) return 'enemigo';
    if (w.has('corona') || w.has('portal') || w.has('salida') || w.has('objetivo')) return 'objetivo';
    return null;
  }
  const terreno = () => window.OOTerreno && OOTerreno.datos && OOTerreno.datos();
  const altura = (x?, z?) => OOTerreno.alturaEn(x, z);
  function pendiente(x?, z?) {
    const t = terreno(); if (!t) return 0;
    const d = t.paso, gx = (altura(x + d, z) - altura(x - d, z)) / (2 * d), gz = (altura(x, z + d) - altura(x, z - d)) / (2 * d);
    return Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
  }
  function fuera(x?, z?) { const t = terreno(); return !t || x < t.x0 || z < t.z0 || x > t.x0 + (t.nx - 1) * t.paso || z > t.z0 + (t.nz - 1) * t.paso; }
  /* el punto más cercano con pendiente ≤ 35° (también a 1 m alrededor), dentro del terreno y sin otro objeto encima */
  function puntoCaminable(x?, z?, sinId?, radio = 40) {
    const t = terreno(); if (!t) return null;
    const paso = Math.max(0.5, Math.min(1, t.paso / 2));
    const tapan = [];
    for (const [id, o] of E.nuevos()) {
      if (id === sinId || !o.datos) continue;
      const b = A.tipoBase(o.tipo); if (b === 'luz' || b === 'habitacion' || b === 'techo' || b === 'efecto' || b === 'arbol') continue;
      tapan.push({ x: +o.datos.x || 0, z: +o.datos.z || 0, r: Math.max(+o.datos.sx || 0, +o.datos.sz || 0) / 2, y0: +o.datos.y || 0, y1: (+o.datos.y || 0) + (+o.datos.sy || 0) });
    }
    for (let r = paso; r <= radio; r += paso) {
      const n = Math.max(8, Math.floor(2 * Math.PI * r / paso)); let mejor = null;
      for (let k = 0; k < n; k++) {
        const a = 2 * Math.PI * k / n, px = x + r * Math.cos(a), pz = z + r * Math.sin(a);
        if (fuera(px, pz)) continue;
        const h = altura(px, pz);
        if (typeof t.agua === 'number' && h < t.agua) continue;
        const g = pendiente(px, pz);
        if (g > CAMINABLE || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => pendiente(px + dx, pz + dz) > LADERA_MAX)) continue;
        if (tapan.some((q) => q.y0 < h + 2 && q.y1 > h + 0.1 && Math.hypot(px - q.x, pz - q.z) < q.r)) continue;
        /* a igual distancia, el más llano y después el más bajo (lo alto de un acantilado no suele alcanzarse) */
        if (!mejor || Math.round(g / 5) < Math.round(mejor.pendiente / 5) || (Math.round(g / 5) === Math.round(mejor.pendiente / 5) && h < mejor.y)) mejor = { x: px, z: pz, y: h, pendiente: g, distancia: r };
      }
      if (mejor) return mejor;
    }
    return null;
  }
  /* {pendiente, caminable} si es de juego, está apoyado en el terreno y la cuesta pasa de 40° */
  function enLadera(o?) {
    if (!o || !o.datos || !terreno() || (o.props && o.props.libre) || !rolJuego(o)) return null;
    const x = +o.datos.x || 0, z = +o.datos.z || 0;
    if (Math.abs((+o.datos.y || 0) - altura(x, z)) > 0.6) return null;
    const g = pendiente(x, z); if (g <= LADERA_MAX) return null;
    return { pendiente: g, caminable: () => puntoCaminable(x, z, o.id) };
  }
  /* baja los objetos (ids sin la «n») al punto caminable más cercano, en un solo paso de Deshacer; devuelve cuántos */
  function bajar(ids?) {
    const docs = [], sin = [];
    for (const id of ids) {
      const o = E.nuevos().get(id), l = enLadera(o); if (!l) continue;
      const c = l.caminable(); if (!c) { sin.push(nombre(o)); continue; }
      const antes = { x: o.datos.x, y: o.datos.y, z: o.datos.z };
      Object.assign(o.datos, { x: A.r3(c.x), y: A.r3(c.y), z: A.r3(c.z) });
      const doc = A.docActualizado(o); Object.assign(o.datos, antes);
      if (doc) docs.push(doc);
    }
    if (docs.length) A.guardar(docs, { etiqueta: 'Bajar al punto caminable' + (docs.length === 1 ? ' (' + nombre(E.nuevos().get(ids[0])) + ')' : ' (' + docs.length + ' objetos)') });
    if (sin.length) A.pista('No encontré un sitio caminable a menos de 40 m para ' + sin.join(', ') + '.');
    else if (docs.length) A.pista(docs.length === 1 ? 'Bajado al punto caminable más cercano.' : docs.length + ' objetos bajados al punto caminable más cercano.');
    return docs.length;
  }
  /* bloque para la pestaña Juego */
  function avisoHtml(o?) {
    const l = enLadera(o); if (!l) return '';
    return `<div class="aviso-ladera"><p><b>En una ladera de ${Math.round(l.pendiente)}°.</b> Un ${A.esc(rolJuego(o))} aquí no se alcanza caminando (más de ${LADERA_MAX}°): en Unity y en Godot el jugador no llega.</p>
      <button class="prim" data-bajar-caminable>Bajar al punto caminable más cercano</button></div>`;
  }
  document.addEventListener('click', (e?) => {
    if (!e.target.closest || !e.target.closest('[data-bajar-caminable]')) return;
    const ids = A.sel.filter((k?) => k[0] === 'n').map((k?) => k.slice(1)); if (ids.length) bajar(ids);
  });

  /* aviso al colocar o mover: solo lo que cambia de sitio después de cargar el mapa */
  let firmas = null as Map<string, string> | null, avisados = new Set<string>();
  E.on('recompute', () => {
    if (!terreno()) return;
    const nuevas = new Map<string, string>(); const malos = [];
    for (const [id, o] of E.nuevos()) {
      if (!o.datos) continue;
      const f = [o.datos.x, o.datos.y, o.datos.z].join(','); nuevas.set(id, f);
      if (firmas && firmas.get(id) !== f && !avisados.has(id + f)) { avisados.add(id + f); const l = enLadera(o); if (l) malos.push([o, l]); }
    }
    firmas = nuevas;
    if (malos.length) {
      const [o, l] = malos[0];
      A.pista(`«${nombre(o)}» queda en una ladera de ${Math.round(l.pendiente)}°: no se llega caminando. Pestaña Juego → «Bajar al punto caminable más cercano».`);
    }
  });

  window.OOLaderas = { rolJuego, pendiente, puntoCaminable, enLadera, bajar, avisoHtml, LADERA_MAX, CAMINABLE };
})();
