/* Administración → Fallos reportados: lista con filtros (estado, gravedad, persona, versión y texto) y la ficha de cada reporte en un
   diálogo (#dlgFallo): qué pasó, captura e imagen, contexto técnico, conversación y el formulario para cambiar el estado, responder a
   su autor (le llega el aviso en «Mis reportes» y por correo) o marcarlo como duplicado de otro. Abrir uno «nuevo» lo deja «visto».
   Lo mismo para agentes: listar_fallos, ver_fallo y cambiar_fallo en el MCP admin (scope «fallos»). */
import { api, aviso, esc, fechaRel } from '../../comun';
import type { EstadoFallo, FalloDetalle, ListaFallosAdmin } from '../../tipos';
import { chipEstado, chipGravedad, ESTADOS, GRAVEDADES, htmlContexto, htmlHilo, htmlImagenes, htmlTexto } from './fallos_comun';

let caja: HTMLElement | null = null;
let datos: ListaFallosAdmin | null = null;
let filtros: Record<string, string> = { estado: 'abiertos' };
let alCambiar: (() => void) | null = null;

const opcion = (v: string, t: string, sel: string | undefined): string => `<option value="${esc(v)}"${sel === v ? ' selected' : ''}>${esc(t)}</option>`;

async function cargar(): Promise<void> {
  if (!caja) return;
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v));
  datos = await api<ListaFallosAdmin>('/api/admin/fallos?' + q.toString());
  pintarLista();
}

export async function pintarFallos(c: HTMLElement, cambio?: () => void): Promise<void> {
  caja = c; alCambiar = cambio || null;
  c.innerHTML = '<div class="cargando">Cargando…</div>';
  await cargar();
  const m = /[?&]fallo=([\w-]+)/.exec(location.hash);
  if (m) { history.replaceState(null, '', '#admin'); abrirFallo(m[1]); }
}

function pintarLista(): void {
  if (!caja || !datos) return;
  const d = datos, f = filtros, pe = d.por_estado;
  const abiertos = (pe.nuevo || 0) + (pe.visto || 0) + (pe.en_arreglo || 0);
  caja.innerHTML = `<section class="bloque">
    <form id="falFiltros" class="adm-filtros">
      <label class="campo"><span>Estado</span><select name="estado">${opcion('abiertos', `Abiertos (${abiertos})`, f.estado)}${opcion('', 'Todos', f.estado || '')}
        ${(Object.keys(ESTADOS) as EstadoFallo[]).map(k => opcion(k, `${ESTADOS[k][0]} (${pe[k] || 0})`, f.estado)).join('')}</select></label>
      <label class="campo"><span>Gravedad</span><select name="gravedad">${opcion('', 'Cualquiera', f.gravedad || '')}
        ${Object.entries(GRAVEDADES).map(([k, [t]]) => opcion(k, t, f.gravedad)).join('')}</select></label>
      <label class="campo"><span>Versión</span><select name="version">${opcion('', 'Cualquiera', f.version || '')}${d.versiones.map(v => opcion(v, v, f.version)).join('')}</select></label>
      <label class="campo"><span>Persona</span><input type="search" name="usuario" value="${esc(f.usuario || '')}" placeholder="Nombre o correo"></label>
      <label class="campo"><span>Buscar</span><input type="search" name="texto" value="${esc(f.texto || '')}" placeholder="En lo que contaron"></label>
      <div class="fila-btn"><button class="btn prim" type="submit">Filtrar</button><button class="btn fantasma" type="button" data-a="fal-limpiar">Limpiar</button></div>
    </form>
    ${d.fallos.length ? `<div class="tabla"><table class="fal-tabla"><thead><tr><th>#</th><th>Qué pasó</th><th>Estado</th><th>Gravedad</th><th>Quién</th><th>Versión</th><th>Cuándo</th></tr></thead>
      <tbody>${d.fallos.map(x => `<tr class="${x.estado === 'nuevo' ? 'fal-fila-nueva' : ''}" data-a="fal-ver" data-id="${esc(x.id)}" tabindex="0">
        <td class="mono">${x.numero}</td>
        <td><button type="button" class="fal-enl" data-a="fal-ver" data-id="${esc(x.id)}">${esc(x.que_paso.length > 110 ? x.que_paso.slice(0, 110) + '…' : x.que_paso)}</button>
          ${x.captura || x.imagen ? ' <span class="tenue" title="Con imagen">🖼</span>' : ''}${x.comentarios ? ` <span class="tenue peq-t">${x.comentarios} msj.</span>` : ''}${x.comentario_nuevo ? ' <span class="chip fal-nuevo" title="Su autor escribió después de la última respuesta">Comentario nuevo</span>' : ''}</td>
        <td>${chipEstado(x)}</td><td>${chipGravedad(x)}</td><td>${esc(x.autor || '—')}</td><td class="mono peq-t">${esc(x.version_app.split(' ')[0])}</td>
        <td class="tenue" title="${esc(new Date(x.creado).toLocaleString('es'))}">${fechaRel(x.creado)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="vacio peq"><p>No hay reportes con estos filtros.</p></div>'}
  </section>`;
  const form = caja.querySelector('#falFiltros') as HTMLFormElement;
  form.addEventListener('submit', e => {
    e.preventDefault(); filtros = {};
    new FormData(form).forEach((v, k) => { if (typeof v === 'string' && v.trim()) filtros[k] = v.trim(); });
    if (!('estado' in filtros)) filtros.estado = '';
    cargar().catch(ex => aviso(ex.message, 'err'));
  });
  form.addEventListener('change', e => { if ((e.target as HTMLElement).tagName === 'SELECT') form.requestSubmit(); });
  caja.querySelectorAll<HTMLElement>('tr[data-a="fal-ver"]').forEach(tr => tr.addEventListener('keydown', e => { if (e.key === 'Enter') abrirFallo(tr.dataset.id || ''); }));
}

function dialogo(): HTMLDialogElement {
  let d = document.getElementById('dlgFallo') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog'); d.id = 'dlgFallo'; d.className = 'ancho'; d.setAttribute('aria-labelledby', 'tFallo');
    document.body.appendChild(d);
    d.addEventListener('submit', e => { e.preventDefault(); guardar(e.target as HTMLFormElement); });
  }
  return d;
}

async function abrirFallo(id: string): Promise<void> {
  const d = dialogo();
  d.innerHTML = '<div class="dlg-cuerpo"><div class="cargando">Cargando…</div></div>'; if (!d.open) d.showModal();
  let f: FalloDetalle;
  try { f = await api<FalloDetalle>('/api/admin/fallos/' + id); } catch (ex: any) { d.close(); aviso(ex.message, 'err'); return; }
  pintarFicha(f);
  const fila = datos?.fallos.find(x => x.id === f.id);
  if (fila && fila.estado !== f.estado) { fila.estado = f.estado; pintarLista(); alCambiar?.(); }
}

function pintarFicha(f: FalloDetalle): void {
  const d = dialogo();
  d.innerHTML = `<form method="dialog" novalidate data-id="${esc(f.id)}">
    <div class="dlg-cab"><div><h2 id="tFallo">Fallo #${f.numero}</h2>
      <span class="chips">${chipEstado(f)}${chipGravedad(f)}<span class="tenue peq-t">${esc(f.autor || 'Cuenta borrada')}${f.autor_email ? ' · ' + esc(f.autor_email) : ''} · ${fechaRel(f.creado)}</span></span></div>
      <button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
    <div class="dlg-cuerpo fal-ficha">
      <div class="fal-col">${htmlTexto(f)}${htmlImagenes(f)}
        ${f.duplicados && f.duplicados.length ? `<p class="tenue peq-t">Duplicados de este: ${f.duplicados.map(x => `<button type="button" class="fal-enl" data-a="fal-ver" data-id="${esc(x.id)}">#${x.numero}</button>`).join(', ')}</p>` : ''}
        ${f.duplicado_de ? `<p class="tenue peq-t">Es duplicado de <button type="button" class="fal-enl" data-a="fal-ver" data-id="${esc(f.duplicado_de)}">#${f.duplicado_numero}</button></p>` : ''}
        <h4>Conversación</h4>${htmlHilo(f.hilo)}
        <fieldset class="fal-resp"><legend>Responder o cambiar</legend>
          <div class="fila2 dos">
            <label class="campo"><span>Estado</span><select name="estado">${(Object.keys(ESTADOS) as EstadoFallo[]).map(k => opcion(k, ESTADOS[k][0], f.estado)).join('')}</select></label>
            <label class="campo"><span>Duplicado de</span><input type="text" name="duplicado_de" placeholder="#12" value="${f.duplicado_numero ? '#' + f.duplicado_numero : ''}"></label></div>
          <label class="campo"><span>Respuesta para ${esc(f.autor || 'su autor')}</span><textarea name="respuesta" rows="3" maxlength="2000" placeholder="Gracias, ya lo arreglamos en la versión…"></textarea>
            <small>Le llega un aviso en «Mis reportes»${f.autor_email ? ' y por correo' : ''}. Sin detalles internos.</small></label>
          <div class="fila-btn"><button class="btn prim" type="submit">Guardar</button></div></fieldset></div>
      <div class="fal-col"><h4>Contexto técnico</h4>${htmlContexto(f)}</div>
    </div></form>`;
}

async function guardar(form: HTMLFormElement): Promise<void> {
  const id = form.dataset.id || '', fd = new FormData(form);
  const estado = String(fd.get('estado') || ''), respuesta = String(fd.get('respuesta') || '').trim(), dup = String(fd.get('duplicado_de') || '').trim();
  const antes = datos?.fallos.find(x => x.id === id);
  const cuerpo: Record<string, string> = {};
  if (dup && estado === 'duplicado') cuerpo.duplicado_de = dup;
  else if (estado === 'duplicado' && !dup) { aviso('Escribe de qué reporte es duplicado (#número).', 'err'); return; }
  else cuerpo.estado = estado;
  if (respuesta) cuerpo.respuesta = respuesta;
  if (!respuesta && !cuerpo.duplicado_de && antes && antes.estado === estado) { aviso('No hay nada que cambiar.'); return; }
  const b = form.querySelector('button[type="submit"]') as HTMLButtonElement; b.disabled = true;
  try {
    const f = await api<FalloDetalle>('/api/admin/fallos/' + id, { method: 'PATCH', json: cuerpo });
    aviso(respuesta ? 'Respuesta enviada.' : 'Estado cambiado.');
    pintarFicha(f); await cargar(); alCambiar?.();
  } catch (ex: any) { aviso(ex.message, 'err'); b.disabled = false; }
}

export function clicFallosAdmin(a: string, id: string): boolean {
  switch (a) {
    case 'fal-ver': abrirFallo(id); return true;
    case 'fal-limpiar': filtros = { estado: 'abiertos' }; cargar().catch(ex => aviso(ex.message, 'err')); return true;
  }
  return false;
}
