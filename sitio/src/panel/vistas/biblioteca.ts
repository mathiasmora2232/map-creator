/* #biblioteca — dos bibliotecas separadas: Assets y Mapas. Cada una con tres pestañas:
   - Base: lo que trae Map Creator.
   - Comunidad: lo que publicaron las personas con cuenta (nunca se ve sin cuenta).
   - Lo mío: lo tuyo (los assets se gestionan en «Mis assets»).
   Un asset de otra persona solo te aparece al construir si lo añades a tu catálogo. Se añade una versión fija: si el autor publica otra,
   sale «Hay versión nueva» y tú decides. «Duplicar y editar» crea tu copia con crédito (si la licencia lo permite). Se puede reportar. */
import { api, aviso, esc, fechaRel, urlCreador, urlMisAssets } from '../../comun';
// crear un asset desde aquí: al salir del creador se vuelve a la Biblioteca
const CREAR = esc(urlCreador({ volver: '/app#biblioteca' }));
import { $ } from '../../dom';
import type { AssetBiblioteca, Plantilla } from '../../tipos';
import { abrirNuevo } from '../dialogos/nuevo';
import { principal, proyectos, recargarPlantillas, yo } from '../estado';
import { cabecera, tarjetaPlantilla } from '../piezas';
import { fichaCorta } from './assets';
import { TABLA } from '../../componentes';

type Tipo = 'assets' | 'mapas';
type Pestana = 'base' | 'comunidad' | 'mio';
let tipo: Tipo = 'assets', pestana: Pestana = 'comunidad', filtro = '', usoJuego = '', lista: AssetBiblioteca[] = [], mapas: Plantilla[] = [], enlazado = false;

const tam = (t: number[] | null): string => t && t.length === 3 ? t.map(v => (Math.round(v * 10) / 10).toString().replace('.', ',')).join(' × ') + ' m' : '';

function tarjetaAsset(a: AssetBiblioteca): string {
  const editables = proyectos.filter(p => p.rol !== 'lector');
  const btn = (acc: string, txt: string, extra = '') => `<button class="btn fantasma peq${extra}" data-a="${acc}" data-id="${esc(a.id)}">${txt}</button>`;
  let acc = '';
  if (a.biblioteca === 'comunidad') {
    acc = a.en_catalogo != null
      ? (a.hay_version_nueva ? btn('bib-actualizar', 'Hay versión nueva: usarla', ' prim') : '<span class="insignia ok">En tu catálogo</span>') + btn('bib-quitar', 'Quitar de mi catálogo')
      : btn('bib-anadir', 'Añadir a mi catálogo', ' prim');
    if (a.licencia !== 'sin-copias') acc += btn('bib-duplicar', 'Duplicar y editar');
    acc += btn('bib-reportar', 'Reportar');
  } else if (a.biblioteca === 'mio') acc = '<a class="btn fantasma peq" href="#assets">Gestionar en Mis assets</a>';
  if (a.biblioteca !== 'mio' && editables.length) acc += `<select class="sel-proy" data-asset="${esc(a.id)}" aria-label="Usar en un mapa"><option value="">Usar en un mapa…</option>${editables.map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('')}</select>`;
  return `<article class="tarjeta asset" data-id="${esc(a.id)}">
    <div class="mini asset-mini">${a.mini ? `<img src="${esc(a.mini)}" alt="">` : '<span class="asset-ic" aria-hidden="true">▣</span>'}</div>
    <div class="info"><h3>${esc(a.nombre)}${a.version ? ` <span class="insignia">v${a.version}</span>` : ''}</h3>
      <div class="meta"><span>${esc(a.autor)}</span>${fichaCorta(a)}${a.tamano_m ? `<span>${tam(a.tamano_m)}</span>` : ''}<span>${fechaRel(a.creado)}</span></div>
      ${a.descripcion ? `<p class="desc-asset">${esc(a.descripcion)}</p>` : ''}
      <div class="pl-acc">${acc}</div></div></article>`;
}

function tarjetaMapa(t: Plantilla): string {
  const btn = (acc: string, txt: string, extra = '') => `<button class="btn fantasma peq${extra}" data-a="${acc}" data-id="${esc(t.id)}">${txt}</button>`;
  let acc = '';
  if (pestana === 'mio') acc = btn('pl-editar', 'Editar') + btn('pl-actualizar', 'Actualizar desde el mapa')
    + (t.visibilidad === 'publica' ? btn('pl-visibilidad', 'Despublicar') : btn('pl-visibilidad', 'Publicar', ' prim')) + btn('pl-borrar', 'Borrar', ' peligro');
  else if (pestana === 'comunidad') acc = btn('bib-reportar-mapa', 'Reportar') + (yo.es_admin ? btn('pl-borrar', 'Borrar', ' peligro') : '');
  if (acc && t.visibilidad === 'publica' && pestana === 'mio') acc = '<span class="insignia ok">Publicado</span>' + acc;
  return `<div class="pl-caja">${tarjetaPlantilla(t)}${acc ? `<div class="pl-acc">${acc.replace(/data-a="pl-visibilidad"/, `data-a="pl-visibilidad" data-v="${t.visibilidad === 'publica' ? 'privada' : 'publica'}"`)}</div>` : ''}</div>`;
}

async function cargar(): Promise<void> {
  const c = $('#bibLista'); if (!c) return;
  if (tipo === 'assets') {
    lista = await api<AssetBiblioteca[]>('/api/biblioteca/assets?' + new URLSearchParams({ biblioteca: pestana, q: filtro, uso: usoJuego, limite: '120' }));
    c.innerHTML = lista.length ? `<div class="tarjetas">${lista.map(tarjetaAsset).join('')}</div>`
      : `<div class="vacio"><h3>${filtro ? 'Nada coincide con «' + esc(filtro) + '»' : pestana === 'comunidad' ? 'Nadie ha publicado assets todavía' : pestana === 'mio' ? 'Todavía no tienes assets' : 'No hay assets base'}</h3>
         ${pestana !== 'base' ? '<p>Crea uno con el <a href="' + CREAR + '">creador de assets</a> o pídeselo al asistente, y publícalo desde <a href="#assets">Mis assets</a>.</p>' : ''}</div>`;
  } else {
    mapas = await api<Plantilla[]>('/api/biblioteca/mapas/' + pestana + '?' + new URLSearchParams({ q: filtro }));
    c.innerHTML = mapas.length ? `<div class="plantillas">${mapas.map(tarjetaMapa).join('')}</div>`
      : `<div class="vacio"><h3>${pestana === 'comunidad' ? 'Nadie ha publicado mapas todavía' : pestana === 'mio' ? 'No tienes mapas guardados como plantilla' : 'No hay mapas base'}</h3>
         ${pestana === 'mio' ? '<p>Abre el menú <b>⋮</b> de uno de tus mapas y elige «Guardar como plantilla…». Luego puedes publicarlo aquí.</p>' : ''}</div>`;
    c.querySelectorAll<HTMLElement>('[data-plantilla]').forEach(b => b.addEventListener('click', () => abrirNuevo(b.dataset.plantilla)));
  }
}

export async function vistaBiblioteca(): Promise<void> {
  const q = new URLSearchParams((location.hash.split('?')[1]) || '');
  if (q.get('tipo') === 'mapas' || q.get('tipo') === 'assets') tipo = q.get('tipo') as Tipo;
  principal.innerHTML = cabecera('Biblioteca', 'Assets y mapas para tus proyectos. Lo de la Comunidad solo lo ven las personas con cuenta en Map Creator.',
    `<input type="search" id="bibBuscar" placeholder="Buscar ${tipo === 'assets' ? 'assets' : 'mapas'}…" aria-label="Buscar" value="${esc(filtro)}">
     ${tipo === 'assets' ? `<select id="bibJuego" aria-label="Utilizables o props">${[['', 'Todo'], ['utilizables', 'Utilizables'], ['props', 'Props'], ...Object.entries(TABLA.utilizables).map(([k, c]) => [k, '· ' + c.nombre])].map(([k, n]) => `<option value="${k}"${k === usoJuego ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
     ${tipo === 'assets' ? '<a class="btn prim" href="' + CREAR + '">Crear asset</a><label class="btn"><input type="file" accept=".glb,model/gltf-binary" id="bibSubir" hidden>Subir modelo (.glb)</label>' : ''}`)
    + `<div class="pestanas" role="tablist">${([['assets', 'Assets'], ['mapas', 'Mapas']] as [Tipo, string][]).map(([k, n]) => `<button role="tab" class="pestana grande${k === tipo ? ' on' : ''}" data-a="bib-tipo" data-id="${k}">${n}</button>`).join('')}</div>`
    + `<div class="pestanas" role="tablist">${([['base', 'Base'], ['comunidad', 'Comunidad'], ['mio', 'Lo mío']] as [Pestana, string][]).map(([k, n]) => `<button role="tab" class="pestana${k === pestana ? ' on' : ''}" aria-selected="${k === pestana}" data-a="bib-pestana" data-id="${k}">${n}</button>`).join('')}</div>`
    + '<div id="bibLista"><div class="cargando">Cargando…</div></div>';
  const b = $('#bibBuscar') as HTMLInputElement; let t = 0;
  (document.querySelector('#bibJuego') as HTMLSelectElement | null)?.addEventListener('change', e => { usoJuego = (e.target as HTMLSelectElement).value; cargar(); });
  b.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { filtro = b.value.trim(); cargar(); }, 250); });
  const sub = $('#bibSubir') as HTMLInputElement | null;
  if (sub) sub.addEventListener('change', async e => {
    const inp = e.target as HTMLInputElement, f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
    const nombre = prompt('Nombre del modelo', f.name.replace(/\.glb$/i, '').replace(/[_-]+/g, ' ')); if (nombre === null) return;
    aviso('Subiendo…');
    try {
      const r = await fetch('/api/biblioteca/assets?' + new URLSearchParams({ nombre: nombre || f.name }), { method: 'POST', body: f, credentials: 'same-origin', headers: { 'Content-Type': 'model/gltf-binary' } });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'No se pudo subir.');
      aviso('Subido, privado. Está en Mis assets.'); location.hash = urlMisAssets(j.id).slice(4);
    } catch (ex: any) { aviso(ex.message, 'err'); }
  });
  if (!enlazado) { enlazado = true; principal.addEventListener('change', async e => {
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>('#bibLista .sel-proy'); if (!s || !s.value) return;
    const pid = s.value, aid = s.dataset.asset as string; s.value = '';
    try { const r = await api<{ nombre: string }>('/api/biblioteca/assets/' + aid + '/a-proyecto', { method: 'POST', json: { proyecto: pid } }); aviso('«' + r.nombre + '» añadido: está en el catálogo del editor → Importados.'); }
    catch (ex: any) { aviso(ex.message, 'err'); }
  }); }
  try { await cargar(); } catch (ex: any) { const c = $('#bibLista'); if (c) c.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

function reportar(tipoObj: 'asset' | 'mapa', id: string): void {
  const motivo = prompt('¿Qué problema tiene? (lo revisa un administrador)'); if (!motivo || !motivo.trim()) return;
  api('/api/biblioteca/reportes', { method: 'POST', json: { tipo: tipoObj, id, motivo: motivo.trim().slice(0, 500) } }).then(() => aviso('Gracias: lo revisará un administrador.')).catch(ex => aviso(ex.message, 'err'));
}

/** Clics de la biblioteca (los reparte index.ts). */
export function clicBiblioteca(a: string, id: string, b: HTMLElement): boolean {
  const fallo = (ex: any) => aviso(ex.message, 'err');
  if (a === 'bib-tipo') { tipo = id as Tipo; filtro = ''; vistaBiblioteca().catch(fallo); return true; }
  if (a === 'bib-pestana') { pestana = id as Pestana; vistaBiblioteca().catch(fallo); return true; }
  if (a === 'bib-anadir' || a === 'bib-actualizar') { api('/api/biblioteca/catalogo/' + id, { method: 'POST' }).then(() => { aviso(a === 'bib-anadir' ? 'Añadido a tu catálogo: ya te aparece al construir.' : 'Ahora usas la versión nueva.'); return cargar(); }).catch(fallo); return true; }
  if (a === 'bib-quitar') { api('/api/biblioteca/catalogo/' + id, { method: 'DELETE' }).then(() => { aviso('Quitado de tu catálogo. Los mapas que ya lo usan no cambian.'); return cargar(); }).catch(fallo); return true; }
  if (a === 'bib-duplicar') { api<AssetBiblioteca>('/api/biblioteca/assets/' + id + '/duplicar', { method: 'POST', json: {} }).then(c => { aviso('Copia creada (con crédito al autor).'); if (c.con_piezas) location.href = urlCreador({ id: c.id, volver: urlMisAssets(c.id) }); else location.hash = urlMisAssets(c.id).slice(4); }).catch(fallo); return true; }
  if (a === 'bib-reportar') { reportar('asset', id); return true; }
  if (a === 'bib-reportar-mapa') { reportar('mapa', id); return true; }
  if (a === 'pl-visibilidad' && tipo === 'mapas') {
    const v = b.dataset.v;
    if (v === 'publica' && !confirm('¿Publicar este mapa? Lo podrán usar como base las personas con cuenta en Map Creator (no se ve sin cuenta).')) return true;
    api('/api/plantillas/' + id, { method: 'PATCH', json: { visibilidad: v } }).then(() => recargarPlantillas()).then(() => { aviso(v === 'publica' ? 'Publicado.' : 'Despublicado.'); return cargar(); }).catch(fallo); return true;
  }
  return false;
}
