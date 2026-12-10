/* #piezas — «Piezas»: selecciones guardadas para reutilizar en cualquier mapa o asset (docs/DISENO_PIEZAS.md). Miniaturas, búsqueda,
   categorías, mías o publicadas; por pieza: renombrar y cambiar la categoría y las etiquetas, publicar o retirar (solo con «Piezas:
   publicar»), copiar una publicada a mis piezas y borrar. Se crean desde el editor (Construir → Piezas) o el creador de assets. */
import { api, aviso, esc, fechaRel } from '../../comun';
import { $ } from '../../dom';
import { principal, puede } from '../estado';
import { cabecera } from '../piezas';

interface Pieza {
  id: string; nombre: string; categoria: string; etiquetas: string[]; descripcion: string; origen: 'mapa' | 'modelo'; tamano: number[] | null;
  miniatura: string | null; version: number; publicada: boolean; usos: number; autor: string; mia: boolean; actualizado: string;
}
type De = 'todas' | 'mias' | 'publicadas';
let texto = '', categoria = '', de: De = 'todas', lista: Pieza[] = [];
const tam = (t: number[] | null): string => t && t.length === 3 ? t.map(v => (Math.round(v * 100) / 100).toString().replace('.', ',')).join(' × ') + ' m' : '';

function tarjeta(p: Pieza): string {
  const btn = (acc: string, txt: string, extra = '') => `<button class="btn fantasma peq${extra}" data-a="${acc}" data-id="${esc(p.id)}">${txt}</button>`;
  const acciones = p.mia
    ? btn('pz-editar', 'Editar ficha') + (puede('piezas', 'publicar') ? `<button class="btn fantasma peq" data-a="pz-publicar" data-pz-publicar="1" data-id="${esc(p.id)}">${p.publicada ? 'Retirar' : 'Publicar…'}</button>` : '')
      + btn('pz-borrar', 'Borrar', ' peligro')
    : (puede('piezas', 'editar') ? btn('pz-copiar', 'Copiar a mis piezas') : '');
  return `<article class="tarjeta asset" data-pieza-tarjeta="${esc(p.id)}">
    <div class="mini asset-mini">${p.miniatura ? `<img src="${esc(p.miniatura)}" alt="" loading="lazy">` : '<span class="asset-ic" aria-hidden="true">▣</span>'}</div>
    <div class="info"><h3>${esc(p.nombre)} ${p.publicada ? '<span class="insignia ok">Publicada</span>' : ''}${p.mia ? '' : `<span class="insignia">de ${esc(p.autor)}</span>`}</h3>
      <div class="meta"><span>${esc(p.categoria)}</span>${p.etiquetas.map(e => `<span>${esc(e)}</span>`).join('')}<span>${p.origen === 'modelo' ? 'Del creador' : 'De un mapa'}</span>
        ${p.tamano ? `<span>${tam(p.tamano)}</span>` : ''}<span>v${p.version}</span><span>${fechaRel(p.actualizado)}</span></div>
      <div class="pl-acc">${acciones}</div></div></article>`;
}

async function cargar(): Promise<void> {
  const q = new URLSearchParams({ q: texto, categoria, de });
  const c = $('#pzLista'); if (!c) return;
  try { lista = (await api<{ piezas: Pieza[] }>('/api/piezas?' + q)).piezas; }
  catch (ex: any) { c.innerHTML = `<div class="vacio"><h3>No se pudo cargar</h3><p>${esc(ex.message)}</p></div>`; return; }
  c.innerHTML = lista.length ? `<div class="tarjetas">${lista.map(tarjeta).join('')}</div>`
    : `<div class="vacio"><h3>${texto || categoria ? 'Nada coincide con la búsqueda' : 'Todavía no hay piezas'}</h3><p>En el editor, elige objetos (una ventana con su marco, una torre, una escalera con baranda) y usa
       <b>Construir → Piezas → Guardar la selección como pieza</b> (o clic derecho). En el creador de assets, «Guardar como pieza».</p></div>`;
}

export async function vistaPiezas(): Promise<void> {
  let cats: { id: string; n: number }[] = [];
  try { cats = (await api<{ categorias: { id: string; n: number }[] }>('/api/piezas/categorias')).categorias; } catch { /* la lista dirá el motivo */ }
  principal.innerHTML = cabecera('Piezas', 'Partes que se repiten, guardadas una vez: insértalas en cualquier mapa (Construir → Piezas) o asset (creador → Piezas). '
    + 'Las copias quedan enlazadas: si cambias la pieza, cada mapa te ofrece actualizarlas. Publicar las comparte con las personas que tienen cuenta.',
    `<input type="search" id="pzBuscar" placeholder="Buscar piezas…" aria-label="Buscar piezas" value="${esc(texto)}">
     <select id="pzCat" aria-label="Categoría"><option value="">Todas las categorías</option>${cats.map(c => `<option value="${esc(c.id)}"${c.id === categoria ? ' selected' : ''}>${esc(c.id)}${c.n ? ' (' + c.n + ')' : ''}</option>`).join('')}</select>`)
    + `<div class="pestanas" role="tablist">${([['todas', 'Todas'], ['mias', 'Mías'], ['publicadas', 'Publicadas']] as [De, string][]).map(([k, n]) =>
      `<button role="tab" class="pestana${k === de ? ' on' : ''}" aria-selected="${k === de}" data-a="pz-de" data-id="${k}">${n}</button>`).join('')}</div>`
    + '<div id="pzLista"><div class="cargando">Cargando…</div></div>';
  const b = $('#pzBuscar') as HTMLInputElement; let t = 0;
  b.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { texto = b.value.trim(); cargar(); }, 250); });
  ($('#pzCat') as HTMLSelectElement).addEventListener('change', e => { categoria = (e.target as HTMLSelectElement).value; cargar(); });
  await cargar();
}

function dialogo(titulo: string, cuerpo: string, ok: string): Promise<FormData | null> {
  return new Promise(res => {
    let d = document.getElementById('dlgPieza') as HTMLDialogElement | null;
    if (!d) { d = document.createElement('dialog'); d.id = 'dlgPieza'; d.className = 'medio'; document.body.appendChild(d); }
    d.innerHTML = `<form method="dialog"><div class="dlg-cab"><h2>${esc(titulo)}</h2><button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
      <div class="dlg-cuerpo">${cuerpo}<p class="error-form" id="errPieza"></p></div>
      <div class="dlg-pie"><button type="button" class="btn" data-a="cerrar-dlg">Cancelar</button><button class="btn prim" value="si" data-si="1">${esc(ok)}</button></div></form>`;
    const f = d.querySelector('form') as HTMLFormElement;
    f.addEventListener('submit', e => { e.preventDefault(); const fd = new FormData(f); d!.close(); res(fd); }, { once: true });
    d.addEventListener('close', () => res(null), { once: true });
    d.showModal();
  });
}

/** clics de la vista; devuelve true si eran suyos */
export function clicPiezas(a: string, id: string): boolean {
  if (!a.startsWith('pz-')) return false;
  const p = lista.find(x => x.id === id);
  const fallo = (ex: any) => aviso(ex.message, 'err');
  if (a === 'pz-de') { de = id as De; vistaPiezas(); return true; }
  if (!p) return true;
  if (a === 'pz-editar') {
    dialogo('Ficha de «' + p.nombre + '»', `<label class="campo"><span>Nombre</span><input name="nombre" maxlength="80" required value="${esc(p.nombre)}"></label>
      <div class="fila2"><label class="campo"><span>Categoría</span><input name="categoria" maxlength="40" value="${esc(p.categoria)}"></label>
      <label class="campo"><span>Etiquetas (separadas por comas)</span><input name="etiquetas" maxlength="300" value="${esc(p.etiquetas.join(', '))}"></label></div>
      <label class="campo"><span>Descripción</span><textarea name="descripcion" maxlength="500" rows="2">${esc(p.descripcion || '')}</textarea></label>`, 'Guardar')
      .then(f => f && api('/api/piezas/' + id, { method: 'PATCH', json: { nombre: f.get('nombre'), categoria: f.get('categoria'), etiquetas: String(f.get('etiquetas') || ''), descripcion: f.get('descripcion') } })
        .then(() => { aviso('Ficha guardada.'); return cargar(); })).catch(fallo);
  } else if (a === 'pz-publicar') {
    if (p.publicada) api('/api/piezas/' + id + '/publicar', { method: 'POST', json: { publicada: false } }).then(() => { aviso('Retirada: ya no la ven los demás (sus copias siguen en sus mapas).'); return cargar(); }).catch(fallo);
    else dialogo('Publicar «' + p.nombre + '»', `<p>La verán y podrán insertarla todas las personas con cuenta en Map Creator que tengan la sección Piezas. Nunca personas sin cuenta ni buscadores.</p>
      <p class="ayuda">Si luego la cambias, sus copias les ofrecerán actualizarse. Puedes retirarla cuando quieras.</p>`, 'Publicar')
      .then(f => f && api('/api/piezas/' + id + '/publicar', { method: 'POST', json: { publicada: true } }).then(() => { aviso('Publicada.'); return cargar(); })).catch(fallo);
  } else if (a === 'pz-copiar') {
    api('/api/piezas/' + id + '/copiar', { method: 'POST' }).then(() => { aviso('Copiada a tus piezas: ya puedes cambiarla.'); return cargar(); }).catch(fallo);
  } else if (a === 'pz-borrar') {
    if (confirm('¿Borrar la pieza «' + p.nombre + '»? Las copias que ya están en mapas y assets se quedan (sin enlace).'))
      api('/api/piezas/' + id, { method: 'DELETE' }).then(() => { aviso('Pieza borrada.'); return cargar(); }).catch(fallo);
  }
  return true;
}
