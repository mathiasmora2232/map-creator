/* Burbuja del asistente en el creador: una conversación guardada (/api/asistente/sesiones, origen «creador») que ve y cambia el modelo
   abierto. El bucle va aquí: POST /api/asistente/creador y, si Claude pide herramientas, se ejecutan en la página. */
import { api, aviso, esc, fechaRel } from '../comun';
import { flotante } from '../flotante';
import type { Pieza, SesionIA } from '../tipos';

export interface Puente {
  modelo: () => { nombre: string; piezas: Pieza[]; seleccionadas: number[] };
  definir: (piezas: Pieza[], nombre?: string) => void;
  asset: () => string | null;
}

const RUTA = '/api/asistente/sesiones', MAX_VUELTAS = 12;
const SUGERENCIAS = ['Diseña un buzón rojo', '¿Qué le falta a este objeto?', 'Hazlo más alto y con detalles', '¿Cómo añado ventanas?'];
const MARCAS: [RegExp, string][] = [[/\*\*(.+?)\*\*/g, '<b>$1</b>'], [/`([^`]+)`/g, '<code>$1</code>']];
const formato = (t: string): string => t.split(/\n{2,}/).map(p => '<p>' + MARCAS.reduce((s, [r, x]) => s.replace(r, x), esc(p)).replace(/\n/g, '<br>') + '</p>').join('');

let puente: Puente, sesion: SesionIA | null = null, historial: any[] = [], ocupado = false, cargada = false;
let ventana: HTMLElement, burbuja: HTMLElement, msjs: HTMLElement, ta: HTMLTextAreaElement, btn: HTMLButtonElement;

function anadir(clase: string, html: string): HTMLElement {
  const d = document.createElement('div'); d.className = clase; d.innerHTML = html; msjs.appendChild(d); msjs.scrollTop = msjs.scrollHeight; return d;
}
const etiqueta = (b: any): string => b.name === 'definir_modelo' ? 'Cambiando el modelo (' + ((b.input?.piezas || []).length) + ' piezas)' : 'Mirando el modelo';

function pintar(): void {
  msjs.innerHTML = '';
  if (!historial.length) {
    msjs.innerHTML = `<div class="vb-vacio">Pregúntame o pídeme cambios en el objeto que tienes abierto.${SUGERENCIAS.map(s => `<button type="button" data-vb="sug" data-t="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
    return;
  }
  for (const m of historial) {
    if (typeof m.content === 'string') { anadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(m.content) : formato(m.content)); continue; }
    for (const b of m.content || []) {
      if (b.type === 'text' && b.text) anadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(b.text) : formato(b.text));
      else if (b.type === 'tool_use') anadir('m-her ok', esc(etiqueta(b)));
      else if (b.type === 'tool_result' && !b.is_error) { let t = ''; try { t = JSON.parse(b.content).resumen; } catch { /* sin revisión */ } if (t) anadir('m-her ' + (t.includes('Queda por mirar') ? 'av' : 'ok'), esc(t)); }
    }
  }
}

async function ejecutar(b: any): Promise<any> {
  const el = anadir('m-her va', esc(etiqueta(b)));
  const res = (content: string, is_error?: boolean): any => {
    el.className = 'm-her ' + (is_error ? 'err' : 'ok'); if (is_error) el.title = content;
    return { type: 'tool_result', tool_use_id: b.id, content, ...(is_error ? { is_error } : {}) };
  };
  try {
    if (b.name === 'ver_modelo') return res(JSON.stringify(puente.modelo()));
    if (b.name !== 'definir_modelo') throw new Error('Esa herramienta no existe.');
    const piezas = b.input?.piezas;
    if (!Array.isArray(piezas) || !piezas.length || piezas.length > 200) throw new Error('Hacen falta entre 1 y 200 piezas.');
    // el servidor comprueba las piezas y devuelve las mismas ya limpias (colores, valores por defecto)
    const r = await api<any>('/api/biblioteca/modelos/validar', { method: 'POST', json: { piezas, nombre: b.input.nombre || puente.modelo().nombre || 'Modelo', estilo: b.input.estilo || 'realista', detalle: b.input.detalle || null } });
    puente.definir(r.piezas, b.input.nombre);
    anadir('m-her ' + (r.revision.pendiente.length ? 'av' : 'ok'), esc(r.resumen));
    return res(JSON.stringify({ hecho: true, piezas: r.piezas.length, triangulos: r.triangulos, revision: r.revision, resumen: r.resumen }));
  } catch (e: any) { return res('Error: ' + (e.message || String(e)), true); }
}

async function abrirSesion(id: string): Promise<void> {
  const s = await api<SesionIA>(RUTA + '/' + encodeURIComponent(id));
  if (s.origen !== 'creador') throw new Error('Esa conversación no es del creador.');
  sesion = s; historial = s.mensajes || [];
}

async function enviar(texto: string): Promise<void> {
  texto = texto.trim(); if (!texto || ocupado) return;
  ocupado = true; btn.disabled = true;
  if (historial.length) pintar(); else msjs.innerHTML = '';
  anadir('m-yo', esc(texto));
  let pensando: HTMLElement | null = anadir('m-her va', 'Pensando'), mensaje: any = texto, enviado = false;
  try {
    if (!sesion) sesion = await api<SesionIA>(RUTA, { method: 'POST', json: { origen: 'creador', asset: puente.asset() } });
    for (let v = 0; v < MAX_VUELTAS; v++) {
      const r = await api<any>('/api/asistente/creador', { method: 'POST', json: { sesion: sesion.id, desde: historial.length, mensaje } });
      if (r.error) throw new Error(r.error);      // un fallo a mitad llega con HTTP 200
      enviado = true; pensando?.remove(); pensando = null;
      if (mensaje) historial.push({ role: 'user', content: mensaje });
      if ((r.content || []).length) historial.push({ role: 'assistant', content: r.content });
      mensaje = undefined;
      if (historial.length !== r.n) await abrirSesion(sesion.id);
      for (const b of r.content || []) if (b.type === 'text' && b.text) anadir('m-ia', formato(b.text));
      if (r.stop_reason === 'refusal') { anadir('m-err', 'Claude no puede ayudar con esa petición.'); break; }
      if (r.stop_reason === 'max_tokens') { anadir('m-err', 'La respuesta se cortó por larga. Pídele que siga.'); break; }
      if (r.stop_reason === 'pause_turn') continue;
      if (r.stop_reason !== 'tool_use') break;
      mensaje = [];
      for (const b of r.content) if (b.type === 'tool_use') mensaje.push(await ejecutar(b));
      pensando = anadir('m-her va', 'Pensando');
    }
    if (mensaje) anadir('m-err', 'Llevaba demasiados pasos seguidos y se detuvo. Escríbele para que siga.');
  } catch (e: any) {
    if (sesion) await abrirSesion(sesion.id).catch(() => { /* se queda lo que había */ });
    pintar(); anadir('m-err', esc(e.message || String(e)));
    if (!enviado && !ta.value) ta.value = texto;
  } finally { pensando?.remove(); ocupado = false; btn.disabled = false; ta.focus(); }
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
  if (ocupado) { aviso('Espera a que termine.'); return; }
  if (a === 'nueva') { sesion = null; historial = []; pintar(); ta.focus(); }
  else if (a === 'lista') await lista();
  else if (a === 'abrir') { await abrirSesion(b.dataset.sid || ''); pintar(); ta.focus(); }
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
    if (id) { await abrirSesion(id); pintar(); }
  } catch (e: any) { anadir('m-err', esc(e.message || String(e))); }
  finally { ocupado = false; btn.disabled = false; }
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
  form.addEventListener('submit', e => { e.preventDefault(); if (ocupado) return; const t = ta.value; ta.value = ''; enviar(t); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  ventana.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') mostrar(false); });   // los atajos del creador no saltan mientras escribes
  ventana.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-vb]'); if (b) accion(b).catch(ex => anadir('m-err', esc(ex.message))); });
  if (new URLSearchParams(location.search).get('chat')) mostrar(true);
}
