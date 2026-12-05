/* Adjuntos del chat del asistente para el editor: el mismo módulo que el panel y el creador (sitio/src/adjuntos.ts), empaquetado aparte
   (editor/js/lib/adjuntos.js) porque el editor no usa bundler. window.OOAdjuntos.montar({ form, ta, zona }), html(b), htmlDe(contenido). */
import { htmlAdjunto, htmlAdjuntosDe, montarAdjuntos } from '../../sitio/src/adjuntos';

(window as any).OOAdjuntos = { montar: montarAdjuntos, html: htmlAdjunto, htmlDe: htmlAdjuntosDe };
