# Carpetas del asistente (sesiones estilo «Proyectos») — diseño

Estado: **programado** (rama `juegos`; uso en `docs/JUEGOS.md`). Tablas `carpetas`, `carpeta_mapas`, `carpeta_assets`,
`carpeta_adjuntos` (migración 018). Diferencia con lo de abajo: un cambio en las instrucciones manda el bloque entero actualizado
una vez (no solo la diferencia). Se une con Juegos: ver `DISENO_JUEGOS.md` → «Carpetas: cómo se unen».

![Carpeta abierta](img/carpetas_boceto.png)
![Conversación dentro de una carpeta](img/carpetas_chat_boceto.png)

## Qué es

Una **carpeta** agrupa conversaciones del asistente con un contexto común. Se llama «carpeta» y no «proyecto» porque en Map Creator
«proyecto» ya es un mapa.

- **Instrucciones**: un texto que el asistente lee en cada conversación de la carpeta. Por ejemplo: medidas, estilo, normas o «guarda una
  versión antes de mover algo grande». Máximo 8000 caracteres.
- **Archivos**: imágenes, PDF y modelos, con el mismo proceso que los adjuntos del chat. Máximo 10 por carpeta.
- **Asociación opcional** a un mapa o a un asset. Una conversación nueva de la carpeta empieza con ese contexto.
- Una conversación está en una carpeta o en ninguna. Se puede **mover** de una a otra con «Mover a…».

## Dónde se ve

- **Panel → Asistente:** la columna izquierda muestra arriba las carpetas (desplegables, con su número de conversaciones) y abajo las
  conversaciones «Sin carpeta». La búsqueda mira las dos cosas. Al abrir una carpeta se ven sus instrucciones, sus archivos, sus
  conversaciones y un campo para empezar una nueva ahí.
- **Editor y creador:** el selector «Conversaciones» agrupa por carpeta. Si la carpeta está asociada a ese mapa o asset, una conversación
  nueva entra en ella sola. La cabecera muestra «Carpeta › Conversación».

## Cómo llega a Claude (sin romper caché ni firmas)

- El prompt del sistema de una conversación no cambia después de creada, igual que hoy.
- **Al empezar** una conversación en una carpeta, el primer mensaje lleva un bloque
  `<carpeta nombre="…">instrucciones</carpeta>` y las referencias a los archivos (`{"type":"adjunto"}`), como un adjunto normal.
- **Si después se editan** las instrucciones o se añaden archivos, el siguiente mensaje de cada conversación de la carpeta lleva solo el
  cambio, una vez, en `<contexto>`. El historial solo crece: no se reescribe nada guardado, así que los bloques `thinking` firmados y la
  caché siguen valiendo.
- **Costo:** las instrucciones y los archivos se pagan una vez por conversación y después entran en la caché. Una imagen ocupa unos
  1600 tokens y un PDF unos 1500–3000 por página. Al añadir archivos se muestra un aviso con el estimado («esta carpeta suma ~9000
  tokens por conversación»).

## Datos

- Tabla nueva `asistente_carpetas`: id, usuario_id, nombre, icono (emoji), instrucciones, proyecto_id/mapa/asset_id, archivada, creado,
  actualizado.
- Tabla `asistente_carpeta_adjuntos`: carpeta_id, adjunto_id y orden. Reutiliza `asistente_adjuntos`; un archivo de carpeta no se borra
  mientras alguna conversación lo use.
- `asistente_sesiones.carpeta_id` (nullable, `ON DELETE SET NULL`) y `carpeta_version` (cuál fue la última versión de instrucciones y
  archivos que vio).
- Rutas `/api/asistente/carpetas` para listar, crear, cambiar, archivar, añadir y quitar archivos. `PATCH /sesiones/{id}` gana
  `carpeta`.
- Todo es privado y por persona, como las conversaciones. Compartir una carpeta con quien colabora en el mapa queda para después.

## Qué no hace

- No resume ni mezcla conversaciones entre sí. Cada una sigue con su propio historial.
- Archivar una carpeta no borra sus conversaciones; quedan archivadas con ella.
- Borrar una carpeta deja sus conversaciones «Sin carpeta».

## Pruebas

- `prueba_carpetas.py` con el Claude falso. Comprueba que:
  - las instrucciones y los archivos llegan en el primer mensaje;
  - un cambio llega una sola vez;
  - el historial guardado no se reescribe;
  - nadie ve las carpetas de otra persona;
  - mover una conversación de carpeta funciona;
  - archivar y borrar se comportan como dice este documento.
- En el navegador: crear una carpeta con instrucciones y una imagen, empezar una conversación y ver el aviso «Usa las instrucciones…».
