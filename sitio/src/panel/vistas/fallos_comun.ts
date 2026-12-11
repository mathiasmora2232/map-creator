/* Piezas de los reportes de fallos que comparten «Mis reportes» (fallos.ts) y Administración → Fallos reportados (admin_fallos.ts):
   estados, gravedades, la conversación y el contexto técnico legible. */
import { esc, fechaRel } from '../../comun';
import type { ComentarioFallo, EstadoFallo, Fallo, FalloDetalle, GravedadFallo } from '../../tipos';

export const ESTADOS: Record<EstadoFallo, [string, string]> = {
  nuevo: ['Nuevo', 'fal-nuevo'], visto: ['Visto', 'fal-visto'], en_arreglo: ['En arreglo', 'fal-arreglo'], arreglado: ['Arreglado', 'fal-ok'],
  no_se_reproduce: ['No se reproduce', 'fal-gris'], duplicado: ['Duplicado', 'fal-gris'],
};
export const GRAVEDADES: Record<GravedadFallo, [string, string]> = {
  molesto: ['Molesta', 'fal-g1'], bloquea: ['No puede seguir', 'fal-g2'], datos: ['Perdió datos', 'fal-g3'],
};
export const chipEstado = (f: Fallo): string => {
  const [t, c] = ESTADOS[f.estado] || [f.estado, ''];
  return `<span class="chip ${c}">${esc(t)}${f.estado === 'duplicado' && f.duplicado_numero ? ' de #' + f.duplicado_numero : ''}</span>`;
};
export const chipGravedad = (f: Fallo): string => { const [t, c] = GRAVEDADES[f.gravedad] || [f.gravedad, '']; return `<span class="chip ${c}">${esc(t)}</span>`; };
const parrafos = (t: string): string => esc(t).replace(/\n/g, '<br>');

export function htmlHilo(hilo: ComentarioFallo[]): string {
  if (!hilo.length) return '<p class="tenue peq-t">Todavía no hay respuestas.</p>';
  return `<ol class="fal-hilo">${hilo.map(c => `<li class="${c.equipo ? 'equipo' : ''}">
    <div class="fal-quien"><b>${esc(c.autor || (c.equipo ? 'Equipo de Map Creator' : 'Tú'))}</b> <span class="tenue">${fechaRel(c.creado)}</span></div>
    ${c.cambio ? `<div class="fal-cambio">Estado: ${esc(c.cambio)}</div>` : ''}${c.texto ? `<p>${parrafos(c.texto)}</p>` : ''}</li>`).join('')}</ol>`;
}

export function htmlImagenes(f: Fallo): string {
  const im = (cual: string, t: string): string => `<a class="fal-img" href="/api/fallos/${esc(f.id)}/${cual}" target="_blank" rel="noopener">
    <img src="/api/fallos/${esc(f.id)}/${cual}" alt="${t}" loading="lazy"><span>${t}</span></a>`;
  return f.captura || f.imagen ? `<div class="fal-imgs">${f.captura ? im('captura', 'Captura de la vista') : ''}${f.imagen ? im('imagen', 'Imagen adjunta') : ''}</div>` : '';
}

export function htmlTexto(f: Fallo): string {
  return `<div class="fal-texto"><h4>Qué pasó</h4><p>${parrafos(f.que_paso)}</p>${f.esperaba ? `<h4>Qué esperaba</h4><p>${parrafos(f.esperaba)}</p>` : ''}</div>`;
}

/** Contexto técnico legible (y el JSON entero plegado). */
export function htmlContexto(d: FalloDetalle): string {
  const c = d.contexto || {};
  const filas: [string, string][] = [];
  const pon = (k: string, v: unknown): void => { if (v !== undefined && v !== null && v !== '') filas.push([k, String(v)]); };
  pon('Dónde', [c.donde, c.pagina].filter(Boolean).join(' · '));
  pon('Versión', d.version_app + (d.version_motor ? ' · motor ' + d.version_motor : ''));
  if (c.mapa) pon('Mapa', [c.mapa.nombre, c.mapa.id].filter(Boolean).join(' · ') + (c.submapa ? ' · ' + c.submapa : ''));
  if (c.asset) pon('Asset', c.asset.id);
  if (c.personaje) pon('Personaje', c.personaje.id);
  pon('Vista', c.vista);
  if (c.objetos !== undefined) pon('Objetos', c.objetos + (c.seleccion ? ' (' + c.seleccion + ' elegidos)' : ''));
  pon('Navegador', c.navegador);
  if (c.pantalla) pon('Pantalla', `${c.pantalla.ancho}×${c.pantalla.alto} a ${c.pantalla.dpr}x` + (c.ventana ? ` · ventana ${c.ventana.ancho}×${c.ventana.alto}` : ''));
  pon('Idioma y tema', [c.idioma, c.tema].filter(Boolean).join(' · '));
  const lista = (l: any[] | undefined, f: (x: any) => string): string => (l && l.length ? `<ul class="fal-log">${l.slice().reverse().map(x => `<li>${f(x)}</li>`).join('')}</ul>` : '<p class="tenue peq-t">Ninguno.</p>');
  const hora = (t: string): string => (t ? new Date(t).toLocaleTimeString('es') : '');
  return `<dl class="fal-ctx">${filas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <h4>Últimos errores de consola</h4>${lista(c.errores, x => `<span class="tenue mono">${hora(x.t)}</span> <b>${esc(x.tipo || '')}</b> ${esc(x.msg || '')}${x.donde ? ` <span class="tenue mono">${esc(x.donde)}</span>` : ''}`)}
    <h4>Últimos errores de red</h4>${lista(c.red, x => `<span class="tenue mono">${hora(x.t)}</span> <b>${esc(x.estado || 'sin red')}</b> <span class="mono">${esc(x.metodo || '')} ${esc(x.url || '')}</span> <span class="tenue">${esc(x.ms ?? '')} ms</span>`)}
    <details class="fal-json"><summary>Todo el contexto (JSON)</summary><pre>${esc(JSON.stringify(c, null, 2))}</pre></details>`;
}

export const fechaFallo = (f: Fallo): string => `#${f.numero} · ${fechaRel(f.creado)}`;
