# Encargo de Mathias: publicar assets y personajes desde el MCP

Hoy el MCP solo despublica. Quiere que también pueda publicar, con un permiso aparte que el usuario active.

## 1. Herramienta nueva: publicar_assets
- Recibe una lista de ids (assets de clase modelo o pieza, y personajes) y publico: true | false.
- Solo actúa sobre assets cuyo dueño es el usuario autenticado. Con un id de otro, da un error claro.
- Admite dry_run=true: dice qué se publicaría y qué falla, sin cambiar nada.
- Respuesta por cada id: publicado, ya estaba publicado, o rechazado con el motivo.

## 2. Validaciones antes de publicar
Si una falla, ese id no se publica y se dice por qué.
- Tiene nombre, descripción, categoría, subcategoría y al menos 2 etiquetas.
- Tiene miniatura. Si no la tiene, se genera con el mismo render de renderizar_asset.
- El modelo pasa la revisión (sin piezas sueltas ni flotando) y no supera el límite de triángulos.
- Los personajes tienen su modelo armado.

## 3. Permisos
- Un permiso o scope "publicar" en el token del MCP, separado del de escribir. Viene apagado por defecto y el usuario lo activa desde su cuenta en la web.
- Vale tanto para OAuth como para los tokens personales.
- Respeta también el permiso por sección del panel de administración (nivel "Editar y publicar").
- Si el token no tiene el permiso, el error dice exactamente eso y dónde se activa.

## 4. Registro y vuelta atrás
- Cada publicación o despublicación queda en el historial del asset, con fecha, usuario y "vía MCP", y también en el registro de actividad.
- editar_asset con publicar=true usa la misma lógica (hoy dice que no se puede).
- listar_assets y ver_asset muestran el estado real (privado o publicado) y la fecha.

## 5. Extra: versión nueva de un asset ya publicado
- Avisa cuando se publica una versión nueva de un asset que ya estaba publicado.
- Se puede elegir si la versión pública se actualiza o se queda la anterior. Parámetro sugerido: actualizar_publica: true | false. Si se omite, pregunta mediante un aviso en la respuesta.

## Entrega
- Pruebas de todo (sin la API real de Claude).
- Documentación en docs/mcp/herramientas.md.
- Las instrucciones del servidor MCP dicen ahora "Nada se publica desde aquí": actualízalas.
- Al terminar, en el PR y en tu aviso:
  - la lista de herramientas cambiadas;
  - un ejemplo de llamada a publicar_assets con dry_run y su respuesta.
