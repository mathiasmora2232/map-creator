/* Pestaña «Juego» del inspector (docs/DISENO_UTILIZABLES_EFECTOS.md):
   - Prop o utilizable (arma, vehículo, herramienta, llave, consumible, recogible) con sus campos. Se guarda en props.utilizable (lo que
     cambia gana a lo del asset y del catálogo); «Prop» guarda false si el asset o el catálogo lo hacían utilizable.
   - Los puntos del utilizable (agarre, disparo, asientos, entradas, ruedas, cámara) se dibujan en la vista sobre el objeto elegido.
   - Efectos del objeto (props.efectos: estela, faros, humo…, se mueven con él) y, si lo elegido es un objeto «efecto», sus campos.
   Los campos y la limpieza salen de OOComponentes (la misma tabla que Rust y Python). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api || !window.OOComponentes) return;
  const A = E.api, T = A.THREE, esc = A.esc, svg = A.svg, C = window.OOComponentes, $ = (s?) => document.querySelector(s);
  const TABLA = C.TABLA;
  const COLORES_PUNTO = { agarre: '#2ecc71', disparo: '#e74c3c', asientos: '#3498db', entradas: '#f1c40f', ruedas: '#95a5a6', camara: '#9b59b6', camara_mira: '#c39bd3' };
  const NOMBRES_CAMPO = { p: 'Punto (m, desde la base)', tipo: 'Tipo', dano: 'Daño', cadencia: 'Cadencia (por s)', municion: 'Munición (−1 = infinita)', cargador: 'Cargador', recarga: 'Recarga (s)', alcance: 'Alcance (m)', proyectil: 'Proyectil', agarre: 'Punto de agarre', disparo: 'Punto de disparo', estela: 'Deja estela', velocidad: 'Velocidad (km/h)', aceleracion: 'Aceleración (m/s²)', asientos: 'Asientos (el 1.º conduce)', entradas: 'Puntos de entrada', ruedas: 'Ruedas', camara: 'Cámara', camara_mira: 'La cámara mira a', uso: 'Uso', durabilidad: 'Durabilidad (−1 = no se gasta)', numero: 'Número de llave', abre: 'Abre', efecto: 'Efecto', cantidad: 'Cantidad', duracion: 'Duración (s)', valor: 'Valor', apilable: 'Se apila', max_pila: 'Máximo por pila', peso: 'Peso (kg)', recoger: 'Se puede recoger',
    color: 'Color', color_fin: 'Color al final', ancho_inicio: 'Ancho al salir (m)', ancho_fin: 'Ancho al final (m)', brillo: 'Brillo', intensidad: 'Intensidad', sombras: 'Proyecta sombras', angulo: 'Ángulo (°)', inclinacion: 'Inclinación hacia abajo (°)', doble: 'Por las dos caras', preset: 'Tipo', tasa: 'Partículas por segundo', vida: 'Vida (s)', tamano: 'Tamaño (m)', gravedad: 'Gravedad (− sube)', bucle: 'En bucle', imagen: 'Imagen', opacidad: 'Opacidad', densidad: 'Densidad', suave: 'Borde suave (m)', global: 'En todo el mapa', prioridad: 'Prioridad', bloom: 'Resplandor (bloom)', bloom_umbral: 'Umbral del resplandor', exposicion: 'Exposición', contraste: 'Contraste', saturacion: 'Saturación', temperatura: 'Temperatura', tinte: 'Tinte', vineta: 'Viñeta', enfoque: 'Distancia de enfoque (m)', desenfoque: 'Desenfoque', oclusion: 'Oclusión ambiental' };
  const nombreCampo = (k?) => NOMBRES_CAMPO[k] || k;

  /* ---------- utilizable de un objeto: props, asset (modelo), catálogo (utilizable:<sub>) ---------- */
  function catalogoDe(o?) { return A.tipoBase(o.tipo) === 'utilizable' ? C.deCatalogo(String(o.tipo).split(':')[1] || o.datos.subtipo) : null; }
  function assetDe(o?) { if (A.tipoBase(o.tipo) !== 'modelo') return null; const d = A.efectivos('assets').get(String(o.tipo).slice(7)); return (d && d.utilizable) || null; }
  function utilizableDe(o?) { return o ? C.utilizableDe(o.props || {}, assetDe(o), catalogoDe(o)) : null; }
  const objSel = () => (A.sel.length === 1 && A.sel[0][0] === 'n') ? E.nuevos().get(A.sel[0].slice(1)) || null : null;

  /* ---------- puntos del utilizable en la vista ---------- */
  const grupo = new T.Group(); grupo.name = 'puntosUtilizable'; A.scene.add(grupo);
  const geoP = new T.SphereGeometry(1, 14, 10), mats = new Map<string, any>();
  const matP = (c?) => { let m = mats.get(c); if (!m) { m = new T.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.9 }); mats.set(c, m); } return m; };
  function alMundo(d?, p?) { const g = (+d.giroY || 0) * A.DEG, c = Math.cos(g), s = Math.sin(g); return new T.Vector3((+d.x || 0) + p[0] * c + p[2] * s, (+d.y || 0) + p[1], (+d.z || 0) - p[0] * s + p[2] * c); }
  function puntosDe(u?) {
    const l = [];
    for (const k of ['agarre', 'disparo', 'camara', 'camara_mira']) if (Array.isArray(u[k]) && (u.clase === 'vehiculo' ? k.startsWith('camara') : !k.startsWith('camara'))) l.push([k, u[k]]);
    for (const k of ['asientos', 'entradas']) for (const p of u[k] || []) l.push([k, p]);
    for (const r of u.ruedas || []) l.push(['ruedas', r.p, r.radio]);
    return l;
  }
  function pintarPuntos() {
    while (grupo.children.length) grupo.remove(grupo.children[0]);
    const o = objSel(), u = utilizableDe(o);
    if (o && u) {
      const tam = Math.max(0.025, Math.min(0.12, Math.max(+o.datos.sx || 0.3, +o.datos.sz || 0.3) / 25));
      for (const [k, p, radio] of puntosDe(u)) {
        const m = new T.Mesh(geoP, matP(COLORES_PUNTO[k] || '#ffffff')); m.renderOrder = 999; m.position.copy(alMundo(o.datos, p));
        m.scale.setScalar(k === 'ruedas' ? Math.max(tam, (+radio || 0.3) * 0.35) : tam); m.userData.punto = k; grupo.add(m);
      }
    }
    A.marcarCam ? A.marcarCam() : A.marcar();
  }

  /* ---------- formulario genérico de campos de la tabla ---------- */
  const n3 = (v?) => Number.isFinite(+v) ? Math.round(+v * 1000) / 1000 : 0;
  function inputCampo(ruta?, k?, def?, v?) {
    const d = `data-uf="${esc(ruta)}" data-uk="${esc(k)}"`, lb = esc(nombreCampo(k));
    switch (def.t) {
      case 'bool': return `<label class="chk campo ancho"><input type="checkbox" ${d} ${v ? 'checked' : ''}> ${lb}</label>`;
      case 'opcion': return `<label class="campo ancho"><span>${lb}</span><select ${d}>${def.opciones.map((x?) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x || '(ninguno)')}</option>`).join('')}</select></label>`;
      case 'color': return `<label class="campo"><span>${lb}</span><input type="color" ${d} value="${esc(v)}"></label>`;
      case 'texto': return `<label class="campo ancho"><span>${lb}</span><input type="text" maxlength="60" ${d} value="${esc(v)}"></label>`;
      case 'punto': return `<div class="campo ancho uf-punto"><span><i class="punto" style="background:${COLORES_PUNTO[k] || '#888'}"></i>${lb}</span><span class="uf-xyz">${[0, 1, 2].map((i) => `<input type="number" step="0.05" ${d} data-ui="${i}" value="${n3((v || [])[i])}" title="${'xyz'[i]}">`).join('')}</span></div>`;
      case 'puntos': return `<div class="campo ancho uf-lista"><span><i class="punto" style="background:${COLORES_PUNTO[k] || '#888'}"></i>${lb}</span>${(v || []).map((p?, j?) => `<span class="uf-xyz">${[0, 1, 2].map((i) => `<input type="number" step="0.05" ${d} data-uj="${j}" data-ui="${i}" value="${n3(p[i])}">`).join('')}<button class="bi" data-uf-quitar="${esc(ruta)}" data-uk="${esc(k)}" data-uj="${j}" title="Quitar">${svg('cerrar')}</button></span>`).join('')}<button data-uf-anadir="${esc(ruta)}" data-uk="${esc(k)}">${svg('mas')}Añadir</button></div>`;
      case 'ruedas': return `<div class="campo ancho uf-lista"><span><i class="punto" style="background:${COLORES_PUNTO.ruedas}"></i>${lb}</span>${(v || []).map((r?, j?) => `<span class="uf-xyz">${[0, 1, 2].map((i) => `<input type="number" step="0.05" ${d} data-uj="${j}" data-ui="${i}" value="${n3(r.p[i])}">`).join('')}<input type="number" step="0.05" ${d} data-uj="${j}" data-ur="radio" value="${n3(r.radio)}" title="Radio (m)"><label title="Motriz"><input type="checkbox" ${d} data-uj="${j}" data-ur="motriz" ${r.motriz ? 'checked' : ''}>M</label><label title="Gira (dirección)"><input type="checkbox" ${d} data-uj="${j}" data-ur="gira" ${r.gira ? 'checked' : ''}>G</label><button class="bi" data-uf-quitar="${esc(ruta)}" data-uk="${esc(k)}" data-uj="${j}" title="Quitar">${svg('cerrar')}</button></span>`).join('')}<button data-uf-anadir="${esc(ruta)}" data-uk="${esc(k)}">${svg('mas')}Añadir</button></div>`;
    }
    const pasoN = def.t === 'entero' ? 1 : 0.1;
    return `<label class="campo"><span>${lb}</span><input type="number" step="${pasoN}" ${d} value="${esc(v)}"></label>`;
  }
  const camposHtml = (ruta?, defs?, vals?) => Object.entries(defs).map(([k, def]) => inputCampo(ruta, k, def, vals[k])).join('');

  /* ---------- pintar la pestaña ---------- */
  function pintar() {
    const el = $('#insJuego'); if (!el) return;
    const o = objSel();
    if (!o) {
      el.innerHTML = `<p class="ayuda">Elige un objeto para decir si es un <b>prop</b> (decoración) o un <b>utilizable</b>: arma, vehículo, herramienta, llave, consumible o recogible, con sus datos (daño, munición, asientos, ruedas…). También puedes pegarle efectos: estela, luces, humo…</p>
        <p class="ayuda">Los utilizables y los efectos listos para usar están en el catálogo, en <b>Utilizables</b> y <b>Efectos</b>.</p>`;
      return;
    }
    let h = '';
    if (A.tipoBase(o.tipo) === 'efecto') {
      const clase = o.datos.efecto, f = C.fx(clase, o.datos.fx) || {};
      h += `<h2>${svg('bombilla')} ${esc(C.nombreEfecto(clase))} <small>${esc(A.nombreEntidades(A.sel))}</small></h2>`;
      if (['niebla', 'postpro', 'decal', 'area'].includes(clase)) h += `<p class="ayuda">El tamaño es el del objeto (${n3(o.datos.sx)} × ${n3(o.datos.sy)} × ${n3(o.datos.sz)} m): cámbialo con la caja de escalado (K).</p>`;
      h += `<div class="campos">${camposHtml('fx', TABLA.efectos[clase].campos, f)}</div>`;
      if (clase === 'postpro') h += '<p class="ayuda">En el editor se ve aproximado (exposición, contraste, saturación, temperatura, tinte y viñeta) cuando la cámara entra en el volumen. El resplandor, el desenfoque y la oclusión se aplican en Unity (URP o HDRP) y en Godot.</p>';
      el.innerHTML = h + animarHtml(); return;
    }
    const u = utilizableDe(o), propio = o.props && o.props.utilizable, cat = catalogoDe(o), as = assetDe(o);
    const origen = !u ? '' : propio ? 'cambiado en este objeto' : as ? 'del asset' : cat ? 'del catálogo' : '';
    h += window.OOLaderas ? OOLaderas.avisoHtml(o) : '';
    h += `<h2>${svg('mano')} Uso en el juego <small>${esc(A.nombreEntidades(A.sel))}</small></h2>
      <label class="campo ancho"><span>Es</span><select data-ut-clase><option value="">Prop (decoración, sin comportamiento)</option>${Object.entries(TABLA.utilizables).map(([k, c]: any) => `<option value="${k}"${u && u.clase === k ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>`;
    if (u) {
      h += `<p class="ayuda">${esc(origen)}${propio ? ' · <button class="enlace" data-ut-volver>volver a lo de origen</button>' : ''}</p>`;
      h += `<div class="campos">${camposHtml('ut', Object.assign({}, TABLA.utilizables[u.clase].campos, TABLA.comunes_utilizable), u)}</div>`;
      const pts = Object.keys(TABLA.utilizables[u.clase].campos).filter((k) => ['punto', 'puntos', 'ruedas'].includes(TABLA.utilizables[u.clase].campos[k].t));
      if (pts.length) h += `<p class="ayuda">Los puntos se ven en la vista con su color, en metros desde la base del objeto (+x al frente, y arriba).</p>`;
    }
    const comps = C.componentes((o.props && o.props.efectos) || []);
    h += `<h3>${svg('bombilla')} Efectos del objeto</h3>`;
    h += comps.map((c?, j?) => `<details class="sec" ${j === comps.length - 1 ? 'open' : ''}><summary>${esc(C.nombreEfecto(c.clase))}<span class="esp"></span><button class="bi" data-ef-quitar="${j}" title="Quitar">${svg('cerrar')}</button></summary>
      <div class="campos">${inputCampo('c' + j, 'p', { t: 'punto' }, c.p)}
      ${['niebla', 'postpro', 'decal', 'area'].includes(c.clase) ? `<div class="campo ancho uf-punto"><span>Tamaño (m)</span><span class="uf-xyz">${[0, 1, 2].map((i) => `<input type="number" step="0.1" data-uf="c${j}" data-uk="tam" data-ui="${i}" value="${n3(c.tam[i])}">`).join('')}</span></div>` : ''}
      <div class="campo ancho uf-punto"><span>Giro y cabeceo (°)</span><span class="uf-xyz">${[0, 1].map((i) => `<input type="number" step="5" data-uf="c${j}" data-uk="giro" data-ui="${i}" value="${n3(c.giro[i])}">`).join('')}</span></div>
      ${camposHtml('c' + j + '.fx', TABLA.efectos[c.clase].campos, c.fx)}</div></details>`).join('');
    h += `<div class="fila"><select id="efTipo">${Object.entries(TABLA.efectos).map(([k, c]: any) => `<option value="${k}">${esc(c.nombre)}</option>`).join('')}</select><button class="prim" data-ef-anadir>${svg('mas')}Añadir efecto</button></div>`;
    h += '<p class="ayuda">Van pegados al objeto y se mueven con él. Salen al exportar a Unity (TrailRenderer, Light, ParticleSystem, DecalProjector, Volume) y a Godot.</p>';
    el.innerHTML = h + animarHtml();
  }
  const animarHtml = () => window.OOEfectos ? `<label class="chk"><input type="checkbox" data-ef-animar ${OOEfectos.animando() ? 'checked' : ''}> Animar los efectos en la vista</label>` : '';

  /* ---------- guardar ---------- */
  /* como guardarProps, pero con el nombre del paso en Deshacer; false se guarda (prop a propósito), undefined quita la clave */
  function guardarPropsCon(o?, cambios?, etiqueta?) {
    const p = Object.assign({}, o.props || {}, cambios); for (const k in p) if (p[k] === undefined || p[k] === null || p[k] === '') delete p[k];
    const doc = A.docActualizado(o, { props: p }); if (doc) A.guardar([doc], { etiqueta });
  }
  const nom = (o?) => A.nombreEntidades(['n' + o.id]);
  function guardarUtilizable(o?, u?) { guardarPropsCon(o, { utilizable: u }, (u ? 'Uso en el juego: ' + C.nombreUtilizable(u.clase).toLowerCase() : 'Uso en el juego: prop') + ' (' + nom(o) + ')'); }
  function guardarComps(o?, l?) { guardarPropsCon(o, { efectos: l.length ? l : undefined }, 'Efectos de ' + nom(o)); }
  function guardarFx(o?, f?) { const antes = o.datos.fx; o.datos.fx = f; const doc = A.docActualizado(o); o.datos.fx = antes; if (doc) A.guardar([doc], { etiqueta: 'Cambiar ' + nom(o) }); }
  function valorDe(el?) { return el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value; }
  /* pone un valor en un objeto de campos según data-uk / data-uj / data-ui / data-ur */
  function poner(vals?, el?) {
    const k = el.dataset.uk, v = valorDe(el); if (el.type === 'number' && !Number.isFinite(v)) return false;
    if (el.dataset.uj != null) {
      const j = +el.dataset.uj, l = vals[k] = (vals[k] || []).slice();
      if (el.dataset.ur) { l[j] = Object.assign({}, l[j], { [el.dataset.ur]: v }); }
      else if (l[j] && l[j].p) { const p = l[j].p.slice(); p[+el.dataset.ui] = v; l[j] = Object.assign({}, l[j], { p }); }
      else { const p = (l[j] || [0, 0, 0]).slice(); p[+el.dataset.ui] = v; l[j] = p; }
    } else if (el.dataset.ui != null) { const p = (vals[k] || [0, 0, 0]).slice(); p[+el.dataset.ui] = v; vals[k] = p; }
    else vals[k] = v;
    return true;
  }
  document.addEventListener('change', (e?) => {
    const el = e.target; if (!el.closest || !el.closest('#insJuego')) return;
    if (el.matches('[data-ef-animar]')) { if (window.OOEfectos) OOEfectos.animar(el.checked); return; }
    const o = objSel(); if (!o) return;
    if (el.matches('[data-ut-clase]')) {
      const clase = el.value, u = utilizableDe(o);
      if (!clase) { guardarUtilizable(o, (catalogoDe(o) || assetDe(o)) ? false : undefined); return; }
      const base = [o.props && o.props.utilizable, assetDe(o), catalogoDe(o)].find((x?) => x && x.clase === clase);
      guardarUtilizable(o, C.utilizable(base || Object.assign({ clase }, u && u.clase === clase ? u : {}))); return;
    }
    const ruta = el.dataset.uf; if (!ruta) return;
    if (ruta === 'ut') { const u = Object.assign({}, utilizableDe(o)); if (!poner(u, el)) return; guardarUtilizable(o, C.utilizable(u)); return; }
    if (ruta === 'fx') { const f = Object.assign({}, C.fx(o.datos.efecto, o.datos.fx)); if (!poner(f, el)) return; guardarFx(o, C.fx(o.datos.efecto, f)); return; }
    const m = /^c(\d+)(\.fx)?$/.exec(ruta); if (!m) return;
    const l = C.componentes((o.props && o.props.efectos) || []), c = l[+m[1]]; if (!c) return;
    if (m[2]) { const f = Object.assign({}, c.fx); if (!poner(f, el)) return; c.fx = f; } else if (!poner(c, el)) return;
    guardarComps(o, C.componentes(l));
  });
  document.addEventListener('click', (e?) => {
    if (!e.target.closest || !e.target.closest('#insJuego')) return;
    const o = objSel(); if (!o) return;
    if (e.target.closest('[data-ut-volver]')) { guardarUtilizable(o, undefined); return; }
    if (e.target.closest('[data-ef-anadir]')) {
      const clase = ($('#efTipo') || {}).value; if (!TABLA.efectos[clase]) return;
      const h = +o.datos.sy || 1, p = clase === 'estela' ? [(+o.datos.sx || 1) / 2, h / 2, 0] : clase === 'foco' ? [(+o.datos.sx || 1) / 2, h * 0.5, 0] : [0, h, 0];
      guardarComps(o, C.componentes(((o.props && o.props.efectos) || []).concat([{ clase, p, fx: {} }]))); return;
    }
    const q = e.target.closest('[data-ef-quitar]'); if (q) { e.preventDefault(); const l = C.componentes((o.props && o.props.efectos) || []); l.splice(+q.dataset.efQuitar, 1); guardarComps(o, l); return; }
    const b = e.target.closest('[data-uf-anadir],[data-uf-quitar]');
    if (b && (b.dataset.ufAnadir === 'ut' || b.dataset.ufQuitar === 'ut')) {
      e.preventDefault();
      const an = b.dataset.ufAnadir === 'ut', k = b.dataset.uk, u = Object.assign({}, utilizableDe(o)); if (!u.clase) return;
      const l = (u[k] || []).slice();
      if (an) l.push(k === 'ruedas' ? { p: [0, 0.35, 0], radio: 0.35, motriz: false, gira: false } : [0, (+o.datos.sy || 1) / 2, 0]); else l.splice(+b.dataset.uj, 1);
      u[k] = l; guardarUtilizable(o, C.utilizable(u));
    }
  });
  const visible = () => { const p = document.querySelector('[data-panel="juego"]'); return p && !p.hidden; };
  E.on('tab', (t?) => { if (t === 'juego') pintar(); });
  E.on('seleccion', () => { setTimeout(() => { if (visible()) pintar(); pintarPuntos(); }, 0); });   /* después de que la selección quede puesta */
  E.on('recompute', () => { if (visible() && !document.querySelector('#insJuego input:focus')) pintar(); pintarPuntos(); });
  window.OOUtilizables = { utilizableDe, catalogoDe, assetDe, pintar, pintarPuntos, alMundo, COLORES_PUNTO };
})();
