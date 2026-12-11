# Versión 0.13 — «Datos que no se rompen» (lunes 21 de diciembre de 2026)

Fase Cimientos. Lista concreta sacada de [ROADMAP_OFICIAL.md](ROADMAP_OFICIAL.md) (fila 0.13 y backlog con versión 0.13).
Los IDs `AUD-xx` y `P13-xx` son **provisionales**: son entregables del oficial que no tienen ID en su backlog. El esfuerzo es una
estimación sin reproducir los bugs (S ≈ medio día, M ≈ 1–2 días, L ≈ 3–5 días).

## Criterio de salida

Del oficial: **cero bugs críticos o altos abiertos y una semana sin pérdida de datos.** En concreto:

1. AUD-01 a AUD-04 (críticos y altos) cerrados, cada uno con su prueba que fallaba antes y pasa ahora.
2. Todo lo de las dos tablas de abajo cerrado o movido a la 0.14 por decisión explícita (no por olvido).
3. `npm run novedades:comprobar` pasa con la 0.13.0 y su tag existe.
4. El respaldo diario de base y archivos corrió 7 días seguidos, hay copia fuera del VPS y se probó restaurar uno (MC-031.1 a MC-031.4).
5. Cerrar o recargar el editor con cambios pendientes no pierde nada (MC-030), y un documento malo no corta el guardado del resto (MC-033).
6. Una semana (desde el 14 de diciembre) sin reportes de datos perdidos o cambiados sin aviso.

## Tareas del oficial

| ID | Área | Tarea | Prioridad / gravedad | Esfuerzo | Criterio de aceptación | Nota |
|---|---|---|---|---|---|---|
| AUD-01 | UI | Visor 3D en negro | Crítico | S | Ocultar y volver a mostrar las columnas de paneles, en cualquier orden, nunca deja el visor con ancho 0. Prueba de navegador. |  |
| AUD-02 | MOD | Se pierde el borrador del creador | Crítico | S | Nuevo → Cancelar (botón o Esc) con un borrador abierto lo deja igual y no aparece encima de lo nuevo. Prueba de navegador. | El roadmap lo llama también «borrador que vuelve encima de lo nuevo». |
| AUD-03 | UI | Editor desplazado de lado | Alto | S | Abrir y cerrar Ambiente y Vista no mueve el editor; barra y 3D enteros en 1366×768 y 1920×1080 (prueba_responsive). |  |
| AUD-04 | CON | Cuarto flotante | Alto | M | Un cuarto que empieza sobre la pared de otro queda a la altura del piso donde se dibuja. Caso malo y bueno en prueba_recintos. |  |
| AUD-05 | UI | Deshacer rápido se pierde | Medio | M | 5 clics seguidos en Deshacer deshacen 5 pasos, y Rehacer los devuelve. Prueba de navegador con clics rápidos. |  |
| AUD-06 | CAT | Búsqueda del catálogo frágil | Medio | S | «lampara», «alfombra», «audit» y «AUDIT – Silla» encuentran lo suyo y «cama» no devuelve «Cámara» primero. Prueba sin navegador de la búsqueda. | Ya ignora tildes (sinTilde en catalogo_ui.ts); falta guiones, mayúsculas en nombres propios y el orden. |
| GEO-04 | GEO | Objetos invisibles o sin tamaño: se listan y se pueden seleccionar desde el panel | P1 | M | Un objeto invisible o sin tamaño sale en una lista y se elige desde ahí; el piso de tierra del lienzo de pruebas se puede elegir y borrar. |  |
| TEX-02 | TEX | Arreglar el importador: la imagen subida aparece al instante en Texturas › Mías, con aviso de error si falla | P1 | M | Una imagen importada aparece al instante en Texturas › Mías; si falla, sale un error que dice por qué. Prueba de servidor y de navegador. |  |
| MCP-02 | MCP | IDs estables y validación de entradas (parámetros desconocidos dan error, no se ignoran) | P1 | L | Los IDs no cambian al actualizar copias ni al editar; un parámetro desconocido en cualquier herramienta del MCP da error con la lista de los válidos. | Dividida en MCP-02.1 y MCP-02.2. |
| MCP-02.1 | MCP | IDs estables al actualizar copias y editar | P1 | M | Actualizar copias de una pieza y editar objetos conserva los IDs (MCP y editor). Prueba en prueba_mcp y prueba_piezas. | El código ya intenta conservarlos (rehacer_copia): falta el caso que Mathias vio fallar. |
| MCP-02.2 | MCP | Parámetros desconocidos dan error | P1 | M | Las herramientas del MCP rechazan parámetros que no conocen, con mensaje y lista. Prueba en prueba_mcp. | Junto con MC-036 (validar /api/db) si se aprueba. |
| P13-01 | CON | Grupos que no se disuelven solos | P1 | M | Ningún guardado, deshacer ni operación del MCP disuelve un grupo que nadie desagrupó. Prueba que lo reproduzca. | Falta saber cómo pasa: por confirmar con la lista de bugs del MCP. |
| BIB-07 | BIB | «Actualizar a la última versión» en todos los mapas que usan un asset | P1 | L | Un mapa que usa un asset cambiado lo muestra y ofrece «Actualizar a la última versión», sin mover nada. También por MCP (MCP-03). | Dividida en MC-080.1 y MC-080.2 (anexo). |
| MCP-03 | MCP | Actualizar las copias de un asset en un mapa y borrar assets propios | P1 | M | El MCP actualiza las copias de un asset en un mapa y borra assets propios, con dry_run y deshacer. | Depende de BIB-07. |
| MC-004 | RND | Crear tags de git por versión publicada | P0 (anexo) | S | Cada versión publicada tiene su tag (v0.12.1 en adelante). | El cambio de número (MC-001 a MC-003) ya está preparado en el PR 92. |
| MC-031.1 | RND | Programar el pg_dump diario con retención | P0 (anexo) | S | pg_dump diario con retención (por ejemplo 14 días), no solo al desplegar. | El oficial pide «respaldo diario». |

Total del oficial: **38 puntos** (S 1, M 3, L 8; MCP-02 cuenta por sus dos subtareas), unos **19 días**. Con las técnicas aprobadas
(abajo, 20 puntos más, unos 10 días): **58 puntos, unos 29 días de trabajo de una persona.**

**Riesgo de calendario: no cabe entera.** Del 11 al 21 de diciembre hay 10 días, y el criterio pide además una semana sin pérdida
de datos antes del lunes. Propongo este orden, por lo que más protege los datos:

1. **Hacia el 14 en producción** (unos 8 días de trabajo): AUD-01 a AUD-04, MC-030, MC-033, MC-031.1 y MC-031.2 (respaldo diario de
   base y archivos), MC-012 y MC-040.1 (CI sin servidor, para no romper nada con el resto).
2. **Antes del 21:** MC-018, MC-031.3 y MC-031.4 (si Mathias ya eligió dónde van los respaldos), GEO-04, TEX-02, AUD-05, AUD-06 y MC-050.
3. **Si no llegan, a la 0.14** (regla del oficial): P13-01, MCP-02, MC-036, BIB-07 y MCP-03.

**Ya hecho (preparado, sin fusionar):** un solo número de versión. El PR 92 pasa la versión de 1.12 a 0.12 y la deja en 0.12.1 con
las entradas de los PR 86–93 (MC-001, MC-002 y MC-003 del anexo).

## Técnicas aprobadas para la 0.13 (11 de diciembre)

Mathias aprobó meter en la 0.13 las propuestas técnicas de datos que recomendé. El oficial no las tenía: guardado, respaldos, permisos
que dejan crear o borrar datos, CI y compilar los importadores de C#. El resto de propuestas sigue sin decidir en
[PROPUESTAS_0.13_0.14.md](PROPUESTAS_0.13_0.14.md). La detección de conflictos al guardar (MC-032, If-Match y 409) quedó recomendada
para la 0.14 por su tamaño (L). En la 0.13 entran MC-030 y MC-033, que evitan perder cambios sin aviso.

| ID | Área | Tarea | Prioridad | Esfuerzo | Criterio de aceptación | Nota |
|---|---|---|---|---|---|---|
| MC-030 | RND | Avisar al cerrar el editor con cambios sin guardar y no perderlos | P0 (anexo) | M | Cerrar o recargar con cambios pendientes pide confirmación; los cambios no guardados se conservan en el navegador (IndexedDB) y se reintentan al volver; prueba de navegador con el servidor caído. |  |
| MC-033 | RND | Que un error 400 no corte todo el guardado de la sesión | P0 (anexo) | S | Un 400 solo marca ese documento como fallido y lo informa; el resto se sigue guardando; prueba con un documento malo. |  |
| MC-036 | RND | Validar colecciones y forma de los documentos en /api/db | P1 (anexo) | M | Solo se aceptan las colecciones conocidas y los campos mínimos de cada una; un documento malo da 400 con el motivo. | Va con MCP-02.2 (validar entradas). |
| MC-018 | RND | Evitar que borrar un usuario borre los mapas compartidos con otros | P0 (anexo) | M | Antes de borrar una cuenta, el panel lista los mapas que comparte con otros y pide confirmarlo explícitamente; nada se borra sin pasar por la papelera. Caso en prueba_admin.py. | En la 0.13 basta con frenar y pasar por la papelera; transferir el mapa a otra persona es MC-017, que queda como propuesta. |
| MC-012 | RND | Exigir mapas:editar al importar un mapa | P0 (anexo) | S | Importar sin mapas:editar da 403 en la API y en el editor; prueba_admin.py lo cubre. |  |
| MC-031.2 | RND | Respaldar el volumen de archivos | P0 (anexo) | M | El volumen archivos se copia a diario (incremental) con la misma retención. |  |
| MC-031.3 | RND | Copiar los respaldos fuera del VPS | P0 (anexo) | M | Los respaldos llegan a un almacenamiento externo, cifrados. | Necesita que Mathias elija dónde guardarlos (otro servidor o un almacenamiento externo) y cree la credencial; puede costar dinero. |
| MC-031.4 | RND | Probar la restauración y documentarla | P0 (anexo) | S | Un simulacro restaura base y archivos en una instancia de prueba; el paso a paso está en docs. | Depende de MC-031.3. |
| MC-040.1 | RND | Añadir tipos, build y pruebas sin servidor al CI | P0 (anexo) | S | Workflow en PR con npm run tipos, build, prueba_espacio, prueba_mallas, prueba_construir, prueba_escaleras, etc. |  |
| MC-050 | INT | Comprobar que los importadores de C# compilan en Unity 6 | P0 (anexo) | S | Mathias importa el castillo y el Mago en Unity 6 sin errores de compilación ni avisos nuevos; queda anotado en ESTADO_UNITY.md. | Lo hace Mathias en Unity 6: aquí no hay Unity. |

## Por confirmar

- La fila 0.13 nombra **«MC-02»** entre los críticos de las auditorías. No es un ID de su backlog. ¿Es el bug n.º 2 de la lista del MCP,
  o MCP-02 (IDs estables, que ya está en la lista)?
- Para P13-01 (grupos que se disuelven) y MCP-02.1 (IDs que cambian) hace falta la lista de bugs del MCP con los pasos para reproducirlos.
