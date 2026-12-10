/* Editor del mapa: «Mis assets» en el panel Construir.
   Salen los assets de mi catálogo (los míos guardados, los de la base y los de otros que añadí). Según su uso:
   - puerta o ventana: se pone en una pared como las de siempre (abre el hueco) y el modelo llena el hueco;
   - lo demás: se coloca como cualquier objeto del catálogo.
   Si el asset todavía no está en este mapa, primero se copia al mapa (POST /api/biblioteca/assets/{id}/a-proyecto). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, PROYECTO = new URLSearchParams(location.search).get('p');
  let lista: any[] = [], pedido = 0;
  const NOMBRE_USO = { puerta: 'Puerta', ventana: 'Ventana', baranda: 'Baranda', mueble: 'Mueble', decoracion: 'Decoración', iluminacion: 'Luz', vegetacion: 'Planta', estructura: 'Estructura' };
  /* el documento «assets» de este mapa que viene de ese asset de la biblioteca (si ya está) */
  const enMapa = (aid?) => { for (const [id, d] of A.efectivos('assets') || []) if (d && d.biblioteca === aid) return id; return null; };
  async function copiarAlMapa(a?) {
    const ya = enMapa(a.id); if (ya) return ya;
    if (!PROYECTO) throw new Error('Abre un mapa guardado para usar tus assets.');
    const r = await fetch('/api/biblioteca/assets/' + a.id + '/a-proyecto', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proyecto: PROYECTO }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'No se pudo copiar al mapa.');
    for (let i = 0; i < 50 && !A.efectivos('assets').get(j.asset_proyecto); i++) await new Promise((ok) => setTimeout(ok, 120)); /* llega por la sincronización */
    if (!A.efectivos('assets').get(j.asset_proyecto)) throw new Error('El asset se copió, pero todavía no llega al mapa. Prueba otra vez en un momento.');
    return j.asset_proyecto;
  }
  async function usar(a?) {
    try {
      A.pista('Preparando «' + a.nombre + '»…'); const doc = await copiarAlMapa(a); const t = a.tamano_m || [1, 2, 0.1];
      if (a.uso === 'puerta' || a.uso === 'ventana') {
        const pp = A.params[a.uso]; pp.modelo = doc; pp.sx = Math.max(0.3, Math.round(t[0] * 100) / 100); pp.sy = Math.max(0.3, Math.round(t[1] * 100) / 100);
        A.ponerHerramienta(a.uso, { forzar: true }); A.pista('Haz clic en una pared para poner «' + a.nombre + '».');
      } else A.iniciarColocar('asset:' + doc);
    } catch (e) { A.pista(e.message); }
  }
  function items() {
    return lista.filter((a?) => a.estado !== 'borrador').map((a?) => ({ fn: () => usar(a), grupo: 'mios', ic: a.uso === 'puerta' ? 'puerta' : a.uso === 'ventana' ? 'ventana' : 'objeto', mini: a.mini || '',
      n: a.nombre, nota: (a.utilizable && window.OOComponentes ? OOComponentes.nombreUtilizable(a.utilizable.clase) + ' · ' : '') + (NOMBRE_USO[a.uso] ? NOMBRE_USO[a.uso] + ' · ' : '') + (a.biblioteca === 'mio' ? 'tuyo' : a.biblioteca === 'base' ? 'de la base' : 'de ' + a.autor) + (a.hay_version_nueva ? ' · hay versión nueva en la biblioteca' : ''), asset: a.id }));
  }
  /* se piden al abrir el editor y cada vez que se abre Construir (como mucho cada 20 s) */
  async function cargar() {
    if (Date.now() - pedido < 20000) return; pedido = Date.now();
    try { const r = await fetch('/api/biblioteca/assets?limite=60', { credentials: 'same-origin' }); if (!r.ok) return; lista = (await r.json()).filter((a?) => a.biblioteca !== 'base' || a.uso); }
    catch (e) { return; }
    E.quitarHerramientas('construir', (it?) => it && it.grupo === 'mios');
    for (const it of items()) E.agregarHerramienta('construir', it);
  }
  document.addEventListener('click', (e?) => { if (e.target && e.target.closest && e.target.closest('[data-rail="construir"]')) cargar(); }, true);
  setTimeout(cargar, 1500);
  window.OOMisAssets = { cargar, usar, lista: () => lista };
})();
