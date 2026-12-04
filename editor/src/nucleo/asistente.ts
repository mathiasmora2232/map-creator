/* Asistente del editor (bot con Claude). Solo en modo nube (?p=<proyecto>) y si el servidor tiene ANTHROPIC_API_KEY (/api/config).
   El bucle va aquí: se manda el mensaje nuevo a /api/proyectos/<p>/asistente (api/app/rutas/asistente.py), y si Claude pide
   herramientas se ejecutan en este editor y se vuelve a llamar con los resultados. Las conversaciones se guardan en
   la base (/api/asistente/sesiones), con su proyecto y mapa; ?chat=<id> abre una.
   Herramientas: estado_mapa, buscar_catalogo, generar_terreno, colocar_objetos, pintar_vegetacion, borrar_objetos, guardar_version,
   crear_modelo (piezas → biblioteca y proyecto, por /api/biblioteca/modelos), deshacer. API: OOAsistente.abrir(), enviar(texto), herramientas (para las pruebas). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api, esc = A.esc;
  const PROYECTO = new URLSearchParams(location.search).get('p');
  if (!PROYECTO) return;
  const CLAVE = 'mc-asistente-' + PROYECTO, MAX_VUELTAS = 20;
  const RUTA = '/api/asistente/sesiones';
  let historial: any[] = [], sesion: any = null, cargada = false, importado: Promise<void> | null = null;
  let ocupado = false;

  /* ───────── herramientas ───────── */
  const sinTilde = (s: any): string => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  const num = (v: any): number | null => (typeof v === 'number' && isFinite(v) ? v : null);
  const nombreCat = (c: string): string => ((A.CATEGORIAS || []).find((x: any) => x[0] === c) || [])[1] || c;

  const herramientas: Record<string, (e: any) => Promise<any> | any> = {
    estado_mapa() {
      const L = A.limitesMapa, porTipo: Record<string, number> = {}, ult: any[] = [];
      for (const o of E.nuevos().values()) {
        const t = A.tipoBase(o.tipo); if (t === 'nota') continue; porTipo[t] = (porTipo[t] || 0) + 1;
        ult.push({ id: 'n' + o.id, tipo: o.tipo, nombre: A.nombreEntidades(['n' + o.id]), x: r1(+o.datos.x || 0), z: r1(+o.datos.z || 0) });
      }
      const T0 = window.OOTerreno && OOTerreno.datos();
      let terreno: any = null;
      if (T0) {
        const zonas: Record<string, number> = {}; for (let k = 0; k < T0.pin.length; k++) if (T0.pin[k] !== 255) { const z = T0.paleta[T0.pin[k]] || '?'; zonas[z] = (zonas[z] || 0) + 1; }
        const pct: Record<string, string> = {}; for (const [z, n] of Object.entries(zonas)) pct[z] = Math.round(n / T0.pin.length * 100) + '%';
        terreno = { desde: [T0.x0, T0.z0], hasta: [r1(T0.x0 + (T0.nx - 1) * T0.paso), r1(T0.z0 + (T0.nz - 1) * T0.paso)], paso_m: T0.paso, agua: T0.agua, zonas: pct };
      }
      return {
        mapa: A.mapa, suelo_base: A.N ? { desde: [r1(L.min.x), r1(L.min.z)], hasta: [r1(L.max.x), r1(L.max.z)], centro: [r1((L.min.x + L.max.x) / 2), r1((L.min.z + L.max.z) / 2)] } : null,
        piezas_del_mapa: A.N, objetos_añadidos: porTipo, ultimos_objetos: ult.slice(-15), terreno, seleccion: (A.sel || []).slice(0, 20),
        motor_rust: !!(window.OOMotor && OOMotor.activo())
      };
    },
    buscar_catalogo(e) {
      const ws = sinTilde(e.texto).split(/\s+/).filter(Boolean); if (!ws.length) throw new Error('Escribe qué buscar.');
      const lista = (A.ITEMS || []).filter((i: any) => { const t = sinTilde(i.n + ' ' + nombreCat(i.cat) + ' ' + String(i.id).replace(/_/g, ' ')); return ws.every((w) => t.includes(w)); });
      return { total: lista.length, objetos: lista.slice(0, 20).map((i: any) => ({ id: i.id, nombre: i.n, categoria: nombreCat(i.cat), tamano_m: [num(+i.datos?.sx) ?? null, num(+i.datos?.sy) ?? null, num(+i.datos?.sz) ?? null] })) };
    },
    async generar_terreno(e) {
      if (!window.OOProcedural) throw new Error('El terreno procedural no está disponible en este editor.');
      return OOProcedural.generar(e);
    },
    colocar_objetos(e) {
      const objs = Array.isArray(e.objetos) ? e.objetos : []; if (!objs.length) throw new Error('No hay objetos que colocar.');
      if (objs.length > 200) throw new Error('Máximo 200 objetos por llamada.');
      const lista: any[] = [], ids: string[] = [], errores: string[] = [];
      objs.forEach((o: any, j: number) => {
        const it = A.itemPorId(String(o.tipo || '').replace(/^modelo:/, 'asset:')); const x = num(o.x), z = num(o.z);
        if (!it) { errores.push(`#${j}: «${o.tipo}» no está en el catálogo (usa buscar_catalogo)`); return; }
        if (x == null || z == null) { errores.push(`#${j}: faltan x o z`); return; }
        const d = A.clon(it.datos || {}), y = num(o.y) ?? (window.OOTerreno ? OOTerreno.alturaEn(x, z) : 0), f = num(o.escala);
        Object.assign(d, { x: A.r3(x), y: A.r3(y), z: A.r3(z), giroY: A.r3(num(o.giro) ?? 0) });
        if (f && f > 0 && f !== 1) for (const k of ['sx', 'sy', 'sz']) if (d[k] != null) d[k] = A.r3(+d[k] * f);
        if (A.tipoBase(it.tipo) === 'copia' && Array.isArray(d.d0)) { d.origen = 'centro'; d.y = A.r3(y + d.d0[1] / 2); }
        const id = A.nuevoId() + 'a' + j; ids.push('n' + id);
        lista.push({ id, data: A.docNuevo(id, it.tipo, d, o.nombre ? { props: { nombre: String(o.nombre).slice(0, 80) } } : undefined) });
      });
      if (lista.length) A.guardar(lista, { etiqueta: 'Asistente: colocar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's') });
      return { colocados: ids.length, ids, errores };
    },
    pintar_vegetacion(e) {
      if (!window.OOTerrenoPro) throw new Error('La vegetación no está disponible.');
      const x = num(e.x), z = num(e.z), radio = num(e.radio); if (x == null || z == null || !radio || radio <= 0) throw new Error('Faltan x, z o radio.');
      const id = OOTerrenoPro.pintarVegetacionGrupo([[x, z]], Math.min(radio, 300), { tipo: e.tipo || 'mezcla', densidad: num(e.densidad) ?? 4 });
      return id ? { id: 'n' + id } : { aviso: 'No cabía ninguna planta (zona ocupada o radio pequeño).' };
    },
    borrar_objetos(e) {
      const ids = Array.isArray(e.ids) ? e.ids : [], lista: any[] = [], noEstan: string[] = [];
      for (const k of ids) { const o = String(k).startsWith('n') ? E.nuevos().get(String(k).slice(1)) : null; if (o) lista.push({ id: o.docId, data: null }); else noEstan.push(String(k)); }
      if (lista.length) { A.seleccionar([]); A.guardar(lista, { etiqueta: 'Asistente: borrar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's') }); }
      return { borrados: lista.length, no_encontrados: noEstan };
    },
    async guardar_version(e) {
      if (!window.OOProductividad) throw new Error('Las versiones no están disponibles.');
      const id = await OOProductividad.guardarVersion(String(e.nombre || 'Versión del asistente').slice(0, 100));
      if (!id) throw new Error('No se pudo guardar la versión.');
      return { id, como_volver: 'Historial (icono del reloj) → Versiones → Restaurar' };
    },
    async crear_modelo(e) {
      const r = await fetch('/api/biblioteca/modelos', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: e.nombre, piezas: e.piezas, descripcion: e.descripcion || '', categoria: e.categoria || 'general', proyecto: PROYECTO }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
      const tipo = j.proyecto && j.proyecto.tipo_para_colocar; if (!tipo) throw new Error('El modelo se creó pero no se añadió al proyecto.');
      /* el documento «assets» llega por la sincronización: espera a que el catálogo lo conozca para poder colocarlo */
      const enCatalogo = tipo.replace(/^modelo:/, 'asset:');   /* el catálogo lista los modelos importados como asset:<id> */
      for (let k = 0; k < 40 && !A.itemPorId(enCatalogo); k++) await new Promise((res) => setTimeout(res, 250));
      return { tipo_para_colocar: tipo, listo: !!A.itemPorId(enCatalogo), tamano_m: j.resumen && j.resumen.tamano_m, biblioteca: j.asset && j.asset.id };
    },
    deshacer(e) {
      if (e.que === 'terreno') { if (!window.OOTerreno) throw new Error('No hay terreno.'); OOTerreno.deshacer(); return { hecho: 'terreno' }; }
      A.hacerDeshacer(); return { hecho: 'objetos' };
    }
  };
  const ETIQUETAS: Record<string, (e: any) => string> = {
    estado_mapa: () => 'Mirando el mapa', buscar_catalogo: (e) => 'Buscando «' + (e.texto || '') + '» en el catálogo',
    generar_terreno: (e) => 'Generando terreno (' + ((window.OOProcedural && OOProcedural.ESTILOS[e.estilo]) || { n: e.estilo }).n + ')',
    colocar_objetos: (e) => 'Colocando ' + ((e.objetos || []).length) + ' objetos', pintar_vegetacion: () => 'Pintando vegetación',
    borrar_objetos: (e) => 'Borrando ' + ((e.ids || []).length) + ' objetos', guardar_version: (e) => 'Guardando la versión «' + (e.nombre || '') + '»',
    deshacer: (e) => 'Deshaciendo (' + (e.que || 'objetos') + ')', crear_modelo: (e) => 'Diseñando «' + (e.nombre || 'modelo') + '» (' + ((e.piezas || []).length) + ' piezas)'
  };

  /* ───────── interfaz ───────── */
  const css = document.createElement('style');
  css.textContent = `
  #asis{position:fixed;top:56px;right:12px;bottom:12px;width:min(400px,calc(100vw - 24px));z-index:60;display:flex;flex-direction:column;background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:12px;box-shadow:var(--sombra,0 12px 40px rgba(0,0,0,.35));overflow:hidden}
  #asis[hidden]{display:none}
  #asis .asis-cab{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);font-weight:600}
  #asis .asis-cab span{margin-right:auto}
  #asis .asis-cab button{background:none;border:0;color:var(--fg2);cursor:pointer;padding:4px 8px;border-radius:6px;font:inherit;font-size:12.5px}
  #asis .asis-cab button:hover{background:var(--hover);color:var(--fg)}
  #asis .asis-msjs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px;font-size:13.5px;line-height:1.5}
  #asis .m-yo{align-self:flex-end;background:var(--acc);color:var(--acc-fg,#fff);padding:8px 11px;border-radius:12px 12px 2px 12px;max-width:85%;white-space:pre-wrap}
  #asis .m-ia{align-self:flex-start;background:var(--panel2);padding:8px 11px;border-radius:12px 12px 12px 2px;max-width:92%}
  #asis .m-ia p{margin:0 0 6px}#asis .m-ia p:last-child{margin:0}#asis .m-ia ul{margin:0 0 6px;padding-left:18px}#asis .m-ia li{margin:2px 0}
  #asis .m-her{align-self:flex-start;font-size:12px;color:var(--fg2);display:flex;gap:6px;align-items:center}
  #asis .m-her.ok::before{content:'✓';color:var(--ok)}#asis .m-her.err::before{content:'✕';color:var(--err)}#asis .m-her.va::before{content:'…'}
  #asis .m-err{align-self:stretch;color:var(--err);font-size:12.5px;border:1px solid var(--err);border-radius:8px;padding:6px 9px}
  #asis .asis-vacio{color:var(--fg2);font-size:13px}
  #asis .asis-vacio button{display:block;width:100%;text-align:left;margin-top:6px;background:var(--panel2);border:1px solid var(--line);color:var(--fg);border-radius:8px;padding:7px 9px;cursor:pointer;font:inherit;font-size:12.5px}
  #asis .asis-vacio button:hover{border-color:var(--acc)}
  #asis .asis-lista input{width:100%;box-sizing:border-box;margin-bottom:8px;background:var(--input);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:7px;font:inherit}
  #asis .asis-fila{display:flex;gap:2px;border-radius:8px}#asis .asis-fila.on{background:var(--panel2)}
  #asis .asis-fila button{background:none;border:0;color:var(--fg2);cursor:pointer;padding:7px;border-radius:8px;font:inherit}
  #asis .asis-fila button:hover{background:var(--hover);color:var(--fg)}
  #asis .asis-fila button:first-child{display:block;height:auto;flex:1;min-width:0;text-align:left;color:var(--fg)}
  #asis .asis-fila b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#asis .asis-fila small{color:var(--fg2)}
  #asis form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}
  #asis textarea{flex:1;resize:none;min-height:40px;max-height:140px;background:var(--input);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;font-size:13.5px}
  #asis form button{background:var(--acc);color:var(--acc-fg,#fff);border:0;border-radius:8px;padding:0 14px;font:inherit;font-weight:600;cursor:pointer}
  #asis form button:disabled{opacity:.5;cursor:default}`;
  document.head.appendChild(css);
  const caja = document.createElement('section'); caja.id = 'asis'; caja.hidden = true; caja.setAttribute('aria-label', 'Asistente');
  caja.innerHTML = `<div class="asis-cab"><span>✦ Asistente</span><button type="button" data-asis="lista" title="Tus conversaciones de este proyecto">Conversaciones</button><button type="button" data-asis="nueva" title="Empezar una conversación nueva">Nueva</button><button type="button" data-asis="cerrar" aria-label="Cerrar">✕</button></div>
    <div class="asis-msjs" aria-live="polite"></div>
    <form><textarea rows="2" placeholder="Pídele algo: «rodea el complejo de colinas con un río»…" aria-label="Mensaje para el asistente"></textarea><button type="submit">Enviar</button></form>`;
  document.body.appendChild(caja);
  const msjs = caja.querySelector('.asis-msjs') as HTMLElement, form = caja.querySelector('form') as HTMLFormElement, ta = caja.querySelector('textarea') as HTMLTextAreaElement, bEnviar = form.querySelector('button') as HTMLButtonElement;
  const SUGERENCIAS = ['Rodea el mapa de colinas con un río y bosque', 'Haz una isla tropical con playa y palmeras alrededor del mapa', 'Montañas nevadas al norte y un lago', 'Diseña una fuente de piedra y ponla en el centro', '¿Qué hay en este mapa?'];

  /* Markdown mínimo: párrafos, **negrita** y listas con «- » o «1. » */
  const formato = (t: string): string => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n{2,}/).map((p) => {
    const ls = p.split('\n'), lista = ls.length > 0 && ls.every((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l));
    if (lista) return '<ul>' + ls.map((l) => '<li>' + l.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '') + '</li>').join('') + '</ul>';
    const i = ls.findIndex((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l));
    if (i > 0 && ls.slice(i).every((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l))) return '<p>' + ls.slice(0, i).join('<br>') + '</p><ul>' + ls.slice(i).map((l) => '<li>' + l.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '') + '</li>').join('') + '</ul>';
    return '<p>' + ls.join('<br>') + '</p>';
  }).join('');
  const abajo = (): void => { msjs.scrollTop = msjs.scrollHeight; };
  function añadir(clase: string, html: string): HTMLElement { const d = document.createElement('div'); d.className = clase; d.innerHTML = html; msjs.appendChild(d); abajo(); return d; }
  function pintarTodo(): void {
    msjs.innerHTML = '';
    if (!historial.length) {
      msjs.innerHTML = `<div class="asis-vacio">Puedo generar terreno, colocar objetos del catálogo, diseñar objetos nuevos, pintar vegetación y guardar versiones antes de cambiar nada. Prueba:${SUGERENCIAS.map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
      return;
    }
    for (const m of historial) {
      if (typeof m.content === 'string') { añadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(m.content) : formato(m.content)); continue; }
      for (const b of m.content || []) {
        if (b.type === 'text' && b.text && m.role === 'user' && b.text.startsWith('<contexto>')) continue;
        if (b.type === 'text' && b.text && m.role === 'assistant') añadir('m-ia', formato(b.text));
        else if (b.type === 'text' && b.text && m.role === 'user') añadir('m-yo', esc(b.text));
        else if (b.type === 'tool_use') añadir('m-her ok', esc((ETIQUETAS[b.name] || (() => b.name))(b.input || {})));
      }
    }
  }

  async function pedir(ruta: string, metodo = 'GET', json?: any): Promise<any> {
    const r = await fetch(ruta, { method: metodo, credentials: 'same-origin', cache: 'no-store', headers: json ? { 'Content-Type': 'application/json' } : {}, body: json ? JSON.stringify(json) : undefined });
    const j = await r.json().catch(() => ({ error: 'Se cortó la conexión. Lo que terminó está guardado.' }));   /* llegan espacios mientras Claude piensa */
    if (!r.ok || j.error) throw new Error(j.error || ('Error ' + r.status));
    return j;
  }
  const llamar = (mensaje: any): Promise<any> => pedir('/api/proyectos/' + encodeURIComponent(PROYECTO as string) + '/asistente', 'POST', { sesion: sesion.id, desde: historial.length, mensaje });
  async function abrirSesion(id: string): Promise<void> {
    const s = await pedir(RUTA + '/' + encodeURIComponent(id));
    if (s.origen !== 'editor' || !s.proyecto || s.proyecto.id !== PROYECTO) throw new Error('Esa conversación no es de este proyecto.');
    sesion = s; historial = s.mensajes || [];
  }
  /* Lo que quedó en el navegador (antes vivía ahí) sube una vez; se borra solo si el servidor confirma que guardó lo mismo. */
  async function importar(): Promise<void> {
    for (const almacen of [() => localStorage, () => sessionStorage]) {
      try {
        const crudo = almacen().getItem(CLAVE), ms = JSON.parse(crudo || '[]');
        if (!Array.isArray(ms) || !ms.length) continue;
        const r = await pedir(RUTA + '/importar', 'POST', { origen: 'editor', proyecto: PROYECTO, mensajes: ms });
        if (r.id && r.guardados >= ms.length && almacen().getItem(CLAVE) === crudo) almacen().removeItem(CLAVE);
      } catch { /* se queda en el navegador y se prueba otra vez al volver */ }
    }
  }
  const consulta = (q = ''): Promise<any> => pedir(RUTA + '?limite=100&proyecto=' + encodeURIComponent(PROYECTO as string) + (q ? '&q=' + encodeURIComponent(q) : ''));
  /** La primera vez que se abre: la de ?chat=, o la última de este mapa. */
  async function cargarPrimera(): Promise<void> {
    if (cargada) return;
    cargada = true;
    const pedida = new URLSearchParams(location.search).get('chat');
    ocupado = true; bEnviar.disabled = true; msjs.innerHTML = '<div class="asis-vacio">Cargando…</div>';
    try {
      await (importado || (importado = importar()));
      if (pedida) await abrirSesion(pedida);
      else {
        const u = (await consulta()).sesiones.find((s: any) => s.origen === 'editor' && (!s.mapa || s.mapa === A.mapa));
        if (u) await abrirSesion(u.id);
      }
      pintarTodo();
    } catch (e: any) { pintarTodo(); añadir('m-err', esc(e.message || String(e))); }
    finally { ocupado = false; bEnviar.disabled = false; }
  }
  async function pintarLista(): Promise<void> {
    msjs.innerHTML = '<div class="asis-lista"><input type="search" placeholder="Buscar…" aria-label="Buscar conversaciones"><div></div></div>';
    const inp = msjs.querySelector('input') as HTMLInputElement, z = msjs.querySelector('.asis-lista > div') as HTMLElement; let reloj = 0, turno = 0;
    const cargar = async (): Promise<void> => {
      const t = ++turno;
      try {
        const r = await consulta(inp.value.trim()); if (t !== turno) return;
        z.innerHTML = r.sesiones.map((s: any) => `<div class="asis-fila${sesion && s.id === sesion.id ? ' on' : ''}"><button type="button" data-asis="abrir" data-sid="${esc(s.id)}" data-origen="${esc(s.origen)}"><b>${esc(s.titulo)}</b><small>${esc([s.mapa && s.mapa !== A.mapa ? 'mapa ' + s.mapa : '', s.origen === 'panel' ? 'en el panel' : '', new Date(s.actualizado).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · '))}</small></button>
          <button type="button" data-asis="renombrar" data-sid="${esc(s.id)}" data-titulo="${esc(s.titulo)}" title="Renombrar" aria-label="Renombrar">✎</button><button type="button" data-asis="archivar" data-sid="${esc(s.id)}" title="Archivar" aria-label="Archivar">🗄</button></div>`).join('')
          || `<p class="asis-vacio">${inp.value.trim() ? 'Nada coincide.' : 'Todavía no hay conversaciones de este proyecto.'}</p>`;
      } catch (e: any) { if (t === turno) z.innerHTML = `<p class="m-err">${esc(e.message)}</p>`; }
    };
    inp.addEventListener('input', () => { clearTimeout(reloj); reloj = window.setTimeout(cargar, 250); });
    await cargar();
  }
  async function ejecutar(b: any): Promise<any> {
    const f = herramientas[b.name], et = añadir('m-her va', esc((ETIQUETAS[b.name] || (() => b.name))(b.input || {})));
    try {
      if (!f) throw new Error('Herramienta desconocida: ' + b.name);
      const res = await f(b.input || {}); et.className = 'm-her ok';
      return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(res ?? { ok: true }) };
    } catch (e: any) {
      et.className = 'm-her err'; et.title = e.message || String(e);
      return { type: 'tool_result', tool_use_id: b.id, content: 'Error: ' + (e.message || String(e)), is_error: true };
    }
  }

  /** Manda un mensaje y sigue el bucle hasta que Claude termina. */
  async function enviar(texto: string): Promise<void> {
    texto = String(texto || '').trim(); if (!texto || ocupado) return;
    ocupado = true; bEnviar.disabled = true;
    if (historial.length) pintarTodo(); else msjs.innerHTML = '';
    añadir('m-yo', esc(texto));
    let pensando: HTMLElement | null = añadir('m-her va', 'Pensando'), enviado = false, mensaje: any = texto;
    try {
      if (!sesion) sesion = await pedir(RUTA, 'POST', { origen: 'editor', proyecto: PROYECTO, mapa: A.mapa || undefined });
      for (let v = 0; v < MAX_VUELTAS; v++) {
        const r = await llamar(mensaje);
        enviado = true; pensando?.remove(); pensando = null;
        if (mensaje) historial.push({ role: 'user', content: mensaje });
        if ((r.content || []).length) historial.push({ role: 'assistant', content: r.content });
        mensaje = undefined;
        if (historial.length !== r.n) await abrirSesion(sesion.id);
        for (const b of r.content || []) if (b.type === 'text' && b.text) añadir('m-ia', formato(b.text));
        if (r.stop_reason === 'refusal') { añadir('m-err', 'Claude no puede ayudar con esa petición.'); break; }
        if (r.stop_reason === 'pause_turn') continue;
        if (r.stop_reason === 'max_tokens') { añadir('m-err', 'La respuesta se cortó por larga. Pídele que siga.'); break; }
        if (r.stop_reason !== 'tool_use') break;
        const usos = (r.content || []).filter((b: any) => b.type === 'tool_use'), resultados = [];
        for (const b of usos) resultados.push(await ejecutar(b));
        mensaje = resultados;
        if (v === MAX_VUELTAS - 1) añadir('m-err', 'El asistente llevaba demasiados pasos seguidos y se detuvo. Escríbele para que siga.');
      }
    } catch (e: any) {
      if (sesion) await abrirSesion(sesion.id).catch(() => { /* se queda lo que había */ });   /* el servidor manda: así queda como está guardado */
      pintarTodo(); añadir('m-err', esc(e.message || String(e)));
      if (!enviado && !ta.value) ta.value = texto;
    }
    finally { ocupado = false; bEnviar.disabled = false; ta.focus(); }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); const t = ta.value; if (ocupado) return; ta.value = ''; enviar(t); });
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  caja.addEventListener('keydown', (e) => e.stopPropagation()); /* que los atajos del editor no salten mientras escribes */
  caja.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, s = t.closest<HTMLElement>('[data-sug]'), a = t.closest<HTMLElement>('[data-asis]');
    if (s) enviar(s.dataset.sug || '');
    else if (a && a.dataset.asis === 'cerrar') caja.hidden = true;
    else if (a && !ocupado) accion(a.dataset.asis || '', a).catch((ex: any) => añadir('m-err', esc(ex.message || String(ex))));
  });
  async function accion(q: string, a: HTMLElement): Promise<void> {
    const id = a.dataset.sid || '';
    if (q === 'nueva') { historial = []; sesion = null; pintarTodo(); ta.focus(); }
    else if (q === 'lista') await pintarLista();
    else if (q === 'abrir' && a.dataset.origen === 'panel') window.open('/app#asistente?s=' + encodeURIComponent(id), '_blank', 'noopener');
    else if (q === 'abrir') { await abrirSesion(id); pintarTodo(); ta.focus(); }
    else if (q === 'renombrar') { const t = prompt('Nombre de la conversación', a.dataset.titulo || ''); if (t && t.trim()) { await pedir(RUTA + '/' + id, 'PATCH', { titulo: t }); await pintarLista(); } }
    else if (q === 'archivar') { await pedir(RUTA + '/' + id, 'PATCH', { archivada: true }); if (sesion && sesion.id === id) { sesion = null; historial = []; } await pintarLista(); }
  }
  function abrir(): void { caja.hidden = false; if (!cargada) cargarPrimera(); else pintarTodo(); ta.focus(); }

  importado = importar();

  /* botón en la barra de arriba, solo si el servidor tiene el asistente configurado */
  fetch('/api/config', { cache: 'no-store' }).then((r) => r.json()).then((c) => {
    if (!c || !c.asistente) return;
    const ref = document.getElementById('bAtajos'); if (!ref || !ref.parentNode) return;
    const b = document.createElement('button'); b.id = 'bAsistente'; b.title = 'Asistente: pídele que genere terreno o coloque objetos';
    b.innerHTML = '<span aria-hidden="true">✦</span><span class="lbl">Asistente</span>';
    b.addEventListener('click', () => (caja.hidden ? abrir() : (caja.hidden = true)));
    ref.parentNode.insertBefore(b, ref);
    if (new URLSearchParams(location.search).get('chat')) abrir();
  }).catch(() => { /* sin asistente */ });

  window.OOAsistente = { abrir, enviar, herramientas, historial: () => historial };
})();
