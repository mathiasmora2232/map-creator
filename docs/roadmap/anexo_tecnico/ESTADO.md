# Estado de Map Creator (2026-12-10)

> **Anexo técnico (2026-12-10).** La referencia es [ROADMAP_OFICIAL.md](../ROADMAP_OFICIAL.md). Este documento queda como material de la auditoría técnica: sus versiones, fechas y su propuesta de numeración (1.12 → 0.13) están reemplazadas por las del oficial (1.12 → 0.12, lanzamientos quincenales). Dónde va cada tarea MC-* en el oficial: [CRUCE.md](../CRUCE.md).

**Versión:** 1.12.0 según el CHANGELOG, beta cerrada.
- Producción (`bc1f36e`) es igual a `main` (`9c05bd2`) y ya lleva los PR 86–89, pero no tienen entrada en Novedades (MC-001).
- No hay tags de git.
- Las 16 versiones (1.0.0 → 1.12.0) salieron entre el 4 y el 10 de diciembre: el número no dice nada de la madurez del producto.

**Cómo se comprobó:**
- Lectura del repo completo por áreas.
- Una instancia local de `main` con la base, el motor de Rust y el Claude falso.
- 23 pruebas de servidor, unas 30 de navegador, `cargo test`, `clippy` y `fmt` en los tres crates, y `npm run tipos`.
- Lo que no se pudo verificar queda «por confirmar» en [PREGUNTAS.md](PREGUNTAS.md).

## Qué funciona

- **Las pruebas pasan:**
  - las del MCP: `prueba_mcp` 104, completo, operaciones, auditoría 2;
  - permisos: admin 53, MCP 33, enlaces 22, acceso 17, catálogo 32;
  - asistente 94, piezas 42, personajes 55, juegos 44, creador 22;
  - Rust: `nucleo` 121, servidor 13, motor 13.
  - Las fallidas lo fueron por el entorno o por el arnés de pruebas, no por la app.
- **Editor:** funcionan paredes y puntos de pared, puertas y ventanas con estilo, recintos, escalera v2, balcones, revisor de la obra, caja de escalado, editar puntos, deformar, grupos, deshacer, piezas, efectos y utilizables, Caminar y Caminar vivo, minimapa y etiquetas.
  - Rendimiento: 558 objetos, 4,5 s de carga, 26 ms por cuadro, 17 draw calls.
- **Exportación:** GLB, FBX y OBJ funcionan.
  - El `.unitypackage` pasa sus 34 comprobaciones: texturas, ejes sin espejo, barra de vida, rampas, terreno, datos de juego, luces y avisos.
  - Los 13 puntos del primer informe de Unity están arreglados o con aviso.

## Qué funciona con fallos

| Área | Problema principal | Tareas |
|---|---|---|
| Permisos | Un lector no puede salir de un mapa compartido (403) y ve botones que fallan. Importando, un lector crea mapas. Algunas descargas no preguntan el permiso de exportar. Lo que el panel deja dar a un lector no coincide con lo que el servidor le permite | MC-010…015 |
| Guardado | En `/api/db` gana la última escritura, sin aviso. No hay aviso al cerrar con cambios sin guardar. Un 400 corta todo el guardado de la sesión | MC-030, 032, 033 |
| Respaldos | Solo un `pg_dump` al desplegar, en el mismo VPS. Los archivos (GLB, adjuntos, personajes) no se respaldan | MC-031 |
| Unity | Los importadores C# de los PR 88 y 89 nunca se han compilado. Los personajes colocados en un mapa probablemente salen sin animación ni color | MC-050…053 |
| Pruebas | El arnés no apaga el recorrido guiado (fallos falsos). CI no corre tipos ni pruebas de Python o navegador | MC-006, MC-040 |

## Qué está incompleto o falta

- **Accesos que no se pueden dar:**
  - Mapas no tiene nivel «ninguno»;
  - exportar e importar van juntos;
  - el admin no puede entrar a un mapa ajeno ni transferirlo, y borrar un usuario borra sus mapas compartidos;
  - los tokens personales no tienen alcance.
- **Otros huecos:**
  - modelos de la biblioteca que no se actualizan en los mapas;
  - `revisar_juego`;
  - exportar el juego entero como `.unitypackage`;
  - personajes de la IA sin GLB;
  - el chat del editor duplica assets en vez de versionarlos.
- **Sin pruebas propias:** terreno (pinceles, procedural, agua, caminos), techos, puertas automáticas, trampillas, menú contextual y atajos.
- **Rust:** las fases 2–6 de PLAN_RUST no han empezado. La puerta solo atiende `/api/salud` y Python creció a unas 24 000 líneas.

## En curso (otros agentes, sin commit)

- **`mcp-admin`:** MCP de administración `/mcp/admin` (MC-022).
- **`catalogo-mejorado`:** catálogo v2 y acabados PBR (MC-070).

## Conclusión

El producto es funcionalmente amplio y está bien probado en lo que tiene pruebas. Lo que lo separa de un 1.0 es otra cosa:
- permisos coherentes entre la UI y el servidor;
- que nunca se pierdan datos (conflictos, cierre del editor, respaldos);
- Unity verificado en Unity, no solo en las pruebas;
- un CI que lo vigile.

El plan está en [ROADMAP.md](ROADMAP.md).
