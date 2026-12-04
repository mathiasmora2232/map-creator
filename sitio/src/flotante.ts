/* Ventana flotante con su burbuja: la burbuja la abre y la cierra; la ventana se arrastra por la cabecera y se estira por la esquina.
   Posición y tamaño se recuerdan en este navegador. El editor tiene la misma en editor/src/nucleo/asistente.ts. */
export function flotante(burbuja: HTMLElement, ventana: HTMLElement, cabecera: HTMLElement, clave: string): void {
  const leer = (k: string): any => { try { return JSON.parse(localStorage.getItem(clave + k) || 'null'); } catch { return null; } };
  const guardar = (k: string, v: unknown): void => { try { localStorage.setItem(clave + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
  const poner = (el: HTMLElement, x: number, y: number): void => {
    x = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, x)); y = Math.max(6, Math.min(innerHeight - el.offsetHeight - 6, y));
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = el.style.bottom = 'auto';
  };
  const recolocar = (): void => {
    for (const [el, k] of [[burbuja, '-b'], [ventana, '-v']] as [HTMLElement, string][]) {
      const p = leer(k);
      if (el.hidden) continue;
      if (innerWidth < 700 && el === ventana) { el.removeAttribute('style'); continue; }   // en el móvil la coloca el CSS
      if (p && p.w && el === ventana) { el.style.width = Math.min(p.w, innerWidth - 12) + 'px'; el.style.height = Math.min(p.h, innerHeight - 12) + 'px'; }
      if (p) poner(el, p.x, p.y);
    }
  };
  function arrastrar(asa: HTMLElement, el: HTMLElement, k: string): void {
    let ini: { x: number; y: number; px: number; py: number } | null = null, movido = false;
    asa.style.touchAction = 'none';
    asa.addEventListener('pointerdown', e => {
      if (e.button || (asa !== burbuja && ((e.target as HTMLElement).closest('button') || innerWidth < 700))) return;
      const r = el.getBoundingClientRect(); ini = { x: r.left, y: r.top, px: e.clientX, py: e.clientY }; movido = false;
      asa.setPointerCapture(e.pointerId);
    });
    asa.addEventListener('pointermove', e => {
      if (!ini || (!movido && Math.hypot(e.clientX - ini.px, e.clientY - ini.py) < 5)) return;
      movido = true; poner(el, ini.x + e.clientX - ini.px, ini.y + e.clientY - ini.py);
    });
    const fin = (): void => {
      if (!ini) return;
      ini = null;
      if (movido) { const r = el.getBoundingClientRect(); guardar(k, { ...(leer(k) || {}), x: r.left, y: r.top }); }
    };
    asa.addEventListener('pointerup', fin); asa.addEventListener('pointercancel', fin);
    /* al soltar después de arrastrar, el clic no cuenta */
    asa.addEventListener('click', e => { if (movido) { e.stopImmediatePropagation(); e.preventDefault(); movido = false; } }, true);
  }
  arrastrar(burbuja, burbuja, '-b'); arrastrar(cabecera, ventana, '-v');
  ventana.addEventListener('pointerup', e => {
    const r = ventana.getBoundingClientRect();
    if (innerWidth >= 700 && r.right - e.clientX < 24 && r.bottom - e.clientY < 24) guardar('-v', { x: r.left, y: r.top, w: r.width, h: r.height });   // se estiró
  });
  addEventListener('resize', recolocar);
  new MutationObserver(recolocar).observe(ventana, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(recolocar).observe(burbuja, { attributes: true, attributeFilter: ['hidden'] });
  recolocar();
}
