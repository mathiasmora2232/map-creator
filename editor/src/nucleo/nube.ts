/* Modo nube (Map Creator): barra del proyecto en el editor. Solo actúa si local.js arrancó en modo nube (?p=<proyecto>).
   - «← Mis mapas», nombre del proyecto y rol en la barra superior; aviso fijo si el usuario solo puede ver.
   - El selector de mapas deja solo los del proyecto: el mapa de su plantilla y los propios (u-…); los mapas base de otras plantillas
     se quitan para no mezclar proyectos. «＋ Nuevo mapa…» sigue disponible.
   - Recorrido guiado (sitio/js/recorrido.js, que sale de sitio/src/recorrido.ts) la primera vez que el usuario abre el editor, con ?recorrido=1 o con el botón «Guía».
   - Si el mapa es un nivel de un juego: «Juego › Nivel 2 · nombre» y flechas al nivel anterior y al siguiente.
   - ?exportar_juego=<formato> dentro de un marco (Panel → Juegos → Exportar): al cargar, exporta el nivel y manda los archivos al panel. */
(function () {
  'use strict';
  const N = window.OONube; if (!N) return;
  document.documentElement.classList.add('modo-nube');
  const esc = (t?) => String(t == null ? '' : t).replace(/[&<>"']/g, (c?) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROLES = { dueno: 'Dueño', editor: 'Editor', lector: 'Solo lectura' };
  const EXPORTAR = window.parent !== window ? new URLSearchParams(location.search).get('exportar_juego') : null;
  N.info.then((p?) => {
    if (!p) return;
    N.nombre = p.nombre; /* lo usa la exportación para nombrar la raíz de la escena */
    document.title = p.nombre + ' · Map Creator';
    const marca = document.querySelector('#barra .marca');
    if (marca) {
      marca.innerHTML = `<a class="nube-volver" href="/app" title="Volver a Mis mapas">←</a>`
        + `<span class="nube-nombre" title="${esc(p.nombre + (p.descripcion ? ' — ' + p.descripcion : ''))}">${esc(p.nombre)}</span>`
        + `<span class="nube-rol rol-${esc(p.rol)}">${esc(ROLES[p.rol] || p.rol)}</span>`
        + (p.juego ? juegoHtml(p.juego) : '')
        + `<button class="nube-guia" type="button" title="Recorrido guiado por el editor"><span class="ic-mas" data-ic="info"></span>Guía</button>`;
      marca.querySelector('.nube-guia').addEventListener('click', () => recorrido(p));
      if (window.OOUI && OOUI.pintarIconos) OOUI.pintarIconos(marca);
    }
    if (EXPORTAR) { cuandoCargue(() => exportarParaJuego(p)); return; }
    if (p.rol === 'lector') {
      const a = document.createElement('div'); a.className = 'nube-aviso';
      a.innerHTML = p.rol_mapa
        ? 'Tu cuenta es de <b>solo lectura</b>: puedes mirar el mapa, pero los cambios no se guardan.'
        : 'Estás viendo este mapa en <b>solo lectura</b>: los cambios no se guardan. <a href="/app">Haz una copia</a> para editarla.';
      document.body.appendChild(a);
    }
    // permisos de la cuenta: el botón Exportar solo se ve con html.puede-exportar (lo pone local.ts al leer /api/cuenta/yo)
    const podar = () => {
      const s = document.getElementById('selMapa'); if (!s) return;
      for (const o of [...s.options]) if (!o.dataset.u && o.value !== p.mapa_inicial && o.value !== s.value) o.remove();
    };
    podar(); new MutationObserver(podar).observe(document.getElementById('selMapa'), { childList: true, subtree: true });

    // Primera vez (o ?recorrido=1): cuando termina de cargar el mapa.
    const forzar = new URLSearchParams(location.search).get('recorrido') === '1';
    N.yo.then((u?) => {
      const pr = (u && u.preferencias) || {};
      /* vista con la que abre el editor (Cuenta → Preferencias) */
      if (pr.vista_inicial && window.OOEditor) cuandoCargue(() => { try { OOEditor.api.vistaRapida(pr.vista_inicial === 'planta' ? 1 : 4); } catch (e) { } });
      if (!forzar && (pr.recorrido_editor || pr.sin_recorridos)) return;
      cuandoCargue(() => recorrido(p));
    });
  });

  /* ---------- juego: cabecera y exportar el nivel para el panel ---------- */
  function juegoHtml(j?) {
    const url = (n?) => `/editor/?p=${encodeURIComponent(n.id)}&m=${encodeURIComponent(n.mapa_inicial)}`;
    const flecha = (n?, txt?, tit?) => n ? `<a class="nube-nivel-ir" href="${url(n)}" title="${esc(tit + ': nivel ' + n.nivel + ' · ' + n.nombre)}">${txt}</a>` : `<span class="nube-nivel-ir off" aria-hidden="true">${txt}</span>`;
    const juego = j.propio ? `<a href="/app#juegos?id=${encodeURIComponent(j.id)}">${esc(j.titulo)}</a>` : esc(j.titulo);
    return `<span class="nube-juego" title="${esc(j.titulo + (j.subtitulo ? ' — ' + j.subtitulo : ''))}">${flecha(j.anterior, '‹', 'Anterior')}`
      + `<span class="nube-juego-t">${juego} <b>›</b> Nivel ${j.nivel}<small>/${j.total}</small> · ${esc(j.nombre)}</span>${flecha(j.siguiente, '›', 'Siguiente')}</span>`;
  }
  async function exportarParaJuego(p?) {
    const enviar = (d?, t?) => parent.postMessage(Object.assign({ tipo: 'oo-nivel-exportado', proyecto: p.id }, d), location.origin, t || []);
    try {
      await new Promise<any>((ok?) => setTimeout(ok, 800)); /* lo que se dibuja justo al terminar de cargar (terreno, modelos) */
      const r = await OOExportar.archivosNivel(EXPORTAR);
      const archivos = r.archivos.map((a?) => ({ nombre: a.nombre, datos: typeof a.datos === 'string' ? a.datos : a.datos.slice().buffer }));
      enviar({ archivos, nPiezas: r.nPiezas }, archivos.filter((a?) => typeof a.datos !== 'string').map((a?) => a.datos));
    } catch (e) { enviar({ error: (e && e.message) || String(e) }); }
  }

  function cuandoCargue(fn?) {
    const t0 = Date.now();
    (function mirar() {
      const c = document.getElementById('carga');
      if (!c || c.hidden || getComputedStyle(c).display === 'none') return setTimeout(fn, 600);
      if (Date.now() - t0 < 90000) setTimeout(mirar, 400);
    })();
  }

  function cargarRecorrido() {
    if (window.MCRecorrido) return Promise.resolve();
    return new Promise<any>((ok?, mal?) => {
      const yo = document.querySelector('script[src*="nucleo/nube.js"]'), v = yo && /[?&]v=([\w]+)/.exec(yo.src);
      const s = document.createElement('script'); s.src = '/sitio/js/recorrido.js' + (v ? '?v=' + v[1] : ''); s.onload = ok; s.onerror = mal; document.head.appendChild(s);
    });
  }

  async function recorrido(p?) {
    try { await cargarRecorrido(); } catch (e) { return; }
    const lector = p.rol === 'lector';
    const cab = (sel: string): string => (window.OOCabecera ? OOCabecera.visible(sel) : sel);   /* si el botón se fue al menú «⋯», se señala el «⋯» */
    const pasos = [
      { titulo: 'Bienvenido al editor', texto: 'Un recorrido rápido por lo esencial. Todo lo que hagas <b>se guarda solo</b>. Puedes repetirlo con el botón <b>Guía</b> de arriba.' },
      { el: '#barra .marca', titulo: 'Tu proyecto', texto: 'El nombre del mapa y tu permiso. La flecha <b>←</b> te devuelve a Mis mapas.' },
      { el: '.seg-vista', titulo: 'Tres formas de ver', texto: '<b>3D</b> para construir, <b>Planta</b> para dibujar con medidas desde arriba y <b>Caminar</b> para recorrerlo en primera persona (<kbd>WASD</kbd>).' },
      { el: '#vista', titulo: 'Moverte por el mapa', texto: 'Rueda: zoom hacia el cursor. Botón derecho: orbitar. Botón central: desplazar. Clic: seleccionar; <kbd>Mayús</kbd>+clic añade a la selección. <kbd>Inicio</kbd> encuadra todo el mapa.' },
      lector ? null : { el: '#herramientas', titulo: 'Herramientas', texto: 'Paredes (<kbd>L</kbd>), habitaciones (<kbd>H</kbd>), puertas (<kbd>U</kbd>), ventanas (<kbd>I</kbd>), techos (<kbd>X</kbd>), pintar (<kbd>B</kbd>) y medir (<kbd>T</kbd>). Cada botón despliega sus variantes.' },
      lector ? null : { el: '[data-pnl=catalogo]', titulo: 'Catálogo', texto: 'Más de 200 objetos y prefabs: muebles, vehículos, vegetación, señalización… Arrástralos a la vista o haz clic y colócalos.' },
      { el: '[data-pnl=inspector]', titulo: 'Inspector', texto: 'Las medidas, la posición, el material y las propiedades de lo que tengas seleccionado. Escribe un número y pulsa Enter.' },
      { el: '[data-pnl=jerarquia]', titulo: 'Jerarquía y capas', texto: 'Todo lo que hay en la escena, por grupos. Busca, oculta o bloquea partes para trabajar más cómodo.' },
      { el: '#estado', titulo: 'Guardado automático', texto: 'Aquí ves si tus cambios ya están guardados. Si hay más personas en el mapa, sus cambios aparecen en unos segundos.' },
      lector ? null : { el: '#bDeshacer', titulo: 'Deshacer sin miedo', texto: '<kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace y <kbd>Ctrl</kbd>+<kbd>Y</kbd> rehace. El contador de cambios guarda el historial completo.' },
      { el: cab('#bAtajos'), titulo: 'Atajos', texto: 'Pulsa <kbd>?</kbd> en cualquier momento para ver todos los atajos de teclado.' + (cab('#bAtajos') === '#bMas' ? ' Con la pantalla estrecha, los botones que no caben están en <b>⋯</b>.' : '') },
      window.OOAsistente && document.getElementById('asisBurbuja') && !document.getElementById('asisBurbuja').hidden ? { el: '#asisBurbuja', titulo: 'Asistente', texto: 'Pídele al asistente que construya o cambie cosas del mapa. También se abre con <kbd>Ctrl</kbd>+<kbd>I</kbd>.' } : null,
      { el: '#bExportar', titulo: 'Exportar', texto: 'Descarga el mapa en <b>GLB</b>, para <b>Godot</b> o para <b>Unity</b>, o como JSON para guardarlo aparte.' }
    ];
    MCRecorrido.iniciar(pasos, {
      textoFin: lector ? 'Entendido' : 'A construir',
      alTerminar: () => {
        fetch('/api/cuenta/yo', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferencias: { recorrido_editor: true } }) }).catch(() => { });
        if (new URLSearchParams(location.search).has('recorrido')) {
          const u = new URL(location.href); u.searchParams.delete('recorrido'); history.replaceState(null, '', u);
        }
      }
    });
  }
})();
