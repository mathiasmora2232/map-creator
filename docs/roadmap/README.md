# Roadmap hacia Map Creator 1.0

Análisis del 2026-12-10, solo documentos: no se cambiaron código, tags, versiones ni CHANGELOG, ni se crearon tareas en StellarCode.

| Archivo | Qué es |
|---|---|
| [ESTADO.md](ESTADO.md) | Estado real hoy, en una página |
| [VERSIONADO.md](VERSIONADO.md) | Propuesta de SemVer con paso a 0.x, cadencia y la Definition of 1.0 |
| [ROADMAP.md](ROADMAP.md) | Versiones desde la 0.14.0 hasta la 1.0.0 (y después), con objetivo, criterio de salida, tareas y dependencias |
| [BACKLOG.md](BACKLOG.md) | Las 110 tareas (MC-001…), por versión |
| [backlog.csv](backlog.csv) · [backlog.json](backlog.json) | El mismo backlog para importarlo |
| [stellarcode_tareas.json](stellarcode_tareas.json) | Las tareas con los campos de `create_roadmap_task` (proyecto 9, Map Creator), listas para cargar y **sin cargar** |
| [PREGUNTAS.md](PREGUNTAS.md) | Riesgos y preguntas abiertas para Mathias |

Mapeo a StellarCode:
- prioridad: P0 → critical, P1 → high, P2 → medium, P3 → low;
- esfuerzo → `story_points`: S 1, M 3, L 8, XL 13;
- `sprint` = versión destino;
- `ref_externa` y `task_key` = ID, así que cargarlo dos veces no duplica;
- fases: 50 Desarrollo, 51 QA / UAT, 52 Entrega y despliegue;
- sin `assigned_to`.
