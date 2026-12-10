/* Burbuja del asistente en el creador: una conversación guardada (/api/asistente/sesiones, origen «creador») que ve y cambia el modelo
   abierto. El trabajo corre en el servidor (../encargo.ts): enviar crea el encargo y esta página mira su avance. Cuando Claude pide ver o
   cambiar el modelo, el encargo espera a la página: esta toma esas herramientas (solo una pestaña), las ejecuta y entrega los resultados. */
import { api, aviso, esc, fechaRel } from '../comun';
import { activo, actividad, ENC, finalDe, masNuevo, mirar, nuevaClave, pedir, PESTANA, type Encargo, type ErrorEncargo } from '../encargo';
import { htmlAdjuntosDe, montarAdjuntos, type Adjuntos } from '../adjuntos';
import { enlazarPropuestas, htmlPropuesta, type Propuesta } from '../mejoras';
import { flotante } from '../flotante';
import type { Pieza, SesionIA } from '../tipos';

export interface Puente {
  modelo: () => { nombre: string; piezas: Pieza[]; seleccionadas: number[] };
  definir: (piezas: Pieza[], nombre?: string) => void;
  asset: () => string | null;
  seleccionar?: (indices: number[]) => void;
  /** «Uso en el juego» (utilizable.ts): null = prop; devuelve el utilizable ya limpio */
  marcarUtilizable?: (u: unknown) => Promise<Record<string, unknown> | null>;
  /** piezas reutilizables (docs/DISENO_PIEZAS.md) */
  insertarPieza?: (id: string, donde?: [number, number, number]) => Promise<{ nombre: string; version: number; indices: number[] }>;
  guardarPieza?: (indices: number[], datos: { nombre: string; categoria: string; etiquetas: string }) => Promise<{ id: string; nombre: string; version: number }>;
}

const RUTA = '/api/asistente/sesiones';
const SUGERENCIAS = ['Diseña un buzón rojo', '¿Qué le falta a este objeto?', 'Hazlo más alto y con detalles', '¿Cómo añado ventanas?'];
const MARCAS: [RegExp, string][] = [[/\*\*(.+?)\*\*/g, '<b>$1</b>'], [/`([^`]+)`/g, '<code>$1</code>']];
const formato = (t: string): string => t.split(/\n{2,}/).map(p => '<p>' + MARCAS.reduce((s, [r, x]) => s.replace(r, x), esc(p)).replace(/\n/g, '<br>') + '</p>').join('');

let puente: Puente, sesion: SesionIA | null = null, historial: any[] = [], ocupado = false, cargada = false;
let encargo: Encargo | null = null, dejarDeMirar: (() => void) | null = null, ejecutando = false, enCurso = '';
let ventana: HTMLElement, burbuja: HTMLElement, msjs: HTMLElement, ta: HTMLTextAreaElement, btn: HTMLButtonElement, adj: Adjuntos | null = null;

function anadir(clase: string, html: string): HTMLElement {
  const d = document.createElement('div'); d.className = clase; d.innerHTML = html; msjs.appendChild(d); msjs.scrollTop = msjs.scrollHeight; return d;
}
const etiqueta = (b: any): string => b.name === 'definir_modelo' ? 'Cambiando el modelo (' + ((b.input?.piezas || []).length) + ' piezas)'
  : b.name === 'buscar_piezas' ? 'Buscando piezas' + (b.input?.texto ? ' «' + b.input.texto + '»' : '')
  : b.name === 'marcar_utilizable' ? 'Marcando el uso en el juego'
  : b.name === 'insertar_pieza' ? 'Insertando una pieza' : b.name === 'guardar_pieza' ? 'Guardando la pieza «' + (b.input?.nombre || '') + '»' : 'Mirando el modelo';
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;

function pintar(): void {
  const abajo = msjs.scrollHeight - msjs.scrollTop - msjs.clientHeight < 40;
  msjs.innerHTML = '';
  pintarMensajes(); pintarEstado();
  if (abajo) msjs.scrollTop = msjs.scrollHeight;
  btn.disabled = ocupado; btn.textContent = activo(encargo) ? 'Detener' : 'Enviar';
  burbuja.classList.toggle('trabajando', activo(encargo));
}
function pintarEstado(): void {
  const e = encargo; if (!e) return;
  if (activo(e)) { anadir('m-her va', esc(actividad(e, n => etiqueta({ name: n }), 'la página', ejecutando ? enCurso || 'Trabajando en el modelo' : ''))); return; }
  const f = finalDe(e);
  if (f) anadir(f.clase, esc(f.texto) + (f.reintentar ? ' <button type="button" data-vb="reintentar">Reintentar</button>' : ''));
}
function pintarMensajes(): void {
  if (!historial.length) {
    msjs.innerHTML = `<div class="vb-vacio">Pregúntame o pídeme cambios en el objeto que tienes abierto.${SUGERENCIAS.map(s => `<button type="button" data-vb="sug" data-t="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
    return;
  }
  const res = new Map<string, any>();
  for (const m of historial) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') res.set(b.tool_use_id, b);
  for (const m of historial) {
    if (m.role === 'user') { const h = htmlAdjuntosDe(m.content); if (h) anadir('m-yo m-adj', h); }
    if (typeof m.content === 'string') { anadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(m.content) : formato(m.content)); continue; }
    for (const b of m.content || []) {
      if (b.type === 'text' && b.text && !(m.role === 'user' && b.text.startsWith('<contexto>'))) anadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(b.text) : formato(b.text));
      else if (b.type === 'tool_use' && b.name === 'proponer_mejoras') { const r = res.get(b.id); anadir('m-mj', htmlPropuesta(b.id, (b.input || {}) as Propuesta, m === historial[historial.length - 1] && !r && !activo(encargo) && !ocupado, r ? String(r.content || '') : null)); }
      else if (b.type === 'tool_use') { const r = res.get(b.id), el = anadir('m-her ' + (r ? (r.is_error ? 'err' : 'ok') : activo(encargo) ? 'va' : 'err'), esc(etiqueta(b))); if (r && r.is_error) el.title = String(r.content || ''); }
      else if (b.type === 'tool_result' && !b.is_error) { let t = ''; try { t = JSON.parse(b.content).resumen; } catch { /* sin revisión */ } if (t) anadir('m-her ' + (t.includes('Queda por mirar') ? 'av' : 'ok'), esc(t)); }
    }
  }
}

async function ejecutar(b: any): Promise<any> {
  enCurso = etiqueta(b); pintar();
  const res = (content: string, is_error?: boolean): any => ({ type: 'tool_result', tool_use_id: b.id, content, ...(is_error ? { is_error } : {}) });
  try {
    if (b.name === 'ver_modelo') return res(JSON.stringify(puente.modelo()));
    if (b.name === 'buscar_piezas') {
      const q = new URLSearchParams({ q: String(b.input?.texto || ''), categoria: String(b.input?.categoria || '') });
      const r = await api<{ piezas: any[] }>('/api/piezas?' + q);
      return res(JSON.stringify({ total: r.piezas.length, piezas: r.piezas.slice(0, 30).map(p => ({ id: p.id, nombre: p.nombre, categoria: p.categoria, etiquetas: p.etiquetas,
        tamano_m: p.tamano, origen: p.origen, version: p.version, mia: p.mia })) }));
    }
    if (b.name === 'insertar_pieza') {
      if (!puente.insertarPieza) throw new Error('Las piezas no están disponibles aquí.');
      const x = num(b.input?.x), y = num(b.input?.y), z = num(b.input?.z);
      const r = await puente.insertarPieza(String(b.input?.pieza || ''), x !== null && z !== null ? [x, y ?? 0, z] : undefined);
      return res(JSON.stringify({ hecho: true, pieza: r.nombre, version: r.version, indices: r.indices, enlazada: true }));
    }
    if (b.name === 'marcar_utilizable') {
      if (!puente.marcarUtilizable) throw new Error('El uso en el juego no está disponible aquí.');
      const u = await puente.marcarUtilizable(b.input?.utilizable ?? null);
      return res(JSON.stringify({ hecho: true, utilizable: u, guardado: !!puente.asset() }));
    }
    if (b.name === 'guardar_pieza') {
      if (!puente.guardarPieza) throw new Error('Las piezas no están disponibles aquí.');
      const m = puente.modelo(), dados = Array.isArray(b.input?.indices) ? b.input.indices.map(Number) : [];
      const indices = dados.length ? dados : m.seleccionadas.length ? m.seleccionadas : m.piezas.map((_, i) => i);
      const r = await puente.guardarPieza(indices, { nombre: String(b.input?.nombre || 'Pieza del asistente').slice(0, 80), categoria: String(b.input?.categoria || 'general').slice(0, 40),
        etiquetas: (Array.isArray(b.input?.etiquetas) ? b.input.etiquetas : []).join(', ') });
      return res(JSON.stringify({ hecho: true, id: r.id, nombre: r.nombre, version: r.version, partes: indices.length, privada: true }));
    }
    if (b.name !== 'definir_modelo') throw new Error('Esa herramienta no existe.');
    const piezas = b.input?.piezas;
    if (!Array.isArray(piezas) || !piezas.length || piezas.length > 200) throw new Error('Hacen falta entre 1 y 200 piezas.');
    // el servidor comprueba las piezas y devuelve las mismas ya limpias (colores, valores por defecto)
    const r = await api<any>('/api/biblioteca/modelos/validar', { method: 'POST', json: { piezas, nombre: b.input.nombre || puente.modelo().nombre || 'Modelo', estilo: b.input.estilo || 'realista', detalle: b.input.detalle || null } });
    puente.definir(r.piezas, b.input.nombre);
    return res(JSON.stringify({ hecho: true, piezas: r.piezas.length, triangulos: r.triangulos, revision: r.revision, resumen: r.resumen }));
  } catch (e: any) { return res('Error: ' + (e.message || String(e)), true); }
}

async function abrirSesion(id: string): Promise<void> {
  const s = await api<SesionIA & { encargo?: Encargo }>(RUTA + '/' + encodeURIComponent(id));
  if (s.origen !== 'creador') throw new Error('Esa conversación no es del creador.');
  sesion = s; historial = s.mensajes || []; encargo = s.encargo || null;
}

/* ───────── el encargo en el servidor ───────── */
function seguir(): void {
  dejarDeMirar?.(); dejarDeMirar = null;
  if (!sesion) return;
  const sid = sesion.id;
  dejarDeMirar = mirar(sid, historial.length, {
    mensaje: (n, m) => {
      if (!sesion || sesion.id !== sid) return;
      if (n === historial.length) { historial.push(m); pintar(); }
      else if (n > historial.length) abrirSesion(sid).then(() => { pintar(); seguir(); }).catch(() => { /* lo intenta el próximo evento */ });
    },
    encargo: e => {
      if (!sesion || sesion.id !== sid) return;
      encargo = e; pintar();
      if (e && e.estado === 'esperando' && !e.tomado) ejecutarPendientes();
    },
  });
}
/** Ver o cambiar el modelo: esta pestaña las toma (solo una puede), las ejecuta y entrega los resultados. */
async function ejecutarPendientes(): Promise<void> {
  const e = encargo; if (ejecutando || !e) return;
  ejecutando = true; let renovar = 0;
  try {
    const t = await pedir<any>(ENC + e.id + '/tomar', { pestana: PESTANA });
    if (!t.tomado) return;
    renovar = window.setInterval(() => { pedir(ENC + e.id + '/tomar', { pestana: PESTANA }).catch(() => { /* el plazo lo cubre */ }); }, Math.max(1000, t.plazo * 1000 / 3));
    const resultados = [];
    for (const b of t.herramientas) resultados.push(await ejecutar(b));
    await pedir(ENC + e.id + '/resultados', { pestana: PESTANA, resultados });
  } catch (ex: any) { anadir('m-err', esc(ex.message || String(ex))); }
  finally {
    clearInterval(renovar); ejecutando = false; enCurso = ''; pintar();
    /* si mientras tanto llegó «espera al navegador» (la siguiente herramienta), se ignoró porque estaba ocupada: se toma ahora */
    const n = encargo as Encargo | null; if (n && n.estado === 'esperando' && !n.tomado) setTimeout(() => { void ejecutarPendientes(); }, 0);
  }
}

/** Manda un mensaje (o, sin texto, sigue lo que quedó a medias): crea el encargo y el servidor hace el resto. */
async function enviar(texto?: string, eleccion?: { elegidas: number[] }): Promise<void> {
  const t = String(texto || '').trim(), ids = adj && texto !== undefined ? adj.ids() : [];
  if (ocupado || activo(encargo) || (texto !== undefined && !t && !ids.length)) return;
  if (eleccion) anadir('m-yo', eleccion.elegidas.length ? 'Aplicar ' + eleccion.elegidas.length + (eleccion.elegidas.length === 1 ? ' mejora' : ' mejoras') : 'Ninguna mejora');
  if (adj && adj.ocupado()) { anadir('m-her av', 'Espera a que terminen de subir los adjuntos.'); return; }
  ocupado = true; btn.disabled = true;
  if (t || ids.length) { if (historial.length) pintar(); else msjs.innerHTML = ''; if (ids.length) anadir('m-yo', '📎 ' + ids.length + (ids.length === 1 ? ' adjunto' : ' adjuntos')); if (t) anadir('m-yo', esc(t)); anadir('m-her va', 'Enviando'); }
  try {
    if (!sesion) sesion = await api<SesionIA>(RUTA, { method: 'POST', json: { origen: 'creador', asset: puente.asset() } });
    const r = await pedir<{ encargo: Encargo }>('/api/asistente/creador', { version: 2, sesion: sesion.id, desde: historial.length, mensaje: t || undefined, adjuntos: ids.length ? ids : undefined, eleccion, clave: nuevaClave() });
    if (ids.length && adj) adj.vaciar();
    encargo = masNuevo(encargo, r.encargo);
    if (!dejarDeMirar) seguir();
  } catch (e: any) {
    const x = e as ErrorEncargo;
    if (x.code === 'ocupada' && x.datos?.encargo) encargo = masNuevo(encargo, x.datos.encargo);
    else if (x.code === 'desactualizada' && sesion) await abrirSesion(sesion.id).catch(() => { /* se queda lo que había */ });
    if (sesion) seguir();
    ocupado = false; pintar(); anadir('m-err', esc(x.message || String(x)));
    if (t && !ta.value) ta.value = t;
  } finally { ocupado = false; pintar(); ta.focus(); }
}
async function detener(): Promise<void> {
  if (!encargo) return;
  // primero la respuesta y después comparar: si se lee «encargo» antes del await, un evento que llegue mientras tanto se pisaría
  try { const r = await pedir<{ encargo: Encargo }>(ENC + encargo.id + '/detener', {}); encargo = masNuevo(encargo, r.encargo); pintar(); }
  catch (e: any) { anadir('m-err', esc(e.message || String(e))); }
}

async function lista(): Promise<void> {
  const aid = puente.asset();
  const r = await api<{ sesiones: SesionIA[] }>(RUTA + '?origen=creador&limite=50');
  const orden = r.sesiones.slice().sort((a, b) => Number(b.asset?.id === aid) - Number(a.asset?.id === aid));
  msjs.innerHTML = '<div class="vb-lista">' + (orden.map(s => `<button type="button" data-vb="abrir" data-sid="${esc(s.id)}"${sesion?.id === s.id ? ' class="on"' : ''}><b>${esc(s.titulo)}</b><small>${esc([s.asset?.nombre, fechaRel(s.actualizado)].filter(Boolean).join(' · '))}</small></button>`).join('') || '<p class="vb-vacio">Todavía no hay conversaciones.</p>') + '</div>';
}

async function accion(b: HTMLElement): Promise<void> {
  const a = b.dataset.vb;
  if (a === 'cerrar') { mostrar(false); return; }
  if (a === 'reintentar') { enviar(); return; }
  if (ocupado) { aviso('Espera un momento.'); return; }
  if (a === 'nueva') { dejarDeMirar?.(); dejarDeMirar = null; sesion = null; historial = []; encargo = null; pintar(); ta.focus(); }
  else if (a === 'lista') await lista();
  else if (a === 'abrir') { await abrirSesion(b.dataset.sid || ''); pintar(); seguir(); ta.focus(); }
  else if (a === 'sug') enviar(b.dataset.t || '');
}

function mostrar(si: boolean): void {
  ventana.hidden = !si; burbuja.setAttribute('aria-expanded', String(si));
  if (!si) { burbuja.focus(); return; }
  if (!cargada) { cargada = true; pintar(); primera(); }
  ta.focus();
}
/* Al abrirla por primera vez: la de ?chat= o la última de este modelo. */
async function primera(): Promise<void> {
  ocupado = true; btn.disabled = true;
  try {
    const pedida = new URLSearchParams(location.search).get('chat'), aid = puente.asset();
    const id = pedida || (aid && (await api<{ sesiones: SesionIA[] }>(RUTA + '?origen=creador&limite=1&asset=' + encodeURIComponent(aid))).sesiones[0]?.id);
    if (id) { await abrirSesion(id); seguir(); }
  } catch (e: any) { anadir('m-err', esc(e.message || String(e))); }
  finally { ocupado = false; pintar(); }
}
/** Al abrir el creador con un modelo guardado: si un encargo suyo sigue trabajando o espera a la página, lo retoma. */
async function retomar(): Promise<void> {
  const aid = puente.asset(); if (!aid) return;
  try {
    const r = await pedir<{ encargos: any[] }>('/api/asistente/encargos?asset=' + encodeURIComponent(aid));
    const e = r.encargos.find(x => x.origen === 'creador' && activo(x));
    if (!e || cargada) return;
    cargada = true; await abrirSesion(e.sesion); pintar(); seguir();
  } catch { /* sin encargos que retomar */ }
}

/** Cuando el modelo se guarda, la conversación queda unida a él. */
export function chatGuardado(aid: string): void {
  if (!sesion || sesion.asset) return;
  api<SesionIA>(RUTA + '/' + sesion.id, { method: 'PATCH', json: { asset: aid } }).then(s => { if (sesion && sesion.id === s.id) sesion.asset = s.asset; }).catch(() => { /* sigue sin unir */ });
}

export function iniciarChat(p: Puente): void {
  puente = p;
  burbuja = document.createElement('button');
  burbuja.id = 'vbBurbuja'; (burbuja as HTMLButtonElement).type = 'button'; burbuja.className = 'vb-burbuja'; burbuja.title = 'Asistente (se puede arrastrar)';
  burbuja.setAttribute('aria-label', 'Abrir el asistente'); burbuja.setAttribute('aria-expanded', 'false'); burbuja.textContent = '✦';
  ventana = document.createElement('section');
  ventana.id = 'vbVentana'; ventana.className = 'vb-ventana'; ventana.hidden = true; ventana.setAttribute('aria-label', 'Asistente');
  ventana.innerHTML = `<div class="vb-cab"><b>✦ Asistente</b><button type="button" data-vb="lista">Conversaciones</button><button type="button" data-vb="nueva">Nueva</button><button type="button" data-vb="cerrar" aria-label="Cerrar">✕</button></div>
    <div class="chat-msjs" aria-live="polite"></div>
    <form><textarea rows="2" placeholder="Pregunta o pide un cambio…" aria-label="Mensaje para el asistente"></textarea><button class="btn prim" type="submit">Enviar</button></form>`;
  document.body.append(ventana, burbuja);
  msjs = ventana.querySelector('.chat-msjs') as HTMLElement; ta = ventana.querySelector('textarea') as HTMLTextAreaElement;
  const form = ventana.querySelector('form') as HTMLFormElement; btn = form.querySelector('button') as HTMLButtonElement;
  flotante(burbuja, ventana, ventana.querySelector('.vb-cab') as HTMLElement, 'mc-burbuja-creador');
  burbuja.addEventListener('click', () => mostrar(ventana.hidden));
  adj = montarAdjuntos({ form, ta, zona: ventana });
  enlazarPropuestas(msjs, (id) => {
    for (const m of historial) if (m.role === 'assistant' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use' && b.id === id) return (b.input || null) as Propuesta | null;
    return null;
  }, {
    aplicar: (elegidas) => { void enviar(undefined, { elegidas }); },
    escribir: (texto) => { void enviar(texto); },
    ver: (m) => { if (m.piezas && m.piezas.length && puente.seleccionar) puente.seleccionar(m.piezas.filter((i) => Number.isInteger(i) && i >= 0)); }
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (activo(encargo)) { detener(); return; }
    const t = ta.value; if (ocupado || (!t.trim() && !adj?.hay())) return; ta.value = ''; enviar(t);
  });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  ventana.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') mostrar(false); });   // los atajos del creador no saltan mientras escribes
  ventana.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-vb]'); if (b) accion(b).catch(ex => anadir('m-err', esc(ex.message))); });
  if (new URLSearchParams(location.search).get('chat')) mostrar(true); else retomar();
}
