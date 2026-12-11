/* «Reportar un fallo» para el editor: el mismo módulo que el panel, el creador y Personajes (sitio/src/fallos.ts), empaquetado aparte
   (editor/js/lib/fallos.js) porque el editor no usa bundler. Se carga el primero de todos para que el registro de errores de consola y
   de red empiece cuanto antes. window.OOFallos.abrir(op), boton(op, clase, etiqueta), deLienzo(canvas), contexto(op). */
import { abrirReporte, botonFallos, contexto, deLienzo } from '../../sitio/src/fallos';

(window as any).OOFallos = { abrir: abrirReporte, boton: botonFallos, deLienzo, contexto };
