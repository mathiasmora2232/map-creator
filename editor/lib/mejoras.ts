/* «Proponer mejoras» para el chat del editor: el mismo módulo que el panel y el creador (sitio/src/mejoras.ts), empaquetado aparte
   (editor/js/lib/mejoras.js) porque el editor no usa bundler. window.OOMejoras.html(id, propuesta, activa, resultado), enlazar(cont, buscar, acciones). */
import { enlazarPropuestas, htmlPropuesta } from '../../sitio/src/mejoras';

(window as any).OOMejoras = { html: htmlPropuesta, enlazar: enlazarPropuestas };
