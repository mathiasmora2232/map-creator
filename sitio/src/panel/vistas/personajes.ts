/* #personajes — tus personajes (y los de la base y los publicados por otras personas): editar en /personajes, duplicar, publicar o
   despublicar, usar en un mapa, descargar el .glb, borrar (papelera) y restaurar. Los permisos son los de la sección «personajes». */
import { api, aviso, esc, fechaRel } from '../../comun';
import { $ } from '../../dom';
import type { Personaje } from '../../tipos';
import { principal, proyectos, puede, tamano } from '../estado';
import { cabecera } from '../piezas';

type Pestana = 'mio' | 'base' | 'comunidad' | 'papelera';
const PESTANAS: [Pestana, string][] = [['mio', 'Míos'], ['base', 'Para empezar'], ['comunidad', 'Comunidad'], ['papelera', 'Papelera']];
let pestana: Pestana = 'mio', texto = '', lista: Personaje[] = [], enlazado = false;

const urlEditar = (id?: string): string => '/personajes' + (id ? '?id=' + encodeURIComponent(id) : '') + (id ? '&' : '?') + 'volver=' + encodeURIComponent('/app#personajes');

function tarjeta(p: Personaje): string {
  const btn = (acc: string, txt: string, extra = '') => `<button class="btn fantasma peq${extra}" data-pj="${acc}" data-id="${esc(p.id)}">${txt}</button>`;
  const editables = proyectos.filter(x => x.rol !== 'lector');
  let acc = '';
  if (p.estado === 'papelera') acc = btn('restaurar', 'Restaurar') + btn('borrar-todo', 'Borrar para siempre', ' peligro');
  else {
    acc = (puede('personajes', 'editar') || p.mio ? `<a class="btn fantasma peq" href="${esc(urlEditar(p.id))}">${p.mio ? 'Editar' : 'Abrir'}</a>` : '')
      + (puede('personajes', 'editar') ? btn('duplicar', p.mio ? 'Duplicar' : 'Hacer una copia') : '')
      + (p.mio && puede('personajes', 'publicar') ? (p.publicado ? btn('despublicar', 'Despublicar') : btn('publicar', 'Publicar…', ' prim')) : '')
      + (editables.length && puede('mapas', 'editar') ? `<select class="sel-proy" data-pj-mapa="${esc(p.id)}" aria-label="Usar en un mapa"><option value="">Usar en un mapa…</option>${editables.map(x => `<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('')}</select>` : '')
      + (p.con_glb ? `<a class="btn fantasma peq" href="${esc(p.url)}" download>.glb</a>` : '')
      + (p.mio ? btn('papelera', 'Borrar', ' peligro') : '');
  }
  const ins = (p.publicado && p.mio ? `<span class="insignia ok">Publicado · v${p.version}</span>` : '') + (p.biblioteca === 'comunidad' ? `<span class="insignia">de ${esc(p.autor)}</span>` : '');
  return `<article class="tarjeta asset" data-id="${esc(p.id)}">
    <div class="mini asset-mini">${p.mini ? `<img src="${esc(p.mini)}" alt="">` : '<span class="asset-ic" aria-hidden="true">☺</span>'}</div>
    <div class="info"><h3>${esc(p.nombre)} ${ins}</h3>
      <div class="meta"><span>${esc(p.resumen)}</span>${p.bytes ? `<span>${tamano(p.bytes)}</span>` : ''}<span>${fechaRel(p.actualizado || p.creado)}</span></div>
      <div class="pl-acc">${acc}</div></div></article>`;
}

async function cargar(): Promise<void> {
  const q = new URLSearchParams({ biblioteca: pestana === 'papelera' ? 'mio' : pestana, q: texto, limite: '200' });
  if (pestana === 'papelera') q.set('papelera', 'true');
  lista = await api<Personaje[]>('/api/personajes?' + q);
  const c = $('#pjLista'); if (!c) return;
  c.innerHTML = lista.length ? `<div class="tarjetas">${lista.map(tarjeta).join('')}</div>`
    : `<div class="vacio"><h3>${texto ? 'Nada coincide con la búsqueda' : 'Aquí no hay nada todavía'}</h3>${pestana === 'mio' ? `<p>Crea uno en <a href="${esc(urlEditar())}">Personajes</a>, empieza desde uno de «Para empezar» o pídeselo al asistente.</p>` : ''}</div>`;
}

async function accion(a: string, id: string): Promise<void> {
  const p = lista.find(x => x.id === id);
  const base = '/api/personajes/' + encodeURIComponent(id);
  if (a === 'duplicar') { const d = await api<Personaje>(base + '/duplicar', { method: 'POST', json: {} }); aviso('Copia creada: «' + d.nombre + '».'); pestana = 'mio'; return vistaPersonajes(); }
  if (a === 'publicar') {
    if (!confirm('Publicar «' + (p?.nombre || '') + '»: lo podrán ver y usar las personas con cuenta en Map Creator (nunca gente sin cuenta ni buscadores). ¿Seguir?')) return;
    await api(base + '/publicar', { method: 'POST' }); aviso('Publicado.');
  } else if (a === 'despublicar') { await api(base + '/despublicar', { method: 'POST' }); aviso('Ya no está publicado.'); }
  else if (a === 'papelera') { await api(base, { method: 'DELETE' }); aviso('Movido a la papelera.'); }
  else if (a === 'restaurar') { await api(base + '/restaurar', { method: 'POST' }); aviso('Restaurado.'); }
  else if (a === 'borrar-todo') {
    if (!confirm('¿Borrar «' + (p?.nombre || '') + '» para siempre? No se puede deshacer.')) return;
    await api(base + '?definitivo=true', { method: 'DELETE' }); aviso('Borrado.');
  }
  await cargar();
}

export async function vistaPersonajes(): Promise<void> {
  principal.innerHTML = cabecera('Personajes', 'Personas realistas con esqueleto humanoide y animaciones (quieto, caminar, correr, sentarse y saludar), para tus mapas y juegos. Se exportan a GLB, FBX y Unity. Solo tú ves los tuyos hasta que los publicas.',
    `<input type="search" id="pjBuscar" placeholder="Buscar personajes…" aria-label="Buscar personajes" value="${esc(texto)}">`
    + (puede('personajes', 'editar') ? `<a class="btn prim" href="${esc(urlEditar())}">Crear personaje</a>` : ''))
    + `<div class="pestanas" role="tablist">${PESTANAS.map(([k, n]) => `<button role="tab" class="pestana${k === pestana ? ' on' : ''}" aria-selected="${k === pestana}" data-pj="pestana" data-id="${k}">${n}</button>`).join('')}</div>`
    + '<div id="pjLista"><div class="cargando">Cargando…</div></div>';
  const b = $('#pjBuscar') as HTMLInputElement; let t = 0;
  b.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { texto = b.value.trim(); cargar(); }, 250); });
  if (!enlazado) {
    enlazado = true;
    principal.addEventListener('click', e => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-pj]');
      if (!el || !principal.contains(el)) return;
      const a = el.dataset.pj || '', id = el.dataset.id || '';
      if (a === 'pestana') { pestana = id as Pestana; vistaPersonajes().catch(ex => aviso(ex.message, 'err')); return; }
      accion(a, id).catch(ex => aviso(ex.message, 'err'));
    });
    principal.addEventListener('change', async e => {
      const s = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-pj-mapa]'); if (!s || !s.value) return;
      const proyecto = s.value, id = s.dataset.pjMapa || ''; s.value = '';
      try {
        const r = await api<{ nombre: string }>('/api/personajes/' + encodeURIComponent(id) + '/a-proyecto', { method: 'POST', json: { proyecto } });
        aviso('«' + r.nombre + '» está en ese mapa: Construir → Mis assets del editor.');
      } catch (ex: any) {
        if (ex.code === 'sin_glb') { aviso('Ábrelo en Personajes para armar su modelo y vuelve a intentarlo.', 'err'); location.href = urlEditar(id); }
        else aviso(ex.message, 'err');
      }
    });
  }
  await cargar();
}
