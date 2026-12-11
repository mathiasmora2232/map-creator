# Marcos y bisagras de las puertas

Encargo de Mathias del 2026-12-11. Texto original:

> Al generar/colocar puertas, el marco (contorno) y las bisagras quedan mal: una parte del marco queda fuera, flotando en medio del vano,
> atravesando la hoja de la puerta. La animación de abrir está bien, pero esa pieza queda en el aire cruzando la puerta. En su mapa del
> castillo "nivel 3" es mucho peor.
> 1. Encontrar la causa (marco con grosor/ancho distinto al hueco de la pared, pivote de bisagra desplazado, piezas del marco no alineadas al
>    grosor de la pared, escalado no uniforme, puertas dobles/arcos del castillo).
> 2. Arreglar el generador/asset de puertas para que marco y bisagras queden siempre ajustados al hueco y al grosor de la pared, y que nada
>    del marco quede dentro del vano ni cruce la hoja al abrir.
> 3. Que los mapas existentes se corrijan solos al abrir (o una migración/herramienta "reparar puertas"), incluido el castillo nivel 3.
> 4. Prueba automática: para cada tipo de puerta (simple, doble, arco, castillo) la hoja abierta no intersecta el marco y el marco cabe en
>    el hueco.

## Causa

Al abrir una puerta en primera persona, `aplicarPuerta` (`editor/src/escena/caminar_pro.ts`) giraba **todas las piezas menos las tres
primeras**, que daba por marco. Pero `marcoPuerta` (`catalogo/aberturas_pro.ts`) devuelve más piezas:

- **Puerta normal:** 3 de marco, 6 tapajuntas y el umbral. Los tapajuntas (7,5 cm × alto de la puerta) giraban con la hoja y quedaban de pie
  en medio del vano: son las «barras verticales del marco» de las capturas.
- **Portón de castillo:** las jambas, todos los sillares, el arco de dovelas y el umbral. Con el código de `main`, al abrir uno se movían
  256 de sus 259 piezas: por eso el castillo se veía mucho peor.
- **Puertas de dos hojas** (doble, portón, medieval y moderna de 2 hojas): giraban las dos sobre una sola bisagra.

Además había fallos más pequeños:

- La hoja giraba sobre la línea media de su grueso, no sobre la arista. Abierta, se metía unos 7 mm en el tapajuntas.
- Las bisagras, los pernos medievales y los goznes del portón estaban en medio del canto y se metían 1 cm en la jamba.
- Caminar abría hacia el lado contrario al jugador. Hacia dentro, la hoja (que va en la cara de fuera) cruzaba la jamba.
- La puerta «simple» cerrada iba en medio de la pared y abierta en la cara: la bisagra saltaba de sitio al abrirla.
- La reja era una sola pieza fija sin bisagras, y Caminar la giraba entera.
- El soporte de la tranca del portón salía 1 cm del canto.
- Cada repintado del mapa (por ejemplo, cuando el servidor devuelve lo guardado) dejaba las puertas abiertas cerradas un fotograma.
- Al exportar para Unity (`juego_unity.ts`) pasaba lo mismo: `j >= 3` mandaba tapajuntas y piedra a la hoja, y se deshacía un
  «entreabierto» de 0,22 rad que el editor ya no dibuja.

El ancho y el grueso del marco sí cuadran con el hueco (`huecoDe`: ancho + 2 × 8 cm, alto + 8 cm; grueso de la pared + 3 cm) y con el
grosor de la pared en todas las plantillas.

## Arreglo

- **`hojaGirada`** (`catalogo.ts` y `aberturas_pro.ts`) marca cada pieza de hoja con `gz = [x, z, sentido]`: su eje de giro, la arista de la
  cara de fuera. Lo que no lleva `gz` es marco.
- **Caminar** abre esas puertas con `o.aperturaViva`, como las de garaje (`puertas_auto.ts`): el catálogo dibuja la hoja abierta sobre su eje
  y el marco no se toca. Cualquier repintado ya la dibuja abierta, y se abren hacia la cara donde va la hoja, como «Apertura».
- **Bisagras, pernos y goznes** van en el eje de giro. La «simple» va siempre en la cara. La reja tiene dos hojas con bisagra.
- **Unity** (`juego_unity.ts`): una hoja por bisagra con sus piezas, el marco aparte, y se deshace la «Apertura» real. Ahora también se abren
  en el juego las medievales, las modernas, las dobles, el portón y la reja.

### Mapas que ya existen

Las piezas de las puertas no se guardan: el editor las genera al dibujar a partir de los datos (`estilo`, `sx`, `sy`, `sz`, `hojas`). No
hace falta migración ni «reparar puertas»: al abrir cualquier mapa, incluido el castillo, las puertas salen bien.

Queda una excepción: las puertas que sean modelos GLB o copias de piezas, y no objetos `puerta`, siguen girando como antes.

## Prueba

`node editor/pruebas/prueba_puertas_marco_nav.mjs <url> [capturas]`. Recorre 28 puertas:

- simple, madera, paneles, metal, baño, vidrio con aluminio, vidrio, doble, reja, medieval de 1 y 2 hojas, moderna de 1 y 2 hojas, en
  paredes de 20 y 12 cm;
- dos portones de castillo con arco (de 2 hojas y de 1) en un muro de 60 cm.

Comprueba con cajas orientadas (SAT):

- nada del marco entra en el vano, y lo que está dentro de la pared cabe en su hueco;
- la hoja, cerrada y abierta 90°, no corta el marco (el umbral del suelo no cuenta), y las dos hojas abiertas no se cortan entre sí;
- en primera persona, al abrir, el marco no se mueve y la hoja gira entera (casa y castillo);
- la exportación a Unity sale con sus hojas y piezas.

Con el código de `main` da 63 fallos; con el arreglo, 0.
