/* #assets — «Mis assets»: todo lo que creaste o subiste, por estado (borradores, guardados, publicados, archivados y papelera), con
   buscador y filtros. Por asset: editar, ficha, duplicar, publicar o despublicar (antes se ve cómo lo verán los demás), usar en un mapa,
   descargar, historial, archivar y borrar (va a la papelera). Publicar comparte solo con quien tiene cuenta en Map Creator. */
import { api, aviso, esc, fechaRel, urlCreador, urlMisAssets } from '../../comun';
import { $ } from '../../dom';
import type { AssetBiblioteca, OpcionesFicha } from '../../tipos';
import { principal, proyectos, tamano } from '../estado';
import { nombreUtilizable } from '../../componentes';
import { cabecera } from '../piezas';

type Pestana = 'borrador' | 'guardado' | 'publicado' | 'archivado' | 'papelera';
const PESTANAS: [Pestana, string][] = [['guardado', 'Guardados'], ['publicado', 'Publicados'], ['borrador', 'Borradores'], ['archivado', 'Archivados'], ['papelera', 'Papelera']];
const NOMBRE_USO: Record<string, string> = { puerta: 'Puerta', ventana: 'Ventana', baranda: 'Baranda', mueble: 'Mueble', decoracion: 'Decoración', iluminacion: 'Iluminación',
  vegetacion: 'Vegetación', vehiculo: 'Vehículo', estructura: 'Estructura', 'señal': 'Señal', equipo: 'Equipo', otro: 'Otro' };
const NOMBRE_APOYO: Record<string, string> = { suelo: 'En el suelo', pared: 'En la pared', techo: 'Colgado del techo', mesa: 'Sobre una mesa', agua: 'En el agua' };
let marcado = '';   // #assets?a=<id>: el asset que se acaba de crear o editar, marcado y a la vista
let pestana: Pestana = 'guardado', texto = '', uso = '', lista: AssetBiblioteca[] = [], opciones: OpcionesFicha | null = null, enlazado = false;

const tam = (t: number[] | null): string => t && t.length === 3 ? t.map(v => (Math.round(v * 100) / 100).toString().replace('.', ',')).join(' × ') + ' m' : '';
export const fichaCorta = (a: AssetBiblioteca): string => [a.utilizable ? 'Utilizable: ' + nombreUtilizable(a.utilizable.clase).toLowerCase() : '', a.categoria !== 'general' && !a.utilizable ? a.categoria : '', a.subcategoria, a.uso ? NOMBRE_USO[a.uso] || a.uso : '',
  a.apoyo ? NOMBRE_APOYO[a.apoyo] || a.apoyo : '', a.estilo, (a.materiales || []).join(', ')].filter(Boolean).map(x => `<span>${esc(String(x))}</span>`).join('');

function tarjeta(a: AssetBiblioteca): string {
  const btn = (acc: string, txt: string, extra = '') => `<button class="btn fantasma peq${extra}" data-a="${acc}" data-id="${esc(a.id)}">${txt}</button>`;
  const editables = proyectos.filter(p => p.rol !== 'lector');
  let acciones = '';
  if (a.estado === 'papelera') acciones = btn('ma-restaurar', 'Restaurar') + btn('ma-borrar-todo', 'Borrar para siempre', ' peligro');
  else {
    acciones = (a.con_piezas ? `<a class="btn fantasma peq" href="${esc(urlCreador({ id: a.id, volver: urlMisAssets(a.id) }))}">Editar</a>` : '') + btn('ma-ficha', 'Ficha')
      + btn('ma-duplicar', 'Duplicar')
      + (a.estado === 'guardado' ? (a.publicado ? btn('ma-despublicar', 'Despublicar') : btn('ma-publicar', 'Publicar…', ' prim')) : '')
      + (editables.length ? `<select class="sel-proy" data-asset="${esc(a.id)}" aria-label="Usar en un mapa"><option value="">Usar en un mapa…</option>${editables.map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('')}</select>` : '')
      + `<a class="btn fantasma peq" href="${esc(a.url)}" download>Descargar</a>` + btn('ma-historial', 'Historial')
      + (a.estado === 'archivado' ? btn('ma-guardar', 'Sacar del archivo') : a.estado === 'borrador' ? btn('ma-guardar', 'Marcar como listo') : btn('ma-archivar', 'Archivar'))
      + btn('ma-papelera', 'Borrar', ' peligro');
  }
  const insignias = (a.publicado ? `<span class="insignia ok">Publicado · v${a.version}</span>` : '') + (a.retirado ? '<span class="insignia peligro">Retirado por un administrador</span>' : '')
    + (a.estado === 'borrador' ? '<span class="insignia">Borrador</span>' : '') + (a.origen_autor ? `<span class="insignia">Copia de ${esc(a.origen_autor)}</span>` : '');
  return `<article class="tarjeta asset${a.id === marcado ? ' marcado' : ''}" data-id="${esc(a.id)}">
    <div class="mini asset-mini">${a.mini ? `<img src="${esc(a.mini)}" alt="">` : '<span class="asset-ic" aria-hidden="true">▣</span>'}</div>
    <div class="info"><h3>${esc(a.nombre)} ${insignias}</h3>
      <div class="meta">${fichaCorta(a)}${a.tamano_m ? `<span>${tam(a.tamano_m)}</span>` : ''}<span>${tamano(a.bytes)}</span><span>${fechaRel(a.actualizado || a.creado)}</span></div>
      <div class="pl-acc">${acciones}</div></div></article>`;
}

async function cargar(): Promise<void> {
  const q = new URLSearchParams({ biblioteca: 'mio', estado: pestana, q: texto, uso, limite: '200' });
  lista = await api<AssetBiblioteca[]>('/api/biblioteca/assets?' + q);
  const c = $('#maLista'); if (!c) return;
  c.innerHTML = lista.length ? `<div class="tarjetas">${lista.map(tarjeta).join('')}</div>`
    : `<div class="vacio"><h3>${texto || uso ? 'Nada coincide con la búsqueda' : 'Aquí no hay nada todavía'}</h3>${pestana === 'guardado' ? '<p>Crea uno con el <a href="${esc(urlCreador({ volver: urlMisAssets() }))}">creador de assets</a> o pídeselo al asistente: lo que hace la IA llega aquí solo, privado, listo para usar en tus mapas.</p>' : ''}</div>`;
}

export async function vistaAssets(): Promise<void> {
  if (!opciones) opciones = await api<OpcionesFicha>('/api/biblioteca/opciones');
  marcado = new URLSearchParams(location.hash.split('?')[1] || '').get('a') || '';
  if (marcado) {   // abre la pestaña donde está (borrador, guardado, publicado…) y quita filtros que lo escondan
    const a = await api<AssetBiblioteca>('/api/biblioteca/assets/' + encodeURIComponent(marcado), { sinRedirigir: true }).catch(() => null);
    if (a && a.mio) { pestana = a.estado === 'guardado' && a.publicado ? 'publicado' : ((a.estado || 'guardado') as Pestana); texto = ''; uso = ''; } else marcado = '';
  }
  principal.innerHTML = cabecera('Mis assets', 'Tus modelos 3D. Solo tú los ves hasta que los publicas; publicar los comparte con las personas que tienen cuenta en Map Creator (nunca con gente sin cuenta ni con buscadores).',
    `<input type="search" id="maBuscar" placeholder="Buscar en mis assets…" aria-label="Buscar en mis assets" value="${esc(texto)}">
     <select id="maUso" aria-label="Filtrar por uso"><option value="">Cualquier uso</option><optgroup label="Juego"><option value="utilizables"${uso === 'utilizables' ? ' selected' : ''}>Utilizables (con comportamiento)</option><option value="props"${uso === 'props' ? ' selected' : ''}>Props (decoración)</option>${Object.entries(opciones.utilizables || {}).map(([k, n]) => `<option value="${esc(k)}"${k === uso ? ' selected' : ''}>· ${esc(n)}</option>`).join('')}</optgroup><optgroup label="Uso al construir">${opciones.usos.map(u => `<option value="${esc(u)}"${u === uso ? ' selected' : ''}>${esc(NOMBRE_USO[u] || u)}</option>`).join('')}</optgroup></select>
     <a class="btn prim" href="${esc(urlCreador({ volver: urlMisAssets() }))}">Crear asset</a>`)
    + `<div class="pestanas" role="tablist">${PESTANAS.map(([k, n]) => `<button role="tab" class="pestana${k === pestana ? ' on' : ''}" aria-selected="${k === pestana}" data-a="ma-pestana" data-id="${k}">${n}</button>`).join('')}</div>`
    + '<div id="maLista"><div class="cargando">Cargando…</div></div>';
  const b = $('#maBuscar') as HTMLInputElement; let t = 0;
  b.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { texto = b.value.trim(); cargar(); }, 250); });
  ($('#maUso') as HTMLSelectElement).addEventListener('change', e => { uso = (e.target as HTMLSelectElement).value; cargar(); });
  if (!enlazado) { enlazado = true; principal.addEventListener('change', async e => {
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>('#maLista .sel-proy'); if (!s || !s.value) return;
    const pid = s.value, aid = s.dataset.asset as string; s.value = '';
    try { const r = await api<{ nombre: string }>('/api/biblioteca/assets/' + aid + '/a-proyecto', { method: 'POST', json: { proyecto: pid } }); aviso('«' + r.nombre + '» está en ese mapa: catálogo del editor → Importados.'); }
    catch (ex: any) { aviso(ex.message, 'err'); }
  }); }
  await cargar();
  if (marcado) document.querySelector('#maLista .tarjeta.marcado')?.scrollIntoView({ block: 'center' });
}

/* ---------- diálogos ---------- */
function dialogo(titulo: string, cuerpo: string, botones: string): HTMLDialogElement {
  let d = document.getElementById('dlgAsset') as HTMLDialogElement | null;
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgAsset'; d.className = 'medio'; document.body.appendChild(d); }
  d.innerHTML = `<form method="dialog"><div class="dlg-cab"><h2>${esc(titulo)}</h2><button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
    <div class="dlg-cuerpo">${cuerpo}<p class="error-form" id="errAsset"></p></div><div class="dlg-pie">${botones}</div></form>`;
  d.showModal(); return d;
}
const campo = (n: string, etq: string, v: string, max = 40) => `<label class="campo"><span>${etq}</span><input type="text" name="${n}" maxlength="${max}" value="${esc(v || '')}"></label>`;
const opc = (n: string, etq: string, v: string, lista: [string, string][]) => `<label class="campo"><span>${etq}</span><select name="${n}">${lista.map(([k, t]) => `<option value="${esc(k)}"${k === (v || '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

export function abrirFicha(a: AssetBiblioteca, alGuardar: () => void): void {
  const o = opciones!;
  const d = dialogo('Ficha de «' + a.nombre + '»', `<p class="ayuda">La IA y el servidor proponen la ficha; aquí la corriges. El uso decide en qué parte del panel Construir aparece (puertas, ventanas, barandas…).</p>
    ${campo('nombre', 'Nombre', a.nombre, 80)}<label class="campo"><span>Descripción</span><textarea name="descripcion" maxlength="500" rows="2">${esc(a.descripcion || '')}</textarea></label>
    <div class="fila2">${campo('categoria', 'Categoría', a.categoria)}${campo('subcategoria', 'Subcategoría', a.subcategoria || '')}</div>
    <div class="fila2">${opc('uso', 'Uso', a.uso || '', [['', '—']].concat(o.usos.map(u => [u, NOMBRE_USO[u] || u])) as [string, string][])}${opc('apoyo', 'Dónde va', a.apoyo || '', [['', '—']].concat(o.apoyos.map(x => [x, NOMBRE_APOYO[x] || x])) as [string, string][])}</div>
    <div class="fila2">${campo('estilo', 'Estilo', a.estilo || '')}${campo('materiales', 'Materiales (separados por comas)', (a.materiales || []).join(', '), 200)}</div>
    ${campo('etiquetas', 'Etiquetas (separadas por comas)', (a.etiquetas || []).join(', '), 300)}
    ${opc('licencia', 'Licencia', a.licencia || 'cc-by', Object.entries(o.licencias))}
    <p class="ayuda">Medidas: ${esc(tam(a.tamano_m) || 'se calculan solas')} · Autor: ${esc(a.autor)} · Versión publicada: ${a.version || 'ninguna'}</p>`,
    '<button type="button" class="btn" data-a="cerrar-dlg">Cancelar</button><button class="btn prim">Guardar la ficha</button>');
  d.querySelector('form')!.addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target as HTMLFormElement), j: Record<string, unknown> = {};
    for (const [k, v] of f.entries()) j[k] = String(v);
    j.materiales = String(j.materiales || '').split(',').map(x => x.trim()).filter(Boolean);
    try { await api('/api/biblioteca/assets/' + a.id, { method: 'PATCH', json: j }); d.close(); aviso('Ficha guardada.'); alGuardar(); }
    catch (ex: any) { (d.querySelector('#errAsset') as HTMLElement).textContent = ex.message; }
  });
}

/* Publicar: antes se ve la tarjeta tal como la verán los demás en la Comunidad. */
export function abrirPublicar(a: AssetBiblioteca, alPublicar: () => void): void {
  const sinFicha = a.categoria === 'general' && !a.uso;
  const d = dialogo('Publicar «' + a.nombre + '»', `<p>Así lo verán las personas con cuenta en la <b>Comunidad</b>. Quien lo añada a su catálogo se queda con esta versión (v${(a.version || 0) + 1}); si luego publicas otra, le avisaremos y decidirá.</p>
    <div class="tarjetas"><article class="tarjeta asset"><div class="mini asset-mini">${a.mini ? `<img src="${esc(a.mini)}" alt="">` : '▣'}</div>
      <div class="info"><h3>${esc(a.nombre)}</h3><div class="meta"><span>${esc(a.autor)}</span>${fichaCorta(a)}${a.tamano_m ? `<span>${tam(a.tamano_m)}</span>` : ''}</div>
      ${a.descripcion ? `<p class="desc-asset">${esc(a.descripcion)}</p>` : ''}<p class="ayuda">Licencia: ${esc(opciones?.licencias[a.licencia || 'cc-by'] || '')}</p></div></article></div>
    ${sinFicha ? '<p class="aviso-form">La ficha está casi vacía: complétala para que la encuentren (botón Ficha).</p>' : ''}
    <p class="ayuda">Nunca lo verán personas sin cuenta ni buscadores. Puedes despublicarlo cuando quieras: quien ya lo tenga conserva su versión.</p>`,
    '<button type="button" class="btn" data-a="cerrar-dlg">Cancelar</button><button class="btn prim">Publicar</button>');
  d.querySelector('form')!.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('/api/biblioteca/assets/' + a.id + '/publicar', { method: 'POST' }); d.close(); aviso('Publicado para las personas con cuenta.'); alPublicar(); }
    catch (ex: any) { (d.querySelector('#errAsset') as HTMLElement).textContent = ex.message; }
  });
}

interface Guardado { version: number; nombre: string; mini: string | null; origen: string; nota: string; piezas: number; creado: string; actual: boolean }
const ORIGEN: Record<string, string> = { inicio: 'Como estaba', creador: 'Guardado en el creador', asistente: 'Cambio del asistente', volver: 'Vuelta atrás' };

/* Historial: arriba las versiones de trabajo (cada guardado, se puede volver a cualquiera), abajo las versiones publicadas (fijas). */
async function historial(a: AssetBiblioteca): Promise<void> {
  const [g, h] = await Promise.all([
    a.con_piezas ? api<Guardado[]>('/api/biblioteca/assets/' + a.id + '/guardados') : Promise.resolve([] as Guardado[]),
    api<{ version: number; nombre: string; bytes: number; creado: string }[]>('/api/biblioteca/assets/' + a.id + '/historial')]);
  const trabajo = g.length ? `<h3 class="sub">Versiones</h3><ul class="lista-versiones">${g.map(v => `<li${v.actual ? ' class="actual"' : ''}>
      ${v.mini ? `<img src="${esc(v.mini)}" alt="">` : '<span class="asset-ic">▣</span>'}
      <div><b>Versión ${v.version}</b>${v.actual ? ' <span class="insignia ok">Ahora</span>' : ''}<small>${esc(ORIGEN[v.origen] || v.origen)}${v.nota ? ' · ' + esc(v.nota) : ''} · ${v.piezas} piezas · ${fechaRel(v.creado)}</small></div>
      ${v.actual ? '' : `<button type="button" class="btn fantasma peq" data-a="ma-volver" data-id="${esc(a.id)}" data-v="${v.version}">Volver a esta</button>`}</li>`).join('')}</ul>`
    : (a.con_piezas ? '' : '<p>Este modelo se subió como archivo: no tiene versiones de trabajo.</p>');
  const publicadas = `<h3 class="sub">Publicadas</h3>` + (h.length ? `<ul class="lista-simple">${h.map(v => `<li><b>Versión publicada ${v.version}</b> · ${esc(v.nombre)} · ${tamano(v.bytes)} · ${fechaRel(v.creado)}</li>`).join('')}</ul>`
    : '<p>Todavía no lo has publicado. Cada vez que lo publicas se guarda una versión fija, que no cambia aunque sigas editando.</p>');
  dialogo('Historial de «' + a.nombre + '»', trabajo + publicadas, '<button type="button" class="btn" data-a="cerrar-dlg">Cerrar</button>');
}

const cambiarEstado = (id: string, estado: string, msg: string) => api('/api/biblioteca/assets/' + id, { method: 'PATCH', json: { estado } }).then(() => { aviso(msg); return cargar(); });

/** Clics de «Mis assets» (los reparte index.ts). */
export function clicAssets(acc: string, id: string, b?: HTMLElement): boolean {
  if (!acc.startsWith('ma-')) return false;
  const a = lista.find(x => x.id === id), fallo = (ex: any) => aviso(ex.message, 'err');
  if (acc === 'ma-pestana') { pestana = id as Pestana; vistaAssets().catch(fallo); return true; }
  if (!a) return true;
  if (acc === 'ma-ficha') abrirFicha(a, cargar);
  else if (acc === 'ma-publicar') abrirPublicar(a, cargar);
  else if (acc === 'ma-despublicar') { if (confirm('¿Despublicar? Dejará de verse en la Comunidad. Quien ya lo añadió conserva su versión.')) api('/api/biblioteca/assets/' + id + '/despublicar', { method: 'POST' }).then(() => { aviso('Despublicado.'); return cargar(); }).catch(fallo); }
  else if (acc === 'ma-duplicar') api('/api/biblioteca/assets/' + id + '/duplicar', { method: 'POST', json: {} }).then(() => { aviso('Copia creada en Guardados.'); return cargar(); }).catch(fallo);
  else if (acc === 'ma-historial') historial(a).catch(fallo);
  else if (acc === 'ma-volver') {
    const v = Number(b?.dataset.v);
    if (confirm('¿Dejarlo como en la versión ' + v + '? No se pierde nada: lo de ahora sigue en el historial. Los mapas que ya lo usan no cambian.'))
      api('/api/biblioteca/assets/' + id + '/guardados/' + v + '/volver', { method: 'POST' })
        .then(() => { aviso('Listo: está como en la versión ' + v + '.'); (document.getElementById('dlgAsset') as HTMLDialogElement | null)?.close(); return cargar(); }).catch(fallo);
  }
  else if (acc === 'ma-archivar') cambiarEstado(id, 'archivado', 'Archivado: no sale al construir hasta que lo saques del archivo.').catch(fallo);
  else if (acc === 'ma-guardar' || acc === 'ma-restaurar') cambiarEstado(id, 'guardado', acc === 'ma-restaurar' ? 'Restaurado.' : 'Listo: ya sale al construir.').catch(fallo);
  else if (acc === 'ma-papelera') api('/api/biblioteca/assets/' + id, { method: 'DELETE' }).then(() => { aviso('Movido a la papelera. Los mapas que ya lo usan no cambian.'); return cargar(); }).catch(fallo);
  else if (acc === 'ma-borrar-todo') { if (confirm('¿Borrarlo para siempre? No se puede deshacer. Los mapas que ya lo usan conservan su copia.')) api('/api/biblioteca/assets/' + id + '?definitivo=true', { method: 'DELETE' }).then(() => { aviso('Borrado.'); return cargar(); }).catch(fallo); }
  return true;
}
