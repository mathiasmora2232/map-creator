/* Cabecera del editor (#barra) que entra siempre, de 1366×768 al 125 % hasta 1920×1080.
   - Se agrupa por función: proyecto (← nombre, permiso, Guía) · mapa · vista (3D, Planta, Caminar) · deshacer, rehacer, historial ·
     estado del guardado y cambios · ayuda (reportar un fallo, atajos) y ajustes · paneles · ⋯ · Exportar.
   - Cuando no cabe, se compacta por pasos (PASOS, en orden): primero los textos pasan a íconos con su tooltip y después los botones
     menos usados se van al menú «⋯» (#menuMas). Guardado (estado), deshacer/rehacer, la vista, el nombre y Exportar no se van nunca.
   - El nombre del mapa se recorta con «…» y lleva el nombre completo en el tooltip.
   - Los botones se mueven de verdad (con sus ids y sus listeners): getElementById('bAjustes').click() sigue funcionando.
   Se recalcula al cambiar el tamaño de la barra y cuando otro módulo añade o cambia algo en ella (nube.ts, productividad.ts…). */
(() => {
  const barra = document.getElementById('barra'); if (!barra) return;
  const exportar = document.getElementById('bExportar');

  const mas = document.createElement('button');
  mas.id = 'bMas'; mas.type = 'button'; mas.dataset.menu = 'menuMas'; mas.hidden = true;
  mas.title = 'Más opciones'; mas.setAttribute('aria-label', 'Más opciones'); mas.setAttribute('aria-haspopup', 'menu');
  mas.innerHTML = '<span aria-hidden="true">⋯</span>';
  barra.insertBefore(mas, exportar && exportar.parentNode === barra ? exportar : null);
  const menu = document.createElement('div');
  menu.id = 'menuMas'; menu.className = 'menu-flot'; menu.hidden = true; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Más opciones');
  document.body.appendChild(menu);

  /* texto que se ve en el menú «⋯» para los botones que en la barra son solo un ícono */
  const TEXTO_MENU: Record<string, string> = { bTema: 'Tema claro u oscuro', bFallos: 'Reportar un fallo' };
  const q = (sel: string): HTMLElement | null => barra.querySelector(sel) || menu.querySelector(sel);

  /* pasos de compactación, del primero al último que se aplica; 'clase' añade una clase a la barra, 'mover' lleva el elemento al «⋯» */
  const PASOS: { clase?: string; mover?: string }[] = [
    { clase: 'cab-sin-textos' },     // Atajos y Ajustes como íconos (el texto va en el tooltip)
    { mover: '#bTema' },
    { mover: '#bFallos' },           // «Reportar un fallo» (fallos_editor.ts): en el «⋯» lleva su texto
    { mover: '#bAtajos' },
    { mover: '.nube-guia' },
    { clase: 'cab-vista-corta' },    // Caminar como ícono
    { mover: '#bAjustes' },
    { clase: 'cab-estado-punto' },   // el estado del guardado como un punto de color (el texto va en el tooltip)
    { mover: '#bContador' },
    { mover: '.selmapa' },
    { mover: '.nube-juego' },
    { clase: 'cab-exportar-corto' }  // Exportar como ícono
  ];

  const movidos: { el: HTMLElement; marca: Comment }[] = [];
  function restaurar(): void {
    for (const { el, marca } of movidos.splice(0)) { marca.parentNode?.insertBefore(el, marca); marca.remove(); el.classList.remove('en-mas'); }
    barra.classList.remove(...PASOS.filter((p) => p.clase).map((p) => p.clase as string));
  }
  function mover(sel: string): boolean {
    const el = barra.querySelector(sel) as HTMLElement | null;
    if (!el || getComputedStyle(el).display === 'none') return false;
    const marca = document.createComment('cabecera: ' + sel);
    el.parentNode?.insertBefore(marca, el);
    const clave = el.id || [...el.classList].find((c) => c in TEXTO_MENU) || '';
    if (TEXTO_MENU[clave] && !el.querySelector('.lbl-mas')) el.insertAdjacentHTML('beforeend', `<span class="lbl-mas">${TEXTO_MENU[clave]}</span>`);
    el.classList.add('en-mas'); el.setAttribute('role', el.tagName === 'BUTTON' ? 'menuitem' : 'group');
    menu.appendChild(el); movidos.push({ el, marca }); mas.hidden = false;
    return true;
  }
  const cabe = (): boolean => barra.scrollWidth <= barra.clientWidth + 1;

  let observador: MutationObserver;
  function recalcular(): void {
    observador.disconnect();
    const abierto = !menu.hidden;
    restaurar(); mas.hidden = true;
    barra.classList.add('cab-midiendo');   // el nombre cuenta con 16 caracteres y el estado con su texto más largo
    for (const p of PASOS) {
      if (cabe()) break;
      if (p.clase) barra.classList.add(p.clase); else if (p.mover) mover(p.mover);
    }
    barra.classList.remove('cab-midiendo');
    barra.classList.toggle('cab-no-cabe', !cabe());
    if (abierto && mas.hidden && window.OOUI) OOUI.cerrarMenus();
    observar();
  }
  let pendiente = 0;
  const pedir = (): void => { if (!pendiente) pendiente = requestAnimationFrame(() => { pendiente = 0; recalcular(); }); };
  observador = new MutationObserver(pedir);
  function observar(): void { observador.observe(barra, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] }); }
  new ResizeObserver(pedir).observe(barra);
  addEventListener('resize', pedir);
  if (document.fonts) document.fonts.ready.then(pedir);

  /* un clic en una opción del «⋯» cierra el menú (las listas desplegables, como el mapa, lo dejan abierto) */
  menu.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('button') && !t.closest('select,label')) setTimeout(() => window.OOUI && OOUI.cerrarMenus(), 0);
  });
  menu.addEventListener('change', () => setTimeout(() => window.OOUI && OOUI.cerrarMenus(), 0));

  /** Selector visible para señalar algo de la barra (el recorrido guiado): si se fue al «⋯», el propio «⋯». */
  function visible(sel: string): string { return q(sel) && !menu.contains(q(sel)) ? sel : '#bMas'; }
  window.OOCabecera = { recalcular, visible, enMenu: () => movidos.map((m) => m.el.id || m.el.className) };
  recalcular();
})();
