/* Utilizables y efectos para el editor: el mismo limpiador que el panel y el creador (sitio/src/componentes.ts, gemelo de
   nucleo/src/componentes.rs y api/app/componentes.py), empaquetado aparte (editor/js/lib/componentes.js) porque el editor no usa bundler.
   window.OOComponentes: TABLA, utilizable, fx, componente, componentes, utilizableDe, deCatalogo, nombreUtilizable, nombreEfecto. */
import * as C from '../../sitio/src/componentes';

(window as any).OOComponentes = { ...C };
