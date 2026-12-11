# Cruce del anexo técnico con el roadmap oficial

Cada tarea MC-* del [anexo técnico](anexo_tecnico/BACKLOG.md) va a un área del [oficial](ROADMAP_OFICIAL.md) (CAM, COL, CON, GEO,
CAT, BIB, TEX, MOD, CIE, POI, PER, UI, RND, INT y MCP, que el oficial también usa) y a una de sus versiones (0.13 a 1.0, quincenales;
1.x después). Lo técnico que no es de ninguna área de producto (permisos, respaldos, guardado, CI) va en **RND** («Rendimiento y
estabilidad»), y la exportación a Unity y Godot, en **INT**. Datos en [cruce.csv](cruce.csv).

| Relación | Qué quiere decir | Tareas |
|---|---|---|
| Hecha | Ya está fusionada o preparada en el PR 92 | 9 |
| Cubierta | El oficial ya la tiene (columna «Referencia») | 23 |
| Aprobada | Técnica, el oficial no la tenía: **aprobada por Mathias para la 0.13** (11 dic) | 10 |
| Se suma | Cabe en el tema de esa versión, pero no está en el backlog oficial | 25 |
| Propuesta | Técnica, el oficial no la cubre: **para la 0.13 o la 0.14, sin decidir** ([PROPUESTAS_0.13_0.14.md](PROPUESTAS_0.13_0.14.md)) | 31 |
| Después de la 1.0 | Fuera del alcance del oficial hasta la 1.0 | 12 |

## Hecha

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-001 | Registrar en Novedades lo publicado con los PR 86–89 | RND | 0.13 | 0.13 «un solo número de versión» | Entrada 0.12.1 con los PR 86–93, preparada en el PR 92 (sin fusionar). |
| MC-002 | Adaptar novedades.mjs y version.yml al paso a 0.x | RND | 0.13 | 0.13 «un solo número de versión» | novedades.mjs acepta una sola vez el paso de 1.x a 0.x; package.json va con el mismo número. |
| MC-003 | Renumerar el historial del CHANGELOG a 0.x y anunciarlo | RND | 0.13 | 0.13 «un solo número de versión» | Historia renumerada 1.N.p → 0.N.p, preparada en el PR 92. |
| MC-022 | Terminar y publicar el MCP de administración | MCP | — | — | Fusionado en el PR 91 y en producción (PR 94). |
| MC-022.1 | Cerrar el PR del MCP de administración con sus pruebas | MCP | — | — | PR 91. |
| MC-022.2 | Escribir docs/mcp/ADMIN.md con la lista de herramientas | MCP | — | — | docs/mcp/ADMIN.md existe. |
| MC-070 | Terminar y publicar el catálogo v2 y los acabados PBR | CAT | — | — | Fusionado en el PR 93 y en producción (PR 95). |
| MC-070.1 | Cerrar el PR del catálogo v2 con su prueba | CAT | — | — | PR 93. |
| MC-070.2 | Actualizar los modelos de mapas existentes sin cambiar su huella | CAT | — | — | «Actualizar al modelo nuevo» del PR 93. |

## Cubierta

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-004 | Crear tags de git por versión publicada | RND | 0.13 | 0.13 «un solo número de versión» | Tags v0.12.1 en adelante cuando se publique; no se crean tags viejos. |
| MC-031 | Respaldar base y archivos a diario y fuera del VPS | RND | 0.13 | 0.13 «respaldo diario» | El oficial pide respaldo diario; las subtareas .2–.4 lo completan. |
| MC-031.1 | Programar el pg_dump diario con retención | RND | 0.13 | 0.13 «respaldo diario» |  |
| MC-080 | Actualizar en los mapas un modelo cambiado en la biblioteca | BIB | 0.13 | BIB-07, MCP-03 |  |
| MC-080.1 | Registrar en qué mapas se usa cada asset | BIB | 0.13 | BIB-07 |  |
| MC-080.2 | Ofrecer «actualizar desde la biblioteca» en el editor y el MCP | BIB | 0.13 | BIB-07, MCP-03 |  |
| MC-006 | Arreglar el arnés de pruebas que no apaga el recorrido guiado | RND | 0.14 | RND-04 | Sin esto la auditoría visual con Playwright da fallos falsos (recorrido guiado). |
| MC-090 | Hacer una ronda de prueba con los usuarios de la beta | UI | 0.14 | 0.14 «alfa de 5» |  |
| MC-091 | Registrar los errores del servidor y del navegador en un solo sitio | RND | 0.14 | 0.14 «feedback y telemetría» |  |
| MC-092 | Escribir la guía de primeros pasos y poner al día los docs | UI | 0.20 | UI-10, 0.20 «tutorial de 5 pasos» |  |
| MC-054 | Exportar el juego entero a Unity como .unitypackage | INT | 0.22 | INT-01 |  |
| MC-060 | Abrir la exportación de Godot en Godot en una prueba | INT | 0.22 | INT-02 |  |
| MC-057 | Comprobar que cada objeto de juego se alcanza desde el inicio | POI | 0.23 | POI-07 |  |
| MC-057.1 | Calcular la malla caminable del mapa | POI | 0.23 | POI-07 |  |
| MC-057.2 | Avisar lo inalcanzable en el revisor y en el manifiesto | POI | 0.23 | POI-06 |  |
| MC-104.1 | Probar un personaje en tercera persona en el editor | PER | 0.23 | PER-11 |  |
| MC-063 | Dejar que los chats del editor y del creador cambien un asset existente | MCP | 0.25 | 0.25 «asistente con las mismas capacidades» |  |
| MC-067 | Servir three.js desde el propio servidor | RND | 0.27 | RND-01 | También quita la dependencia de un CDN externo. |
| MC-083 | Medir el rendimiento con un mapa real grande de producción | RND | 0.27 | RND-02 |  |
| MC-101 | Mandar los cambios en vivo en lugar de sondear cada 2 s | RND | 0.27 | RND-01 | Hoy unas 110 peticiones a /api/db al abrir. |
| MC-101.1 | Enviar deltas por versión en /api/db | RND | 0.27 | RND-01 |  |
| MC-101.2 | Avisar los cambios por SSE con LISTEN/NOTIFY | RND | 0.27 | RND-01 |  |
| MC-094 | Publicar la versión candidata 1.0.0-rc.1 | RND | 1.0 RC | 1.0 RC |  |

## Aprobada

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-012 | Exigir mapas:editar al importar un mapa | RND | 0.13 | 0.14 «roles revisados» | Aprobada por Mathias el 11 dic para la 0.13. hoy un lector puede crear mapas importando. |
| MC-018 | Evitar que borrar un usuario borre los mapas compartidos con otros | RND | 0.13 | 0.13 «datos que no se rompen» | Aprobada por Mathias el 11 dic para la 0.13. borrar una cuenta borra mapas que otros usan. |
| MC-030 | Avisar al cerrar el editor con cambios sin guardar y no perderlos | RND | 0.13 | 0.13 «datos que no se rompen» | Aprobada por Mathias el 11 dic para la 0.13.  |
| MC-031.2 | Respaldar el volumen de archivos | RND | 0.13 | 0.13 «respaldo diario» | Aprobada por Mathias el 11 dic para la 0.13. los archivos (modelos, adjuntos) no tienen respaldo. |
| MC-031.3 | Copiar los respaldos fuera del VPS | RND | 0.13 | 0.13 «respaldo diario» | Aprobada por Mathias el 11 dic para la 0.13. hoy el respaldo queda en el mismo VPS. |
| MC-031.4 | Probar la restauración y documentarla | RND | 0.13 | 0.13 «respaldo diario» | Aprobada por Mathias el 11 dic para la 0.13.  |
| MC-033 | Que un error 400 no corte todo el guardado de la sesión | RND | 0.13 | 0.13 «datos que no se rompen» | Aprobada por Mathias el 11 dic para la 0.13. un error deja de guardar toda la sesión sin avisar. |
| MC-036 | Validar colecciones y forma de los documentos en /api/db | RND | 0.13 | MCP-02 | Aprobada por Mathias el 11 dic para la 0.13.  |
| MC-040.1 | Añadir tipos, build y pruebas sin servidor al CI | RND | 0.13 | RND-05 | Aprobada por Mathias el 11 dic para la 0.13.  |
| MC-050 | Comprobar que los importadores de C# compilan en Unity 6 | INT | 0.13 | INT-01 | Aprobada por Mathias el 11 dic para la 0.13.  |

## Se suma

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-005 | Alinear las 16 versiones importadas en StellarCode con la numeración nueva | RND | 0.13 | — | Si StellarCode tiene importadas las versiones 1.x, renombrarlas a 0.x. |
| MC-007 | Corregir CLAUDE.md donde ya no coincide con el código | RND | 0.14 | — | Riesgo «dependencia de una sola persona»: documentar antes de la beta. |
| MC-023 | Rellenar el correo al invitar desde una solicitud de acceso | UI | 0.14 | 0.14 «invitaciones revisadas» |  |
| MC-062 | Quitar la carrera de la prueba de historial | RND | 0.14 | RND-05 |  |
| MC-064 | Probar el terreno en el navegador | RND | 0.14 | RND-04 | Pruebas del terreno en el navegador. |
| MC-064.1 | Probar relieve y pinceles | RND | 0.14 | RND-04 |  |
| MC-064.2 | Probar terreno procedural, zonas y vegetación | RND | 0.14 | RND-04 |  |
| MC-064.3 | Probar agua y caminos | RND | 0.14 | RND-04 |  |
| MC-065 | Probar techos, puertas automáticas y trampillas | RND | 0.14 | RND-04 |  |
| MC-066 | Probar capas, ordenar, menú contextual, atajos y plano 2D | RND | 0.14 | RND-04 |  |
| MC-069 | Silenciar el ruido de setPointerCapture en la consola | RND | 0.14 | — |  |
| MC-081 | Generar el GLB de los personajes que crea la IA | PER | 0.14 | — | Encaja con «varias cosas fallan fuera del mapa». |
| MC-093 | Poner al día PLAN_RUST con lo hecho y lo que queda | RND | 0.14 | — |  |
| MC-022.3 | Mostrar los ajustes en caliente en el panel de Administración | UI | 0.16 | — | Ajustes en caliente en el panel de Administración. |
| MC-106 | Pulir el dibujo de las escaleras | CON | 0.17 | — |  |
| MC-052 | Exportar personajes colocados en un mapa con esqueleto, animaciones y color | PER | 0.22 | PER-09 | Personajes colocados en un mapa salen sin esqueleto ni color (por confirmar). |
| MC-056 | Unificar los textos de ejes de la exportación | INT | 0.22 | — |  |
| MC-058 | Revisar los problemas de escaleras que siguen del informe 3 | INT | 0.22 | — |  |
| MC-082 | Revisar un juego entero antes de exportarlo | POI | 0.22 | — |  |
| MC-061 | Investigar el fallo intermitente de Caminar en la escalera v2 | CAM | 0.23 | PER-11 | Caminar (primera persona). |
| MC-104 | Ampliar los personajes: tercera persona, VRM y caras | PER | 0.23 / 1.x | PER-11 |  |
| MC-103 | Compartir juegos y carpetas con personas | UI | 0.26 | — | Encaja con el tema Compartir. |
| MC-068 | Acelerar la primera textura de suelo del motor | RND | 0.27 | — |  |
| MC-101.3 | Hacer que el MCP lea solo lo necesario | MCP | 0.27 | — |  |
| MC-105.1 | Empaquetar three con npm en el editor | RND | 0.27 | RND-01 | Va con MC-067. |

## Propuesta

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-010 | Dejar que un lector salga de un mapa compartido | RND | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14, junto con la revisión de roles. |
| MC-011 | Mostrar al lector solo las acciones que puede hacer | UI | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-013 | Preguntar el permiso de exportar en todas las descargas | RND | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-014 | Hacer coherente lo que el asistente y el MCP permiten a un lector | MCP | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-015 | Poner regla de sección a las lecturas del asistente | RND | 0.13 o 0.14 | — | Bajo; puede esperar a después de la 0.14. |
| MC-016 | Ampliar el modelo de permisos con los accesos que hoy no se pueden dar | RND | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14 si los 5 de la alfa van a compartir mapas. |
| MC-016.1 | Añadir el nivel «ninguno» a la sección Mapas | RND | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-016.2 | Separar «publicar plantilla» de Biblioteca:publicar | RND | 0.13 o 0.14 | — | Puede esperar. |
| MC-016.3 | Separar exportar de importar | RND | 0.13 o 0.14 | — | Puede esperar. |
| MC-017 | Dar al admin acceso de soporte a mapas ajenos y transferir el dueño | RND | 0.13 o 0.14 | 0.14 «roles revisados» | Recomiendo 0.14: soporte a los testers sin tocar la base. |
| MC-019 | Permitir tokens personales con alcance limitado | RND | 0.13 o 0.14 | — | Puede esperar a la 0.25 (MCP 2.0). |
| MC-020 | Probar la matriz de permisos por rol, acción por acción | RND | 0.13 o 0.14 | RND-05 | Recomiendo 0.14, junto con RND-05. |
| MC-021 | Correr las pruebas de OAuth, clientes MCP y sesiones en CI | RND | 0.13 o 0.14 | RND-05 | Recomiendo 0.14. |
| MC-022.4 | Incluir despliegues y respaldos en estado_servidor | MCP | 0.13 o 0.14 | — | Va con los respaldos (MC-031). |
| MC-032 | Detectar conflictos al guardar en lugar de que gane la última escritura | RND | 0.13 o 0.14 | 0.13 «datos que no se rompen» | Recomiendo 0.14 (L); en la 0.13 basta MC-030 y MC-033. |
| MC-032.1 | Aceptar If-Match por documento en /api/db y responder 409 | RND | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-032.2 | Manejar el 409 en el editor | RND | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-032.3 | Decidir y aplicar X-OO-Mapas en la nube | RND | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-032.4 | Probar dos pestañas y MCP + editor sobre el mismo objeto | RND | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-034 | Podar el historial del servidor con una retención definida | RND | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-035 | Purgar la papelera de objetos de forma programada | RND | 0.13 o 0.14 | — | Puede esperar. |
| MC-037 | Fijar un tope de gasto de la IA por defecto | MCP | 0.13 o 0.14 | — | Recomiendo 0.14, antes de la alfa: hoy el tope de gasto por defecto es 0 (sin límite). |
| MC-040 | Correr tipos, build y pruebas en cada PR | RND | 0.13 o 0.14 | RND-05 | El oficial pide motor y MCP en cada PR; falta tipos, build y Python. Recomiendo 0.13 para lo sin servidor. |
| MC-040.2 | Correr las pruebas de servidor con Postgres en CI | RND | 0.13 o 0.14 | RND-05 | Recomiendo 0.14. |
| MC-040.3 | Correr las pruebas de navegador clave en CI | RND | 0.13 o 0.14 | RND-04 | Recomiendo 0.14, con la auditoría visual. |
| MC-051 | Verificar la cuarta exportación del castillo en Unity | INT | 0.13 o 0.14 | 0.22 «escenas grandes probadas» | Recomiendo 0.14, junto con MC-050. |
| MC-053 | Usar colorDeVertices en el importador de mapas | INT | 0.13 o 0.14 | TEX-09 | Recomiendo 0.14. |
| MC-055 | Dar rampa de colisión a las escaleras viejas al exportar | INT | 0.13 o 0.14 | — | Recomiendo 0.14. |
| MC-059 | Compilar los importadores de C# en CI | INT | 0.13 o 0.14 | RND-05 | Recomiendo 0.14. |
| MC-059.1 | Compilar con stubs de UnityEngine y dotnet | INT | 0.13 o 0.14 | RND-05 | Recomiendo 0.14. |
| MC-059.2 | Añadir el workflow de compilación de C# | INT | 0.13 o 0.14 | RND-05 | Recomiendo 0.14. |

## Después de la 1.0

| ID | Tarea | Área | Versión | Referencia oficial | Nota |
|---|---|---|---|---|---|
| MC-104.3 | Añadir mezclas de forma de la cara | PER | 1.2 | PER-12 |  |
| MC-102 | Completar los juegos: recursos comunes, versiones y publicar | POI | 1.3 | — |  |
| MC-102.1 | Mostrar «Del juego» en el catálogo y no duplicar recursos comunes | BIB | 1.3 | — |  |
| MC-102.2 | Guardar versiones y publicar un juego | POI | 1.3 | — |  |
| MC-100 | Continuar el plan de Rust (fases 2–6) | RND | 1.x | — | Plan de Rust: no está en el oficial. |
| MC-100.1 | Poner la puerta delante del tráfico en modo sombra | RND | 1.x | — |  |
| MC-100.2 | Llevar las gemelas de cálculo a nucleo | RND | 1.x | — |  |
| MC-100.3 | Pasar /api/db y el historial a Rust | RND | 1.x | — |  |
| MC-100.4 | Retirar de Python lo que ya pasó a Rust | RND | 1.x | — |  |
| MC-104.2 | Exportar personajes a VRM | PER | 1.x | — |  |
| MC-105 | Pasar three.js a módulos y subir de versión | RND | 1.x | — |  |
| MC-105.2 | Migrar a la versión actual de three | RND | 1.x | — |  |

