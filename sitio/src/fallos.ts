/* «Reportar un fallo»: botón, formulario y registro de los últimos errores. Lo usan el panel, el creador y Personajes (importado) y el
   editor (empaquetado aparte en editor/js/lib/fallos.js → window.OOFallos). No importa comun.ts: el editor no lo carga.

   - instalarRegistro(): guarda los últimos errores de consola (console.error, errores sin atrapar, promesas rechazadas) y de red
     (fetch que falla o responde ≥ 400). Va al importar el módulo, cuanto antes mejor. Las direcciones van sin «?…».
   - abrirReporte(op): captura la vista (si la página da `captura`) ANTES de abrir el formulario, y lo abre. Lo que se manda se ve en
     «Qué se envía». El servidor lo vuelve a limpiar (api/app/fallos.py): nada de tokens ni datos sensibles.
   - botonFallos(op): botón con el bicho para poner en una barra. */

export interface OpcionesFallos {
  donde: string;                                                   /* editor, panel, creador, personajes */
  contexto?: () => Record<string, unknown>;                         /* mapa o asset abierto, vista… (sin datos personales) */
  captura?: () => Promise<string | null> | string | null;           /* data URL de la vista */
  misReportes?: string;                                             /* enlace a «Mis reportes» */
}
interface Entrada { t: string; [k: string]: unknown }

const MAX = 20, LADO = 1600, MAX_IMG = 5 * 1024 * 1024;
const errores: Entrada[] = [], red: Entrada[] = [];
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (t: unknown): string => String(t == null ? '' : t).replace(/[&<>"']/g, c => ESC[c]);
const hora = (): string => new Date().toISOString();
const sinQuery = (u: string): string => {
  try { const x = new URL(u, location.href); return (x.origin === location.origin ? '' : x.origin) + x.pathname + (x.search ? '?…' : ''); }
  catch { return String(u).split('?')[0].slice(0, 200); }
};
const empujar = (l: Entrada[], e: Entrada): void => { l.push(e); if (l.length > MAX) l.shift(); };
const texto = (a: unknown): string => {
  if (a instanceof Error) return a.name + ': ' + a.message;
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a); } catch { return String(a); }
};

let instalado = false;
export function instalarRegistro(): void {
  if (instalado || typeof window === 'undefined') return;
  instalado = true;
  const ce = console.error.bind(console);
  console.error = (...a: unknown[]): void => {
    try { empujar(errores, { t: hora(), tipo: 'consola', msg: a.map(texto).join(' ').slice(0, 300) }); } catch { /* nunca rompe */ }
    ce(...a);
  };
  addEventListener('error', e => {
    const ev = e as ErrorEvent;
    if (!ev.message && e.target && e.target !== window) {          /* recurso que no cargó (script, imagen) */
      const el = e.target as HTMLElement & { src?: string; href?: string };
      empujar(errores, { t: hora(), tipo: 'recurso', msg: 'No cargó ' + el.tagName.toLowerCase() + ' ' + sinQuery(el.src || el.href || '') });
      return;
    }
    empujar(errores, { t: hora(), tipo: 'error', msg: String(ev.message).slice(0, 300), donde: ev.filename ? sinQuery(ev.filename) + ':' + ev.lineno : undefined });
  }, true);
  addEventListener('unhandledrejection', e => { empujar(errores, { t: hora(), tipo: 'promesa', msg: texto(e.reason).slice(0, 300) }); });
  const f0 = window.fetch;
  if (typeof f0 === 'function') {
    window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const t0 = performance.now();
      const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
      const metodo = (init?.method || (entrada instanceof Request ? entrada.method : 'GET')).toUpperCase();
      try {
        const r = await f0.call(window, entrada, init);
        if (r.status >= 400) empujar(red, { t: hora(), metodo, url: sinQuery(url), estado: r.status, ms: Math.round(performance.now() - t0) });
        return r;
      } catch (ex) {
        empujar(red, { t: hora(), metodo, url: sinQuery(url), estado: 0, error: texto(ex).slice(0, 120), ms: Math.round(performance.now() - t0) });
        throw ex;
      }
    };
  }
}
instalarRegistro();

/* ───────── contexto técnico ───────── */
declare const __VERSION_MOTOR__: number;
export function contexto(op: OpcionesFallos): Record<string, unknown> {
  let extra: Record<string, unknown> = {};
  try { extra = op.contexto?.() || {}; } catch { /* sin extra */ }
  return {
    donde: op.donde, pagina: location.pathname + (location.hash ? location.hash.split('?')[0] : ''), titulo: document.title.slice(0, 120),
    motor: typeof __VERSION_MOTOR__ === 'number' ? __VERSION_MOTOR__ : undefined,
    navegador: navigator.userAgent, idioma: navigator.language,
    pantalla: { ancho: screen.width, alto: screen.height, dpr: Math.round(devicePixelRatio * 100) / 100 },
    ventana: { ancho: innerWidth, alto: innerHeight }, tema: document.documentElement.dataset.theme || 'sistema',
    ...extra, errores: errores.slice(), red: red.slice(),
  };
}

/* ───────── imágenes: reducidas en el navegador (el servidor las vuelve a procesar) ───────── */
function reducir(src: CanvasImageSource & { width: number; height: number }, w: number, h: number): string {
  const k = Math.min(1, LADO / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
  const g = cv.getContext('2d'); if (!g) return '';
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(src, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.85);
}
function cargarImagen(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => mal(new Error('No se pudo leer la imagen.')); im.src = url; });
}
async function deArchivo(f: File): Promise<string> {
  if (!/^image\//.test(f.type)) throw new Error('Eso no es una imagen.');
  if (f.size > MAX_IMG) throw new Error('La imagen pesa más de 5 MB.');
  const url = URL.createObjectURL(f);
  try { const im = await cargarImagen(url); return reducir(im, im.naturalWidth, im.naturalHeight); } finally { URL.revokeObjectURL(url); }
}
/** Lienzo (p. ej. la vista 3D) → data URL reducida. */
export function deLienzo(cv: HTMLCanvasElement | null | undefined): string | null {
  if (!cv || !cv.width || !cv.height) return null;
  try { return reducir(cv, cv.width, cv.height); } catch { return null; }
}

/* ───────── formulario ───────── */
const BICHO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="6" width="8" height="14" rx="4"/><path d="M9.5 6.5L8 4M14.5 6.5L16 4M8 11H4M8 15H4.5M16 11h4M16 15h3.5M5 7l3 2M19 7l-3 2M12 10v10"/></svg>';
const CSS = `
.mcf-dlg{border:1px solid var(--line,#dde1e6);border-radius:14px;padding:0;width:min(560px,94vw);max-height:92vh;background:var(--panel,#fff);color:var(--fg,#161b22);
  font:14px/1.45 var(--sans,system-ui,sans-serif);box-shadow:0 24px 60px rgba(0,0,0,.3)}
.mcf-dlg::backdrop{background:rgba(10,14,20,.45)}
.mcf-dlg form{display:flex;flex-direction:column;gap:12px;padding:18px 20px;max-height:92vh;box-sizing:border-box;overflow:auto}
.mcf-dlg h2{margin:0;font-size:18px;display:flex;gap:8px;align-items:center}
.mcf-dlg p{margin:0}.mcf-t{color:var(--fg2,#59636e);font-size:12.5px}
.mcf-dlg label.mcf-c{display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:13px}
.mcf-dlg textarea{font:inherit;font-weight:400;resize:vertical;min-height:64px;padding:8px 10px;border-radius:8px;border:1px solid var(--line,#c9cfd6);
  background:var(--input,var(--panel,#fff));color:inherit;box-sizing:border-box;width:100%}
.mcf-dlg textarea:focus,.mcf-dlg button:focus-visible{outline:2px solid var(--acc,#e2690b);outline-offset:1px}
.mcf-grav{display:flex;gap:6px;flex-wrap:wrap;border:0;margin:0;padding:0}.mcf-grav legend{font-weight:600;font-size:13px;margin-bottom:4px;padding:0}
.mcf-grav label{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#dde1e6);border-radius:999px;padding:5px 12px;cursor:pointer;font-size:13px}
.mcf-grav label:has(input:checked){border-color:var(--acc,#e2690b);background:var(--acc-suave,rgba(226,105,11,.12))}
.mcf-grav input{margin:0;accent-color:var(--acc,#e2690b)}
.mcf-imgs{display:flex;gap:10px;flex-wrap:wrap}
.mcf-img{position:relative;width:160px;border:1px solid var(--line,#dde1e6);border-radius:8px;overflow:hidden;background:var(--panel2,#f3f5f7)}
.mcf-img img{display:block;width:100%;height:96px;object-fit:cover}.mcf-img span{display:block;font-size:11.5px;padding:3px 6px;color:var(--fg2,#59636e)}
.mcf-img button{position:absolute;top:4px;right:4px;border:0;border-radius:6px;background:rgba(0,0,0,.65);color:#fff;font-size:11.5px;padding:2px 7px;cursor:pointer}
.mcf-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#c9cfd6);border-radius:8px;padding:7px 12px;background:transparent;color:inherit;
  font:inherit;font-size:13px;cursor:pointer}.mcf-btn:hover{border-color:var(--fg2,#59636e)}
.mcf-btn.prim{background:var(--acc,#e2690b);border-color:var(--acc,#e2690b);color:var(--acc-fg,#fff);font-weight:600}
.mcf-btn[disabled]{opacity:.6;cursor:progress}
.mcf-pie{display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap}.mcf-pie .mcf-t{margin-right:auto}
.mcf-dlg details{font-size:12.5px;color:var(--fg2,#59636e)}.mcf-dlg summary{cursor:pointer}
.mcf-dlg pre{max-height:180px;overflow:auto;background:var(--panel2,#f3f5f7);border-radius:6px;padding:8px;font:11.5px/1.4 var(--mono,monospace);white-space:pre-wrap;word-break:break-all}
.mcf-err{color:var(--err,#c62828);font-size:13px}.mcf-ok{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
.mcf-ok b{font-size:16px}`;

let dlg: HTMLDialogElement | null = null;
function estilo(): void {
  if (document.getElementById('mcfEstilo')) return;
  const s = document.createElement('style'); s.id = 'mcfEstilo'; s.textContent = CSS; document.head.appendChild(s);
}

async function enviar(cuerpo: Record<string, unknown>): Promise<{ id: string; numero: number }> {
  const r = await fetch('/api/fallos', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Entra con tu cuenta para reportar el fallo.');
  if (!r.ok) throw new Error(j.error || (r.status === 413 ? 'Las imágenes pesan demasiado.' : 'No se pudo enviar (' + r.status + ').'));
  return j;
}

export async function abrirReporte(op: OpcionesFallos): Promise<void> {
  let captura: string | null = null;
  try { captura = op.captura ? await op.captura() : null; } catch { captura = null; }
  estilo();
  dlg?.remove();
  const d = document.createElement('dialog'); dlg = d;
  d.className = 'mcf-dlg'; d.setAttribute('aria-labelledby', 'mcfTit');
  const ctx = contexto(op), mis = op.misReportes || '/app#fallos';
  let imagen: string | null = null, conCaptura = !!captura;
  d.innerHTML = `<form method="dialog" novalidate>
    <h2 id="mcfTit">${BICHO} Reportar un fallo</h2>
    <p class="mcf-t">Cuéntanos qué salió mal. Lo leemos y te avisamos en <a href="${esc(mis)}" target="_blank" rel="noopener">Mis reportes</a>.</p>
    <label class="mcf-c">¿Qué pasó? <textarea name="que" required maxlength="4000" rows="3" placeholder="Al mover una pared con el ratón, la puerta se quedó en el aire…"></textarea></label>
    <label class="mcf-c">¿Qué esperabas que pasara? <span class="mcf-t" style="font-weight:400">(opcional)</span><textarea name="esperaba" maxlength="2000" rows="2"></textarea></label>
    <fieldset class="mcf-grav"><legend>¿Cuánto te afecta?</legend>
      <label><input type="radio" name="grav" value="molesto" checked> Molesta</label>
      <label><input type="radio" name="grav" value="bloquea"> No puedo seguir</label>
      <label><input type="radio" name="grav" value="datos"> Perdí datos</label></fieldset>
    <div class="mcf-imgs" id="mcfImgs"></div>
    <div><button type="button" class="mcf-btn" data-mcf="adjuntar">Adjuntar imagen</button><input type="file" accept="image/*" hidden id="mcfArchivo"></div>
    <details><summary>Qué se envía además</summary><p>Datos técnicos para encontrar el fallo, sin contraseñas, tokens ni tu correo:</p><pre id="mcfCtx"></pre></details>
    <p class="mcf-err" id="mcfErr" role="alert" hidden></p>
    <div class="mcf-pie"><span class="mcf-t">Ctrl+Enter para enviar</span>
      <button type="button" class="mcf-btn" data-mcf="cerrar">Cancelar</button>
      <button type="submit" class="mcf-btn prim" id="mcfEnviar">Enviar reporte</button></div>
  </form>`;
  document.body.appendChild(d);
  const $ = <T extends HTMLElement>(s: string): T => d.querySelector(s) as T;
  $<HTMLPreElement>('#mcfCtx').textContent = JSON.stringify(ctx, null, 2);
  const pintar = (): void => {
    const caja = $('#mcfImgs'), partes: string[] = [];
    if (captura && conCaptura) partes.push(`<div class="mcf-img"><img src="${captura}" alt="Captura de la vista"><span>Captura de la vista</span><button type="button" data-mcf="sin-captura">Quitar</button></div>`);
    if (imagen) partes.push(`<div class="mcf-img"><img src="${imagen}" alt="Imagen adjunta"><span>Imagen adjunta</span><button type="button" data-mcf="sin-imagen">Quitar</button></div>`);
    if (captura && !conCaptura) partes.push('<button type="button" class="mcf-btn" data-mcf="con-captura">Volver a incluir la captura</button>');
    caja.innerHTML = partes.join(''); caja.hidden = !partes.length;
    $('[data-mcf="adjuntar"]').textContent = imagen ? 'Cambiar imagen' : 'Adjuntar imagen';
  };
  const error = (t: string): void => { const e = $('#mcfErr'); e.textContent = t; e.hidden = !t; };
  pintar();
  d.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-mcf]'); if (!b) return;
    const a = b.dataset.mcf;
    if (a === 'cerrar') d.close();
    else if (a === 'adjuntar') $<HTMLInputElement>('#mcfArchivo').click();
    else if (a === 'sin-captura') { conCaptura = false; pintar(); }
    else if (a === 'con-captura') { conCaptura = true; pintar(); }
    else if (a === 'sin-imagen') { imagen = null; pintar(); }
  });
  $<HTMLInputElement>('#mcfArchivo').addEventListener('change', async ev => {
    const f = (ev.target as HTMLInputElement).files?.[0]; (ev.target as HTMLInputElement).value = '';
    if (!f) return;
    try { error(''); imagen = await deArchivo(f); pintar(); } catch (ex) { error((ex as Error).message); }
  });
  /* pegar una imagen (Ctrl+V) también la adjunta */
  d.addEventListener('paste', async ev => {
    const f = [...(ev.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (!f) return;
    ev.preventDefault(); try { error(''); imagen = await deArchivo(f); pintar(); } catch (ex) { error((ex as Error).message); }
  });
  const form = d.querySelector('form') as HTMLFormElement;
  form.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const que = (form.elements.namedItem('que') as HTMLTextAreaElement).value.trim();
    if (que.length < 3) { error('Cuenta qué pasó (al menos unas palabras).'); (form.elements.namedItem('que') as HTMLTextAreaElement).focus(); return; }
    const btn = $<HTMLButtonElement>('#mcfEnviar'); btn.disabled = true; btn.textContent = 'Enviando…'; error('');
    try {
      const r = await enviar({ que_paso: que, esperaba: (form.elements.namedItem('esperaba') as HTMLTextAreaElement).value.trim(),
        gravedad: (form.querySelector('input[name="grav"]:checked') as HTMLInputElement).value, contexto: contexto(op),
        captura: captura && conCaptura ? captura : null, imagen });
      form.innerHTML = `<h2>${BICHO} Gracias</h2><div class="mcf-ok" role="status"><b>Recibimos tu reporte #${r.numero}.</b>
        <p>Te avisaremos en «Mis reportes» cuando lo revisemos. Si pasa algo más, puedes agregar un comentario allí.</p>
        <div class="mcf-pie" style="width:100%"><a class="mcf-btn" href="${esc(mis)}" target="_blank" rel="noopener">Ver mis reportes</a>
        <button type="button" class="mcf-btn prim" data-mcf="cerrar">Cerrar</button></div></div>`;
      (form.querySelector('[data-mcf="cerrar"]') as HTMLElement)?.focus();
    } catch (ex) { error((ex as Error).message); btn.disabled = false; btn.textContent = 'Enviar reporte'; }
  });
  d.addEventListener('close', () => { d.remove(); if (dlg === d) dlg = null; });
  d.showModal();
  (form.elements.namedItem('que') as HTMLTextAreaElement).focus();
}

/** Botón con el bicho para una barra. `clase`: las clases de botón de esa página. */
export function botonFallos(op: OpcionesFallos, clase = '', etiqueta = 'Reportar fallo'): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.className = clase; b.title = 'Reportar un fallo'; b.setAttribute('aria-label', 'Reportar un fallo'); b.dataset.fallos = '';
  b.innerHTML = BICHO + (etiqueta ? `<span class="lbl">${esc(etiqueta)}</span>` : '');
  b.addEventListener('click', () => { abrirReporte(op); });
  return b;
}
export const ICONO_BICHO = BICHO;
