/* Portada (/): pequeña y sin depender de comun.ts (carga rápido).
   - Tema claro/oscuro (el mismo «mc-tema» que el panel).
   - Botones «Pedir acceso»: si el registro está abierto pasan a «Crear cuenta» (/registro); si está cerrado (lo normal), llevan al formulario.
   - Formulario «Pedir acceso» → POST /api/acceso (pública; el servidor frena repeticiones y robots).
   - El video del hero se para si la persona pidió menos movimiento. */
const $ = <T extends Element = HTMLElement>(s: string): T | null => document.querySelector<T>(s);
const $$ = (s: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(s));

const cab = $('.cab');
if (cab) { const f = (): void => { cab.classList.toggle('con-borde', scrollY > 8); }; addEventListener('scroll', f, { passive: true }); f(); }

$('[data-a=tema]')?.addEventListener('click', () => {
  const raiz = document.documentElement;
  const oscuroAhora = raiz.dataset.theme ? raiz.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  raiz.dataset.theme = oscuroAhora ? 'light' : 'dark';
  try { localStorage.setItem('mc-tema', oscuroAhora ? 'claro' : 'oscuro'); } catch { /* sin almacenamiento */ }
});

const video = $<HTMLVideoElement>('.hero-video');
if (video && matchMedia('(prefers-reduced-motion: reduce)').matches) { video.removeAttribute('autoplay'); video.pause(); }

fetch('/api/config', { cache: 'no-store' }).then(r => r.json()).then((c: { registro_abierto?: boolean }) => {
  if (!c.registro_abierto) return;
  $$('[data-cta]').forEach(a => { (a as HTMLAnchorElement).href = '/registro'; a.textContent = 'Crear cuenta'; });
  const t = $('[data-acceso-tit]'), p = $('[data-acceso-txt]');
  if (t) t.textContent = 'Crea tu cuenta.';
  if (p) p.innerHTML = 'El registro está abierto en este servidor: <a href="/registro">crea tu cuenta</a> en un minuto. Si prefieres, déjanos tus datos y te escribimos.';
}).catch(() => { /* sin config: se queda «Pedir acceso» */ });

$$('[data-copiar]').forEach(b => b.addEventListener('click', () => {
  const el = $(b.dataset.copiar || ''); if (!el) return;
  navigator.clipboard?.writeText((el.textContent || '').replace(/^#.*\n/, '')).then(() => { b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar'; }, 1600); }).catch(() => { /* sin portapapeles */ });
}));

const form = $<HTMLFormElement>('#formAcceso');
form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msj = form.querySelector('.form-msj') as HTMLElement, boton = form.querySelector('button[type=submit]') as HTMLButtonElement;
  const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const decir = (t: string, clase: 'ok' | 'err'): void => { msj.textContent = t; msj.className = 'form-msj ' + clase; };
  if ((d.nombre || '').trim().length < 2) { decir('Escribe tu nombre.', 'err'); (form.elements.namedItem('nombre') as HTMLInputElement).focus(); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((d.email || '').trim())) { decir('Revisa el correo: parece que falta algo.', 'err'); (form.elements.namedItem('email') as HTMLInputElement).focus(); return; }
  boton.disabled = true; decir('Enviando…', 'ok');
  try {
    const r = await fetch('/api/acceso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    const j = await r.json().catch(() => ({})) as { mensaje?: string; error?: string };
    if (!r.ok) throw new Error(j.error || 'No se pudo enviar. Inténtalo otra vez.');
    form.classList.add('enviado'); decir(j.mensaje || 'Recibimos tu solicitud.', 'ok');
  } catch (ex) {
    decir(ex instanceof Error ? ex.message : String(ex), 'err');
  } finally { boton.disabled = false; }
});
