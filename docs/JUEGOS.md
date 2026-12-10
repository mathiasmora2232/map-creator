# Juegos y carpetas — cómo se usan

Panel → **Juegos y carpetas** (`#juegos`).

## Juegos

1. **＋ Nuevo juego** y ponle título. En su ficha: título, subtítulo, «De qué trata» e **instrucciones para el asistente** (reglas,
   estilo, escala). Pulsa **Guardar**.
2. **Niveles:** elige uno de tus mapas y pulsa «Añadir como nivel N», o crea uno con «＋ Mapa en blanco». Cada nivel tiene título,
   subtítulo, descripción y objetivo; se guardan al salir del campo. ↑ y ↓ cambian el orden; ✕ lo quita del juego (el mapa no se borra).
   - Un mapa está en **un solo juego**, y tiene que ser tuyo. Para usarlo en otro, duplícalo.
3. **Recursos:** los assets que comparten los niveles. Los de categoría «personaje» salen aparte, en **Personajes** (cuando existan
   los personajes, entran solos ahí).
4. **Exportar el juego entero:** elige el formato (Godot, Unity, glTF, FBX, OBJ o .unitypackage) y pulsa el botón. Cada nivel se abre en
   el editor dentro del diálogo y se exporta como siempre. Sale un `.zip` con:
   - `juego.json`: los niveles en orden, con sus textos;
   - `niveles/NN_nombre/`: los archivos de cada nivel y su `nivel.json`;
   - `comun/modelos/` y `comun/personajes/`: los recursos, una sola vez;
   - `juego.gd` (Godot): un autoload con `cargar_nivel(n)` y `siguiente_nivel()`.
5. En **Mis mapas**, cada nivel lleva la marca «Nivel N · Juego». En el **editor**, la barra de arriba muestra «Juego › Nivel 2 · nombre»
   con ‹ › para ir al nivel anterior y al siguiente.

## Carpetas

**＋ Nueva carpeta**: nombre, icono, instrucciones y archivos de referencia (imágenes o PDF, hasta 10). Agrupa mapas, assets y
conversaciones del asistente. Un mapa puede estar en varias carpetas. **Convertir en juego** pasa sus mapas a niveles.

## El asistente

- **Conversación nueva aquí** (o Asistente → elegir la carpeta arriba) crea la conversación dentro. Las de un nivel o de un recurso de
  un juego tuyo entran solas en ese juego. **Mover a…** la cambia de carpeta.
- En el primer mensaje, el asistente recibe las instrucciones, los archivos y, en un juego, los niveles con sus objetivos, los recursos
  y los personajes. Si después cambias algo, lo recibe una vez más en el mensaje siguiente. No se ve en el chat.
- Quien colabora en un nivel recibe el juego y ese nivel, no los otros niveles.
- Herramientas: `ver_juego`, `crear_juego`, `cambiar_juego` y `anadir_al_juego`, también por el MCP. Ninguna publica.

## Permisos (Administración)

- **Juegos:** «ver» deja mirar; «editar» deja crear y cambiar. Sin acceso no hay juegos, ni la marca en Mis mapas.
- **Exportar:** hace falta para «Exportar el juego entero».
- Las carpetas sueltas se pueden usar con permiso para editar Mapas, Mis assets o el Asistente.
- Crear, borrar y exportar juegos y crear o borrar carpetas queda en el registro de actividad.
