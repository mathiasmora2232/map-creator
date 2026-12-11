/* Editor del mapa (catálogo mejorado): pasar objetos del catálogo a la versión nueva de su modelo (catalogo_v2.ts), o volver a la anterior.
   - Inspector: sección «Modelo del catálogo» cuando lo elegido tiene otra versión. «Actualizar» pone `datos.mv` en la última versión;
     «Volver a la versión 1» la quita. Mismo id, misma posición y mismas medidas (sx, sy, sz): la huella y la colisión no cambian.
   - «Actualizar todo el mapa» hace lo mismo con todos los objetos del mapa de una vez, en un solo paso de Deshacer.
   Nada se actualiza solo: lo que ya estaba en un mapa sigue igual hasta que alguien lo pide. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OO || !OO.versionDe) return;
  const A = E.api;
  const elegidos = (): any[] => (A.sel || []).filter((k: string) => k[0] === 'n').map((k: string) => E.nuevos().get(k.slice(1))).filter(Boolean);
  const viejos = (lista: any[]): any[] => lista.filter((o: any) => { const v = OO.versionDe(o); return v && v.tiene < v.ultima; });
  function poner(lista: any[], mv: number | null, etiqueta: string): number {
    const docs: any[] = [];
    for (const o of lista) {
      const v = o.datos, d = A.clon(v); if (mv) d.mv = mv; else delete d.mv;
      o.datos = d; const doc = A.docActualizado(o); o.datos = v; if (doc) docs.push(doc);
    }
    if (docs.length) A.guardar(docs, { etiqueta });
    return docs.length;
  }
  const actualizar = (lista: any[]): number => poner(viejos(lista), OO.VERSION_MODELOS, 'Actualizar al modelo nuevo');
  const actualizarTodo = (): number => actualizar([...E.nuevos().values()]);
  const volver = (lista: any[]): number => poner(lista.filter((o: any) => { const v = OO.versionDe(o); return v && v.tiene > 1; }), null, 'Volver al modelo anterior');
  E.on('panel', () => {
    const c = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!c) return;
    const sel = elegidos().filter((o: any) => OO.versionDe(o)); if (!sel.length) return;
    const nv = viejos(sel).length, nn = sel.length - nv, enMapa = viejos([...E.nuevos().values()]).length;
    const div = document.createElement('div');
    div.innerHTML = `<details class="sec" data-sec="modelo-catalogo"${nv ? ' open' : ''}><summary>Modelo del catálogo</summary><div class="campos">
      <p class="ayuda">${nv ? (sel.length > 1 ? nv + ' de ' + sel.length + ' usan' : 'Usa') + ' la versión 1 del modelo. La versión ' + OO.VERSION_MODELOS + ' tiene más detalle (piezas, cantos y materiales con textura) con las mismas medidas y la misma huella.' : 'Usa la versión ' + OO.VERSION_MODELOS + ' (la más nueva).'}</p>
      ${nv ? `<button class="btn" data-mc="actualizar">Actualizar al modelo nuevo</button>` : ''}
      ${nn ? `<button class="btn" data-mc="volver">Volver a la versión 1</button>` : ''}
      ${enMapa > nv ? `<button class="btn" data-mc="todo">Actualizar todo el mapa (${enMapa})</button>` : ''}</div></details>`;
    c.appendChild(div.firstElementChild);
  });
  document.addEventListener('click', (ev: any) => {
    const b = ev.target && ev.target.closest && ev.target.closest('[data-mc]'); if (!b) return;
    const k = b.dataset.mc, n = k === 'actualizar' ? actualizar(elegidos()) : k === 'volver' ? volver(elegidos()) : actualizarTodo();
    if (A.pista) A.pista(n ? (k === 'volver' ? n + ' objeto(s) con el modelo anterior.' : n + ' objeto(s) con el modelo nuevo.') : 'Nada que cambiar.');
  });
  window.OOModelosCatalogo = { actualizar, actualizarTodo, volver, viejos };
})();
