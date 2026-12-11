# Propuestas técnicas para la 0.13 o la 0.14 (sin decidir)

El oficial no cubre estas tareas del anexo técnico. Quedan como **propuesta**: Mathias decide si entran en la 0.13, en la 0.14 o más
tarde. La columna «Recomiendo» es solo mi opinión.

**11 de diciembre:** Mathias aprobó para la 0.13 las que recomendé ahí: MC-030, MC-033, MC-036, MC-018, MC-012, MC-031.2, MC-031.3, MC-031.4, MC-040.1, MC-050. Están marcadas como «Aprobada: 0.13» y pasaron a [VERSION_0.13.md](VERSION_0.13.md). Las demás siguen sin decidir. Descripción y criterios de cada una en [anexo_tecnico/BACKLOG.md](anexo_tecnico/BACKLOG.md).

## Permisos y accesos

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-010 | Dejar que un lector salga de un mapa compartido | P0 | alta | S | 0.14 «roles revisados» | Recomiendo 0.14, junto con la revisión de roles. |
| MC-011 | Mostrar al lector solo las acciones que puede hacer | P0 | media | S | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-012 | Exigir mapas:editar al importar un mapa | P0 | media | S | 0.14 «roles revisados» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-013 | Preguntar el permiso de exportar en todas las descargas | P0 | media | S | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-014 | Hacer coherente lo que el asistente y el MCP permiten a un lector | P0 | media | M | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-015 | Poner regla de sección a las lecturas del asistente | P3 | baja | S | — | Bajo; puede esperar a después de la 0.14. |
| MC-016 | Ampliar el modelo de permisos con los accesos que hoy no se pueden dar | P0 | — | L | 0.14 «roles revisados» | Recomiendo 0.14 si los 5 de la alfa van a compartir mapas. |
| MC-016.1 | Añadir el nivel «ninguno» a la sección Mapas | P0 | — | M | 0.14 «roles revisados» | Recomiendo 0.14. |
| MC-016.2 | Separar «publicar plantilla» de Biblioteca:publicar | P2 | — | S | — | Puede esperar. |
| MC-016.3 | Separar exportar de importar | P2 | — | M | — | Puede esperar. |
| MC-017 | Dar al admin acceso de soporte a mapas ajenos y transferir el dueño | P0 | — | M | 0.14 «roles revisados» | Recomiendo 0.14: soporte a los testers sin tocar la base. |
| MC-018 | Evitar que borrar un usuario borre los mapas compartidos con otros | P0 | alta | M | 0.13 «datos que no se rompen» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-019 | Permitir tokens personales con alcance limitado | P2 | — | M | — | Puede esperar a la 0.25 (MCP 2.0). |
| MC-020 | Probar la matriz de permisos por rol, acción por acción | P0 | — | M | RND-05 | Recomiendo 0.14, junto con RND-05. |
| MC-021 | Correr las pruebas de OAuth, clientes MCP y sesiones en CI | P0 | — | M | RND-05 | Recomiendo 0.14. |

## Respaldos

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-031.2 | Respaldar el volumen de archivos | P0 | — | M | 0.13 «respaldo diario» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-031.3 | Copiar los respaldos fuera del VPS | P0 | — | M | 0.13 «respaldo diario» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-031.4 | Probar la restauración y documentarla | P0 | — | S | 0.13 «respaldo diario» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-022.4 | Incluir despliegues y respaldos en estado_servidor | P2 | — | S | — | Va con los respaldos (MC-031). |

## Conflictos y errores al guardar

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-030 | Avisar al cerrar el editor con cambios sin guardar y no perderlos | P0 | alta | M | 0.13 «datos que no se rompen» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-033 | Que un error 400 no corte todo el guardado de la sesión | P0 | media | S | 0.13 «datos que no se rompen» | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-032 | Detectar conflictos al guardar en lugar de que gane la última escritura | P0 | alta | L | 0.13 «datos que no se rompen» | Recomiendo 0.14 (L); en la 0.13 basta MC-030 y MC-033. |
| MC-032.1 | Aceptar If-Match por documento en /api/db y responder 409 | P0 | alta | M | — | Recomiendo 0.14. |
| MC-032.2 | Manejar el 409 en el editor | P0 | alta | M | — | Recomiendo 0.14. |
| MC-032.3 | Decidir y aplicar X-OO-Mapas en la nube | P2 | — | S | — | Recomiendo 0.14. |
| MC-032.4 | Probar dos pestañas y MCP + editor sobre el mismo objeto | P0 | — | S | — | Recomiendo 0.14. |
| MC-034 | Podar el historial del servidor con una retención definida | P1 | — | S | — | Recomiendo 0.14. |
| MC-035 | Purgar la papelera de objetos de forma programada | P3 | — | S | — | Puede esperar. |
| MC-036 | Validar colecciones y forma de los documentos en /api/db | P1 | — | M | MCP-02 | **Aprobada: 0.13** (ver VERSION_0.13.md) |

## CI (pruebas en cada PR)

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-040 | Correr tipos, build y pruebas en cada PR | P0 | — | L | RND-05 | El oficial pide motor y MCP en cada PR; falta tipos, build y Python. Recomiendo 0.13 para lo sin servidor. |
| MC-040.1 | Añadir tipos, build y pruebas sin servidor al CI | P0 | — | S | RND-05 | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-040.2 | Correr las pruebas de servidor con Postgres en CI | P0 | — | M | RND-05 | Recomiendo 0.14. |
| MC-040.3 | Correr las pruebas de navegador clave en CI | P1 | — | M | RND-04 | Recomiendo 0.14, con la auditoría visual. |

## Unity: importadores de C# sin compilar

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-050 | Comprobar que los importadores de C# compilan en Unity 6 | P0 | — | S | INT-01 | **Aprobada: 0.13** (ver VERSION_0.13.md) |
| MC-051 | Verificar la cuarta exportación del castillo en Unity | P0 | — | S | 0.22 «escenas grandes probadas» | Recomiendo 0.14, junto con MC-050. |
| MC-053 | Usar colorDeVertices en el importador de mapas | P0 | media | S | TEX-09 | Recomiendo 0.14. |
| MC-055 | Dar rampa de colisión a las escaleras viejas al exportar | P0 | media | S | — | Recomiendo 0.14. |
| MC-059 | Compilar los importadores de C# en CI | P2 | — | L | RND-05 | Recomiendo 0.14. |
| MC-059.1 | Compilar con stubs de UnityEngine y dotnet | P2 | — | M | RND-05 | Recomiendo 0.14. |
| MC-059.2 | Añadir el workflow de compilación de C# | P2 | — | S | RND-05 | Recomiendo 0.14. |

## Gasto de la IA

| ID | Tarea | Prioridad (anexo) | Severidad | Esfuerzo | Toca con | Recomiendo |
|---|---|---|---|---|---|---|
| MC-037 | Fijar un tope de gasto de la IA por defecto | P0 | — | S | — | Recomiendo 0.14, antes de la alfa: hoy el tope de gasto por defecto es 0 (sin límite). |

