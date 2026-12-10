# Juegos — diseño

Estado: **programado en parte** (rama `juegos`). Uso: `docs/JUEGOS.md`. Hecho: datos y panel, contexto `<juego>` para la IA,
`ver_juego` / `crear_juego` / `cambiar_juego` / `anadir_al_juego`, la carpeta del juego y exportar el juego entero (cada nivel con sus
archivos de siempre y los recursos una vez en `comun/`). Pendiente: que los objetos repetidos dentro de los niveles salgan una sola vez en
`comun/` (hoy cada `nivel.glb` los lleva dentro), `revisar_juego`, «Del juego» en el catálogo del editor, versiones del juego y publicar.

![Ficha de un juego en el panel](img/juegos_boceto.png)
![El asistente dentro de un nivel, y lo que trae el zip del juego entero](img/juegos_chat_boceto.png)

## Qué es

Un **juego** está un nivel por encima de los mapas. Agrupa:
- **Niveles en orden** (1, 2, 3…). Cada nivel es uno de los mapas que ya existen (un «proyecto», con sus pisos y zonas internos).
- **Recursos compartidos:** assets, piezas, personajes y texturas que usa cualquiera de sus niveles.
- **Su contexto:** título, subtítulo, historia, género, estilo visual y escala.
- **Sus conversaciones:** el juego es también la carpeta de chats (ver «Carpetas»).

Por nivel se guardan nombre, descripción y objetivo. Lo demás del nivel es el mapa de siempre: no cambia el editor ni el formato de los
documentos, así que los mapas que ya existen se pueden meter en un juego sin convertir nada.

**Un mapa está en un solo juego** (o en ninguno). Así el contexto que lee la IA no se contradice. Para usar un mapa en otro juego se
duplica.

## Dónde se ve

- **Panel → Juegos** (nuevo, encima de «Mis mapas»). Cada juego se ve como una tarjeta con su portada. Al abrirlo:
  - los niveles, que se ordenan arrastrando; «＋ Añadir mapa» mete uno existente o crea uno vacío;
  - los recursos;
  - «De qué trata», que se puede editar;
  - las conversaciones del juego;
  - las acciones: Versiones, Publicar y Exportar.
- **Mis mapas** marca los que están en un juego («Nivel 2 · La Última Cosecha») y se puede filtrar por juego.
- **Editor:** la cabecera muestra «Juego › Nivel 2 · El bosque». El selector de mapas pasa al nivel anterior o al siguiente. El catálogo
  gana una pestaña «Del juego», con los recursos primero.
- **Creador de assets:** «Añadir al juego…». Si el asset ya está en un juego, la IA del creador también lee su contexto.

## Contexto para la IA (coherencia)

- Cada conversación de un nivel, de un asset del juego o de la carpeta del juego empieza con un bloque `<juego>` en el primer mensaje
  (el mismo mecanismo que las carpetas). Lleva:
  - título, género y estilo visual;
  - la escala (altura de referencia de una persona, puertas, techos);
  - las reglas;
  - la lista de niveles, con este marcado y su objetivo;
  - los recursos del juego (nombre, tipo e id).
  Ocupa unos 600–1500 tokens.
- Si el juego cambia después, el siguiente mensaje lleva solo el cambio, una vez, en `<contexto>`. El prompt del sistema no cambia y el
  historial solo crece, así que las firmas de los bloques `thinking` y la caché siguen valiendo.
- **Herramientas nuevas** en el MCP, y por tanto en el chat del panel, el editor y el creador:
  - `ver_juego`: el contexto completo a pedido (todos los niveles con sus objetivos, recursos y medidas de cada uno);
  - `cambiar_juego`: textos del juego y del nivel;
  - `anadir_al_juego`: añadir un asset o una textura.
  Ninguna publica: se niegan, como hoy.
- **Prioridad a lo del juego:** el prompt pide buscar primero en los recursos del juego y reutilizarlos en vez de crear otro parecido. Lo
  que la IA crea para un nivel se añade al juego solo.
- **Avisar si algo no encaja**, por dos vías:
  1. *Reglas medibles, sin Claude y gratis:* `revisar_juego` en `espacio.py` / `juegos.py`. Mira:
     - tamaños fuera de la escala, como un buzón de 2,4 m, una puerta de 3 m o un personaje de 2,5 m;
     - assets usados en un nivel que no están en el juego;
     - casi duplicados (dos bancas con nombres y medidas parecidas);
     - niveles sin objetivo;
     - niveles de tamaño muy distinto al resto.
     Corre al terminar cada encargo, junto al revisor que ya existe, y sale en el chat como aviso.
  2. *Estilo:* lo juzga Claude con el contexto (nombres, materiales y colores de cada recurso) y avisa en su respuesta, con opciones
     («usar el rojo igual», «ajustar su tamaño»). No manda imágenes por defecto, para no gastar.
  - «Mejora este juego» usa «Proponer mejoras» sobre todos los niveles, con la coherencia como categoría nueva.

## Exportar

- **Un nivel:** igual que hoy (GLB, Godot .tscn y Unity), y ahora además con un `juego.json` mínimo.
- **El juego entero:** un .zip para Godot o para Unity:
  ```
  La_Ultima_Cosecha_godot.zip
  ├─ juego.json        título, subtítulo, niveles en orden con nombre, descripción y objetivo, escala, versión
  ├─ juego.gd          (Godot) autoload: lista de niveles y cargar_nivel(n)
  ├─ comun/            cada cosa UNA sola vez
  │  ├─ modelos/       assets del juego (.glb)
  │  ├─ catalogo/      objetos del catálogo usados (.glb)
  │  ├─ personajes/    (cuando existan)
  │  └─ texturas/
  └─ niveles/01_la_granja/
       nivel.glb       solo lo propio del nivel: terreno, paredes, losas, piezas únicas
       nivel.tscn      (Godot) instancia nivel.glb y cada comun/*.glb con su posición
       nivel.json      (Unity) la lista de instancias; MapCreatorJuego.cs crea una escena por nivel con prefabs de comun/
  ```
- **Sin duplicar:** un objeto que se repite, venga del catálogo, de un asset o de un personaje, se exporta una vez en `comun/` y cada
  nivel lo instancia. Un objeto con un cambio propio (otro color o material) se vuelve una variante con su propio archivo en `comun/`,
  una sola vez por variante.
- **Dónde corre:** en el navegador, como hoy, porque los objetos los dibuja el editor:
  - abre los niveles uno tras otro, sin mostrarlos, con una barra de progreso;
  - el GLB de cada parte lo escribe el motor de Rust que ya existe (`glb_motor.ts`), con el de three.js de respaldo;
  - el zip se arma en el navegador.
  No hace falta un servidor nuevo.

## Reglas (las de siempre)

- **Privado y con sesión.** El juego es de quien lo crea.
  - Quien colabora en un nivel ve el contexto del juego en ese nivel (lo necesita la IA), pero no los otros niveles.
  - Compartir el juego entero queda para una segunda fase.
- **Versiones:** «Guardar versión del juego» guarda:
  - una versión de cada nivel, con el `guardar_version` de siempre;
  - los textos del juego;
  - el punto del historial de cada asset (`asset_historial`).
  Restaurarla vuelve todo a ese punto, y antes guarda una versión del estado actual.
- **Publicar:** es compartir solo con quien tiene cuenta, como los mapas y los assets. Guarda una versión fija: quien lo ve, ve esa
  versión hasta que se publique otra. Nunca lo hace la IA.

## Carpetas: cómo se unen

Propuesta: **el juego es una carpeta**, y siguen existiendo las carpetas sueltas.
- Se programa la carpeta tal como dice `DISENO_CARPETAS.md` (instrucciones, archivos y conversaciones), con una columna `juego_id`
  opcional y única.
- Cada juego tiene su carpeta, que se crea con él. Sus «instrucciones» son el contexto del juego (los mismos textos, editados en un solo
  sitio) y sus archivos son referencias del juego: arte conceptual, guion en PDF.
- Las conversaciones de un nivel o de un asset del juego entran solas en la carpeta del juego.
- En **Panel → Asistente**, arriba van los juegos (con su icono), luego las carpetas sueltas y abajo «Sin carpeta». Una carpeta suelta
  se puede convertir en juego más tarde.
- Así no hay dos conceptos que hagan casi lo mismo: el contexto, los archivos y las conversaciones son siempre «la carpeta». El juego le
  suma niveles, recursos, exportar y versiones.

## Datos

- `juegos`: id, dueno_id, titulo, subtitulo, historia, genero, estilo_visual, escala (jsonb: persona, puerta, techo), reglas (≤ 8000),
  portada, creado, actualizado, archivado.
- `juego_niveles`: juego_id, proyecto_id (único: un mapa en un solo juego), orden, nombre, descripcion, objetivo.
- `juego_recursos`: juego_id, tipo (`asset` | `textura`; los personajes son assets de clase `personaje`), ref_id, añadido_por (persona
  o IA).
- `juego_versiones`: id, juego_id, nombre, fecha, foto (jsonb con los textos y, por nivel y por asset, a qué versión apunta).
- Publicar: `juegos.version_publicada`, con la versión fija en `juego_versiones`.
- `asistente_carpetas.juego_id`: la unión con las carpetas.
- Rutas `/api/juegos` (listar, crear, cambiar, ordenar niveles, recursos, versiones, publicar). Todas piden sesión y comprueban que la
  persona sea la dueña. Se apoyan en `exigir_rol` de cada nivel.

## Costo

- **Contexto en cada conversación:** unos 600–1500 tokens la primera vez. Con Opus 5.5 son menos de un centavo (~$0,006) y después
  entran en la caché.
- **`ver_juego`:** 1–3 mil tokens cuando la IA lo pide (~$0,01).
- **`revisar_juego`:** sin Claude, gratis.
- **Exportar:** no gasta tokens.

## Fases

1. **Datos y panel:** tablas, Panel → Juegos, añadir y ordenar niveles, recursos, cabecera del editor.
2. **IA:** bloque `<juego>`, `ver_juego` / `cambiar_juego` / `anadir_al_juego`, `revisar_juego`, y la carpeta del juego (aquí se programan
   también las carpetas sueltas).
3. **Exportar el juego entero** (Godot y Unity) con `comun/` sin duplicar.
4. **Versiones del juego y publicar.**

Cada fase lleva su prueba con el Claude falso (`prueba_juegos.py`) y la de navegador con capturas. Personajes entra después, ya como
recurso del juego.

## A decidir (con mi recomendación)

1. **¿Un mapa en un solo juego?** Recomiendo que sí; para usarlo en otro, se duplica.
2. **Carpetas:** recomiendo «el juego es una carpeta», más las carpetas sueltas.
3. **Compartir el juego entero con colaboradores:** recomiendo dejarlo para después. Hoy cada nivel se comparte por su cuenta.
