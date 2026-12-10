# Encargo de Mathias: MCP completo de map-creator (estilo Saldo Vivo)

Contexto que ya sé: map-creator YA tiene un MCP en api/app/mcp_servidor.py (Streamable HTTP en /mcp, sin estado, ~45 herramientas, token personal Bearer mc_…). No lo rehagas desde cero: evoluciónalo. Referencia de OAuth y estilo: ~/finances (Saldo Vivo, Next.js), cuyo MCP se conecta en claude.ai como conector con OAuth.

Objetivo: que Claude pueda ver, crear y editar mapas y assets desde el conector, sin tocar la UI. Herramientas en español tipo verbo_objeto (listar_, ver_, crear_, editar_, borrar_).

## FASE 0 — Descubrimiento (sin código del MCP todavía)
1. Examina todo: modelos (mapa, capa, objeto, forma, asset, grupo, pieza/instancia), servicios, endpoints, comandos del editor, undo/redo, validaciones y persistencia.
2. Escribe docs/mcp/inventario.md:
   - entidades: campos, relaciones, cómo se guardan;
   - cada acción del editor: qué hace, parámetros, dónde vive, si pasa por undo y si valida;
   - registro de operaciones de modelado por categoría;
   - problemas: duplicados, lógica que solo vive en la UI o en el motor del navegador, acciones sin undo, formas sin vértices, etc.
3. Propón el catálogo de herramientas (qué hay, qué se renombra, qué es nuevo) y el plan de OAuth. Avísame y PARA: Mathias aprueba antes de implementar.

## FASE 1 — Capa de servicio compartida
- Lógica que solo vive en la UI se extrae a servicios o comandos que usan la UI y el MCP. El MCP nunca escribe directo en la base ni duplica lógica.
- Registro de operaciones (nombre, descripción, esquema JSON y handler) que usan la UI y el MCP. Las operaciones nuevas aparecen solas en el MCP.

## FASE 2 — Herramientas
Lectura:
- listar_mapas (paginado, búsqueda)
- ver_mapa (resumen|completo)
- ver_objeto (vértices, transformación, propiedades)
- listar_assets (paginado y con filtros, aguanta miles)
- ver_asset (piezas, si es pieza o prefab, cuántas instancias)
- renderizar_mapa y renderizar_asset (PNG)
- listar_operaciones

Escritura:
- crear, editar, duplicar y borrar mapa
- crear, editar y borrar capa
- colocar_asset
- crear_objeto (polígono o primitiva paramétrica)
- editar_objetos en lote (ancla, valores relativos +20)
- editar_vertices (mover, agregar en arista, borrar)
- agrupar y desagrupar
- crear_asset_desde_seleccion
- editar_asset, aplicar_override_a_prefab, revertir_instancia y desvincular_instancia
- aplicar_operaciones atómico
- deshacer y ver_historial

## FASE 3 — Seguridad
- dry_run en todas las escrituras.
- Papelera con restaurar_papelera.
- Punto de historial "MCP" por lote.
- if_version para la concurrencia.
- Mismos validadores que la UI, con errores claros.
- Unidades explícitas (metros, grados).
- Respuestas compactas.
- Respetar los permisos por sección del panel de administración, y registrar en el registro de actividad.

## FASE 4 — Pruebas y entrega
Tests de integración por herramienta, con estos escenarios:
1. +20 m solo a la derecha en 3 objetos.
2. Rectángulo → polígono de 5 puntos, moviendo el punto nuevo.
3. Prefab que actualiza las instancias menos las que tienen override.
4. Lote de 15 operaciones que falla en la 10 y no aplica nada.
5. Deshacer desde la UI lo hecho por el MCP.

Documentación en docs/mcp/herramientas.md, con un ejemplo por herramienta. URL lista para agregarla como conector en claude.ai.

Criterio de terminado: conectar el MCP en Claude y, desde ahí, listar, renderizar, crear un mapa con assets, editar vértices y objetos en lote, crear un prefab y deshacer todo.

Coordinación:
- El agente "construccion" está haciendo la edición (escalado por lado, vértices, grupos, prefabs) en la rama edicion. Lo de geometría y prefabs del MCP debe usar lo que él construya: lee su rama y docs/AUDITORIA_EDICION.md y no dupliques.
- Rama nueva desde origin/main: mcp.
- Nada de la API real de Claude en pruebas. No hagas merge ni publiques.
