/* #asistente: chat con Claude en el panel. Usa las mismas herramientas que el servidor MCP (api/app/rutas/asistente.py → /api/asistente),
   que se ejecutan en el servidor con tu sesión: crear mapas con relieve, colocar objetos y paredes, versiones, biblioteca y diseñar
   modelos 3D nuevos con piezas. Todo el trabajo corre en el servidor (sitio/src/encargo.ts → api/app/rutas/encargos.py): aquí se crea el
   encargo y se mira su avance; sigue aunque cambies de página o cierres la pestaña, y al volver se retoma.
   Las conversaciones se guardan en la base (/api/asistente/sesiones): el servidor tiene el historial y aquí solo se manda lo nuevo.
   #asistente?s=<id> abre una; #asistente?proyecto=<id>&mapa=<m> o ?asset=<id> enseña las de ese mapa o modelo y crea ahí las nuevas.
   Carpetas y juegos (api/app/juegos.py): ?carpeta=<id> (o «ninguna») enseña las de esa carpeta y crea ahí las nuevas; «Mover a…» la cambia.
   Las instrucciones, los archivos y el juego le llegan a Claude solos en el primer mensaje (y una vez más si cambian). */
import { htmlAdjuntosDe, montarAdjuntos, type Adjuntos } from '../../adjuntos';
import { enlazarPropuestas, htmlPropuesta, type Propuesta } from '../../mejoras';
import { api, aviso, esc, fechaRel, urlCreador, urlMisAssets } from '../../comun';
import { $ } from '../../dom';
import { activo, actividad, ENC, finalDe, masNuevo, mirar, nuevaClave, pedir, type Encargo, type ErrorEncargo } from '../../encargo';
import type { AssetBiblioteca, Carpeta, SesionIA } from '../../tipos';
import { cargarProyectos, principal, proyectos } from '../estado';
import { cabecera } from '../piezas';

interface Filtro { proyecto?: string; mapa?: string; asset?: string; carpeta?: string }

const RUTA = '/api/asistente/sesiones', CONTEXTO = '<contexto>';
let historial: any[] = [], sesion: SesionIA | null = null, lista: SesionIA[] = [], hayMas = false;
let filtro: Filtro = {}, buscar = '', verArchivadas = false, turnoVista = 0, turnoLista = 0;
let ocupado = false, configurado: boolean | null = null, enlazado = false;
let encargo: Encargo | null = null, dejarDeMirar: (() => void) | null = null, adj: Adjuntos | null = null;
let carpetas: Carpeta[] = [];

const USOS: [string, string, string[]][] = [
  ['Crear mapas', 'Mapas en blanco con relieve, desde una plantilla o desde la biblioteca, ya amueblados.', [
    'Crea un mapa de 200 × 150 m con colinas y un río, y pon una plaza con bancas y farolas en el centro',
    'Hazme un parqueadero de 40 plazas con árboles alrededor',
    'Crea una isla tropical de 120 × 120 m con una cabaña en el centro']],
  ['Crear assets', 'Objetos 3D nuevos hechos con piezas; quedan en tu biblioteca y puedes publicarlos.', [
    'Diseña una fuente de piedra con agua y guárdala en mi biblioteca',
    'Crea una caseta de vigilancia con tejado a dos aguas',
    'Haz una parada de bus con techo de vidrio y una banca']],
  ['Editar mis mapas', 'Coloca, mueve o borra objetos, levanta paredes y guarda versiones antes de tocar nada.', [
    '¿Qué mapas tengo y qué hay en el último que edité?',
    'En mi último mapa, pon una fila de árboles cada 8 m en el borde norte',
    'Levanta una casa de 10 × 8 m con dos habitaciones en mi último mapa']],
  ['Biblioteca y publicar', 'Busca modelos, piezas y plantillas, colócalos en un mapa o guarda los tuyos.', [
    '¿Qué modelos hay en la biblioteca?',
    'Guarda mi último mapa como plantilla',
    'Guarda una versión de todos mis mapas con el nombre «copia de hoy»']],
];

const ETIQUETAS: Record<string, string> = {
  quien_soy: 'Mirando tu cuenta', listar_proyectos: 'Mirando tus proyectos', crear_proyecto: 'Creando el proyecto', ver_proyecto: 'Mirando el proyecto',
  renombrar_proyecto: 'Renombrando', duplicar_proyecto: 'Duplicando el proyecto', mover_a_papelera: 'Mandando a la papelera',
  buscar_catalogo: 'Buscando en el catálogo', listar_objetos: 'Mirando los objetos', colocar_objetos: 'Colocando objetos', crear_paredes: 'Levantando paredes',
  editar_objetos: 'Moviendo objetos', borrar_objetos: 'Borrando objetos', generar_terreno: 'Pidiendo el terreno', guardar_version: 'Guardando una versión',
  listar_versiones: 'Mirando las versiones', restaurar_version: 'Restaurando una versión', buscar_biblioteca: 'Buscando en la biblioteca', leer_modelo: 'Leyendo el modelo', cambiar_modelo: 'Guardando una versión nueva del modelo', historial_modelo: 'Mirando las versiones del modelo', volver_a_version: 'Volviendo a una versión del modelo',
  crear_modelo: 'Diseñando el modelo', anadir_asset_a_proyecto: 'Añadiendo el modelo al proyecto', editar_asset: 'Cambiando el asset',
  publicar_asset_de_proyecto: 'Publicando el modelo', publicar_mapa: 'Publicando el mapa', medir_objetos: 'Midiendo objetos', medir_distancias: 'Midiendo distancias',
  altura_terreno: 'Mirando la altura del terreno', buscar_espacio_libre: 'Buscando un sitio libre', alinear_objetos: 'Alineando objetos', revisar_mapa: 'Revisando el mapa', analizar_mapa: 'Analizando el mapa',
  // catálogo nuevo del MCP (las de arriba siguen para leer conversaciones guardadas antes del cambio de nombres)
  listar_mapas: 'Mirando tus mapas', crear_mapa: 'Creando el mapa', ver_mapa: 'Mirando el mapa', editar_mapa: 'Cambiando el mapa',
  duplicar_mapa: 'Duplicando el mapa', borrar_mapa: 'Mandando a la papelera', restaurar_papelera: 'Sacando de la papelera',
  listar_plantillas: 'Mirando las plantillas', guardar_plantilla: 'Guardando la plantilla', ver_objeto: 'Mirando los objetos',
  colocar_asset: 'Colocando', crear_objeto: 'Creando la forma', editar_vertices: 'Editando los puntos', duplicar_objetos: 'Duplicando objetos',
  agrupar: 'Agrupando', desagrupar: 'Desagrupando', crear_capa: 'Creando la capa', editar_capa: 'Cambiando la capa', borrar_capa: 'Borrando la capa',
  listar_operaciones: 'Mirando las operaciones', aplicar_operaciones: 'Aplicando cambios', ver_historial: 'Mirando el historial',
  listar_assets: 'Buscando assets', ver_asset: 'Mirando el asset', crear_asset: 'Diseñando el asset',
  crear_asset_desde_seleccion: 'Guardando como asset', aplicar_override_a_prefab: 'Llevando los cambios a la pieza',
  revertir_instancia: 'Dejando la copia como la pieza', desvincular_instancia: 'Desvinculando la copia', editar_juego: 'Cambiando el juego',
  exportar_mapa: 'Exportando el mapa', importar_mapa: 'Importando el mapa',
  // las del editor y el creador (sus conversaciones también se leen aquí)
  estado_mapa: 'Mirando el mapa', construir: 'Construyendo', pintar_vegetacion: 'Pintando vegetación', medir: 'Midiendo', deshacer: 'Deshaciendo',
  ver_modelo: 'Mirando el modelo', definir_modelo: 'Cambiando el modelo',
  ver_juego: 'Mirando el juego', crear_juego: 'Creando el juego', cambiar_juego: 'Cambiando el juego', anadir_al_juego: 'Añadiendo al juego',
};
// las que dejan un modelo nuevo o cambiado (las tres primeras, de conversaciones viejas)
const MODELO_HECHO = new Set(['crear_modelo', 'cambiar_modelo', 'volver_a_version', 'crear_asset', 'editar_asset', 'restaurar_version']);
function etiqueta(b: any): string {
  const e = b.input || {}, n = Array.isArray(e.objetos) ? e.objetos.length : Array.isArray(e.paredes) ? e.paredes.length : Array.isArray(e.ids) ? e.ids.length : 0;
  let t = ETIQUETAS[b.name] || b.name;
  if ((b.name === 'crear_modelo' || b.name === 'crear_asset') && Array.isArray(e.piezas)) t += ' «' + (e.nombre || '') + '» (' + e.piezas.length + ' piezas)';
  else if ((b.name === 'crear_proyecto' || b.name === 'crear_mapa') && e.nombre) t += ' «' + e.nombre + '»';
  else if (b.name === 'buscar_catalogo' && e.texto) t += ': «' + e.texto + '»';
  else if (n) t += ' (' + n + ')';
  return t;
}

/* Markdown mínimo: párrafos, **negrita**, `código`, [enlaces](https://…) y listas */
/* Las conversaciones viejas guardan enlaces a http://localhost:8000: dentro de la web son rutas de este mismo sitio. */
const sinLocalhost = (t: string): string => t.replace(/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?=\/)/gi, '');
const enLinea = (t: string): string => esc(sinLocalhost(t)).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_m, txt, url) => `<a href="${url}"${url.startsWith(location.origin) || url.startsWith('/') ? '' : ' target="_blank" rel="noopener"'}>${txt}</a>`);
const ITEM = /^\s*(?:[-*•]|\d+\.)\s+/;
const formato = (t: string): string => String(t).split(/\n{2,}/).map(p => {
  const ls = p.split('\n'), i = ls.findIndex(l => ITEM.test(l));
  if (i >= 0 && ls.slice(i).every(l => ITEM.test(l))) return (i > 0 ? '<p>' + ls.slice(0, i).map(enLinea).join('<br>') + '</p>' : '') + '<ul>' + ls.slice(i).map(l => '<li>' + enLinea(l.replace(ITEM, '')) + '</li>').join('') + '</ul>';
  if (/^#{1,4}\s/.test(ls[0])) return '<h4>' + enLinea(ls[0].replace(/^#+\s*/, '')) + '</h4>' + (ls.length > 1 ? '<p>' + ls.slice(1).map(enLinea).join('<br>') + '</p>' : '');
  return '<p>' + ls.map(enLinea).join('<br>') + '</p>';
}).join('');

const caja = (): HTMLElement | null => $('#chatMsjs');
function añadir(clase: string, html: string): HTMLElement | null {
  const c = caja(); if (!c) return null;
  const d = document.createElement('div'); d.className = clase; d.innerHTML = html; c.appendChild(d); c.scrollTop = c.scrollHeight; return d;
}
/* Tarjeta con la miniatura de un modelo recién creado o cambiado (sale del resultado de crear_asset, editar_asset o restaurar_version). */
function tarjetaModelo(resultado: string): void {
  let j: any; try { j = JSON.parse(resultado); } catch { return; }
  const id = j && j.asset && j.asset.id; if (!id) return;
  const d = añadir('m-modelo', '<span class="cargando">…</span>'); if (!d) return;
  api<any>('/api/biblioteca/assets/' + encodeURIComponent(id)).then(a => {
    d.innerHTML = `${a.mini ? `<img src="${esc(a.mini)}" alt="">` : ''}<div><b>${esc(a.nombre)}</b><small>${(a.tamano_m || []).map((v: number) => (Math.round(v * 100) / 100).toString().replace('.', ',')).join(' × ')} m · ${a.visibilidad === 'publica' ? 'público' : 'privado'}${j.asset.version > 1 ? ' · versión ' + j.asset.version : ''}</small>
      <span class="fila-btn"><a class="btn fantasma peq" href="${esc(a.url)}" download>Descargar .glb</a><a class="btn fantasma peq" href="${esc(urlMisAssets(a.id).slice(4))}">Ver en Mis assets</a></span></div>`;
  }).catch(() => d.remove());
}

function pintar(): void {
  const c = caja(); if (!c) return;
  c.innerHTML = '';
  if (!historial.length) {
    c.innerHTML = `<div class="chat-usos">${USOS.map(([t, d, ej]) => `<section><h3>${esc(t)}</h3><p>${esc(d)}</p>${ej.map(s => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</section>`).join('')}</div>`;
    return;
  }
  const resultados = new Map<string, any>();
  for (const m of historial) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') resultados.set(b.tool_use_id, b);
  const rev = (i: number): void => { const t = sesion?.revisiones?.[String(i)]; if (t) pintarRevision(t); };
  for (const [i, m] of historial.entries()) {
    rev(i);
    if (m.role === 'user') { const h = htmlAdjuntosDe(m.content); if (h) añadir('m-yo m-adj', h); }
    if (typeof m.content === 'string') { añadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(m.content) : formato(m.content)); continue; }
    for (const b of m.content || []) {
      if (b.type === 'text' && b.text && !(m.role === 'user' && b.text.startsWith(CONTEXTO))) añadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(b.text) : formato(b.text));
      else if (b.type === 'tool_use' && b.name === 'proponer_mejoras') {
        const r = resultados.get(b.id);
        añadir('m-mj', htmlPropuesta(b.id, (b.input || {}) as Propuesta, i === historial.length - 1 && !r && !activo(encargo) && !ocupado && !soloLeer(), r ? String(r.content || '') : null));
      } else if (b.type === 'tool_use') {
        const r = resultados.get(b.id), el = añadir('m-her ' + (r ? (r.is_error ? 'err' : 'ok') : activo(encargo) ? 'va' : 'err'), esc(etiqueta(b)));
        if (el && r && r.is_error) el.title = String(r.content || '');
        if (MODELO_HECHO.has(b.name) && r && !r.is_error) tarjetaModelo(String(r.content || ''));
      }
    }
  }
  rev(historial.length);
  pintarEstado();
}
const etiquetaNombre = (nombre: string): string => ETIQUETAS[nombre] || nombre;
function pintarEstado(): void {
  const e = encargo; if (!e) return;
  const donde = sesion?.origen === 'creador' ? 'que abras el creador' : 'que abras el editor de este mapa';
  if (activo(e)) { añadir('m-her va', esc(actividad(e, etiquetaNombre, donde)) + (e.pasos ? ` <small>· paso ${e.pasos}</small>` : '')); return; }
  const f = finalDe(e);
  if (f) añadir(f.clase, esc(f.texto) + (f.reintentar && !soloLeer() ? ' <button type="button" class="btn fantasma peq" data-chat="reintentar">Reintentar</button>' : ''));
}
/** Repinta sin perder la posición si la persona subió a leer. */
function repintar(): void {
  const c = caja(), abajo = !c || c.scrollHeight - c.scrollTop - c.clientHeight < 40;
  pintar(); estadoForm();
  const c2 = caja(); if (c2 && abajo) c2.scrollTop = c2.scrollHeight;
}
function pintarRevision(t: string): void { añadir('m-her ' + (t.includes('Queda por mirar') ? 'av' : 'ok'), esc(t)); }

/** Vuelve a leer la conversación del servidor, que es quien manda (p. ej. si se perdió un evento). */
async function releer(): Promise<void> {
  if (!sesion) return;
  try { const s = await api<SesionIA & { encargo?: Encargo }>(RUTA + '/' + sesion.id); historial = s.mensajes || []; sesion = s; encargo = s.encargo || null; }
  catch { /* se queda lo que había */ }
}

/** Mira la conversación abierta: mensajes nuevos y estado del encargo, en vivo. Se deja de mirar al salir de la vista. */
function seguir(): void {
  dejarDeMirar?.(); dejarDeMirar = null;
  if (!sesion || !caja()) return;
  const sid = sesion.id;
  let antes = activo(encargo);
  dejarDeMirar = mirar(sid, historial.length, {
    mensaje: (n, m) => {
      if (!caja()) { dejarDeMirar?.(); dejarDeMirar = null; return; }     // se salió de la vista
      if (!sesion || sesion.id !== sid) return;
      if (n === historial.length) { historial.push(m); repintar(); }
      else if (n > historial.length) releer().then(() => { repintar(); seguir(); });
    },
    encargo: e => {
      if (!sesion || sesion.id !== sid) return;
      encargo = e; repintar();
      if (antes && !activo(e)) { refrescarLista(); cargarProyectos().catch(() => { /* la lista del menú se actualiza en la próxima carga */ }); }
      antes = activo(e);
    },
    revisiones: r => { if (sesion && sesion.id === sid) { sesion.revisiones = r; repintar(); } },
  });
}

/** Manda un mensaje (o, sin texto, sigue lo que quedó a medias): crea el encargo y el servidor hace el resto. */
async function enviar(texto?: string, eleccion?: { elegidas: number[] }): Promise<void> {
  const t = String(texto || '').trim(), ids = adj && texto !== undefined ? adj.ids() : [];
  if (ocupado || activo(encargo) || (texto !== undefined && !t && !ids.length)) return;
  if (eleccion) añadir('m-yo', eleccion.elegidas.length ? 'Aplicar ' + eleccion.elegidas.length + (eleccion.elegidas.length === 1 ? ' mejora' : ' mejoras') : 'Ninguna mejora');
  if (adj && adj.ocupado()) { añadir('m-her av', 'Espera a que terminen de subir los adjuntos.'); return; }
  ocupado = true; estadoForm();
  if (t || ids.length) { if (!historial.length) { const c = caja(); if (c) c.innerHTML = ''; } if (ids.length) añadir('m-yo', '📎 ' + ids.length + (ids.length === 1 ? ' adjunto' : ' adjuntos')); if (t) añadir('m-yo', esc(t)); añadir('m-her va', 'Enviando'); }
  try {
    if (!sesion) {
      sesion = await api<SesionIA>(RUTA, { method: 'POST', json: { origen: 'panel', ...filtro } });
      if (caja()) history.replaceState(null, '', '#asistente?s=' + sesion.id);
      pintarCabecera();
    }
    const r = await pedir<{ encargo: Encargo }>('/api/asistente', { version: 2, sesion: sesion.id, desde: historial.length, mensaje: t || undefined, adjuntos: ids.length ? ids : undefined, eleccion, clave: nuevaClave() });
    if (ids.length && adj) adj.vaciar();
    encargo = masNuevo(encargo, r.encargo);
    if (!dejarDeMirar) seguir();
    refrescarLista();
  } catch (e: any) {
    const x = e as ErrorEncargo;
    if (x.code === 'ocupada' && x.datos?.encargo) encargo = masNuevo(encargo, x.datos.encargo);
    else if (x.code === 'desactualizada') await releer();
    seguir(); pintar();
    añadir('m-err', esc(x.message || String(x)));
    const ta = $('#chatTexto') as HTMLTextAreaElement | null; if (t && ta && !ta.value) ta.value = t;
  }
  finally { ocupado = false; repintar(); ($('#chatTexto') as HTMLTextAreaElement | null)?.focus(); }
}
async function detener(): Promise<void> {
  if (!encargo) return;
  // primero la respuesta y después comparar: si se lee «encargo» antes del await, un evento que llegue mientras tanto se pisaría
  try { const r = await pedir<{ encargo: Encargo }>(ENC + encargo.id + '/detener', {}); encargo = masNuevo(encargo, r.encargo); repintar(); }
  catch (e: any) { aviso(e.message, 'err'); }
}

/* ───────── lista de conversaciones ───────── */
const consulta = (): string => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filtro)) if (v) q.set(k, v);
  return q.toString();
};
const hashFiltro = (): string => '#asistente' + (consulta() ? '?' + consulta() : '');
const deQue = (s: SesionIA): string => [s.proyecto && s.proyecto.nombre, s.asset && s.asset.nombre].filter(Boolean).join(' · ');
const nombreCarpeta = (c: { nombre: string; icono: string; juego?: boolean; es_juego?: boolean }): string => (c.icono || (c.juego || c.es_juego ? '🎮' : '📁')) + ' ' + c.nombre;

export async function refrescarLista(mas = false): Promise<void> {
  const z = $('#chatLista'); if (!z) return;
  const t = ++turnoLista, q = new URLSearchParams(consulta());
  if (buscar) q.set('q', buscar);
  if (verArchivadas) q.set('archivadas', 'true');
  if (mas) q.set('desde', String(lista.length));
  try {
    const r = await api<{ sesiones: SesionIA[]; hay_mas: boolean }>(RUTA + '?' + q);
    if (t !== turnoLista) return;
    lista = mas ? lista.concat(r.sesiones) : r.sesiones; hayMas = r.hay_mas;
  } catch (e: any) { if (t === turnoLista) z.innerHTML = `<p class="ayuda">${esc(e.message)}</p>`; return; }
  z.innerHTML = lista.map(s => `<button type="button" data-chat="abrir" data-sid="${esc(s.id)}"${sesion && s.id === sesion.id ? ' class="on" aria-current="true"' : ''}>
      <b>${esc(s.titulo)}</b><small>${esc([!filtro.carpeta && s.carpeta ? nombreCarpeta(s.carpeta) : '', deQue(s), s.origen === 'editor' ? 'en el editor' : s.origen === 'creador' ? 'en el creador' : '', fechaRel(s.actualizado)].filter(Boolean).join(' · '))}</small></button>`).join('')
    + (hayMas ? '<button type="button" class="chat-mas" data-chat="mas">Ver más</button>' : '')
    || `<p class="ayuda">${buscar ? 'Nada coincide.' : verArchivadas ? 'No hay archivadas.' : 'Todavía no hay conversaciones aquí.'}</p>`;
}

function pintarCabecera(): void {
  const z = $('#chatCab'); if (!z) return;
  if (!sesion) { z.innerHTML = '<b>Conversación nueva</b>'; return; }
  const s = sesion;
  z.innerHTML = `<b title="${esc(s.titulo)}">${esc(s.titulo)}</b>${s.carpeta ? `<a class="insignia carpeta" href="#juegos?id=${esc(s.carpeta.id)}" title="Usa las instrucciones, los archivos y el contexto de ${s.carpeta.juego ? 'este juego' : 'esta carpeta'}">${esc(nombreCarpeta(s.carpeta))}</a>` : ''}${deQue(s) ? `<span class="insignia">${esc(deQue(s))}</span>` : ''}
    <span class="chat-acc"><button class="btn fantasma peq" type="button" data-chat="renombrar">Renombrar</button>
    <button class="btn fantasma peq" type="button" data-chat="mover">Mover a…</button>
    <button class="btn fantasma peq" type="button" data-chat="asociar">Asociar…</button>
    <button class="btn fantasma peq" type="button" data-chat="archivar">${s.archivada ? 'Recuperar' : 'Archivar'}</button></span>`;
}

async function cambiarSesion(cambios: Record<string, unknown>): Promise<void> {
  if (!sesion) return;
  const { mensajes } = sesion, n = await api<SesionIA>(RUTA + '/' + sesion.id, { method: 'PATCH', json: cambios });
  sesion = { ...n, mensajes }; pintarCabecera(); refrescarLista();
}

/* Elegir de qué proyecto y modelo trata la conversación. */
async function asociar(): Promise<void> {
  if (!sesion) return;
  const s = sesion, del = s.origen === 'editor';
  let assets: AssetBiblioteca[] = [];
  try { assets = await api<AssetBiblioteca[]>('/api/biblioteca/assets?mios=true'); } catch { /* sin biblioteca */ }
  const op = (id: string, nombre: string, elegido?: string): string => `<option value="${esc(id)}"${id === elegido ? ' selected' : ''}>${esc(nombre)}</option>`;
  const otro = s.asset && !assets.some(a => a.id === s.asset!.id) ? op(s.asset.id, s.asset.nombre, s.asset.id) : '';
  const d = document.createElement('dialog'); d.className = 'dlg-asociar';
  d.innerHTML = `<form method="dialog"><h2>¿De qué trata esta conversación?</h2>
    <label>Mapa<select name="proyecto"${del ? ' disabled' : ''}><option value="">— Ninguno —</option>${proyectos.map(p => op(p.id, p.nombre, s.proyecto?.id)).join('')}</select></label>
    <label>Modelo de la biblioteca<select name="asset"><option value="">— Ninguno —</option>${otro}${assets.map(a => op(a.id, a.nombre, s.asset?.id)).join('')}</select></label>
    <div class="fila-btn"><button class="btn fantasma" value="no">Cancelar</button><button class="btn prim" value="si">Guardar</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => {
    const f = d.querySelector('form') as HTMLFormElement, val = (n: string): string | null => (f.elements.namedItem(n) as HTMLSelectElement).value || null;
    if (d.returnValue === 'si') {
      const p = val('proyecto'), c: Record<string, unknown> = { asset: val('asset') };
      if (!del && p !== (s.proyecto?.id || null)) c.proyecto = p;
      cambiarSesion(c).catch(e => aviso(e.message, 'err'));
    }
    d.remove();
  });
  d.showModal();
}

/* Mover la conversación a una carpeta o juego (o sacarla). */
function mover(): void {
  if (!sesion) return;
  const s = sesion, op = (id: string, t: string): string => `<option value="${esc(id)}"${(s.carpeta?.id || 'ninguna') === id ? ' selected' : ''}>${esc(t)}</option>`;
  const d = document.createElement('dialog'); d.className = 'dlg-asociar';
  d.innerHTML = `<form method="dialog"><h2>Mover a…</h2>
    <label>Carpeta o juego<select name="carpeta">${op('ninguna', '— Sin carpeta —')}${carpetas.map(c => op(c.id, nombreCarpeta(c))).join('')}</select></label>
    <p class="ayuda">En su próximo mensaje, el asistente recibe las instrucciones y los archivos de la carpeta (y el contexto del juego).</p>
    <div class="fila-btn"><button class="btn fantasma" value="no">Cancelar</button><button class="btn prim" value="si">Mover</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => {
    const v = ((d.querySelector('select') as HTMLSelectElement).value);
    if (d.returnValue === 'si' && v !== (s.carpeta?.id || 'ninguna')) cambiarSesion({ carpeta: v }).then(() => aviso('Conversación movida.')).catch(e => aviso(e.message, 'err'));
    d.remove();
  });
  d.showModal();
}

async function accionChat(a: string, el: HTMLElement): Promise<void> {
  if (a === 'mas') { refrescarLista(true); return; }
  if (a === 'mover') { mover(); return; }
  if (a === 'reintentar') { enviar(); return; }
  if (a === 'asociar') { asociar(); return; }
  if (a === 'renombrar' && sesion) {
    const t = prompt('Nombre de la conversación', sesion.titulo);
    if (t && t.trim()) await cambiarSesion({ titulo: t });
    return;
  }
  if (a === 'abrir') { location.hash = '#asistente?s=' + el.dataset.sid; return; }
  if (ocupado) { aviso('Espera un momento.'); return; }
  if (a === 'archivar' && sesion) {
    const archivar = !sesion.archivada;
    await cambiarSesion({ archivada: archivar });
    aviso(archivar ? 'Archivada. La encuentras en «Archivadas».' : 'Recuperada.');
    if (!archivar) return;
  }
  if (a === 'todas') filtro = {};
  if (a === 'nueva' || a === 'archivar' || a === 'todas') {
    dejarDeMirar?.(); dejarDeMirar = null; sesion = null; historial = []; encargo = null;
    if (location.hash === hashFiltro()) vistaAsistente(); else location.hash = hashFiltro();
  }
}

/* Las del editor y las del creador usan sus herramientas: aquí se leen y se siguen allí. */
const soloLeer = (): boolean => !!sesion && sesion.origen !== 'panel';
function estadoForm(): void {
  const b = $('#chatEnviar') as HTMLButtonElement | null, trabajando = activo(encargo);
  const l = $('#chatForm'); if (l) l.hidden = soloLeer();
  if (b) { b.disabled = ocupado; b.textContent = trabajando ? 'Detener' : 'Enviar'; b.classList.toggle('peligro', trabajando); }
}

const AVISO_APAGADO = `<div class="vacio"><h3>El asistente no está activado en este servidor</h3>
  <p>Necesita una API key de Claude. El administrador la añade como <code>CLAUDE_API</code> (o <code>ANTHROPIC_API_KEY</code>) en las variables del
  servidor —en producción, en la bóveda del panel, grupo <code>map-creator-app</code>— y redespliega. Mientras tanto puedes usar el
  <a href="#cuenta" data-ir-conexiones>MCP con Claude Code</a>, que hace lo mismo desde tu equipo.</p></div>`;

function selectorCarpeta(): string {
  if (!carpetas.length && !filtro.carpeta) return '';
  const op = (id: string, t: string): string => `<option value="${esc(id)}"${(filtro.carpeta || '') === id ? ' selected' : ''}>${esc(t)}</option>`;
  const juegos = carpetas.filter(c => c.es_juego), sueltas = carpetas.filter(c => !c.es_juego);
  return `<select id="chatCarpeta" aria-label="Carpeta">${op('', 'Todas las conversaciones')}`
    + (juegos.length ? `<optgroup label="Juegos">${juegos.map(c => op(c.id, nombreCarpeta(c))).join('')}</optgroup>` : '')
    + (sueltas.length ? `<optgroup label="Carpetas">${sueltas.map(c => op(c.id, nombreCarpeta(c))).join('')}</optgroup>` : '')
    + op('ninguna', 'Sin carpeta') + '</select>';
}

function pieFiltro(): string {
  const p = filtro.proyecto && proyectos.find(x => x.id === filtro.proyecto);
  if (!filtro.proyecto && !filtro.asset) return '';
  return `<p class="chat-filtro">Solo las de ${p ? '«' + esc(p.nombre) + '»' : filtro.asset ? 'este modelo' : 'este mapa'} <button type="button" data-chat="todas">Ver todas</button></p>`;
}

export async function vistaAsistente(): Promise<void> {
  const t = ++turnoVista, q = new URLSearchParams(location.hash.split('?')[1] || ''), sid = q.get('s');
  dejarDeMirar?.(); dejarDeMirar = null;
  if (!sid && !ocupado) {
    filtro = {};
    for (const k of ['proyecto', 'mapa', 'asset', 'carpeta'] as const) { const v = q.get(k); if (v) filtro[k] = v; }
    sesion = null; historial = []; encargo = null;
  }
  principal.innerHTML = cabecera('Asistente', 'Pídele en lenguaje normal que cree mapas, diseñe objetos 3D, coloque cosas o publique en la biblioteca. Trabaja con tus permisos y guarda versiones antes de cambios grandes.',
    '<button class="btn prim" type="button" data-chat="nueva">Conversación nueva</button>')
    + '<div id="chatZona"><div class="cargando">Cargando…</div></div>';
  try { carpetas = (await api<{ carpetas: Carpeta[] }>('/api/carpetas')).carpetas; } catch { carpetas = []; }
  if (t !== turnoVista) return;
  if (configurado === null) {
    try { const c = await fetch('/api/config', { cache: 'no-store' }).then(r => r.json()); configurado = !!(c && c.asistente); } catch { configurado = false; }
  }
  if (sid && !ocupado) {      // siempre del servidor: al volver a la página, el encargo pudo avanzar o terminar
    try { const s = await api<SesionIA & { encargo?: Encargo }>(RUTA + '/' + encodeURIComponent(sid)); if (t !== turnoVista) return; sesion = s; historial = s.mensajes || []; encargo = s.encargo || null; }
    catch (e: any) { if (t !== turnoVista) return; sesion = null; historial = []; encargo = null; aviso(e.message, 'err'); }
  }
  const z = $('#chatZona'); if (!z || t !== turnoVista) return;
  const s = sesion, delCreador = !!s && s.origen === 'creador';
  const irEditor = s && delCreador ? urlCreador({ id: s.asset ? s.asset.id : null, volver: '/app#asistente?s=' + s.id }) + (s.asset ? '&' : '?') + 'chat=' + encodeURIComponent(s.id)
    : s && soloLeer() && s.proyecto && s.proyecto.rol !== 'lector'
    ? `/editor/?p=${encodeURIComponent(s.proyecto.id)}&m=${encodeURIComponent(s.proyecto.mapa)}&chat=${encodeURIComponent(s.id)}` : '';
  z.innerHTML = `<div class="chat-marco">
    <aside class="chat-lado" aria-label="Conversaciones">
      <input type="search" id="chatBuscar" placeholder="Buscar conversaciones…" aria-label="Buscar conversaciones" value="${esc(buscar)}">
      ${selectorCarpeta()}
      ${pieFiltro()}
      <div class="chat-lista" id="chatLista"><p class="ayuda">Cargando…</p></div>
      <label class="chk"><input type="checkbox" id="chatArch"${verArchivadas ? ' checked' : ''}> Archivadas</label>
    </aside>
    <div class="chat"><div class="chat-cab" id="chatCab"></div>
      ${configurado ? `<div class="chat-msjs" id="chatMsjs" aria-live="polite"></div>
      ${s && soloLeer() ? `<p class="chat-editor">Esta conversación es del ${delCreador ? 'creador de assets' : 'editor'}. ${irEditor ? `<a class="btn prim peq" href="${irEditor}">Seguirla allí</a>` : 'Ya no puedes editar su mapa, así que solo se puede leer.'}</p>` : ''}
      <form id="chatForm" class="chat-form"><textarea id="chatTexto" rows="2" placeholder="Por ejemplo: «crea un parque con un lago y diseña una banca de madera para ponerla alrededor»" aria-label="Mensaje para el asistente"></textarea>
        <button class="btn prim" id="chatEnviar" type="submit">Enviar</button></form>
      <p class="ayuda chat-pie">Usa Claude (Anthropic). Cada mensaje puede hacer varias llamadas; hay un límite por hora. Las conversaciones se guardan en tu cuenta y solo las ves tú.</p>`
    : (s ? '<div class="chat-msjs" id="chatMsjs"></div>' : '') + AVISO_APAGADO}</div></div>`;
  pintarCabecera(); refrescarLista(); pintar(); estadoForm(); seguir();
  const f = $('#chatForm') as HTMLFormElement | null, ta = $('#chatTexto') as HTMLTextAreaElement | null;
  adj = null;
  const cajaM = caja();
  if (cajaM) enlazarPropuestas(cajaM, (id) => {
    for (const m of historial) if (m.role === 'assistant' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use' && b.id === id) return (b.input || null) as Propuesta | null;
    return null;
  }, {
    aplicar: (elegidas) => { void enviar(undefined, { elegidas }); },
    escribir: (texto) => { void enviar(texto); },
    ver: (m) => { const s = sesion; if (s && s.proyecto) location.href = `/editor/?p=${encodeURIComponent(s.proyecto.id)}&m=${encodeURIComponent(s.proyecto.mapa)}`; else if (m.piezas && s && s.asset) location.href = urlCreador({ id: s.asset.id }); }
  });
  if (f && ta) {
    adj = montarAdjuntos({ form: f, ta, zona: f.closest('.chat') as HTMLElement || f });
    f.addEventListener('submit', e => {
      e.preventDefault();
      if (activo(encargo)) { detener(); return; }
      const v = ta.value; if (ocupado || (!v.trim() && !adj?.hay())) return; ta.value = ''; enviar(v);
    });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
    if (!soloLeer()) ta.focus();
  }
  const b = $('#chatBuscar') as HTMLInputElement; let reloj = 0;
  b.addEventListener('input', () => { clearTimeout(reloj); reloj = window.setTimeout(() => { buscar = b.value.trim(); refrescarLista(); }, 250); });
  ($('#chatCarpeta') as HTMLSelectElement | null)?.addEventListener('change', e => {
    const v = (e.target as HTMLSelectElement).value; filtro = v ? { carpeta: v } : {};
    dejarDeMirar?.(); dejarDeMirar = null; sesion = null; historial = []; encargo = null; location.hash = hashFiltro();
  });
  ($('#chatArch') as HTMLInputElement).addEventListener('change', e => { verArchivadas = (e.target as HTMLInputElement).checked; refrescarLista(); });
  if (!enlazado) {
    enlazado = true;
    principal.addEventListener('click', e => {
      const el = e.target as HTMLElement, sug = el.closest<HTMLElement>('[data-sug]'), c = el.closest<HTMLElement>('[data-chat]');
      if (sug && caja()) { const ta2 = $('#chatTexto') as HTMLTextAreaElement | null; if (ta2) { ta2.value = sug.dataset.sug || ''; ta2.focus(); } }
      else if (c) accionChat(c.dataset.chat || '', c).catch(ex => aviso(ex.message, 'err'));
    });
  }
}
