/* «Proponer mejoras» en los chats del asistente (panel, creador y editor: el editor lo recibe empaquetado en editor/js/lib/mejoras.js
   como window.OOMejoras). La herramienta proponer_mejoras no la ejecuta nadie: el servidor termina el turno y aquí se pinta como tarjeta.
   - tipo «mejoras»: lista priorizada con casillas (las de prioridad alta vienen marcadas), «Ver» para la vista previa y «Aplicar elegidas».
     La elección se manda con el mensaje como `eleccion: {elegidas: [índices]}` y el servidor la pone como resultado de la herramienta.
   - tipo «siguientes»: 2 o 3 ideas como botones; pulsar una la manda como mensaje normal. */

export interface Mejora {
  titulo: string; categoria?: string; prioridad?: 'alta' | 'media' | 'baja'; por_que?: string; como?: string;
  ids?: string[]; zona?: { x: number; z: number; radio?: number }; piezas?: number[];
}
export interface Propuesta { tipo: 'mejoras' | 'siguientes'; titulo?: string; proyecto?: string; mejoras: Mejora[] }
export interface Acciones { aplicar(elegidas: number[]): void; escribir(texto: string): void; ver?(m: Mejora): void }

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const ORDEN: Record<string, number> = { alta: 0, media: 1, baja: 2 };
const CATEGORIA: Record<string, string> = { realismo: 'Realismo', detalles: 'Detalles', colocacion: 'Colocación', iluminacion: 'Iluminación', jugabilidad: 'Jugabilidad', rendimiento: 'Rendimiento' };

const CSS = `
.mj{border:1px solid var(--line,#8884);border-radius:12px;padding:10px 12px;margin:4px 0;background:var(--panel,transparent);color:var(--fg,inherit);max-width:min(100%,640px);font-size:13px}
.mj h4{margin:0 0 6px;font-size:13.5px}
.mj-fila{display:grid;grid-template-columns:auto 1fr auto;gap:2px 8px;align-items:start;padding:6px 0;border-top:1px solid var(--line,#8883)}
.mj-fila:first-of-type{border-top:0}
.mj-fila input{margin-top:3px;accent-color:var(--acc,#e8650a)}
.mj-fila b{font-weight:600}.mj-fila small{display:block;color:var(--fg2,#888);font-size:12px;line-height:1.35}
.mj-tag{display:inline-block;font-size:10.5px;border-radius:999px;padding:0 7px;margin-left:6px;background:var(--bg2,#8882);color:var(--fg2,#888);vertical-align:1px}
.mj-tag.alta{background:#e8650a22;color:#c2560a}.mj-tag.baja{opacity:.75}
.mj button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid var(--line,#8884);background:none;color:inherit;padding:3px 10px}
.mj .mj-ver{font-size:12px;padding:1px 8px}
.mj-pie{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.mj-pie .mj-aplicar{background:var(--acc,#e8650a);border-color:var(--acc,#e8650a);color:var(--acc-fg,#fff);font-weight:600}
.mj-pie .mj-aplicar:disabled{opacity:.5;cursor:default}
.mj-hecho{color:var(--fg2,#888);font-size:12px}
.mj-sig{display:flex;gap:6px;flex-wrap:wrap;margin-top:2px}
.mj-sig button{font-size:12.5px;border-radius:999px}
.mj.cerrada input{pointer-events:none}`;
function estilos(): void {
  if (document.getElementById('mj-css')) return;
  const s = document.createElement('style'); s.id = 'mj-css'; s.textContent = CSS; document.head.appendChild(s);
}

/** Índices elegidos (empezando en 0) según el resultado guardado («… [elegidas: 1, 3]»); null si aún no hay resultado. */
export function elegidasDe(resultado: string | null | undefined): number[] | null {
  if (resultado == null) return null;
  const m = /\[elegidas: ([\d, ]*)\]/.exec(resultado);
  return m ? m[1].split(',').map((x) => parseInt(x, 10) - 1).filter((n) => n >= 0) : [];
}

/** La tarjeta de un bloque tool_use de proponer_mejoras. activa: es lo último y se puede elegir. resultado: su tool_result (si ya lo hay). */
export function htmlPropuesta(id: string, p: Propuesta, activa: boolean, resultado?: string | null): string {
  estilos();
  const ms = Array.isArray(p.mejoras) ? p.mejoras : [];
  if (p.tipo === 'siguientes') {
    return `<div class="mj mj-siguientes" data-mj="${esc(id)}"><small class="mj-hecho">Para seguir:</small><div class="mj-sig">${ms.slice(0, 4).map((m, i) =>
      `<button type="button" data-mj-sig="${i}" title="${esc(m.por_que || '')}"${activa ? '' : ' disabled'}>${esc(m.titulo)}</button>`).join('')}</div></div>`;
  }
  const el = elegidasDe(resultado);
  const orden = ms.map((m, i) => ({ m, i })).sort((a, b) => (ORDEN[a.m.prioridad || 'media'] ?? 1) - (ORDEN[b.m.prioridad || 'media'] ?? 1));
  const filas = orden.map(({ m, i }) => {
    const marcada = el ? el.includes(i) : m.prioridad === 'alta';
    const ver = (m.ids && m.ids.length) || m.zona || (m.piezas && m.piezas.length);
    return `<label class="mj-fila"><input type="checkbox" data-mj-i="${i}"${marcada ? ' checked' : ''}${activa ? '' : ' disabled'}>
      <span><b>${esc(m.titulo)}</b>${m.prioridad ? `<span class="mj-tag ${esc(m.prioridad)}">${esc(m.prioridad)}</span>` : ''}${m.categoria ? `<span class="mj-tag">${esc(CATEGORIA[m.categoria] || m.categoria)}</span>` : ''}
      ${m.por_que ? `<small>${esc(m.por_que)}</small>` : ''}${m.como ? `<small>→ ${esc(m.como)}</small>` : ''}</span>
      ${ver ? `<button type="button" class="mj-ver" data-mj-ver="${i}" title="Resaltarlo en la vista">Ver</button>` : '<span></span>'}</label>`;
  }).join('');
  const pie = activa
    ? `<button type="button" class="mj-aplicar" data-mj-aplicar>Aplicar elegidas</button><button type="button" data-mj-ninguna>Ninguna</button><small class="mj-hecho">Se puede deshacer.</small>`
    : `<small class="mj-hecho">${el == null ? 'Sin elegir.' : el.length ? 'Elegiste ' + el.length + (el.length === 1 ? ' mejora.' : ' mejoras.') : 'No elegiste ninguna.'}</small>`;
  return `<div class="mj${activa ? '' : ' cerrada'}" data-mj="${esc(id)}"><h4>${esc(p.titulo || 'Mejoras propuestas')}</h4>${filas}<div class="mj-pie">${pie}</div></div>`;
}

/** Engancha los clics de las tarjetas de un contenedor (una vez). propuesta(id) devuelve la propuesta pintada con ese id. */
export function enlazarPropuestas(cont: HTMLElement, propuesta: (id: string) => Propuesta | null, acc: Acciones): void {
  if ((cont as any)._mj) return; (cont as any)._mj = true;
  const contar = (t: HTMLElement): void => {
    const b = t.querySelector('[data-mj-aplicar]') as HTMLButtonElement | null; if (!b) return;
    const n = t.querySelectorAll('input[data-mj-i]:checked').length, txt = n ? `Aplicar ${n === 1 ? 'la elegida' : 'las ' + n + ' elegidas'}` : 'Elige alguna';
    b.disabled = !n; if (b.textContent !== txt) b.textContent = txt;      // solo si cambia: el observador de abajo no debe volver a dispararse
  };
  cont.addEventListener('change', (e) => { const t = (e.target as HTMLElement).closest('.mj') as HTMLElement | null; if (t) contar(t); });
  cont.addEventListener('click', (e) => {
    const x = e.target as HTMLElement, t = x.closest('.mj') as HTMLElement | null; if (!t) return;
    const p = propuesta(t.dataset.mj || ''); if (!p) return;
    const ver = x.closest('[data-mj-ver]') as HTMLElement | null;
    if (ver) { e.preventDefault(); const m = p.mejoras[+ver.dataset.mjVer!]; if (m && acc.ver) acc.ver(m); return; }
    const sig = x.closest('[data-mj-sig]') as HTMLElement | null;
    if (sig) { const m = p.mejoras[+sig.dataset.mjSig!]; if (m) acc.escribir(m.titulo); return; }
    if (x.closest('[data-mj-aplicar]')) {
      const el = [...t.querySelectorAll('input[data-mj-i]:checked')].map((i) => +(i as HTMLElement).dataset.mjI!);
      if (el.length) { t.classList.add('cerrada'); acc.aplicar(el); }
      return;
    }
    if (x.closest('[data-mj-ninguna]')) { t.classList.add('cerrada'); acc.aplicar([]); }
  });
  new MutationObserver(() => cont.querySelectorAll('.mj:not(.cerrada)').forEach((t) => contar(t as HTMLElement))).observe(cont, { childList: true, subtree: true });
}
