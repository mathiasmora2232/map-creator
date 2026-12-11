/* Editor del mapa: teclas y ajustes configurables (pedido de Mathias, 2026-12-11, docs/PRIMERA_PERSONA.md).
   - Primera persona: cada acción tiene hasta dos teclas físicas (KeyboardEvent.code, como en los juegos: no cambian con la distribución
     del teclado). Nunca Ctrl, Alt ni Cmd: el navegador se queda con Ctrl+W (cierra la pestaña), Ctrl+T, Ctrl+N… aunque la página
     intente impedirlo, y agacharse con Ctrl mientras se anda con W cerraba la pestaña.
   - Editor: los atajos configurables de productividad.ts (AJ.atajos); aquí se rechazan las combinaciones que el navegador no deja usar
     (RESERVADAS) y las que ya son fijas del editor (FIJAS).
   - Ajustes de primera persona: sensibilidad del ratón (AJ.sensCaminar; sin valor, la de la cámara), invertir Y (AJ.invertirY),
     velocidad y campo de visión (los guarda caminar_pro.ts).
   - Se guardan en el navegador (AJ, 'oo-editor-ajustes') y, con sesión, en la cuenta (usuarios.preferencias.teclas_editor): al abrir el
     editor manda lo de la cuenta.
   - Ventana «Teclas y primera persona» (Ajustes → Teclas, la tuerca del panel de primera persona, «Atajos personalizados…»): clic en una
     tecla y pulsa la nueva; Supr la quita; Esc cancela; avisa de choques; «Restaurar por defecto».
   API: OOTeclas.CAMINAR, codigos(id), nombre(id), nombreCodigo(code), accion(e), pulsada(id, set), esMovimiento(code), ponerCaminar(id, i, code),
   reservada(combo), fija(combo), choques(), abrir(tab), restaurar(tab), datos(), aplicar(datos), alCambiar(f), conSesion. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, esc = A.esc, $ = (s?) => document.querySelector(s);
  const AJ = () => A.AJ;
  const oyentes = [], avisar = () => { for (const f of oyentes) { try { f(); } catch (e) { console.warn('teclas', e); } } };

  /* ---------- primera persona ---------- */
  const CAMINAR = [
    ['adelante', 'Avanzar', ['KeyW', 'ArrowUp'], 'mov'], ['atras', 'Retroceder', ['KeyS', 'ArrowDown'], 'mov'],
    ['izquierda', 'Izquierda', ['KeyA', 'ArrowLeft'], 'mov'], ['derecha', 'Derecha', ['KeyD', 'ArrowRight'], 'mov'],
    ['correr', 'Correr (mantener)', ['ShiftLeft', 'ShiftRight'], 'mov'], ['saltar', 'Saltar (subir si atraviesas)', ['Space'], 'mov'],
    ['agacharse', 'Agacharse (bajar si atraviesas)', ['KeyC'], 'mov'],
    ['usar', 'Usar: abrir puertas, encender luces', ['KeyE'], 'acc'], ['atravesar', 'Atravesar paredes', ['KeyG'], 'acc'],
    ['linterna', 'Linterna', ['KeyF'], 'acc'], ['techos', 'Ocultar techos', ['KeyT'], 'acc'], ['nota', 'Nota aquí', ['KeyN'], 'acc'],
    ['acercar', 'Acercar la vista (mantener)', ['KeyZ'], 'acc'], ['foto', 'Foto', ['KeyP'], 'acc'], ['sonido', 'Sonido', ['KeyM'], 'acc'],
    ['camara', 'Cámara viva', ['KeyB'], 'acc'],
    ['masVel', 'Más velocidad', ['NumpadAdd', 'Equal'], 'vista', ['+', '=']], ['menosVel', 'Menos velocidad', ['NumpadSubtract', 'Minus'], 'vista', ['-']],
    ['menosFov', 'Menos campo de visión', ['BracketLeft'], 'vista', ['[']], ['masFov', 'Más campo de visión', ['BracketRight'], 'vista', [']']],
    ['soltar', 'Soltar el ratón', ['Tab'], 'vista']
  ].map(([id, n, def, g, sim]: any[]) => ({ id, n, def, g, sim: sim || null }));
  const POR_ID = new Map<string, any>(CAMINAR.map((a?) => [a.id, a]));
  const GRUPOS = { mov: 'Moverse', acc: 'Acciones', vista: 'Vista' };
  const PROHIBIDAS = new Set<string>(['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'AltLeft', 'AltRight', 'ContextMenu', 'Escape', 'CapsLock']);
  const prohibida = (code?) => PROHIBIDAS.has(code) || /^F\d+$/.test(code);

  const over = () => { const a = AJ(); if (!a.teclasCaminar || typeof a.teclasCaminar !== 'object') a.teclasCaminar = {}; return a.teclasCaminar; };
  function codigos(id?) {
    const a = POR_ID.get(id); if (!a) return [];
    const o = over()[id]; const l = Array.isArray(o) ? o : a.def;
    return l.filter((c?) => typeof c === 'string' && c && !prohibida(c));
  }
  const propia = (id?) => Array.isArray(over()[id]);
  /* la acción de una tecla pulsada (las de símbolo de fábrica también por la letra: «+» en un teclado español es otra tecla física) */
  function accion(e?) {
    for (const a of CAMINAR) if (a.sim && !propia(a.id) && a.sim.includes(e.key)) return a.id;
    for (const a of CAMINAR) if (codigos(a.id).includes(e.code)) return a.id;
    return null;
  }
  const pulsada = (id?, set?) => codigos(id).some((c?) => set.has(c));
  const esMovimiento = (code?) => CAMINAR.some((a?) => a.g === 'mov' && codigos(a.id).includes(code));

  /* nombres en pantalla: con la distribución real del teclado si el navegador la da (Chrome), si no, la de EE. UU. */
  let mapaTeclado = null;
  try { const kb = (navigator as any).keyboard; if (kb && kb.getLayoutMap) kb.getLayoutMap().then((m?) => { mapaTeclado = m; }).catch(() => { }); } catch (e) { }
  const NOMBRES = { Space: 'Espacio', ShiftLeft: 'Mayús', ShiftRight: 'Mayús der.', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Tab: 'Tab', Enter: 'Enter',
    Backspace: 'Retroceso', Delete: 'Supr', Insert: 'Insert', Home: 'Inicio', End: 'Fin', PageUp: 'RePág', PageDown: 'AvPág', NumpadAdd: '+ (num.)', NumpadSubtract: '− (num.)',
    NumpadMultiply: '* (num.)', NumpadDivide: '/ (num.)', NumpadEnter: 'Enter (num.)', NumpadDecimal: ', (num.)', Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '<' };
  function nombreCodigo(code?) {
    if (!code) return '—';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad\d$/.test(code)) return code.slice(6) + ' (num.)';
    if (mapaTeclado && !NOMBRES[code + '!'] && /^(Equal|Minus|Bracket|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash|IntlBackslash)/.test(code)) { const k = mapaTeclado.get(code); if (k) return k.toUpperCase(); }
    return NOMBRES[code] || code;
  }
  const nombre = (id?) => codigos(id).map(nombreCodigo).join(' o ') || 'sin tecla';
  /* la tecla principal (para la ayuda y los tooltips); las de símbolo de fábrica, por su símbolo */
  const primera = (id?) => { const a = POR_ID.get(id); if (a && a.sim && !propia(id)) return a.sim[0] === '-' ? '−' : a.sim[0]; return nombreCodigo(codigos(id)[0]); };

  function ponerCaminar(id?, i?, code?) {
    const a = POR_ID.get(id); if (!a) return { ok: false, motivo: 'Acción desconocida.' };
    if (code && prohibida(code)) return { ok: false, motivo: /^(Control|Meta|OS|Alt)/.test(code) ? 'Ctrl, Alt y Cmd no se usan en primera persona: el navegador se queda con Ctrl+W (cierra la pestaña), Ctrl+T, Ctrl+N…' : nombreCodigo(code) + ' la usa el navegador o el editor.' };
    const l = codigos(id).slice(0, 2); while (l.length < 2) l.push('');
    l[i ? 1 : 0] = code || '';
    if (l[0] === l[1]) l[1] = '';
    const nuevo = l.filter(Boolean);
    if (nuevo.length === a.def.length && nuevo.every((c?, k?) => c === a.def[k])) delete over()[id]; else over()[id] = nuevo;
    guardar(); return { ok: true };
  }
  /* choques: la misma tecla en dos acciones de primera persona */
  function choques() {
    const m = new Map<string, string[]>();
    for (const a of CAMINAR) for (const c of codigos(a.id)) { if (!m.has(c)) m.set(c, []); m.get(c).push(a.id); }
    return [...m.entries()].filter(([, l]) => l.length > 1).map(([c, l]) => ({ tecla: c, nombre: nombreCodigo(c), acciones: l }));
  }

  /* ---------- editor: combinaciones que el navegador no deja (o no conviene) usar y las fijas del editor ---------- */
  const RESERVADAS = new Set<string>(['Ctrl+W', 'Ctrl+T', 'Ctrl+N', 'Ctrl+Q', 'Ctrl+R', 'Ctrl+L', 'Ctrl+K', 'Ctrl+H', 'Ctrl+J', 'Ctrl+O', 'Ctrl+P', 'Ctrl+U', 'Ctrl+F', 'Ctrl+E',
    'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+Shift+W', 'Ctrl+Shift+T', 'Ctrl+Shift+N', 'Ctrl+Shift+P', 'Ctrl+Shift+Q', 'Ctrl+Shift+R', 'Ctrl+Shift+I', 'Ctrl+Shift+J',
    'Ctrl+Shift+C', 'Ctrl+Shift+K', 'Ctrl+Shift+E', 'Ctrl+Shift+M', 'Ctrl+Shift+B', 'Ctrl+Shift+O', 'Ctrl+Shift+H', 'Ctrl+Shift+A', 'Ctrl+Shift+Delete', 'Ctrl+Shift+S',
    'Ctrl+PAGEUP', 'Ctrl+PAGEDOWN', 'Ctrl+F4', 'Alt+F4', 'Alt+ARROWLEFT', 'Alt+ARROWRIGHT', 'Alt+HOME', 'Alt+D', 'Alt+F', 'Alt+E',
    'F1', 'F3', 'F5', 'F6', 'F7', 'F11', 'F12', 'Ctrl+F5', 'Shift+F5', 'Ctrl+=', 'Ctrl++', 'Ctrl+-', 'Ctrl+0', 'Escape', 'Tab', 'Alt+Tab']
    .concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n?) => 'Ctrl+' + n)).concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n?) => 'Alt+' + n)));
  const FIJAS = { 'Ctrl+Z': 'Deshacer', 'Ctrl+Shift+Z': 'Rehacer', 'Ctrl+Y': 'Rehacer', 'Ctrl+C': 'Copiar', 'Ctrl+V': 'Pegar', 'Ctrl+G': 'Agrupar', 'Ctrl+Shift+G': 'Desagrupar',
    'Enter': 'Terminar pared o polígono', 'Delete': 'Borrar', 'Backspace': 'Borrar', 'Home': 'Ver todo el mapa', '1': 'Vista de planta', '2': 'Vista de frente', '3': 'Vista lateral',
    '4': 'Vista isométrica', '5': 'Primera persona', 'W': 'Cámara: avanzar', 'A': 'Cámara: izquierda', 'S': 'Cámara: retroceder', 'D': 'Cámara: derecha', 'Q': 'Cámara: girar',
    'E': 'Cámara: girar', 'R': 'Cámara: subir', 'V': 'Cámara: bajar', 'ARROWUP': 'Cámara', 'ARROWDOWN': 'Cámara', 'ARROWLEFT': 'Cámara', 'ARROWRIGHT': 'Cámara', 'PAGEUP': 'Cámara: subir',
    'PAGEDOWN': 'Cámara: bajar' };
  const normal = (c?) => String(c || '').replace(/[^+]+$/, (k?) => k.length > 1 ? k.toUpperCase().replace(/^(ESCAPE|TAB|ENTER|DELETE|BACKSPACE|HOME|SPACE)$/, (x?) => x[0] + x.slice(1).toLowerCase()) : k);
  const reservada = (c?) => !!c && RESERVADAS.has(normal(c).replace(/^(F\d+)$/i, (x?) => x.toUpperCase()));
  const fija = (c?) => (c && FIJAS[normal(c)]) || null;

  /* ---------- guardar: navegador y cuenta ---------- */
  let conSesion = false, tGuardar = null;
  function datos() {
    const a = AJ(), C = window.OOCaminar && OOCaminar.estado ? OOCaminar.estado() : null;
    return { caminar: Object.assign({}, a.teclasCaminar || {}), atajos: Object.assign({}, a.atajos || {}), sens: a.sensCaminar != null ? a.sensCaminar : null, invertirY: !!a.invertirY,
      vel: C ? C.vel : null, fov: C ? C.fov : null };
  }
  function guardar() {
    A.guardarAjustes();
    if (!conSesion) return;
    clearTimeout(tGuardar);
    tGuardar = setTimeout(() => { fetch('/api/cuenta/yo', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferencias: { teclas_editor: datos() } }) }).catch(() => { }); }, 600);
  }
  function aplicar(t?) {
    if (!t || typeof t !== 'object') return;
    const a = AJ();
    if (t.caminar && typeof t.caminar === 'object') { const c = {}; for (const [id, l] of Object.entries(t.caminar)) if (POR_ID.has(id) && Array.isArray(l)) c[id] = l.filter((x?) => typeof x === 'string' && !prohibida(x)).slice(0, 2); a.teclasCaminar = c; }
    if (t.atajos && typeof t.atajos === 'object') { const c = {}; for (const [id, v] of Object.entries(t.atajos)) if (typeof v === 'string' && !reservada(v)) c[id] = v; a.atajos = c; }
    a.sensCaminar = typeof t.sens === 'number' && t.sens > 0 ? Math.min(5, t.sens) : null;
    a.invertirY = !!t.invertirY;
    A.guardarAjustes();
    if (window.OOCaminar) { if (typeof t.vel === 'number' && OOCaminar.ponerVel) OOCaminar.ponerVel(t.vel, true); if (typeof t.fov === 'number' && OOCaminar.ponerFov) OOCaminar.ponerFov(t.fov, true); }
    avisar();
  }
  if (window.OONube && OONube.yo && OONube.yo.then) {
    OONube.yo.then((u?) => { if (!u || !u.id) return; conSesion = true; const t = u.preferencias && u.preferencias.teclas_editor; if (t) aplicar(t); }).catch(() => { });
  }
  /* atajos de antes que ahora no se pueden usar (Ctrl+W…): fuera */
  (function limpiarViejos() { const at = AJ().atajos; if (at && typeof at === 'object') { let cambio = false; for (const [id, v] of Object.entries(at)) if (typeof v === 'string' && reservada(v)) { delete at[id]; cambio = true; } if (cambio) A.guardarAjustes(); } })();

  /* ---------- ventana ---------- */
  let tab = 'caminar', capt = null, msg = '';
  const P = () => window.OOProductividad;
  function filaAj(k?, l?, kind?, v?, ops?) {
    if (kind === 'chk') return `<label class="chk"><input type="checkbox" data-tk-aj="${k}" ${v ? 'checked' : ''}> ${l}</label>`;
    return `<label class="campo"><span>${l}: <output>${esc(ops[3](v))}</output></span><input type="range" data-tk-aj="${k}" min="${ops[0]}" max="${ops[1]}" step="${ops[2]}" value="${v}"></label>`;
  }
  function htmlCaminar() {
    const a = AJ(), C = window.OOCaminar && OOCaminar.estado ? OOCaminar.estado() : { vel: 4, fov: 75 };
    const sens = a.sensCaminar != null ? a.sensCaminar : a.sens;
    const ch = choques(), enChoque = new Set<string>(ch.map((c?) => c.tecla));
    let h = `<div class="ajustes tk-ajustes">${filaAj('sens', 'Sensibilidad del ratón', 'rng', sens, [0.2, 3, 0.1, (x?) => A.fmt(x, 1)])}${filaAj('fov', 'Campo de visión', 'rng', C.fov, [40, 110, 1, (x?) => Math.round(x) + '°'])}`
      + `${filaAj('vel', 'Velocidad al andar', 'rng', C.vel, [0.5, 15, 0.5, (x?) => A.fmt(x, 1) + ' m/s'])}${filaAj('invertirY', 'Invertir el eje Y del ratón', 'chk', !!a.invertirY)}</div>`;
    if (ch.length) h += `<p class="tk-choque" role="alert">Teclas repetidas: ${ch.map((c?) => `<kbd>${esc(c.nombre)}</kbd> en ${c.acciones.map((id?) => esc(POR_ID.get(id).n)).join(' y ')}`).join('; ')}.</p>`;
    let g = '';
    for (const x of CAMINAR) {
      if (x.g !== g) { if (g) h += '</table>'; g = x.g; h += `<h4>${GRUPOS[g]}</h4><table class="info tk-tabla">`; }
      const l = codigos(x.id);
      const b = (i?) => { const c = l[i] || ''; const cap = capt && capt.tab === 'caminar' && capt.id === x.id && capt.i === i; return `<button data-tk-k="${x.id}" data-tk-i="${i}" class="${[propia(x.id) ? 'mod' : '', c && enChoque.has(c) ? 'choque' : '', cap ? 'esperando' : ''].join(' ')}" title="${cap ? 'Pulsa una tecla' : 'Cambiar'}"><kbd>${cap ? 'Pulsa una tecla…' : esc(c ? nombreCodigo(c) : '—')}</kbd></button>`; };
      h += `<tr><th>${esc(x.n)}</th><td>${b(0)}${b(1)}</td></tr>`;
    }
    return h + '</table>';
  }
  function htmlEditor() {
    const p = P(); if (!p) return '<p class="ayuda">No disponible.</p>';
    const at = AJ().atajos || {};
    return `<table class="info tk-tabla">${p.acciones.map((x?) => { const cap = capt && capt.tab === 'editor' && capt.id === x.id; return `<tr><th>${esc(x.n)}</th><td><button data-tk-e="${esc(x.id)}" class="${[at[x.id] != null ? 'mod' : '', cap ? 'esperando' : ''].join(' ')}"><kbd>${cap ? 'Pulsa una tecla…' : esc(p.atajo(x.id) || '—')}</kbd></button></td></tr>`; }).join('')}</table>`;
  }
  function html() {
    const ayuda = tab === 'caminar' ? 'Clic en una tecla y pulsa la nueva (Supr la quita, Esc cancela). Ctrl, Alt y Cmd no valen aquí: el navegador las usa (Ctrl+W cierra la pestaña).'
      : 'Clic en un atajo y pulsa la combinación nueva (con Ctrl, Alt o Mayús si quieres). Supr lo deja sin tecla; Esc cancela. Las que usa el navegador (Ctrl+W, Ctrl+T, Ctrl+N…) no se aceptan.';
    return `<div class="cab">Teclas y primera persona</div><div class="cont tk"><div class="seg tk-tabs" role="tablist"><button role="tab" data-tk-tab="caminar" aria-selected="${tab === 'caminar'}" class="${tab === 'caminar' ? 'on' : ''}">Primera persona</button><button role="tab" data-tk-tab="editor" aria-selected="${tab === 'editor'}" class="${tab === 'editor' ? 'on' : ''}">Editor</button></div>
      <p class="ayuda">${ayuda}</p><p class="tk-msg" role="status" ${msg ? '' : 'hidden'}>${esc(msg)}</p>${tab === 'caminar' ? htmlCaminar() : htmlEditor()}
      <p class="ayuda">${conSesion ? 'Se guardan en tu cuenta: las tienes en cualquier navegador.' : 'Se guardan en este navegador.'}</p></div>
      <div class="pie"><button data-tk-reset>Restaurar por defecto</button><button class="prim" data-a="m-no">Cerrar</button></div>`;
  }
  const abierta = () => !!$('#modalCaja [data-tk-tab]');
  function pintar() { const c = $('#modalCaja'); if (c && abierta()) { const sc = (c.querySelector('.cont') || {}).scrollTop || 0; c.innerHTML = html(); const n = c.querySelector('.cont'); if (n) n.scrollTop = sc; } }
  function abrir(t?) {
    if (t) tab = t; capt = null; msg = '';
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { }
    if (window.OOUI && OOUI.cerrarPops) OOUI.cerrarPops(null);
    return A.abrirModal(html(), 'ancho');
  }
  function restaurar(t?) {
    const a = AJ();
    if ((t || tab) === 'caminar') { a.teclasCaminar = {}; a.sensCaminar = null; a.invertirY = false; if (window.OOCaminar) { OOCaminar.ponerVel(4, true); OOCaminar.ponerFov(75, true); } }
    else a.atajos = {};
    guardar(); avisar();
  }
  document.addEventListener('click', (e?) => {
    const t = e.target.closest && e.target.closest('[data-tk-tab],[data-tk-k],[data-tk-e],[data-tk-reset]'); if (!t || !abierta()) return;
    msg = '';
    if (t.dataset.tkTab) { tab = t.dataset.tkTab; capt = null; }
    else if (t.dataset.tkK) capt = { tab: 'caminar', id: t.dataset.tkK, i: +t.dataset.tkI };
    else if (t.dataset.tkE) capt = { tab: 'editor', id: t.dataset.tkE };
    else if (t.hasAttribute('data-tk-reset')) { capt = null; restaurar(tab); msg = tab === 'caminar' ? 'Teclas y ajustes de primera persona de fábrica.' : 'Atajos del editor de fábrica.'; }
    pintar();
  });
  document.addEventListener('input', (e?) => {
    const k = e.target && e.target.dataset && e.target.dataset.tkAj; if (!k) return;
    const el = e.target, a = AJ(), v = el.type === 'checkbox' ? el.checked : parseFloat(el.value);
    if (k === 'sens') a.sensCaminar = v; else if (k === 'invertirY') a.invertirY = !!v;
    else if (k === 'vel' && window.OOCaminar) OOCaminar.ponerVel(v, true); else if (k === 'fov' && window.OOCaminar) OOCaminar.ponerFov(v, true);
    const o = el.parentElement && el.parentElement.querySelector('output');
    if (o) o.textContent = k === 'fov' ? Math.round(v) + '°' : k === 'vel' ? A.fmt(v, 1) + ' m/s' : A.fmt(v, 1);
    guardar(); avisar();
  });
  document.addEventListener('change', (e?) => { if (e.target && e.target.dataset && e.target.dataset.tkAj === 'invertirY') { AJ().invertirY = !!e.target.checked; guardar(); } });
  window.addEventListener('keydown', (e?) => {
    if (!capt || !abierta()) { capt = null; return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') { capt = null; msg = ''; pintar(); return; }
    const quitar = e.key === 'Delete' || e.code === 'Delete';
    if (capt.tab === 'caminar') {
      if (['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'OSLeft', 'OSRight'].includes(e.code)) { msg = 'Ctrl, Alt y Cmd no se usan en primera persona: el navegador se queda con Ctrl+W (cierra la pestaña), Ctrl+T, Ctrl+N…'; pintar(); return; }
      const r = ponerCaminar(capt.id, capt.i, quitar ? '' : e.code);
      if (!r.ok) { msg = r.motivo; pintar(); return; }
      const ch = !quitar && choques().find((c?) => c.tecla === e.code);
      msg = ch ? `${nombreCodigo(e.code)} ya está en ${ch.acciones.filter((x?) => x !== capt.id).map((x?) => POR_ID.get(x).n).join(' y ')}: cambia una de las dos.` : '';
    } else {
      const p = P(); if (!p) return;
      if (quitar) { p.ponerAtajo(capt.id, ''); msg = ''; }
      else {
        const c = p.combo(e); if (!c) return;   /* solo un modificador: esperar a la tecla */
        if (reservada(c)) { msg = `${c} la usa el navegador (o cierra, recarga o cambia de pestaña): elige otra.`; pintar(); return; }
        const f = fija(c); if (f) { msg = `${c} ya es «${f}» en el editor: elige otra.`; pintar(); return; }
        const otra = p.acciones.find((x?) => x.id !== capt.id && p.atajo(x.id) === c);
        p.ponerAtajo(capt.id, c);
        msg = otra ? `${c} estaba en «${otra.n}»: esa queda sin tecla.` : '';
      }
      guardar();
    }
    capt = null; pintar(); avisar();
  }, true);

  window.OOTeclas = { CAMINAR, codigos, nombre, primera, nombreCodigo, accion, pulsada, esMovimiento, ponerCaminar, choques, reservada, fija, abrir, restaurar, datos, aplicar, guardar,
    get conSesion() { return conSesion; }, alCambiar: (f?) => { oyentes.push(f); } };
})();
