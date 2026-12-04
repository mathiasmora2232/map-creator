/* Editor del mapa: agua y caminos.
   - Objeto `agua`: piscina, estanque o lago. `datos.clase` = 'piscina' | 'estanque' | 'lago', `puntos` (contorno en metros, local),
     `borde` (ancho del borde o de la orilla, m), `profundidad` (m, solo se muestra), `colorAgua`, `colorBorde`. El agua queda a ras del
     suelo (no hace falta cavar el terreno). Clic para poner uno de tamaño típico; luego se estira con las asas de cada esquina.
   - Objeto `camino`: `puntos` (recorrido, mundo relativo a x/z), `ancho`, `acabado` ('grava' | 'piedra' | 'madera' | 'tierra' | 'adoquin').
     Clic en cada punto; doble clic o Intro para terminar.
   API: OOAgua.partesAgua(datos), OOAgua.partesCamino(datos), OOAgua.contorno(clase, tamano). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OO) return;
  const A = E.api, V3 = A.THREE.Vector3, r3 = A.r3, tb = A.tipoBase;
  A.ICON.agua = '<path d="M3 15c2 0 2-2 4.5-2S10 15 12 15s2.5-2 4.5-2S19 15 21 15"/><path d="M3 19c2 0 2-2 4.5-2S10 19 12 19s2.5-2 4.5-2S19 19 21 19"/><path d="M12 3c2 3 3 4.5 3 6a3 3 0 0 1-6 0c0-1.5 1-3 3-6z"/>';
  A.ICON.camino = '<path d="M8 21c0-5 8-6 8-11S12 3 12 3"/><path d="M4 21c0-6 8-7 8-12"/><path d="M20 21c0-4-4-6-4-6"/>';
  const { partesAgua, partesCamino, contorno, CLASES, ACABADOS } = window.OOAguaFormas || ({} as any); if (!CLASES) return;
  /* ---------- herramientas ---------- */
  const PA: any = { clase: 'piscina' }, PC: any = { ancho: 1.2, acabado: 'grava' };
  function datosAgua(p?) { const K = CLASES[PA.clase]; return { clase: PA.clase, x: r3(p.x), y: r3(p.y), z: r3(p.z), giroY: 0, puntos: contorno(PA.clase), borde: K.borde, profundidad: K.profundidad, colorAgua: K.colorAgua, colorBorde: K.colorBorde }; }
  E.agregarHerramientaPropia('agua', {
    n: 'Agua', ic: 'agua', pista: 'Clic donde va la piscina, el estanque o el lago. Después arrastra las esquinas para darle forma.',
    opciones: (it?) => { if (it && it.clase) PA.clase = it.clase; },
    move: (e?) => { const inf = A.inferir(e); if (inf) A.mostrarPrevia('agua', datosAgua(inf.p)); },
    up: (e?, mov?) => { if (mov > 6) return; const inf = A.inferir(e); if (!inf) return; A.limpiarPrevia(); const id = A.crearNuevo('agua', datosAgua(inf.p), { props: { nombre: CLASES[PA.clase].n } }, { etiqueta: 'Poner ' + CLASES[PA.clase].n.toLowerCase() }); if (id) { A.ponerHerramienta('sel'); A.seleccionar(['n' + id]); } },
    fin: () => A.limpiarPrevia(),
    panel: () => `<div class="campos"><label class="campo ancho"><span>Qué poner</span><select data-agua="clase">${Object.keys(CLASES).map((k?) => `<option value="${k}"${PA.clase === k ? ' selected' : ''}>${CLASES[k].n}</option>`).join('')}</select></label></div>`
  });
  let camino = null;
  const terminarCamino = () => { const c = camino; camino = null; A.limpiarPrevia(); A.etqVivas = []; if (!c || c.length < 2) return; const x = c[0].x, z = c[0].z;
    const id = A.crearNuevo('camino', { x: r3(x), y: r3(c[0].y), z: r3(z), giroY: 0, ancho: PC.ancho, acabado: PC.acabado, puntos: c.map((p?) => [r3(p.x - x), r3(p.z - z)]) }, { props: { nombre: 'Camino' } }, { etiqueta: 'Hacer un camino' }); if (id) A.seleccionar(['n' + id], { sinTab: true }); };
  const previaCamino = (extra?) => { const c = extra ? camino.concat([extra]) : camino; if (c.length < 2) return; const x = c[0].x, z = c[0].z; A.mostrarPrevia('camino', { x, y: c[0].y, z, giroY: 0, ancho: PC.ancho, acabado: PC.acabado, puntos: c.map((p?) => [p.x - x, p.z - z]) }); };
  E.agregarHerramientaPropia('camino', {
    n: 'Camino', ic: 'camino', pista: 'Clic en cada punto del camino. Doble clic o Intro para terminar; Esc lo cancela.',
    opciones: (it?) => { if (it && it.acabado) PC.acabado = it.acabado; camino = null; },
    move: (e?) => { if (!camino) return; const inf = A.inferir(e, camino[camino.length - 1]); if (inf) previaCamino(inf.p); },
    up: (e?, mov?) => { if (mov > 6) return; const inf = A.inferir(e, camino ? camino[camino.length - 1] : null); if (!inf) return; const p = inf.p.clone();
      if (camino && camino.length && p.distanceTo(camino[camino.length - 1]) < 0.15) { terminarCamino(); return; } (camino = camino || []).push(p); A.punto3D(p); },
    fin: () => terminarCamino(),
    panel: () => `<div class="campos"><label class="campo"><span>Ancho (m)</span><input type="number" step="0.1" min="0.3" data-camino="ancho" value="${PC.ancho}"></label><label class="campo"><span>Acabado</span><select data-camino="acabado">${Object.keys(ACABADOS).map((k?) => `<option value="${k}"${PC.acabado === k ? ' selected' : ''}>${ACABADOS[k][0]}</option>`).join('')}</select></label></div>`
  });
  document.addEventListener('dblclick', (e?) => { if (A.herramienta === 'camino' && camino && e.target && e.target.id === 'lienzo') terminarCamino(); });
  document.addEventListener('keydown', (e?) => { if (A.herramienta !== 'camino' || !camino || (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); terminarCamino(); } else if (e.key === 'Escape') { camino = null; A.limpiarPrevia(); } }, true);
  document.addEventListener('change', (e?) => {
    const el = e.target; if (!el || !el.dataset) return;
    if (el.dataset.agua) PA[el.dataset.agua] = el.value;
    if (el.dataset.camino) PC[el.dataset.camino] = el.type === 'number' ? Math.max(0.3, parseFloat(el.value) || 1.2) : el.value;
    if (el.dataset.aguaSel || el.dataset.caminoSel) { const o = sel1(); if (!o) return; const k = el.dataset.aguaSel || el.dataset.caminoSel, v = el.type === 'number' ? parseFloat(el.value) : el.value; if (el.type === 'number' && !isFinite(v)) return;
      const c: any = { [k]: v }; if (k === 'clase') Object.assign(c, { borde: CLASES[v].borde, profundidad: CLASES[v].profundidad, colorAgua: CLASES[v].colorAgua, colorBorde: CLASES[v].colorBorde }); cambiar(o, c, 'Cambiar ' + (tb(o.tipo) === 'agua' ? 'el agua' : 'el camino')); }
  });
  for (const k of Object.keys(CLASES)) E.agregarHerramienta('construir', { h: 'agua', clase: k, n: CLASES[k].n });
  for (const k of ['grava', 'piedra', 'madera']) E.agregarHerramienta('construir', { h: 'camino', acabado: k, n: 'Camino de ' + ACABADOS[k][0].toLowerCase().replace('tablas de ', '') });

  /* ---------- inspector y asas ---------- */
  function sel1() { if (A.sel.length !== 1 || A.sel[0][0] !== 'n') return null; const o = E.nuevos().get(A.sel[0].slice(1)); return o && ['agua', 'camino'].includes(tb(o.tipo)) ? o : null; }
  function cambiar(o?, c?, etiqueta?) { const v = o.datos; o.datos = Object.assign({}, v, c); const doc = A.docActualizado(o); o.datos = v; if (doc) A.guardar([doc], { etiqueta }); }
  const num = (a?, k?, l?, v?, paso?) => `<label class="campo"><span>${l}</span><input type="number" step="${paso || 0.05}" data-${a}="${k}" value="${r3(v)}"></label>`;
  const color = (a?, k?, l?, v?) => `<label class="campo"><span>${l}</span><input type="color" data-${a}="${k}" value="${A.esc(v)}"></label>`;
  E.on('panel', () => {
    const o = sel1(); if (!o) return; const c = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!c) return; const d = o.datos, s = document.createElement('details'); s.className = 'sec'; s.open = true;
    if (tb(o.tipo) === 'agua') { const K = CLASES[d.clase] || CLASES.piscina;
      s.innerHTML = `<summary>${K.n}</summary><div class="campos"><label class="campo ancho"><span>Tipo</span><select data-agua-sel="clase">${Object.keys(CLASES).map((k?) => `<option value="${k}"${d.clase === k ? ' selected' : ''}>${CLASES[k].n}</option>`).join('')}</select></label>
        ${num('agua-sel', 'borde', d.clase === 'lago' ? 'Orilla (m)' : 'Borde (m)', d.borde == null ? K.borde : d.borde)}${num('agua-sel', 'profundidad', 'Profundidad (m)', d.profundidad || K.profundidad, 0.1)}
        ${color('agua-sel', 'colorAgua', 'Color del agua', d.colorAgua || K.colorAgua)}${color('agua-sel', 'colorBorde', 'Color del borde', d.colorBorde || K.colorBorde)}</div><p class="ayuda">Arrastra las esquinas para cambiar la forma.</p>`; }
    else s.innerHTML = `<summary>Camino</summary><div class="campos">${num('camino-sel', 'ancho', 'Ancho (m)', d.ancho || 1.2, 0.1)}<label class="campo"><span>Acabado</span><select data-camino-sel="acabado">${Object.keys(ACABADOS).map((k?) => `<option value="${k}"${d.acabado === k ? ' selected' : ''}>${ACABADOS[k][0]}</option>`).join('')}</select></label></div><p class="ayuda">Arrastra los puntos para cambiar el recorrido.</p>`;
    c.appendChild(s);
  });
  /* una asa por punto del contorno o del recorrido */
  if (window.OOAsas) OOAsas.registrar(() => {
    const o = sel1(); if (!o || !Array.isArray(o.datos.puntos)) return null; const d0 = o.datos, g = (+d0.giroY || 0) * A.DEG, cg = Math.cos(g), sg = Math.sin(g), y = (+d0.y || 0) + 0.15;
    const aMundo = (p?) => [d0.x + p[0] * cg + p[1] * sg, d0.z - p[0] * sg + p[1] * cg], aLocal = (x?, z?) => { const dx = x - d0.x, dz = z - d0.z; return [r3(dx * cg - dz * sg), r3(dx * sg + dz * cg)]; };
    return d0.puntos.map((p?, i?) => { const w = aMundo(p); let nd = null;
      return { id: 'pt' + i, tipo: 'plano', color: 0x1f6feb, pos: new V3(w[0], y, w[1]), planoY: d0.y || 0, inferir: true, titulo: 'Arrastra este punto',
        mover: (q?) => { const pts = d0.puntos.slice(); pts[i] = aLocal(q.x, q.z); nd = Object.assign({}, d0, { puntos: pts }); o.datos = nd; A.renderTodo(); },
        soltar: () => { if (!nd) return; o.datos = d0; const v = nd; nd = null; cambiar(o, { puntos: v.puntos }, 'Mover un punto'); },
        cancelar: () => { nd = null; o.datos = d0; A.renderTodo(); } }; });
  });
  window.OOAgua = { partesAgua, partesCamino, contorno, CLASES, ACABADOS };
})();
