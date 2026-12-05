/* Adjuntos en los chats del asistente (panel, creador y editor: el editor lo recibe empaquetado en editor/js/lib/adjuntos.js como
   window.OOAdjuntos). Imágenes, PDF y modelos 3D: botón 📎, pegar (Ctrl+V) o arrastrar al chat.
   - Cada archivo se sube al momento (POST /api/asistente/adjuntos): el servidor mira el tipo por el contenido, reduce las imágenes y, si
     no sirve, dice por qué; ese motivo sale en el chip. Un modelo queda como asset privado en Mis assets.
   - Antes de mandar se ve la miniatura, se puede quitar (✕) y, si es una imagen, guardarla también como textura propia.
   - Al enviar, el cliente manda `adjuntos: ids()` junto al mensaje; en la conversación queda la referencia y se dibuja con htmlAdjunto(). */

export interface Adjunto {
  id: string; clase: 'imagen' | 'pdf' | 'modelo'; nombre: string; mini?: string | null; ancho?: number; alto?: number; paginas?: number;
  asset?: string; textura?: string; archivo?: string; ver?: string;
}
interface Chip { clave: number; nombre: string; subiendo: boolean; error?: string; a?: Adjunto; textura?: 'guardando' | 'hecha' }

const RUTA = '/api/asistente/adjuntos';
const MAX = 5;
const ACEPTA = 'image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf,.glb,.gltf,.obj';
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const ICONO: Record<string, string> = { pdf: '📄', modelo: '🧊', imagen: '🖼️' };

const CSS = `
.adj-lista{display:flex;flex-wrap:wrap;gap:6px;padding:0 0 6px}
.adj-lista:empty{display:none}
.adj-chip{display:flex;align-items:center;gap:6px;max-width:260px;border:1px solid var(--line,#8884);border-radius:8px;padding:3px 6px;font-size:12px;background:var(--panel2,var(--panel,transparent));color:var(--fg,inherit)}
.adj-chip img{width:34px;height:34px;object-fit:cover;border-radius:5px;flex:none}
.adj-chip .adj-ic{font-size:20px;width:34px;text-align:center;flex:none}
.adj-chip .adj-txt{display:flex;flex-direction:column;min-width:0}
.adj-chip .adj-nom{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.adj-chip .adj-sub{color:var(--fg2,#888);font-size:11px}
.adj-chip.mal{border-color:#e5484d}.adj-chip.mal .adj-sub{color:#e5484d;white-space:normal}
.adj-chip button{background:none;border:0;color:var(--fg2,#888);cursor:pointer;font:inherit;padding:0 2px}
.adj-chip button:hover{color:var(--fg,inherit)}
.adj-chip .adj-tex{border:1px solid var(--line,#8884);border-radius:5px;padding:0 5px;font-size:11px}
.adj-boton{background:none;border:1px solid var(--line,#8884);color:var(--fg2,#888);border-radius:8px;cursor:pointer;font-size:16px;padding:0 9px;align-self:stretch}
.adj-boton:hover{color:var(--fg,inherit);border-color:var(--acc,#888)}
.adj-zona-activa{outline:2px dashed var(--acc,#f97316);outline-offset:-4px}
.adj-msj{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 4px}
.adj-msj a,.adj-msj span{display:inline-flex;align-items:center;gap:5px;font-size:12px;border:1px solid var(--line,#8884);border-radius:7px;padding:2px 6px;color:inherit;text-decoration:none;max-width:220px}
.adj-msj img{width:64px;height:64px;object-fit:cover;border-radius:5px}
.adj-msj a.img{padding:0;border:0}
.m-adj{color:var(--fg,#222)}
.m-adj .adj-msj a,.m-adj .adj-msj span{color:var(--fg,#222);background:var(--panel,transparent)}`;
function estilos(): void {
  if (document.getElementById('adj-css')) return;
  const s = document.createElement('style'); s.id = 'adj-css'; s.textContent = CSS; document.head.appendChild(s);
}

/** Referencia guardada en la conversación → HTML para el historial. */
export function htmlAdjunto(b: Partial<Adjunto> & { id?: string }): string {
  const nom = esc(b.nombre || 'adjunto');
  if (b.clase === 'imagen') return `<a class="img" href="${RUTA}/${esc(b.id)}/archivo" target="_blank" rel="noopener" title="${nom}"><img src="${RUTA}/${esc(b.id)}/archivo" alt="${nom}" loading="lazy"></a>`;
  if (b.clase === 'pdf') return `<a href="${RUTA}/${esc(b.id)}/archivo" target="_blank" rel="noopener">📄 ${nom}</a>`;
  if (b.asset) return `<a href="/creador?id=${esc(b.asset)}" target="_blank" rel="noopener" title="Abrir en el creador">🧊 ${nom}</a>`;
  return `<span>📎 ${nom}</span>`;
}
/** Los adjuntos de un mensaje del usuario (bloques {type:'adjunto'}), ya en HTML; '' si no tiene. */
export function htmlAdjuntosDe(contenido: unknown): string {
  if (!Array.isArray(contenido)) return '';
  const bs = contenido.filter((b) => b && b.type === 'adjunto');
  return bs.length ? `<div class="adj-msj">${bs.map(htmlAdjunto).join('')}</div>` : '';
}

export interface Adjuntos { ids(): string[]; ocupado(): boolean; hay(): boolean; vaciar(): void; anadir(fs: Iterable<File>): void }

/** Monta el botón, la lista de chips, pegar y arrastrar. `zona`: dónde se puede soltar (por defecto el formulario). */
export function montarAdjuntos(o: { form: HTMLFormElement; ta: HTMLTextAreaElement; zona?: HTMLElement; alCambiar?: () => void }): Adjuntos {
  estilos();
  const lista = document.createElement('div'); lista.className = 'adj-lista';
  o.form.parentElement!.insertBefore(lista, o.form);
  const boton = document.createElement('button'); boton.type = 'button'; boton.className = 'adj-boton'; boton.textContent = '📎';
  boton.title = 'Adjuntar imagen, PDF o modelo 3D (.glb, .gltf, .obj). También puedes pegar o arrastrar.'; boton.setAttribute('aria-label', 'Adjuntar archivo');
  const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = ACEPTA; input.hidden = true;
  o.form.insertBefore(boton, o.form.firstChild); o.form.appendChild(input);
  let chips: Chip[] = [], n = 0;

  function pintar(): void {
    lista.innerHTML = chips.map((c) => {
      const a = c.a, img = a && a.mini ? `<img src="${esc(a.mini)}" alt="">` : `<span class="adj-ic">${c.subiendo ? '⏳' : c.error ? '⚠️' : ICONO[a?.clase || ''] || '📎'}</span>`;
      const sub = c.subiendo ? 'Subiendo…' : c.error ? esc(c.error)
        : a!.clase === 'imagen' ? `${a!.ancho}×${a!.alto} px` : a!.clase === 'pdf' ? `PDF${a!.paginas ? ' · ' + a!.paginas + ' pág.' : ''}` : 'Modelo · ya está en Mis assets';
      const tex = a && a.clase === 'imagen' && !c.error ? (c.textura === 'hecha' || a.textura ? '<span class="adj-sub">✓ textura</span>'
        : `<button type="button" class="adj-tex" data-adj-tex="${c.clave}" ${c.textura ? 'disabled' : ''} title="Guardarla también como textura propia (para pintar paredes, pisos o piezas)">${c.textura ? '…' : 'Textura'}</button>`) : '';
      return `<div class="adj-chip${c.error ? ' mal' : ''}" data-clave="${c.clave}">${img}<span class="adj-txt"><span class="adj-nom" title="${esc(c.nombre)}">${esc(c.nombre)}</span><span class="adj-sub">${sub}</span></span>${tex}<button type="button" data-adj-quitar="${c.clave}" title="Quitar" aria-label="Quitar ${esc(c.nombre)}">✕</button></div>`;
    }).join('');
    if (o.alCambiar) o.alCambiar();
  }
  async function subir(f: File): Promise<void> {
    if (chips.filter((c) => !c.error).length >= MAX) { chips.push({ clave: ++n, nombre: f.name || 'archivo', subiendo: false, error: 'Como mucho ' + MAX + ' por mensaje.' }); pintar(); return; }
    const c: Chip = { clave: ++n, nombre: f.name || (f.type.startsWith('image/') ? 'imagen pegada' : 'archivo'), subiendo: true };
    chips.push(c); pintar();
    try {
      const r = await fetch(RUTA, { method: 'POST', credentials: 'same-origin', body: f, headers: { 'X-Nombre': encodeURIComponent(c.nombre), 'Content-Type': 'application/octet-stream' } });
      const j = await r.json().catch(() => ({ error: 'Se cortó la conexión.' }));
      if (!r.ok || j.error) c.error = j.error || 'No se pudo subir (' + r.status + ').'; else c.a = j as Adjunto;
    } catch { c.error = 'Sin conexión: no se pudo subir.'; }
    c.subiendo = false; pintar();
  }
  function anadir(fs: Iterable<File>): void { for (const f of fs) void subir(f); }

  boton.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { if (input.files) anadir(Array.from(input.files)); input.value = ''; });
  o.ta.addEventListener('paste', (e) => {
    const fs = Array.from(e.clipboardData?.files || []); if (!fs.length) return;
    e.preventDefault(); anadir(fs);
  });
  const zona = o.zona || o.form;
  let dentro = 0;
  zona.addEventListener('dragenter', (e) => { if (!e.dataTransfer?.types.includes('Files')) return; dentro++; zona.classList.add('adj-zona-activa'); });
  zona.addEventListener('dragleave', () => { if (--dentro <= 0) { dentro = 0; zona.classList.remove('adj-zona-activa'); } });
  zona.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  zona.addEventListener('drop', (e) => {
    dentro = 0; zona.classList.remove('adj-zona-activa');
    const fs = Array.from(e.dataTransfer?.files || []); if (!fs.length) return;
    e.preventDefault(); e.stopPropagation(); anadir(fs);
  });
  lista.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const q = t.closest('[data-adj-quitar]') as HTMLElement | null;
    if (q) {
      const c = chips.find((x) => x.clave === +q.dataset.adjQuitar!); chips = chips.filter((x) => x !== c); pintar();
      if (c && c.a) fetch(RUTA + '/' + encodeURIComponent(c.a.id), { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
      return;
    }
    const tx = t.closest('[data-adj-tex]') as HTMLElement | null;
    if (tx) {
      const c = chips.find((x) => x.clave === +tx.dataset.adjTex!); if (!c || !c.a) return;
      c.textura = 'guardando'; pintar();
      try {
        const r = await fetch(RUTA + '/' + encodeURIComponent(c.a.id) + '/textura', { method: 'POST', credentials: 'same-origin' });
        const j = await r.json();
        if (!r.ok || j.error) { c.textura = undefined; c.error = j.error || 'No se pudo guardar como textura.'; } else { c.a = j; c.textura = 'hecha'; }
      } catch { c.textura = undefined; }
      pintar();
    }
  });
  return {
    ids: () => chips.filter((c) => c.a && !c.error).map((c) => c.a!.id),
    ocupado: () => chips.some((c) => c.subiendo || c.textura === 'guardando'),
    hay: () => chips.some((c) => c.a && !c.error),
    vaciar: () => { chips = []; pintar(); },
    anadir
  };
}
