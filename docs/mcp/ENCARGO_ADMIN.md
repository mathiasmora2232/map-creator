# Encargo de Mathias: MCP de administración y desarrollo para map-creator

Un MCP aparte, exclusivo para administrar el sitio, con todo lo del MCP normal más herramientas de administración. Lo van a usar Mathias y sus agentes (por ejemplo, la central).

## Acceso
- Ruta propia: /mcp/admin. Nunca se mezcla con /mcp.
- Tokens de desarrollo: SOLO un administrador los crea, desde Administración. Llevan prefijo propio (mcadm_…), y se guardan con hash.
- Cada token tiene vencimiento obligatorio, de 30 días como máximo, se puede revocar, y opcionalmente se limita por IP.
- Cada token tiene un nombre y scopes finos: usuarios, enlaces, tokens, config, registros, novedades, mantenimiento.
- También por OAuth, solo para cuentas con rol administrador y con un scope admin aparte.
- Si el dueño deja de ser administrador o se suspende, sus tokens dejan de servir.

## Herramientas (además de todas las del MCP normal)
- **Usuarios:**
  - listar_usuarios y ver_usuario: rol, permisos, último login, consumo de IA y sesiones.
  - editar_usuario: rol, permisos por sección, límites de IA, suspender o reactivar.
  - cerrar_sesiones_usuario.
- **Invitaciones:** listar_enlaces_registro, crear_enlace_registro (rol, permisos, usos, vencimiento), editar_enlace_registro y revocar_enlace_registro. Las solicitudes de acceso: listar, aceptar y rechazar.
- **Tokens:** listar_tokens de usuarios (sin mostrar secretos) y revocar_token. Los tokens de usuario normales se crean, como siempre, desde la propia cuenta.
- **Registros:** ver_registro_actividad, con filtros por tipo, quién, fechas y texto. Errores recientes del servidor y de los encargos del asistente.
- **Config:** ver_configuracion, que muestra el estado de cada ajuste (registro abierto, correo, límites de IA, OO_*) y NUNCA valores secretos. editar_configuracion solo para los ajustes que se puedan cambiar en caliente y guardar en la base. Lo que vive en el .env queda en solo lectura.
- **Resumen:** estado_servidor, con cifras, salud, versión, espacio, tamaño de la base, últimos despliegues y respaldos.
- **Novedades:** hoy salen de CHANGELOG.md, en el repo. Añadir ver_novedades y proponer_novedad, que deja un borrador en la sección «Sin publicar» del CHANGELOG mediante PR o que el agente aplica. Que NO se publique a la base sin pasar por el flujo de versiones; explícalo en la herramienta.
- **Mantenimiento:** reconstruir_miniaturas, recalcular_consumo, limpiar_papelera_vieja y forzar_reindexado, todas con dry_run.

## Seguridad
- Todas las escrituras con dry_run, y todo queda en el registro de actividad con "vía MCP admin" y el nombre del token.
- Ningún secreto en las respuestas: ni contraseñas, ni hashes, ni tokens completos, ni el .env.
- Límite de peticiones propio.
- No se puede quitar el último administrador, ni darse más permisos de los que tiene quien creó el token.
- Pruebas de cada herramienta y de que un token normal, o de alguien que no es administrador, no entra.

## Entrega
- En Administración, una pestaña "Tokens de desarrollo" para crear, ver y revocar, con el comando de conexión listo para copiar: Claude Code `claude mcp add --transport http map-creator-admin <url>/mcp/admin --header "Authorization: Bearer …"` y el enlace de claude.ai.
- Documentación en docs/mcp/ADMIN.md.
- La lista de herramientas.
