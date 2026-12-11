# Roadmap de Map Creator

**La referencia es [ROADMAP_OFICIAL.md](ROADMAP_OFICIAL.md)**, el de Mathias del 10 de diciembre de 2026, copiado tal cual. Va de la
0.13 (21 de diciembre de 2026) a la 1.0 (30 de agosto de 2027), con lanzamientos quincenales. Lo demás de esta carpeta lo complementa.

| Archivo | Qué es |
|---|---|
| [ROADMAP_OFICIAL.md](ROADMAP_OFICIAL.md) | Roadmap oficial: diagnóstico, versiones, backlog por áreas, beta, monetización y MCP |
| [VERSION_0.13.md](VERSION_0.13.md) | Lista concreta de la 0.13 «Datos que no se rompen», con IDs, esfuerzo y criterio de salida, incluidas las técnicas aprobadas el 11 dic |
| [CRUCE.md](CRUCE.md) · [cruce.csv](cruce.csv) | Dónde va cada tarea del anexo técnico (MC-*) en el oficial: área, versión y relación |
| [PROPUESTAS_0.13_0.14.md](PROPUESTAS_0.13_0.14.md) | Lo técnico que el oficial no cubre (permisos, respaldos, conflictos de guardado, CI e importadores de C#): 10 aprobadas para la 0.13, el resto **sin decidir** |
| [stellarcode_oficial.json](stellarcode_oficial.json) | El backlog oficial con los campos de `create_roadmap_task` (proyecto 9). **Sin cargar** |
| [anexo_tecnico/](anexo_tecnico/) | Auditoría técnica del 10 de diciembre: estado, backlog MC-* de 110 tareas y preguntas. Sus versiones y fechas quedan reemplazadas por las del oficial |

## Cambio de versión 1.12 → 0.12 (preparado en este PR, sin fusionar)

Tal como decide el oficial:

- **CHANGELOG:** la historia se renumera de 1.N.p a 0.N.p, con las mismas fechas y notas. Arriba va la **0.12.1** con lo publicado en
  los PR 86 a 93, que no tenía entrada: Novedades, publicar desde el MCP, personajes para Unity, tercera exportación de Unity, MCP de
  administración y catálogo mejorado.
- **Novedades y `/api/salud`:** leen el CHANGELOG, así que darán 0.12.1 sin tocar nada. El aviso «Hay novedades» sale una vez, porque
  compara por igualdad.
- **`scripts/novedades.mjs comprobar --base`:** acepta el paso de 1.x a 0.x **una sola vez**, solo si la base no tiene ninguna 0.x y
  el CHANGELOG nuevo trae su última versión renumerada con la misma fecha. Así, el PR a production no queda frenado por `version.yml`,
  y después de la 1.0 la excepción ya no vale.
- **`package.json`:** pasa de 2.0.0 a 0.12.1. `comprobar` exige que coincida con el CHANGELOG y el borrador lo actualiza. El motor
  conserva su número propio.
- **Docs:** `docs/VERSIONES.md` y `CLAUDE.md` explican la numeración 0.x.

Elegí 0.12.1 y no rehacer la 0.12.0 para no cambiar notas que ya se publicaron. Si Mathias prefiere que se llame 0.12.0, basta con
juntar las dos entradas.

## Mapeo a StellarCode (`stellarcode_oficial.json`)

- Contiene las 171 tareas del backlog oficial, más 10 bugs de la auditoría del 10 de diciembre (`AUD-01` a `AUD-10`), la tarea
  `P13-01` (grupos que se disuelven) y 2 subtareas de MCP-02. Estos IDs son **provisionales**, porque el oficial no les pone uno.
- También van las tareas del anexo que son de la 0.13: MC-004 y MC-031.1, que son entregables del oficial, y las 10 técnicas
  aprobadas el 11 de diciembre. Las propuestas sin decidir **no** van. En total son 196 tareas, 26 de ellas en la 0.13.
- Prioridad: P1 → high, P2 → medium, P3 → low. En los bugs de la auditoría: Crítico → critical, Alto → high, Medio → medium,
  Bajo → low.
- `sprint` es la versión del oficial (0.13 … 1.x).
- Fase: 50 Desarrollo (51 QA / UAT para RND-04 y RND-05).
- `story_points` solo en las tareas de la 0.13, que son las estimadas: S 1, M 3, L 8.
- `task_key` y `ref_externa` llevan el ID, así que cargarlo dos veces no duplica. No lleva `assigned_to`.

## Preguntas abiertas

1. La fila 0.13 nombra **«MC-02»**, que no es un ID del backlog oficial. ¿Es el bug n.º 2 de la lista del MCP, o MCP-02?
2. ¿Puedo usar los IDs provisionales `AUD-xx` y `P13-xx`, o prefieres darles uno de tu backlog?
3. Con las técnicas aprobadas, la 0.13 suma unos 29 días de trabajo de una persona y hay 10. [VERSION_0.13.md](VERSION_0.13.md)
   propone qué va primero y qué pasa a la 0.14 si no llega. ¿Te sirve ese orden?
4. Respaldos fuera del VPS (MC-031.3): ¿dónde los guardamos? Hace falta que elijas el destino y crees la credencial, y puede costar
   dinero.
5. La detección de conflictos al guardar (MC-032) quedó en la 0.14, como recomendé por su tamaño. ¿La quieres en la 0.13?
6. ¿0.12.1, o juntarla con la 0.12.0?
7. Necesito la lista de bugs del MCP (unos 20) para reproducir P13-01 y MCP-02.1.
