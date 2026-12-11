# Riesgos y preguntas abiertas para Mathias

> **Anexo técnico (2026-12-10).** La referencia es [ROADMAP_OFICIAL.md](../ROADMAP_OFICIAL.md). Este documento queda como material de la auditoría técnica: sus versiones, fechas y su propuesta de numeración (1.12 → 0.13) están reemplazadas por las del oficial (1.12 → 0.12, lanzamientos quincenales). Dónde va cada tarea MC-* en el oficial: [CRUCE.md](../CRUCE.md).

Cada respuesta cierra una tarea «Por confirmar» del [BACKLOG.md](BACKLOG.md) o la cambia de versión.

## Riesgos

| Riesgo | Impacto | Mitigación | Tareas |
|---|---|---|---|
| **Pérdida de datos:** el disco del VPS falla y no hay copia fuera (los archivos de modelos, adjuntos y personajes no se respaldan nunca) | Se pierde todo el trabajo de la beta | Respaldo diario fuera del VPS y simulacro de restauración | MC-031 |
| **Cambios pisados en silencio:** gana la última escritura | Trabajo perdido sin que nadie lo note. Más probable ahora que el MCP y el asistente escriben a la vez que el editor | If-Match por documento y aviso de conflicto | MC-032 |
| **Importadores C# sin compilar:** los de los PR 88 y 89 | El paquete no se importa en Unity y el nivel queda bloqueado | Importarlo una vez en Unity 6 y compilar en CI | MC-050, MC-059 |
| **Cambio de ejes del PR 89:** el mapa ya no sale espejado | Los scripts propios de Unity que usaban x invertida dejan de cuadrar | Revisarlos al importar la cuarta exportación | MC-051 |
| **Gasto de la IA sin tope mensual por defecto** (modelo Opus) | Factura inesperada si un usuario o un bucle abusa | Tope por mes y por usuario | MC-037 |
| **Editor que depende de jsdelivr** | Sin internet o con la CDN caída, el editor no abre | Servir three desde Map Creator | MC-067 |
| **Permisos probados solo en lo que tiene prueba** | Fallos como MC-010 a MC-014 pasaron todas las pruebas | Matriz completa por rol en CI | MC-020 |
| **Gemelas TS/Python** (escaleras, espacio, mallas, paredes) | Cada cambio hay que hacerlo dos veces; si se olvida una, divergen | Pruebas de paridad (ya existen); pasarlas a Rust después del 1.0 | MC-100.2 |
| **Ritmo de publicación:** 16 versiones en 7 días | Cuesta saber qué hay en producción, y Novedades queda atrás (MC-001) | Versionado 0.x con cadencia y tags | MC-002…005 |
| **Validación con réplicas:** barra de vida y castillo solo se probaron con réplicas | La heurística puede fallar con los modelos reales | Cuarta exportación revisada en Unity | MC-051 |

## Preguntas

### Versionado
1. ¿Apruebas renumerar a 0.x (1.12.0 → 0.13.0, siguiente 0.14.0)? ¿O prefieres congelar 1.x y llamar 2.0 al estable? → MC-002, MC-003
2. ¿Hay algo fuera de Map Creator que lea la versión de `/api/salud` y la compare? Por ejemplo, el panel de infraestructura. → MC-003
3. Las 16 versiones importadas en StellarCode: ¿las renombramos o solo anotamos la equivalencia? → MC-005
4. ¿Creamos también tags históricos sobre los merges de production, o solo desde la 0.14.0? → MC-004

### Permisos y accesos
5. **¿Qué acceso concreto quisiste dar y no pudiste?** Candidatos:
   - quitar los mapas del todo;
   - exportar sin importar;
   - que el admin entre a mapas ajenos o los transfiera;
   - tokens de solo lectura;
   - compartir juegos o assets con una persona;
   - crear cuentas sin enlace. → MC-016, MC-017, MC-019
6. **¿Qué es lo que «falla»?** En la instancia local todas las pruebas de permisos pasan. Si pasa en producción, pásame la acción o una captura. → podría añadir tareas P0
7. ¿Un lector debe poder marcar favoritos y salir de un mapa compartido? (Supuesto: sí.) → MC-010, MC-011
8. ¿Dar «Asistente» a un lector debe dejarle cambiar mapas con la IA, o solo consultar? → MC-014
9. ¿«Exportar» debe frenar también las descargas de Personajes, del creador y «Descargar cambios»? (Supuesto: sí.) → MC-013
10. ¿Los ajustes en caliente (registro abierto, límites de IA) también en el panel, o basta el MCP de administración? → MC-022.3
11. Para validar OAuth: ¿una instancia con `OO_URL_PUBLICA` en CI te sirve? → MC-021

### Datos y operación
12. ¿Hay hoy en producción copias programadas o fuera del VPS (base y volumen de archivos), además del `pg_dump` del despliegue? ¿Dónde guardarlas? Puede tener costo. → MC-031
13. ¿Qué valores tienen en producción `OO_ASISTENTE_TOPE_MES`, `OO_ASISTENTE_TOKENS_MES` y `OO_ASISTENTE_LIMITE_DIA`? ¿Cuál quieres de tope? → MC-037
14. ¿Basta con avisar los conflictos al guardar, o necesitas edición simultánea real (ver al otro en vivo)? Lo segundo es post-1.0. → MC-032, MC-101
15. ¿Cuánto tiempo guardamos el historial de cambios del servidor (30, 90 días)? → MC-034
16. El 409 «el mapa se regeneró» (`X-OO-Mapas`), ¿tiene que existir en la nube o era solo del modo local? → MC-032.3

### Unity y exportación
17. ¿Has importado en Unity 6 un paquete hecho después de los PR 88 y 89? ¿Compilan `MapCreatorImportador.cs` y `MapCreatorPersonajes_v1.cs`? → MC-050
18. En la cuarta exportación del castillo: ¿salen los 109 enemigos con `BarraVida` como nodo y el mapa sin espejo? → MC-051
19. **¿Los enemigos del FPS son personajes del generador colocados en el mapa, o modelos del creador?** Si son personajes, MC-052 es urgente. → MC-052
20. Para exportar el juego entero a Unity: ¿un `.unitypackage` con todo, o uno por nivel? → MC-054
21. ¿Godot es destino del 1.0? Si no, MC-060 pasa a post-1.0. → MC-060
22. Las escaleras viejas: ¿convertirlas a v2 al exportar, o solo añadirles rampa? → MC-055
23. Del informe 3 quedan la caracol que no empalma y el pasamanos de la Armería: ¿siguen pasando en la cuarta exportación? → MC-058

### Alcance del 1.0
24. ¿El terreno (pinceles, procedural, agua, caminos) es core para el 1.0? Lo puse como core, salvo agua y caminos. → MC-064
25. ¿Entran en el 1.0 «actualizar desde la biblioteca», `revisar_juego` y los personajes creados por la IA? Los puse en 0.19, sin bloquear. → MC-080, MC-081, MC-082
26. ¿El chat del editor tiene que poder editar un asset existente, como dice CLAUDE.md? (Supuesto: sí.) → MC-063
27. ¿Retomar PLAN_RUST (puerta delante del tráfico, fases 2–6) queda para después del 1.0? Así lo propuse. → MC-100
28. ¿Qué parte del catálogo v2 (rama `catalogo-mejorado`) quieres en el 1.0? → MC-070
29. ¿Aceptas depender de jsdelivr en el 1.0, o servimos three desde Map Creator? Propuesto: servirlo. → MC-067
30. ¿Cuántos usuarios hay en la beta y quiénes pueden hacer la ronda de prueba guiada? → MC-090

## Lo que no se pudo verificar en esta auditoría

- **OAuth y clientes MCP:** la instancia local no tiene `OO_URL_PUBLICA`.
- **Rotación y caducidad de sesiones:** la prueba necesita un servidor con duraciones cortas.
- **Encargos del asistente repartidos entre dos procesos:** la prueba necesita dos servidores.
- **Exportación de personajes desde la página Personajes:** el build local estaba desfasado frente al motor v11 del repo.
- **Todo lo que solo se ve en producción o en Unity:** modelos reales del castillo, respaldos, topes de gasto y compilación de C#.
