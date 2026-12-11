# Versionado propuesto y Definition of 1.0

> **Anexo técnico (2026-12-10).** La referencia es [ROADMAP_OFICIAL.md](../ROADMAP_OFICIAL.md). Este documento queda como material de la auditoría técnica: sus versiones, fechas y su propuesta de numeración (1.12 → 0.13) están reemplazadas por las del oficial (1.12 → 0.12, lanzamientos quincenales). Dónde va cada tarea MC-* en el oficial: [CRUCE.md](../CRUCE.md).

Es una propuesta para que Mathias la apruebe: todavía no se cambió nada (ni el CHANGELOG, ni scripts, ni tags).

## 1. Problema de hoy

- **Numeración:** se publicaron 16 versiones «1.x» en siete días (1.0.0 el 4-12, 1.12.0 el 10-12).
  - `1.` promete estabilidad que el producto todavía no tiene (ver [ESTADO.md](ESTADO.md)).
  - Cada PR a production sube la minor casi siempre, así que la minor ya no distingue «un bloque terminado» de «un arreglo».
- **Desfase:** producción ya lleva los PR 86–89 bajo «1.12.0» (MC-001).
- **Sin tags:** no hay tags de git, así que no se puede volver a una versión por su nombre.

## 2. Propuesta: volver a 0.x con SemVer

**Renumerar la historia una sola vez:** `1.N.p → 0.(N+1).p`. Así 1.0.0 pasa a 0.1.0, 1.0.1 a 0.1.1, 1.3.1 a 0.4.1 y 1.12.0 (la actual) a **0.13.0**.
- Se elige 0.13 y no 0.12 para no tener 0.0.x: con 0.12, 1.0.0 tendría que ser 0.0.0.
- La siguiente versión es **0.14.0**. El orden y la distancia entre versiones se conservan.

| Nivel | Cuándo | Ejemplos |
|---|---|---|
| **MINOR 0.x.0** | Se cierra un bloque de funcionalidad o una fase del roadmap, con su criterio de salida cumplido | 0.15.0 «Permisos y accesos», 0.17.0 «Unity confiable» |
| **PATCH 0.x.y** | Correcciones y mejoras pequeñas que salen sin esperar a la minor. Nada que obligue al usuario a cambiar cómo trabaja | Arreglo de un 403, un texto, una prueba, un botón que no debía verse |
| **MAJOR 1.0.0** | Se cumple toda la Definition of 1.0 (sección 4) | — |
| **Pre-release** | Candidata antes de 1.0: `1.0.0-rc.N` | Ver MC-094 |

**Después de 1.0:** SemVer estricto.
- Major solo si algo obliga al usuario o a su proyecto de Unity a cambiar. Ejemplo: el cambio de ejes del PR 89 habría sido major.
- Minor para lo nuevo; patch para arreglos.

### Pros y contras

| | Pros | Contras |
|---|---|---|
| Producto | 1.0 vuelve a significar «estable, para usuarios fuera de la beta». La beta queda claramente marcada como 0.x | Baja el número que ya se vio; hay que explicarlo una vez |
| Tags | No hay ninguno: el cambio no rompe nada. Se crean desde la 0.14.0 (MC-004) | Si se quieren tags históricos, hay que crearlos sobre los merges de production con el número nuevo |
| Builds y CI | La imagen lee CHANGELOG.md: no hay número fijo en el código | `novedades.mjs comprobar` y `version.yml` exigen que la versión suba y que el historial baje. Hace falta una regla de una vez (MC-002), si no el primer PR a production con 0.14.0 se bloquea |
| Novedades | El aviso «Hay novedades» compara por igualdad (`novedades_vista !== version`): con 0.14.0 sale una vez, y es el sitio para explicar el cambio | La página muestra el historial renumerado. Quien recuerde «1.12» lo verá como 0.13.0, así que conviene nombrar la equivalencia en la entrada |
| `/api/salud` | Sale solo del CHANGELOG: cambia sin tocar código | Si algo externo (panel de infraestructura, monitoreo) compara versiones como números, verá que «bajó». **Por confirmar** |
| Usuarios de la beta | Se les comunica en Novedades que siguen en beta hasta 1.0 | Pueden pensar que es un retroceso; mitigar con el texto de la entrada |
| StellarCode (16 versiones importadas) | Una tabla de equivalencias basta | Hay que renombrarlas o anotarlas (MC-005). El reporte automático todavía no tiene la API configurada, así que no hay nada más que romper |

**Alternativa sin renumerar:** congelar la serie 1.x y llamar «2.0» al estable. Es más simple técnicamente (no toca scripts), pero deja la contradicción de un «1.x» que fue beta y un 2.0 que es el primer estable. **Recomendación: renumerar a 0.x.** El costo es de una vez: MC-002, MC-003 y MC-005, todas S.

## 3. Cadencia

**Patches rápidos (0.x.y):** salen en cuanto están, varias veces por semana si hace falta.
- Bugs de permisos con arreglo acotado (MC-010, 011, 012, 015).
- Errores que bloquean el trabajo, como un 400 que corta el guardado (MC-033).
- Arreglos de exportación verificados en Unity, textos, pruebas y documentación.
- Regla: no cambia el formato de datos guardados ni el de exportación, y no añade pantallas nuevas.

**Minor (0.x.0):** al cerrar cada fila del [ROADMAP.md](ROADMAP.md), con su criterio de salida.
- Cambios de modelo de datos o migraciones grandes: conflictos de guardado, nuevos niveles de permiso.
- Cambios en el formato del `.unitypackage` o del manifiesto, y features nuevas.
- La minor lleva una entrada de Novedades que cuenta el bloque entero.

**Reglas comunes:**
- Cada publicación hace su PR a production con su CHANGELOG, su tag (MC-004) y el respaldo previo, como hoy.
- Una minor no sale con un P0 de su bloque abierto. Un patch no se retrasa por la minor.

## 4. Definition of 1.0

Map Creator es 1.0 cuando se cumplen **todos** estos criterios, cada uno verificable:

### Permisos y accesos
1. Existe una matriz de acción × rol × nivel (admin, editor, lector y cada sección), y una prueba de API y navegador la recorre entera en CI sin fallos (MC-020).
2. Ningún botón visible para un rol falla por permisos, y nada que el servidor permita queda sin UI (MC-010, 011, 014).
3. Ninguna vía da más de lo concedido: importar exige mapas (MC-012) y toda descarga pregunta exportar (MC-013).
4. Los accesos que Mathias necesita conceder se pueden conceder y quitar (MC-016, 017; lista a confirmar).
5. OAuth, clientes MCP y sesiones pasan sus pruebas en CI (MC-021).

### Cero bugs críticos o bloqueantes
6. No hay ningún bug crítico ni alto abierto, y ningún P0 pendiente.
7. La ronda de prueba con los usuarios de la beta queda triada (MC-090) y la candidata `1.0.0-rc` pasa 7 días en producción sin bugs críticos ni altos nuevos (MC-094).

### Herramientas core estables
8. Las herramientas core tienen prueba de navegador en CI y pasan 10 veces seguidas sin fallos intermitentes. Son core porque sin ellas no se arma un nivel de FPS para Unity:
   - **paredes y puntos de pared, puertas y ventanas, pisos y recintos, techos, escaleras:** son la estructura del nivel;
   - **edición (mover, escalar, editar puntos, grupos, capas, deshacer):** cualquier corrección pasa por ahí;
   - **terreno con relieve y laderas:** el exterior del nivel;
   - **catálogo, piezas y modelos de la biblioteca:** el contenido;
   - **revisor de la obra:** evita llevar a Unity un nivel roto;
   - **Caminar:** es la prueba de jugabilidad dentro del editor;
   - **exportar a Unity:** es el destino;
   - **compartir mapas y el asistente con sus herramientas de construir:** son cómo trabaja hoy Mathias.
   - Fuera del core para 1.0 (útiles, pero no bloquean): Caminar vivo, efectos, utilizables, personajes, juegos, Godot, FBX y OBJ sueltos.
   - Pruebas que faltan para cumplirlo: MC-064 y MC-065. MC-066 (capas, menú contextual, atajos) es P1.

### Exportación a Unity confiable
9. Los importadores C# compilan en Unity 6 (URP) sin errores ni avisos nuevos (MC-050), y CI lo vigila o se verifica a mano en cada minor (MC-059).
10. El castillo real se importa sin espejo, con los enemigos con `BarraVida` apagada, colisiones caminables, puertas con sus datos y avisos útiles (MC-051).
11. Los personajes colocados en un mapa llegan con piel, color y animaciones (MC-052, 053), y las escaleras viejas tienen colisión (MC-055).

### Guardado, versiones y recuperación sin pérdida de datos
12. Dos personas o pestañas que tocan lo mismo reciben un aviso de conflicto: nada se pisa en silencio (MC-032).
13. Cerrar o recargar el editor con cambios pendientes no los pierde (MC-030), y un error de un documento no corta el resto (MC-033).
14. Hay respaldo diario de la base y de los archivos fuera del VPS, con un simulacro de restauración hecho y documentado (MC-031).
15. Borrar un usuario no borra el trabajo de otros (MC-018).

### Operación
16. CI corre tipos, build y pruebas de servidor y navegador en cada PR (MC-040).
17. Hay un tope de gasto de la IA definido en producción (MC-037), y los errores del servidor y del navegador se ven en un solo sitio (MC-091).
18. Las versiones siguen este documento, con tag por versión (MC-002, 004), y existe una guía de primeros pasos (MC-092).
