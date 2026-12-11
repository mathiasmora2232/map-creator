/* Botón «Reportar fallo» en la barra superior del editor (window.OOFallos, editor/lib/fallos.ts). Manda la vista tal como se ve
   (OOEditor.api.capturaVista) y el contexto del editor: mapa abierto, vista, objetos y selección. Nada de datos personales. */
(function () {
  'use strict';
  const F = window.OOFallos; if (!F) return;
  const op = {
    donde: 'editor', misReportes: '/app#fallos',
    contexto: () => {
      const N = window.OONube, E = window.OOEditor;
      const vista = document.querySelector<HTMLElement>('.seg-vista button.on');
      return {
        modo: N ? 'nube' : 'local',
        mapa: N ? { id: N.proyecto, nombre: N.nombre } : undefined,
        submapa: (document.getElementById('selMapa') as HTMLSelectElement | null)?.value,
        vista: vista?.dataset.vista,
        objetos: (() => { try { return E.nuevos().size; } catch (e) { return undefined; } })(),
        seleccion: (() => { try { return E.selSet().size; } catch (e) { return undefined; } })(),
        calidad: document.documentElement.dataset.calidad,
      };
    },
    captura: () => { try { return window.OOEditor.api.capturaVista(); } catch (e) { return null; } },
  };
  const b = F.boton(op, '', ''); b.id = 'bFallos';   /* solo el bicho: la barra va llena (título y aria-label dicen qué es) */
  const ref = document.getElementById('bAtajos');
  if (ref && ref.parentNode) ref.parentNode.insertBefore(b, ref);
  window.OOFallosEditor = op;
})();
