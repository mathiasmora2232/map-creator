# MCP de administración y desarrollo

Un segundo servidor MCP, **solo para administrar el sitio**, en `/mcp/admin`. Trae todas las herramientas del MCP normal (`/mcp`, ver
[`docs/MCP.md`](../MCP.md)) y además las de administración: usuarios, invitaciones, tokens, registros, configuración, estado del servidor,
novedades y mantenimiento. Pensado para el dueño y sus agentes (por ejemplo «la central»). El encargo original está en
[`ENCARGO_ADMIN.md`](ENCARGO_ADMIN.md).

## Conectar

### Con un token de desarrollo (Claude Code, scripts, agentes)

1. Administración → **Tokens de desarrollo** → nombre, qué puede hacer (scopes), cuándo vence (30 días como mucho) y, si quieres, desde
   qué IP o red vale.
2. Copia el token (`mcadm_…`): **se muestra una sola vez**. La misma pantalla da el comando listo:

```
claude mcp add --transport http map-creator-admin https://<servidor>/mcp/admin --header "Authorization: Bearer mcadm_…"
```

### claude.ai (OAuth)

El enlace de la misma pestaña abre «Añadir conector personalizado» con `https://<servidor>/mcp/admin` ya puesto. Al conectar, Map Creator
pide entrar con una cuenta **con rol de administrador** y la pantalla de permiso dice que la app podrá administrar. La conexión lleva el
scope `admin` aparte (`oauth_conexiones.admin`): sus tokens solo valen en `/mcp/admin`, y los OAuth normales (scope `mapas`) no entran
aquí. Necesita `OO_URL_PUBLICA`, como el conector normal.

## Quién entra

| Token | `/mcp/admin` | `/mcp` | API REST |
|---|---|---|---|
| `mcadm_…` (desarrollo) | sí, con sus scopes | no | no |
| `mco_…` OAuth con scope `admin` | sí, todos los scopes | no | no |
| `mc_…` personal, `mco_…` normal | no (401) | sí | `mc_` sí |

- Solo un admin crea tokens de desarrollo, y solo desde el navegador (con un token no se fabrican otros).
- En la base solo queda el sha256 del token (`tokens_admin`, migración 027). Vencimiento obligatorio ≤ 30 días (también lo comprueba la
  base), revocables, limitables por IP (`OO_IP_CABECERA` detrás de un proxy, si no la IP de la conexión).
- En cada petición se mira que el dueño **siga siendo admin y no esté suspendido**: si deja de serlo, sus tokens dejan de servir al momento.
- Límite propio: `mcp_admin_limite_min` peticiones por minuto y token (120 por defecto; `OO_MCP_ADMIN_LIMITE_MIN` o `editar_configuracion`).
  Pasado el límite: 429.

## Scopes

| Scope | Herramientas |
|---|---|
| `usuarios` | `listar_usuarios`, `ver_usuario`, `editar_usuario`, `cerrar_sesiones_usuario` |
| `enlaces` | `listar_enlaces_registro`, `crear_enlace_registro`, `editar_enlace_registro`, `revocar_enlace_registro`, `listar_solicitudes_acceso`, `aceptar_solicitud_acceso`, `rechazar_solicitud_acceso` |
| `tokens` | `listar_tokens`, `revocar_token` |
| `config` | `ver_configuracion`, `editar_configuracion` |
| `registros` | `ver_registro_actividad`, `ver_errores_recientes` |
| `novedades` | `ver_novedades`, `proponer_novedad` |
| `mantenimiento` | `reconstruir_miniaturas`, `recalcular_consumo`, `limpiar_papelera_vieja`, `forzar_reindexado` |
| `fallos` | `listar_fallos`, `ver_fallo`, `cambiar_fallo` |
| (cualquiera) | `estado_servidor` y todas las del MCP normal (con los permisos de la cuenta del dueño) |

## Herramientas

**Usuarios**
- `listar_usuarios(buscar, rol, estado, limite)`: rol, último login, sesiones activas, mapas y consumo de IA del mes.
- `ver_usuario(usuario)` (id o correo): permisos efectivos y propios, límites de IA, sesiones, consumo por mes, tokens y conexiones (sin
  secretos) y últimos eventos.
- `editar_usuario(usuario, rol, permisos_seccion, suspendido, ia_llamadas_hora, ia_llamadas_dia, ia_tope_mes, ia_tokens_mes,
  limites_del_servidor, dry_run)`: lo mismo que la ficha del panel, con sus mismas reglas (último admin, `OO_ADMINS`). Además no toca el
  rol, los permisos ni la suspensión del dueño del token, y no da niveles por encima de los suyos.
- `cerrar_sesiones_usuario(usuario, dry_run)`.

**Invitaciones**
- `listar_enlaces_registro(estado)`: sin el enlace en sí. `crear_enlace_registro(rol, permisos_seccion, usos, dias, nota, email, dry_run)`
  devuelve el enlace una vez (con email y correo configurado, se envía y vale 1 uso). Nunca crea administradores.
- `editar_enlace_registro(enlace, dias, sin_caducidad, mas_usos, sin_limite, reactivar, nota, rol, permisos_seccion, dry_run)`,
  `revocar_enlace_registro(enlace, dry_run)`.
- `listar_solicitudes_acceso(estado)`, `aceptar_solicitud_acceso(solicitud, rol, permisos_seccion, dias, enviar_correo, dry_run)` (crea un
  enlace de 1 uso, lo envía si hay correo y la marca atendida), `rechazar_solicitud_acceso(solicitud, dry_run)`.

**Tokens**: `listar_tokens(usuario, tipo, incluir_revocados)` (personales, OAuth y de desarrollo; nunca el token ni su hash) y
`revocar_token(token_id, tipo, dry_run)`. Los tokens normales los sigue creando cada persona desde su cuenta.

**Registros**: `ver_registro_actividad(tipo, evento, usuario, texto, desde, hasta, limite, antes_de)` (mismo filtro que el panel) y
`ver_errores_recientes(limite)`: errores del servidor (los últimos 200 de cada proceso, en memoria, `api/app/errores.py`, con tokens y
contraseñas tapados) y encargos del asistente con error o cortados por un tope (7 días).

**Configuración**: `ver_configuracion()` da cada ajuste con su origen; los secretos solo dicen «configurado» o «no configurado».
`editar_configuracion(cambios, dry_run)` cambia solo los ajustes en caliente (`api/app/ajustes.py`, tabla `ajustes`): `registro_abierto`,
`ia_limite_hora`, `ia_limite_dia`, `ia_tope_mes`, `ia_tokens_mes`, `ia_tope_pasos`, `ia_tope_gasto`, `max_proyectos`, `max_tokens_usuario`
y `mcp_admin_limite_min`. Pisan el `.env` mientras estén en la base (`null` vuelve al `.env`); los demás procesos los recogen en ≤ 30 s.
Lo que vive en el `.env` (SMTP, claves, URL…) es de solo lectura: se cambia en el panel del servidor y se redespliega.

**Resumen**: `estado_servidor()`: cifras, salud (base, motor Rust, correo, IA, OAuth), versión y commit, disco, tamaño de la base,
arranque del proceso, últimas migraciones y respaldos (si la carpeta está montada y `OO_DIR_RESPALDOS` apunta a ella). El historial de
despliegues está en GitHub Actions.

**Novedades**: `ver_novedades(versiones)` (también lo que hay en «Sin publicar») y `proponer_novedad(seccion, titulo, texto)`, que
devuelve la línea para la sección «Sin publicar» del CHANGELOG y cómo aplicarla en un PR. **No publica ni escribe nada en el servidor**:
una versión se publica con el flujo de [`docs/VERSIONES.md`](../VERSIONES.md).

**Mantenimiento** (todas con `dry_run`):
- `reconstruir_miniaturas(clase, solo_faltantes, limite)`: assets con piezas y piezas reutilizables. Las de mapas y modelos subidos las
  hace el navegador: se cuentan.
- `recalcular_consumo(mes)`: totales de IA por usuario frente a sus topes y rellena el gasto estimado de las llamadas que lo tienen en 0.
- `limpiar_papelera_vieja(dias ≥ 30)`: borra del todo objetos, mapas y assets propios que llevan más de N días en la papelera (los
  assets que alguien tiene en su catálogo se quedan). **Por defecto es un ensayo.**
- `forzar_reindexado(modo, tabla)`: `ANALYZE` o `REINDEX TABLE` (solo tablas que existen).

**Fallos reportados** (el botón «Reportar un fallo» del editor, el panel, el creador y Personajes; `api/app/fallos.py`):
- `listar_fallos(estado, gravedad, usuario, version, texto, limite)`: por defecto los abiertos (nuevo, visto, en arreglo y los que
  tienen un comentario de su autor sin responder, `comentario_nuevo`). Sin correos.
- `ver_fallo(fallo, con_imagenes)`: `#12` o el id. Qué pasó, qué esperaba, gravedad, estado, contexto técnico (página, mapa o asset,
  versión de la app y del motor, navegador, pantalla, últimos errores de consola y de red, ya limpios) y la conversación; con
  `con_imagenes=true`, también la captura de la vista y la imagen adjunta. Abrir uno «nuevo» lo deja «visto».
- `cambiar_fallo(fallo, estado, respuesta, duplicado_de, dry_run)`: estado (`nuevo`, `visto`, `en_arreglo`, `arreglado`,
  `no_se_reproduce`, `duplicado`), una respuesta para su autor (le llega el punto en «Mis reportes» y, con correo, un aviso) y/o
  `duplicado_de` (`#n` o id; si ese ya es duplicado, apunta a su original). Para que un agente tome uno: `en_arreglo`; al terminar,
  `arreglado` con una respuesta clara para la persona (qué se arregló y en qué versión).

## Seguridad

- Todas las que escriben aceptan `dry_run`; las del MCP normal, como siempre.
- Todo lo que escribe queda en el registro de actividad: las de administración con el evento `mcp_admin` (`detalle.via = "mcp_admin"`,
  `detalle.token` = nombre del token, argumentos resumidos) y las del MCP normal con `mcp_herramienta` y la misma vía y token. Los ensayos
  no se apuntan. Crear y revocar tokens de desarrollo: `token_admin_crear` y `token_admin_revocar`.
- Nunca se devuelven contraseñas, hashes, tokens completos ni el `.env`.

## Implementación

- `api/app/mcp_admin.py`: verificador (`token_admin`), servidor (`MCPServer` con las herramientas del normal), envoltorio `herramienta(scope,
  escribe)` y las herramientas. Una herramienta nueva de administración: función con `@herramienta("<scope>", escribe=...)` (si escribe,
  con `dry_run`) y su caso en `api/pruebas/prueba_mcp_admin.py`.
- `api/app/rutas/tokens_admin.py`: `/api/admin/tokens-desarrollo` (listar, crear, revocar). Panel: `sitio/src/panel/vistas/admin_tokens.ts`.
- `api/app/main.py`: monta `/mcp/admin` antes que `/mcp`, pone la IP de la petición y aplica el límite. `api/app/oauth.py`: scope `admin`,
  `/.well-known/oauth-protected-resource/mcp/admin`.
- Pruebas: `api/pruebas/prueba_mcp_admin.py <url>` (servidor con `OO_URL_PUBLICA` y `OO_ADMINS`, como `prueba_oauth.py`) y
  `node sitio/pruebas/prueba_tokens_desarrollo_nav.mjs <url> [capturas]`.
