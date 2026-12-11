# Roadmap hacia Map Creator 1.0

> **Anexo técnico (2026-12-10).** La referencia es [ROADMAP_OFICIAL.md](../ROADMAP_OFICIAL.md). Este documento queda como material de la auditoría técnica: sus versiones, fechas y su propuesta de numeración (1.12 → 0.13) están reemplazadas por las del oficial (1.12 → 0.12, lanzamientos quincenales). Dónde va cada tarea MC-* en el oficial: [CRUCE.md](../CRUCE.md).

- **Numeración:** usa la de [VERSIONADO.md](VERSIONADO.md). La actual 1.12.0 pasa a ser **0.13.0** si se aprueba; si no, sumar 1 a la major mentalmente.
- **Orden de prioridad:**
  1. estabilidad y permisos;
  2. herramientas rotas;
  3. herramientas que faltan;
  4. pulido.
- **Tareas:** cada ID está en [BACKLOG.md](BACKLOG.md).
- **Patches:** entre minors pueden salir patches (0.x.y) con lo que esté listo; la minor se cierra con su criterio de salida.

| Versión | Objetivo | Criterio de salida | Tareas (P0 en negrita) | Depende de |
|---|---|---|---|---|
| **0.14.0** | Ordenar las versiones y las pruebas antes de cambiar nada más | Novedades refleja lo publicado (PR 86–89). Versionado 0.x aplicado y aceptado por CI. Tag por versión. El arnés de pruebas no da fallos falsos. CLAUDE.md al día | MC-001, **MC-002**, MC-003, **MC-004**, MC-005, MC-006, MC-007 | Aprobar VERSIONADO.md |
| **0.15.0** | Permisos y accesos: lo que se ve funciona, lo que se da se cumple | Matriz de permisos por rol en CI sin fallos. MC-010…014 cerrados. Accesos que faltan disponibles. Borrar un usuario no borra el trabajo ajeno. OAuth y sesiones probados en CI. CI corre tipos y pruebas en cada PR | **MC-010**, **MC-011**, **MC-012**, **MC-013**, **MC-014**, MC-015, **MC-016** (.1–.3), **MC-017**, **MC-018**, MC-019, **MC-020**, **MC-021**, MC-022 (.1–.3, en progreso), MC-023, **MC-040** (.1–.3) | 0.14 (MC-006 para que las pruebas sean fiables) |
| **0.16.0** | Datos seguros: nada se pierde ni se pisa en silencio | Conflictos detectados con aviso (dos pestañas y MCP + editor). Cerrar el editor no pierde cambios. Un 400 no corta el guardado. Respaldo diario fuera del VPS con simulacro de restauración. Historial podado. Tope de gasto de la IA | **MC-030**, **MC-031** (.1–.4), **MC-032** (.1–.4), **MC-033**, MC-034, MC-035, MC-036, **MC-037**, MC-022.4 | 0.15 (CI para las pruebas de guardado) |
| **0.17.0** | Unity confiable, verificado en Unity | Importadores compilan en Unity 6. Castillo real sin espejo y con `BarraVida`. Personajes en mapas con piel, color y animación. Escaleras viejas con colisión. Textos de ejes coherentes | **MC-050**, **MC-051**, **MC-052**, **MC-053**, MC-054, **MC-055**, MC-056, MC-057 (.1–.2), MC-058, MC-059 (.1–.2), MC-060 | 0.14 (Mathias necesita Unity para MC-050/051); puede ir en paralelo con 0.16 |
| **0.18.0** | Herramientas con fallos y las pruebas que faltan en el núcleo | Terreno, techos, puertas automáticas y trampillas con prueba de navegador. Chat del editor que edita assets en vez de duplicar. three servido desde Map Creator. Ninguna prueba intermitente | MC-061, MC-062, MC-063, **MC-064** (.1–.3), **MC-065**, MC-066, MC-067, MC-068, MC-069, MC-070 (.1–.2, en progreso) | 0.15 (CI de navegador, MC-040.3) |
| **0.19.0** | Lo que falta del núcleo | Modelos de la biblioteca actualizables en los mapas. `revisar_juego`. Personajes de la IA colocables. Rendimiento medido con el mapa real | MC-080 (.1–.2), MC-081, MC-082, MC-083 | 0.16 (conflictos antes de actualizar copias en lote) |
| **0.20.0 → 1.0.0-rc.1 → 1.0.0** | Pulido y candidata | Ronda con los usuarios de la beta triada. Errores visibles en un sitio. Guía de primeros pasos. PLAN_RUST al día. Definition of 1.0 cumplida. rc 7 días sin críticos ni altos → **1.0.0** | **MC-090**, **MC-091**, **MC-092**, MC-093, **MC-094** | Todas las anteriores (todo P0 cerrado) |
| **1.1.0+** (post-1.0) | Escalar y ampliar | Según se priorice después del 1.0 | MC-100 (Rust fases 2–6, .1–.4), MC-101 (cambios en vivo, .1–.3), MC-102 (juegos completos), MC-103 (compartir juegos y carpetas), MC-104 (personajes: tercera persona, VRM, caras), MC-105 (three en módulos), MC-106 (pulido de escaleras) | 1.0.0 |

## Notas

- **Camino crítico al 1.0:** 0.14 → 0.15 → 0.16 → 0.20. Las minors 0.17 a 0.19 pueden ir en paralelo con 0.16 si hay más de un agente, porque tocan áreas distintas (Unity, editor y biblioteca).
  - 0.17 necesita a Mathias con Unity para MC-050 y MC-051.
- **Lo que ya está en curso entra donde corresponde, sin rehacerlo:**
  - MCP de administración (MC-022) en 0.15;
  - catálogo v2 (MC-070) en 0.18.
- **Las tareas «por confirmar» pueden cambiar de versión** según las respuestas de [PREGUNTAS.md](PREGUNTAS.md). Las más influyentes:
  - qué accesos faltan (MC-016);
  - si los enemigos son personajes (MC-052);
  - si Godot es destino del 1.0 (MC-060).
- **Esfuerzo aproximado hasta 1.0** (sin post-1.0): unas 3 tareas S, 2 M y 1 L por minor después de la 0.14. No hay fechas porque no hay responsables asignados todavía.
