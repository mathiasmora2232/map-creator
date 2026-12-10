/* #juegos: Juegos y carpetas (api/app/juegos.py, rutas /api/juegos y /api/carpetas).
   - Un juego agrupa mapas como niveles en orden (1, 2, 3…), con título, subtítulo y descripción propios y de cada nivel, recursos
     (assets) y personajes (assets de categoría «personaje»). Se exporta entero: cada nivel en el editor, en un marco, con los
     mismos formatos de siempre, y aquí se arma un .zip con juego.json, los niveles y los recursos una sola vez.
   - Una carpeta junta mapas, assets, archivos de referencia y conversaciones del asistente con unas instrucciones comunes.
   #juegos lista; #juegos?id=<id> abre uno. Los permisos de la sección «Juegos» y de «Exportar» los decide el administrador. */
import { api, aviso, esc, fechaRel } from '../../comun';
import { $ } from '../../dom';
import type { AssetBiblioteca, Carpeta, CarpetaDetalle, ManifiestoJuego, MapaCarpeta, SesionIA } from '../../tipos';
import { zip, type ArchivoZip } from '../../zip';
import { cargarProyectos, principal, proyectos, puede, urlEditor } from '../estado';
import { cabecera } from '../piezas';

const FORMATOS: Record<string, string> = { godot: 'Godot 4 (.glb + .tscn)', unity: 'Unity (.glb + escena .json)', glb: 'glTF (.glb)', fbx: 'FBX', obj: 'OBJ', unitypackage: '.unitypackage' };
let actual: CarpetaDetalle | null = null, enlazado = false;

const ruta = (c: Pick<Carpeta, 'id' | 'es_juego'>): string => (c.es_juego ? '/api/juegos/' : '/api/carpetas/') + encodeURIComponent(c.id);
const icono = (c: Pick<Carpeta, 'icono' | 'es_juego'>): string => c.icono || (c.es_juego ? '🎮' : '📁');
const plural = (n: number, uno: string, varios: string): string => n + ' ' + (n === 1 ? uno : varios);
const editable = (c: Carpeta): boolean => c.es_juego ? puede('juegos', 'editar') : puede('mapas', 'editar') || puede('asistente', 'editar');
const slug = (t: string): string => String(t || 'juego').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'juego';

export async function vistaJuegos(): Promise<void> {
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
  enlazar();
  if (id) return vistaDetalle(id);
  actual = null;
  const verJuegos = puede('juegos', 'ver'), crearJuegos = puede('juegos', 'editar');
  const cab = cabecera(verJuegos ? 'Juegos y carpetas' : 'Carpetas',
    (verJuegos ? 'Un <b>juego</b> agrupa tus mapas como niveles en orden, con su historia, sus recursos y sus personajes, y se exporta entero. ' : '')
    + 'Una <b>carpeta</b> junta mapas, assets y conversaciones del asistente con unas instrucciones comunes.',
    (crearJuegos ? '<button class="btn prim" type="button" data-j="nuevo-juego">＋ Nuevo juego</button>' : '')
    + ((puede('mapas', 'editar') || puede('asistente', 'editar')) ? '<button class="btn" type="button" data-j="nueva-carpeta">＋ Nueva carpeta</button>' : ''));
  principal.innerHTML = cab + '<div class="cargando">Cargando…</div>';
  const lista = (await api<{ carpetas: Carpeta[] }>('/api/carpetas')).carpetas;
  const juegos = lista.filter(c => c.es_juego), sueltas = lista.filter(c => !c.es_juego);
  const tarjeta = (c: Carpeta): string => `<a class="tarjeta-carpeta${c.es_juego ? ' juego' : ''}" href="#juegos?id=${esc(c.id)}">
      <span class="tc-icono" aria-hidden="true">${esc(icono(c))}</span>
      <span class="tc-info"><b>${esc(c.nombre)}</b>${c.subtitulo ? `<small class="tc-sub">${esc(c.subtitulo)}</small>` : ''}
      <small>${esc([c.es_juego ? plural(c.n_mapas, 'nivel', 'niveles') : plural(c.n_mapas, 'mapa', 'mapas'), plural(c.n_assets, c.es_juego ? 'recurso' : 'asset', c.es_juego ? 'recursos' : 'assets'),
        plural(c.n_conversaciones, 'conversación', 'conversaciones'), 'editado ' + fechaRel(c.actualizado)].join(' · '))}</small></span></a>`;
  const seccion = (titulo: string, items: Carpeta[], vacio: string): string => `<section class="sec-carpetas"><h2>${titulo}</h2>`
    + (items.length ? `<div class="rejilla-carpetas">${items.map(tarjeta).join('')}</div>` : `<p class="ayuda">${vacio}</p>`) + '</section>';
  principal.innerHTML = cab
    + (verJuegos ? seccion('Juegos', juegos, crearJuegos ? 'Todavía no tienes juegos. Crea uno y añade tus mapas como niveles 1, 2, 3…' : 'No tienes juegos.') : '')
    + seccion('Carpetas', sueltas, 'Sin carpetas. Úsalas para agrupar mapas, assets y conversaciones del asistente con unas instrucciones comunes.');
}

/* ───────── detalle ───────── */
async function vistaDetalle(id: string): Promise<void> {
  principal.innerHTML = '<div class="cargando">Cargando…</div>';
  const [c, sesiones] = await Promise.all([
    api<CarpetaDetalle>('/api/carpetas/' + encodeURIComponent(id)),
    puede('asistente', 'editar') ? api<{ sesiones: SesionIA[] }>('/api/asistente/sesiones?limite=30&carpeta=' + encodeURIComponent(id)).then(r => r.sesiones).catch(() => []) : Promise.resolve([] as SesionIA[])
  ]);
  actual = c;
  pintarDetalle(c, sesiones);
}

function pintarDetalle(c: CarpetaDetalle, sesiones: SesionIA[]): void {
  const ed = editable(c), j = c.es_juego, dis = ed ? '' : ' disabled';
  const exportar = j && puede('exportar', 'editar') && c.mapas.length
    ? `<span class="exp-juego"><select id="jFormato" aria-label="Formato">${Object.entries(FORMATOS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select>
       <button class="btn prim" type="button" data-j="exportar">Exportar el juego entero</button></span>` : '';
  const acciones = exportar
    + (puede('asistente', 'editar') ? `<a class="btn" href="#asistente?carpeta=${esc(c.id)}">Conversación nueva aquí</a>` : '')
    + (ed && !j && puede('juegos', 'editar') ? '<button class="btn" type="button" data-j="convertir">Convertir en juego</button>' : '')
    + (ed ? `<button class="btn fantasma" type="button" data-j="archivar">${c.archivada ? 'Recuperar' : 'Archivar'}</button><button class="btn fantasma peligro" type="button" data-j="borrar">Borrar</button>` : '');
  const nivel = (m: MapaCarpeta, i: number): string => `<li class="nivel" data-pid="${esc(m.id)}">
      <span class="nv-num" title="${j ? 'Nivel ' + m.nivel : ''}">${j ? m.nivel : '•'}</span>
      <div class="nv-campos">
        <div class="nv-fila"><input name="nombre" value="${esc(m.nombre)}" placeholder="Título del ${j ? 'nivel' : 'mapa'}" aria-label="Título"${dis}>
          ${j ? `<input name="subtitulo" value="${esc(m.subtitulo)}" placeholder="Subtítulo" aria-label="Subtítulo"${dis}>` : ''}</div>
        <textarea name="descripcion" rows="2" placeholder="Descripción" aria-label="Descripción"${dis}>${esc(m.descripcion)}</textarea>
        ${j ? `<input name="objetivo" value="${esc(m.objetivo)}" placeholder="Objetivo del nivel (lo lee el asistente)" aria-label="Objetivo"${dis}>` : ''}
        <small class="ayuda">Mapa «${esc(m.proyecto_nombre)}» · editado ${fechaRel(m.actualizado)}</small>
      </div>
      <div class="nv-acc">
        ${m.rol ? `<a class="btn peq" href="${urlEditor({ id: m.id, mapa_inicial: m.mapa_inicial })}">Abrir</a>` : ''}
        ${ed && j ? `<button class="btn icono fantasma peq" type="button" data-j="subir" aria-label="Subir"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="btn icono fantasma peq" type="button" data-j="bajar" aria-label="Bajar"${i === c.mapas.length - 1 ? ' disabled' : ''}>↓</button>` : ''}
        ${ed ? `<button class="btn icono fantasma peq" type="button" data-j="quitar-mapa" aria-label="Quitar ${esc(m.nombre)}" title="Quitar (el mapa no se borra)">✕</button>` : ''}
      </div></li>`;
  const enCarpeta = new Set(c.mapas.map(m => m.id));
  const disponibles = proyectos.filter(p => !enCarpeta.has(p.id) && (!j || (p.rol === 'dueno' && !p.juego)));
  const anadirMapa = ed ? `<div class="anadir"><select id="jMapa" aria-label="Mapa para añadir"><option value="">${disponibles.length ? 'Elige un mapa…' : 'No hay más mapas que añadir'}</option>
      ${disponibles.map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('')}</select>
      <button class="btn" type="button" data-j="anadir-mapa">Añadir ${j ? 'como nivel ' + (c.mapas.length + 1) : 'mapa'}</button>
      ${puede('mapas', 'editar') ? `<button class="btn fantasma" type="button" data-j="mapa-nuevo">＋ Mapa en blanco</button>` : ''}</div>` : '';
  const asset = (a: CarpetaDetalle['assets'][number]): string => `<div class="recurso" data-aid="${esc(a.id)}">
      ${a.mini ? `<img src="${esc(a.mini)}" alt="">` : '<span class="rc-sin" aria-hidden="true">◇</span>'}
      <span><b>${esc(a.nombre)}</b><small>${esc([a.personaje ? 'Personaje' : a.categoria, a.tamano_m ? a.tamano_m.map(v => String(Math.round(v * 100) / 100).replace('.', ',')).join(' × ') + ' m' : '', a.anadido_por === 'ia' ? 'añadido por la IA' : ''].filter(Boolean).join(' · '))}</small></span>
      ${ed ? `<button class="btn icono fantasma peq" type="button" data-j="quitar-asset" aria-label="Quitar ${esc(a.nombre)}">✕</button>` : ''}</div>`;
  const pers = c.assets.filter(a => a.personaje), resto = c.assets.filter(a => !a.personaje);
  const archivos = c.archivos.map(a => `<li data-adj="${esc(a.id)}">${a.mini ? `<img src="${esc(a.mini)}" alt="">` : '📄'} ${esc(a.nombre)}
      ${ed ? `<button class="btn icono fantasma peq" type="button" data-j="quitar-archivo" aria-label="Quitar ${esc(a.nombre)}">✕</button>` : ''}</li>`).join('');
  principal.innerHTML = `<p class="miga"><a href="#juegos">← ${puede('juegos', 'ver') ? 'Juegos y carpetas' : 'Carpetas'}</a></p>`
    + cabecera(icono(c) + ' ' + c.nombre, c.subtitulo ? esc(c.subtitulo) : (j ? 'Juego' : 'Carpeta'), acciones)
    + `<div class="det-carpeta">
      <form class="caja-blanca" id="jFicha"><h2>${j ? 'El juego' : 'La carpeta'}</h2>
        <label>${j ? 'Título' : 'Nombre'}<input name="nombre" value="${esc(c.nombre)}" maxlength="120" required${dis}></label>
        ${j ? `<label>Subtítulo<input name="subtitulo" value="${esc(c.subtitulo)}" maxlength="200"${dis}></label>`
            : `<label>Icono<input name="icono" value="${esc(c.icono)}" maxlength="4" placeholder="📁" class="corto"${dis}></label>`}
        <label>${j ? 'De qué trata (descripción)' : 'Descripción'}<textarea name="descripcion" rows="3" maxlength="4000"${dis}>${esc(c.descripcion)}</textarea></label>
        <label>Instrucciones para el asistente <small>(${j ? 'reglas, estilo, escala; ' : ''}las lee en cada conversación de aquí)</small>
          <textarea name="instrucciones" rows="4" maxlength="8000" placeholder="${j ? 'Por ejemplo: estilo low poly, paleta cálida, una persona mide 1,75 m y las puertas 2,1 m.' : 'Por ejemplo: todo en metros; guarda una versión antes de mover algo grande.'}"${dis}>${esc(c.instrucciones)}</textarea></label>
        ${ed ? '<div class="fila-btn"><button class="btn prim" type="submit">Guardar</button></div>' : ''}
      </form>
      <section class="caja-blanca"><h2>${j ? 'Niveles' : 'Mapas'} <small>${c.mapas.length}</small></h2>
        ${c.mapas.length ? `<ol class="niveles">${c.mapas.map(nivel).join('')}</ol>` : `<p class="ayuda">${j ? 'Añade tus mapas como niveles 1, 2, 3… Cada mapa está en un solo juego.' : 'Sin mapas.'}</p>`}
        ${anadirMapa}</section>
      <section class="caja-blanca"><h2>${j ? 'Recursos' : 'Assets'} <small>${resto.length}</small></h2>
        ${resto.length ? `<div class="recursos">${resto.map(asset).join('')}</div>` : `<p class="ayuda">${j ? 'Los assets que comparten los niveles. El asistente los reutiliza antes de crear otros parecidos.' : 'Sin assets.'}</p>`}
        ${j ? `<h3>Personajes <small>${pers.length}</small></h3>${pers.length ? `<div class="recursos">${pers.map(asset).join('')}</div>` : '<p class="ayuda">Los assets de categoría «personaje» aparecen aquí y se exportan en <code>comun/personajes/</code>.</p>'}` : ''}
        ${ed ? `<div class="anadir"><select id="jAsset" aria-label="Asset para añadir"><option value="">Cargando tus assets…</option></select><button class="btn" type="button" data-j="anadir-asset">Añadir</button></div>` : ''}</section>
      <section class="caja-blanca"><h2>Archivos de referencia <small>${c.archivos.length}/10</small></h2>
        <p class="ayuda">Imágenes o PDF (arte conceptual, guion…) que el asistente recibe al empezar cada conversación de aquí.</p>
        ${archivos ? `<ul class="archivos-carpeta">${archivos}</ul>` : ''}
        ${ed && puede('asistente', 'editar') ? `<label class="btn">Subir archivo<input type="file" id="jArchivo" accept="image/*,application/pdf" hidden></label>` : ''}</section>
      ${puede('asistente', 'editar') ? `<section class="caja-blanca"><h2>Conversaciones <small>${c.n_conversaciones}</small></h2>
        ${sesiones.length ? `<ul class="conv-carpeta">${sesiones.map(s => `<li><a href="#asistente?s=${esc(s.id)}">${esc(s.titulo)}</a> <small>${esc(fechaRel(s.actualizado))}${s.origen !== 'panel' ? ' · en el ' + (s.origen === 'editor' ? 'editor' : 'creador') : ''}</small></li>`).join('')}</ul>`
          : `<p class="ayuda">Las conversaciones de ${j ? 'sus niveles y recursos entran aquí solas' : 'esta carpeta aparecen aquí'}.</p>`}
        <a class="btn" href="#asistente?carpeta=${esc(c.id)}">Ver en el asistente</a></section>` : ''}
    </div>`;
  if (ed) cargarAssets(c);
}

async function cargarAssets(c: CarpetaDetalle): Promise<void> {
  const sel = $('#jAsset') as HTMLSelectElement | null; if (!sel) return;
  let mios: AssetBiblioteca[] = [];
  try { mios = await api<AssetBiblioteca[]>('/api/biblioteca/assets?mios=true'); } catch { /* sin «Mis assets» */ }
  const ya = new Set(c.assets.map(a => a.id)), libres = mios.filter(a => !ya.has(a.id));
  sel.innerHTML = `<option value="">${libres.length ? 'Elige un asset…' : 'No hay más assets tuyos'}</option>`
    + libres.map(a => `<option value="${esc(a.id)}">${esc(a.nombre)}${a.categoria === 'personaje' ? ' (personaje)' : ''}</option>`).join('');
}

/* ───────── acciones ───────── */
async function cambiar(sub: string, metodo: string, json?: unknown, msg?: string): Promise<void> {
  if (!actual) return;
  const c = await api<CarpetaDetalle>(ruta(actual) + sub, { method: metodo, json });
  actual = c; if (msg) aviso(msg);
  if (c.es_juego && (sub.startsWith('/mapas') || sub === '')) await cargarProyectos();   // Mis mapas marca «Nivel N · juego»
  await vistaDetalle(c.id);
}

async function crear(juego: boolean): Promise<void> {
  const nombre = prompt(juego ? 'Título del juego' : 'Nombre de la carpeta'); if (!nombre || !nombre.trim()) return;
  const c = await api<CarpetaDetalle>(juego ? '/api/juegos' : '/api/carpetas', { method: 'POST', json: { nombre } });
  location.hash = '#juegos?id=' + c.id;
}

async function accion(a: string, el: HTMLElement): Promise<void> {
  if (a === 'nuevo-juego') return crear(true);
  if (a === 'nueva-carpeta') return crear(false);
  const c = actual; if (!c) return;
  const pid = el.closest<HTMLElement>('[data-pid]')?.dataset.pid || '', aid = el.closest<HTMLElement>('[data-aid]')?.dataset.aid || '';
  switch (a) {
    case 'anadir-mapa': { const v = ($('#jMapa') as HTMLSelectElement).value; if (v) await cambiar('/mapas', 'POST', { proyecto: v }, c.es_juego ? 'Nivel añadido.' : 'Mapa añadido.'); break; }
    case 'mapa-nuevo': {
      const nombre = prompt(c.es_juego ? 'Nombre del nivel ' + (c.mapas.length + 1) : 'Nombre del mapa'); if (!nombre || !nombre.trim()) return;
      const p = await api<{ id: string }>('/api/proyectos', { method: 'POST', json: { nombre, plantilla: 'vacio' } });
      await cargarProyectos(); await cambiar('/mapas', 'POST', { proyecto: p.id }, 'Mapa en blanco creado y añadido.'); break;
    }
    case 'quitar-mapa': if (confirm('¿Quitar este mapa? El mapa no se borra.')) await cambiar('/mapas/' + pid, 'DELETE', undefined, 'Quitado.'); break;
    case 'subir': case 'bajar': {
      const ids = c.mapas.map(m => m.id), i = ids.indexOf(pid), k = a === 'subir' ? i - 1 : i + 1;
      if (i < 0 || k < 0 || k >= ids.length) return;
      [ids[i], ids[k]] = [ids[k], ids[i]]; await cambiar('/mapas/orden', 'PUT', { orden: ids }); break;
    }
    case 'anadir-asset': { const v = ($('#jAsset') as HTMLSelectElement).value; if (v) await cambiar('/assets', 'POST', { asset: v }, 'Añadido.'); break; }
    case 'quitar-asset': await cambiar('/assets/' + aid, 'DELETE'); break;
    case 'quitar-archivo': await cambiar('/archivos/' + (el.closest<HTMLElement>('[data-adj]')?.dataset.adj || ''), 'DELETE'); break;
    case 'convertir':
      if (!confirm('¿Convertir esta carpeta en juego? Sus mapas pasan a ser niveles en orden (tienen que ser tuyos y no estar en otro juego).')) return;
      { const r = await api<CarpetaDetalle>('/api/juegos', { method: 'POST', json: { carpeta: c.id } }); aviso('Ahora es un juego.'); await cargarProyectos(); await vistaDetalle(r.id); }
      break;
    case 'archivar': await cambiar('', 'PATCH', { archivada: !c.archivada }, c.archivada ? 'Recuperada.' : 'Archivada.'); break;
    case 'borrar':
      if (!confirm(`¿Borrar ${c.es_juego ? 'el juego' : 'la carpeta'} «${c.nombre}»? Los mapas, los assets y las conversaciones no se borran (las conversaciones quedan sin carpeta).`)) return;
      await api(ruta(c), { method: 'DELETE' }); aviso('Borrado.'); if (c.es_juego) await cargarProyectos(); location.hash = '#juegos'; break;
    case 'exportar': await exportarJuego(c, ($('#jFormato') as HTMLSelectElement).value); break;
  }
}

function enlazar(): void {
  if (enlazado) return;
  enlazado = true;
  principal.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-j]');
    if (b && !(b as HTMLButtonElement).disabled) { e.preventDefault(); accion(b.dataset.j || '', b).catch(ex => aviso(ex.message, 'err')); }
  });
  principal.addEventListener('submit', e => {
    const f = e.target as HTMLFormElement; if (f.id !== 'jFicha' || !actual) return;
    e.preventDefault();
    const d: Record<string, string> = {};
    for (const k of ['nombre', 'subtitulo', 'icono', 'descripcion', 'instrucciones']) { const el = f.elements.namedItem(k) as HTMLInputElement | null; if (el) d[k] = el.value; }
    cambiar('', 'PATCH', d, 'Guardado.').catch(ex => aviso(ex.message, 'err'));
  });
  /* los textos de cada nivel se guardan al salir del campo */
  principal.addEventListener('change', e => {
    const el = e.target as HTMLInputElement, li = el.closest<HTMLElement>('li.nivel');
    if (li && actual && el.name) {
      api<CarpetaDetalle>(ruta(actual) + '/mapas/' + li.dataset.pid, { method: 'PATCH', json: { [el.name]: el.value } })
        .then(c => { actual = c; aviso('Guardado.'); }).catch(ex => aviso(ex.message, 'err'));
    } else if (el.id === 'jArchivo' && el.files && el.files[0]) subirArchivo(el.files[0]).catch(ex => aviso(ex.message, 'err'));
  });
}

async function subirArchivo(f: File): Promise<void> {
  if (!actual) return;
  aviso('Subiendo…');
  const r = await fetch('/api/asistente/adjuntos', { method: 'POST', body: f, headers: { 'X-Nombre': encodeURIComponent(f.name), 'Content-Type': 'application/octet-stream' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se pudo subir el archivo.');
  await cambiar('/archivos', 'POST', { adjunto: j.id }, 'Archivo añadido: el asistente lo verá al empezar cada conversación de aquí.');
}

/* ───────── exportar el juego entero ─────────
   Cada nivel se abre en el editor dentro de un marco (?exportar_juego=<formato>): el editor lo exporta con sus mismas funciones y
   manda los archivos aquí (nucleo/nube.ts). Los recursos del juego van una sola vez en comun/. Nada pasa por el servidor. */
function exportarNivel(marco: HTMLIFrameElement, n: ManifiestoJuego['niveles'][number], formato: string): Promise<{ archivos: { nombre: string; datos: string | ArrayBuffer }[] }> {
  return new Promise((ok, mal) => {
    const reloj = window.setTimeout(() => { fin(); mal(new Error(`El nivel ${n.nivel} tardó demasiado en exportarse.`)); }, 240000);
    const oir = (e: MessageEvent): void => {
      if (e.origin !== location.origin || !e.data || e.data.tipo !== 'oo-nivel-exportado' || e.data.proyecto !== n.proyecto) return;
      fin(); if (e.data.error) mal(new Error(`Nivel ${n.nivel}: ${e.data.error}`)); else ok(e.data);
    };
    const fin = (): void => { clearTimeout(reloj); removeEventListener('message', oir); };
    addEventListener('message', oir);
    marco.src = `/editor/?p=${encodeURIComponent(n.proyecto)}&m=${encodeURIComponent(n.mapa)}&exportar_juego=${encodeURIComponent(formato)}`;
  });
}

function gdscript(m: ManifiestoJuego, carpetas: string[]): string {
  const cad = (t: string): string => JSON.stringify(String(t || ''));
  return `extends Node
## ${m.titulo.replace(/\n/g, ' ')} — exportado de Map Creator.
## Ponlo como autoload (Proyecto → Configuración del proyecto → Autoload) y llama a Juego.cargar_nivel(1).
## Las rutas son relativas a la carpeta de este script: copia la carpeta entera dentro de res://.

const TITULO := ${cad(m.titulo)}
const SUBTITULO := ${cad(m.subtitulo)}
const NIVELES := [
${m.niveles.map((n, i) => `\t{"nombre": ${cad(n.nombre)}, "subtitulo": ${cad(n.subtitulo)}, "objetivo": ${cad(n.objetivo)}, "escena": ${cad(carpetas[i] + '/nivel.tscn')}},`).join('\n')}
]

var nivel_actual := 0

func ruta_nivel(n: int) -> String:
\treturn get_script().resource_path.get_base_dir().path_join(NIVELES[n - 1]["escena"])

func cargar_nivel(n: int) -> void:
\tif n < 1 or n > NIVELES.size():
\t\treturn
\tnivel_actual = n
\tget_tree().change_scene_to_file(ruta_nivel(n))

func siguiente_nivel() -> void:
\tcargar_nivel(nivel_actual + 1)
`;
}

async function exportarJuego(c: CarpetaDetalle, formato: string): Promise<void> {
  const m = await api<ManifiestoJuego>('/api/juegos/' + encodeURIComponent(c.id) + '/exportar');
  if (!m.niveles.length) { aviso('El juego no tiene niveles que puedas abrir.', 'err'); return; }
  const d = document.createElement('dialog'); d.className = 'dlg-exportar-juego';
  d.innerHTML = `<h2>Exportando «${esc(m.titulo)}»</h2><p id="expEstado">Preparando…</p><progress id="expBarra" max="${m.niveles.length + 1}" value="0"></progress>
    <iframe id="expMarco" title="Nivel que se está exportando"></iframe><div class="fila-btn"><button class="btn fantasma" type="button" data-cancelar>Cancelar</button></div>`;
  document.body.appendChild(d); d.showModal();
  let cancelado = false;
  d.querySelector('[data-cancelar]')!.addEventListener('click', () => { cancelado = true; d.close(); });
  const estado = (t: string, v: number): void => { (d.querySelector('#expEstado') as HTMLElement).textContent = t; (d.querySelector('#expBarra') as HTMLProgressElement).value = v; };
  const marco = d.querySelector('#expMarco') as HTMLIFrameElement;
  const archivos: ArchivoZip[] = [], carpetas: string[] = [];
  try {
    for (const [i, n] of m.niveles.entries()) {
      if (cancelado) return;
      estado(`Nivel ${n.nivel} de ${m.niveles.length}: «${n.nombre}»…`, i);
      const r = await exportarNivel(marco, n, formato);
      const dir = 'niveles/' + String(n.nivel).padStart(2, '0') + '_' + slug(n.nombre).toLowerCase();
      carpetas.push(dir);
      for (const a of r.archivos) archivos.push({ nombre: dir + '/' + a.nombre, datos: a.datos });
      archivos.push({ nombre: dir + '/nivel.json', datos: JSON.stringify({ nivel: n.nivel, nombre: n.nombre, subtitulo: n.subtitulo, descripcion: n.descripcion, objetivo: n.objetivo }, null, 1) });
    }
    marco.src = 'about:blank';
    estado('Recursos del juego…', m.niveles.length);
    const recursos = [];
    for (const a of m.recursos) {
      const dir = a.personaje ? 'comun/personajes/' : 'comun/modelos/', nombre = dir + slug(a.nombre).toLowerCase() + '_' + a.id.slice(0, 8) + '.glb';
      const r = await fetch(a.archivo);
      if (r.ok) { archivos.push({ nombre, datos: await r.blob() }); recursos.push({ id: a.id, nombre: a.nombre, categoria: a.categoria, personaje: a.personaje, tamano_m: a.tamano_m, archivo: nombre }); }
    }
    const juego = { formato: m.formato, version: m.version, exportado: new Date().toISOString(), motor: formato, titulo: m.titulo, subtitulo: m.subtitulo,
      descripcion: m.descripcion, instrucciones: m.instrucciones,
      niveles: m.niveles.map((n, i) => ({ nivel: n.nivel, nombre: n.nombre, subtitulo: n.subtitulo, descripcion: n.descripcion, objetivo: n.objetivo, carpeta: carpetas[i] })), recursos };
    archivos.unshift({ nombre: 'juego.json', datos: JSON.stringify(juego, null, 1) },
      { nombre: 'LEEME.txt', datos: `${m.titulo}${m.subtitulo ? ' — ' + m.subtitulo : ''}\nExportado de Map Creator el ${new Date().toLocaleString('es')} para ${FORMATOS[formato] || formato}.\n\n`
        + `juego.json: los niveles en orden con su título, descripción y objetivo, y los recursos.\nniveles/NN_nombre/: cada nivel con sus archivos (los mismos que al exportar un mapa).\n`
        + `comun/: los recursos del juego (modelos y personajes), una sola vez.\n${formato === 'godot' ? 'juego.gd: autoload con la lista de niveles y cargar_nivel(n).\n' : ''}` });
    if (formato === 'godot') archivos.push({ nombre: 'juego.gd', datos: gdscript(m, carpetas) });
    if (cancelado) return;
    const z = await zip(archivos), a = document.createElement('a'), fn = slug(m.titulo) + '_' + formato + '.zip';
    a.href = URL.createObjectURL(z); a.download = fn; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    estado(`Listo: ${fn} (${m.niveles.length} niveles, ${recursos.length} recursos).`, m.niveles.length + 1);
    aviso('Juego exportado: ' + fn);
    setTimeout(() => d.close(), 1500);
  } catch (e: any) {
    estado('No se pudo exportar: ' + (e.message || e), 0);
    aviso(e.message || String(e), 'err');
  } finally {
    marco.src = 'about:blank';
    d.addEventListener('close', () => d.remove());
  }
}
