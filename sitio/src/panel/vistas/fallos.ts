/* #fallos — «Mis reportes»: los fallos que reportó la persona con su estado, la conversación con el equipo y un campo para comentar.
   #fallos?id=<id> abre uno (enlace del correo de aviso). El punto del menú (#puntoFallos) sale cuando el equipo respondió o cambió
   el estado de alguno y todavía no se abrió. Reportar: el botón del menú Ayuda (sitio/src/fallos.ts). */
import { api, aviso, esc } from '../../comun';
import { abrirReporte, type OpcionesFallos } from '../../fallos';
import type { Fallo, FalloDetalle } from '../../tipos';
import { principal } from '../estado';
import { cabecera } from '../piezas';
import { chipEstado, chipGravedad, fechaFallo, htmlHilo, htmlImagenes, htmlTexto } from './fallos_comun';

let lista: Fallo[] = [];
let abierto: string | null = null;

export const opcionesPanel: OpcionesFallos = { donde: 'panel', misReportes: '/app#fallos', contexto: () => ({ vista: (location.hash || '#inicio').slice(1).split('?')[0] }) };

export function ponerPunto(n: number): void {
  const p = document.getElementById('puntoFallos');
  if (p) { p.hidden = !n; p.title = n === 1 ? 'Hay una respuesta nueva a tus reportes' : `Hay ${n} reportes con novedades`; }
}

export async function cargarPuntoFallos(): Promise<void> {
  try { ponerPunto((await api<{ sin_leer: number }>('/api/fallos/sin-leer', { sinRedirigir: true })).sin_leer); } catch { /* sin servidor nuevo */ }
}

function tarjeta(f: Fallo): string {
  const corto = f.que_paso.length > 160 ? f.que_paso.slice(0, 160) + '…' : f.que_paso;
  return `<article class="fal-tarjeta${f.id === abierto ? ' abierta' : ''}" id="fal-${esc(f.id)}">
    <button class="fal-resumen" type="button" data-a="fal-abrir" data-id="${esc(f.id)}" aria-expanded="${f.id === abierto}">
      <span class="fal-cab">${f.sin_leer ? '<span class="punto-nuevo" title="Novedades sin ver"></span>' : ''}<b class="mono">${fechaFallo(f)}</b>${chipEstado(f)}${chipGravedad(f)}
        ${f.comentarios ? `<span class="tenue peq-t">${f.comentarios} ${f.comentarios === 1 ? 'mensaje' : 'mensajes'}</span>` : ''}</span>
      <span class="fal-corto">${esc(corto)}</span></button>
    <div class="fal-det" id="fdet-${esc(f.id)}" ${f.id === abierto ? '' : 'hidden'}></div>
  </article>`;
}

export async function vistaFallos(): Promise<void> {
  const m = /[?&]id=([\w-]+)/.exec(location.hash);
  if (m) abierto = m[1];
  const cab = cabecera('Mis reportes', 'Los fallos que reportaste y lo que te respondió el equipo.',
    '<button class="btn prim" data-a="reportar-fallo">Reportar un fallo</button>');
  principal.innerHTML = cab + '<div class="cargando">Cargando…</div>';
  const r = await api<{ fallos: Fallo[]; sin_leer: number }>('/api/fallos');
  lista = r.fallos;
  principal.innerHTML = cab + (lista.length ? `<div class="fal-lista">${lista.map(tarjeta).join('')}</div>` : `<div class="vacio"><h3>No has reportado fallos</h3>
    <p>Si algo no funciona, usa «Reportar un fallo» (menú Ayuda, o el bicho de la barra en el editor, el creador y Personajes).</p>
    <button class="btn prim" data-a="reportar-fallo">Reportar un fallo</button></div>`);
  if (abierto && lista.some(f => f.id === abierto)) await pintarDetalle(abierto);
  else abierto = null;
  ponerPunto(lista.filter(f => f.sin_leer && f.id !== abierto).length);
}

async function pintarDetalle(id: string): Promise<void> {
  const caja = document.getElementById('fdet-' + id); if (!caja) return;
  caja.hidden = false; caja.innerHTML = '<div class="cargando">Cargando…</div>';
  let d: FalloDetalle;
  try { d = await api<FalloDetalle>('/api/fallos/' + id); } catch (ex: any) { caja.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; return; }
  const i = lista.findIndex(f => f.id === id); if (i >= 0) lista[i] = { ...lista[i], ...d, sin_leer: false };
  document.querySelector(`#fal-${CSS.escape(id)} .punto-nuevo`)?.remove();
  ponerPunto(lista.filter(f => f.sin_leer).length);
  caja.innerHTML = `${htmlTexto(d)}${htmlImagenes(d)}
    <p class="tenue peq-t">Versión ${esc(d.version_app || '—')} · ${esc(d.pagina || '')}</p>
    <h4>Conversación</h4>${htmlHilo(d.hilo)}
    <form class="fal-comentar" data-id="${esc(id)}"><label class="campo"><span>Agregar un comentario</span>
      <textarea name="texto" rows="2" maxlength="2000" placeholder="Volvió a pasar, ahora también al…"></textarea></label>
      <div class="fila-btn"><button class="btn prim peq" type="submit">Enviar</button></div></form>`;
}

document.addEventListener('submit', async e => {
  const f = (e.target as HTMLElement).closest<HTMLFormElement>('form.fal-comentar'); if (!f) return;
  e.preventDefault();
  const ta = f.elements.namedItem('texto') as HTMLTextAreaElement, texto = ta.value.trim();
  if (!texto) { ta.focus(); return; }
  const b = f.querySelector('button') as HTMLButtonElement; b.disabled = true;
  try { await api('/api/fallos/' + f.dataset.id + '/comentarios', { method: 'POST', json: { texto } }); aviso('Comentario enviado.'); await pintarDetalle(f.dataset.id || ''); }
  catch (ex: any) { aviso(ex.message, 'err'); b.disabled = false; }
});

export function clicFallos(a: string, id: string): boolean {
  switch (a) {
    case 'reportar-fallo': abrirReporte(opcionesPanel); return true;
    case 'fal-abrir': {
      const caja = document.getElementById('fdet-' + id), t = document.getElementById('fal-' + id);
      if (abierto === id && caja && !caja.hidden) { caja.hidden = true; t?.classList.remove('abierta'); abierto = null; return true; }
      document.querySelectorAll<HTMLElement>('.fal-det').forEach(x => { x.hidden = true; });
      document.querySelectorAll('.fal-tarjeta.abierta').forEach(x => x.classList.remove('abierta'));
      abierto = id; t?.classList.add('abierta'); pintarDetalle(id);
      return true;
    }
  }
  return false;
}
