/* #novedades: lo que cambia en cada versión (sale de CHANGELOG.md por /api/novedades), la versión en el pie del menú y el aviso
   «Hay novedades» la primera vez que alguien entra tras una versión nueva. Dos marcas en las preferencias de la cuenta:
   - novedades_aviso: el aviso ya se cerró para esa versión (no vuelve a salir);
   - novedades_vista: la página ya se vio (se quita el punto rojo del menú). */
import { api, esc } from '../../comun';
import { $ } from '../../dom';
import type { Novedades, VersionApp } from '../../tipos';
import { guardarPref, pref, principal } from '../estado';
import { cabecera } from '../piezas';

let datos: Novedades | null = null;

export const fechaLarga = (f: string | null): string =>
  f ? new Date(f + 'T00:00:00Z').toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';

const hayNuevas = (d: Novedades): boolean => d.versiones.length > 0 && pref('novedades_vista') !== d.version;

function pintarMarcas(): void {
  if (!datos) return;
  const v = $('#versionApp');
  if (v) {
    v.textContent = `Versión ${datos.version}${datos.commit ? ' · ' + datos.commit : ''}`;
    v.title = datos.fecha ? `Publicada el ${fechaLarga(datos.fecha)}. Ver las novedades.` : 'Ver las novedades';
    v.hidden = false;
  }
  const punto = $('#puntoNovedades');
  if (punto) punto.hidden = !hayNuevas(datos);
}

function cerrarAviso(): void { document.getElementById('avisoNovedades')?.remove(); }

function mostrarAviso(d: Novedades): void {
  if (!hayNuevas(d) || pref('novedades_aviso') === d.version || document.getElementById('avisoNovedades')) return;
  const ultima = d.versiones[0];
  const titulos = ultima.secciones.flatMap(s => s.puntos.map(p => p.titulo || p.texto)).slice(0, 3);
  const el = document.createElement('div');
  el.id = 'avisoNovedades'; el.className = 'aviso-novedades'; el.setAttribute('role', 'status');
  el.innerHTML = `<span class="punto-nuevo" aria-hidden="true"></span>
    <div><b>Hay novedades en Map Creator ${esc(d.version)}</b>${titulos.length ? `<ul>${titulos.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="aviso-nov-acc"><a class="btn prim" href="#novedades" data-nov="ver">Ver novedades</a><button class="btn fantasma" data-nov="cerrar">Ahora no</button></div></div>
    <button class="btn icono fantasma" data-nov="cerrar" title="Cerrar" aria-label="Cerrar el aviso"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-nov]');
    if (!b) return;
    cerrarAviso();
    guardarPref({ novedades_aviso: d.version });   // «Ahora no»: el aviso no vuelve, el punto rojo sigue hasta ver la página
  });
  document.body.appendChild(el);
}

/* Al arrancar el panel (después de cargarYo): versión del pie, punto rojo y aviso. Sin /api/novedades no pasa nada. */
export async function cargarNovedades(): Promise<void> {
  try { datos = await api<Novedades>('/api/novedades'); } catch { return; }
  pintarMarcas();
  if (location.hash.slice(1).split('?')[0] !== 'novedades') mostrarAviso(datos);
}

const CLASE: Record<string, string> = { Agregado: 'agregado', Cambiado: 'cambiado', Arreglado: 'arreglado', Eliminado: 'eliminado', Seguridad: 'seguridad' };

function tarjeta(v: VersionApp, nueva: boolean): string {
  return `<article class="nov-version${nueva ? ' nueva' : ''}" id="v${esc(v.version)}">
    <header><h2>Versión ${esc(v.version)}</h2><time datetime="${esc(v.fecha)}">${esc(fechaLarga(v.fecha))}</time>${nueva ? '<span class="nov-nueva">Nueva para ti</span>' : ''}</header>
    ${v.secciones.map(s => `<section class="nov-sec nov-${CLASE[s.nombre] || 'cambiado'}"><h3>${esc(s.nombre)}</h3><ul>${
      s.puntos.map(p => `<li>${p.titulo ? `<b>${esc(p.titulo)}</b> ` : ''}${esc(p.texto)}</li>`).join('')}</ul></section>`).join('')}
  </article>`;
}

export async function vistaNovedades(): Promise<void> {
  if (!datos) datos = await api<Novedades>('/api/novedades');
  const d = datos, vista = pref('novedades_vista');
  const iVista = d.versiones.findIndex(v => v.version === vista);
  const nuevas = vista ? (iVista < 0 ? 1 : iVista) : (d.versiones.length ? 1 : 0);   // nunca vio ninguna: solo la última es «nueva»
  principal.innerHTML = cabecera('Novedades', `Lo que cambia en cada versión de Map Creator. Estás usando la <b>${esc(d.version)}</b>${
    d.fecha ? `, del ${esc(fechaLarga(d.fecha))}` : ''}.`) + (d.versiones.length
    ? `<div class="novedades">${d.versiones.map((v, i) => tarjeta(v, i < nuevas)).join('')}</div>`
    : '<div class="vacio"><h3>Todavía no hay novedades</h3><p>Aquí aparecerá lo que cambie en cada versión.</p></div>');
  cerrarAviso();
  if (d.versiones.length && (vista !== d.version || pref('novedades_aviso') !== d.version)) {
    await guardarPref({ novedades_vista: d.version, novedades_aviso: d.version });
  }
  pintarMarcas();
}
