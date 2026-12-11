# Panel de administración — cómo se usa

Solo lo ven los administradores: menú **Servidor → Administración** (`/app#admin`).

## Arriba

Cifras del servidor (usuarios, activos, suspendidos, mapas, gasto de IA del mes, espacio) y avisos de configuración (registro abierto o
cerrado, correo). Una línea recuerda cómo duran las sesiones.

**Nuevo enlace de registro**: crea un enlace para que alguien se haga una cuenta aunque el registro esté cerrado (con correo, se le
envía). Eliges el **rol** (*Editor* o *Solo lectura*; *Administrador* nunca va por enlace) y, si quieres, un nivel propio por sección;
a la derecha, la vista previa dice qué podrá hacer quien se registre. Al crearlo sale el **QR** (se puede descargar en PNG).

## Enlaces de registro

Cada enlace es una tarjeta: el enlace para **copiar** (siempre: va cifrado en el servidor, solo lo ven los administradores) y su **QR**,
con qué rol y permisos entra la cuenta, **usos hechos y restantes**, cuándo **vence**, quién lo creó y **quién lo usó** (nombre, correo
y fecha). *Editar…* cambia la nota, el rol y los permisos (vale para quienes se registren desde entonces; a los que ya entraron no les
cambia nada). También *+5 usos*, *+7 días*, *Revocar* y *Reactivar*. Filtros: activos, terminados o todos.

Los enlaces creados antes de esta versión no guardaron el enlace: no se pueden volver a mostrar. Su tarjeta ofrece **Crear uno igual**
(misma nota, rol, permisos, vencimiento y los usos que le quedaban), y pregunta si revocar el viejo. La clave del cifrado está en
`OO_CLAVE_SERVIDOR` o, si no, en `<OO_DIR_ARCHIVOS>/.clave_servidor` (se crea sola): si se pierde, los enlaces siguen funcionando pero
no se pueden volver a ver.

## Roles y permisos

Tabla de lo que da cada rol en cada sección (con chips de colores: gris *Sin acceso*, azul *Solo ver*, verde *Crear y editar*, naranja
*Editar y publicar*) y cuántas personas tienen cada rol.

## Usuarios

Tabla con rol, estado, **último login**, sesiones abiertas, mapas y **consumo de IA del mes**. Busca por nombre o correo y filtra por
rol y por estado (activos, suspendidos, a medida, nunca entraron). **Gestionar** abre la ficha de la persona, con su resumen arriba y,
junto a rol y permisos, la lista de lo que puede hacer (se actualiza al cambiar un control, antes de guardar):

- **Rol**: *Administrador* (todo, incluido este panel), *Editor* (crea y edita), *Solo lectura* (mira lo suyo y lo compartido).
  Los admins puestos en `OO_ADMINS` no se cambian desde aquí. Nunca se puede quitar el último administrador.
- **Permisos por sección** (Mapas, Biblioteca, Mis assets, Juegos, Personajes, Exportar e importar, MCP y tokens API, Asistente IA):
  «Como el rol» o un nivel propio: *Sin acceso*, *Solo ver*, *Crear y editar*, *Editar y publicar*. Lo que alguien no tiene
  desaparece de su panel y del editor, y el servidor lo niega igual (mensaje «pídeselo a quien administra»).
- **Asistente IA**: límites propios de llamadas por hora y por día, tope de gasto al mes (US$) y tokens al mes. Vacío = el del servidor
  (`OO_ASISTENTE_*`); 0 = no puede usarlo. Para quitarle la IA del todo: Asistente IA → *Sin acceso*. Se ve su consumo del mes y de
  los anteriores.
- **Guardar cambios** aplica rol, permisos y límites de una vez (queda en el registro con el antes y el después).
- **Cerrar todas sus sesiones**: tendrá que volver a entrar en todos sus dispositivos.
- **Suspender / Reactivar**: suspendida no entra, sus sesiones y sus tokens del MCP dejan de servir. No se borra nada.
- **Borrar la cuenta…**: pide escribir su correo para confirmar. Borra la cuenta, sus mapas y sus archivos. No se puede deshacer.
- Abajo, sus sesiones abiertas y sus últimos eventos.

## Solicitudes de acceso

La portada (`/`) tiene un formulario «Pedir acceso» (nombre, correo y para qué lo usaría). Cada solicitud aparece en la pestaña
*Solicitudes* con un contador de pendientes; si el correo está configurado, a los administradores les llega un aviso con el enlace.
Para dar de alta a alguien, pulsa **Invitar** (crea un enlace de registro con su rol), envíaselo y marca la solicitud como *atendida*; o
*descártala*. No se guardan duplicados (si alguien la repite, se actualiza su mensaje), un campo trampa frena a los robots y la
respuesta es siempre la misma, aunque el correo ya tenga cuenta.

## Fallos reportados

Cualquier persona con cuenta (también los lectores) reporta un fallo con el bicho de la barra del editor, del creador y de Personajes, o
con «Reportar un fallo» del menú Ayuda del panel: qué pasó, qué esperaba, gravedad (molesta, no puedo seguir, perdí datos), la captura
de la vista (se puede quitar) y una imagen. Se adjunta solo el contexto técnico (página, mapa o asset, versiones, navegador, pantalla,
últimos errores de consola y de red), y el servidor lo vuelve a limpiar: sin tokens, correos ni la parte «?…» de las direcciones. Tope:
5 reportes por hora y 20 por día por persona; cada imagen hasta 5 MB (se guarda reducida a 1568 px y sin metadatos).

La pestaña *Fallos reportados* tiene filtros (estado, gravedad, versión, persona y texto) y una insignia con los nuevos. La ficha muestra
la captura, el contexto y la conversación; desde ahí se cambia el estado, se responde y se marca como duplicado de otro (`#12`). Abrirla
deja un reporte «nuevo» como «visto». Cada respuesta o cambio de estado le pone un punto a «Mis reportes» de su autor y, con correo, le
manda un aviso; los fallos que bloquean o pierden datos avisan por correo a los administradores. Si el autor comenta después de la
última respuesta, sale «Comentario nuevo» en la lista (y entre los abiertos, aunque estuviera arreglado). Los agentes hacen lo mismo con
el MCP admin (scope `fallos`, ver [`docs/mcp/ADMIN.md`](mcp/ADMIN.md)).

## Registro de actividad

Quién hizo qué y cuándo, con IP y navegador. Filtra por **tipo** (Sesiones, Administración, Plataforma), **qué** (p. ej. «Inicio de
sesión», «Contraseña incorrecta», «Cambió el usuario», «Creó un mapa», «Exportó un mapa», «Publicó un asset»…), **quién**, texto
(nombre, correo o IP) y fechas. «Cargar más» sigue hacia atrás. Nunca se guardan tokens ni contraseñas, solo su huella (SHA-256).

## Sesiones (para todos, en Cuenta → Seguridad)

- El acceso dura **15 h** y se renueva solo con un token de renovación que **rota** en cada uso; si alguien reusa uno viejo (copiado),
  se cierra toda esa sesión.
- La sesión se cierra tras **2 h sin uso**; con **«Mantener sesión 7 días»**, tras 7 días sin uso.
- Cada persona ve sus sesiones abiertas (cerrar una, las demás o todas) y sus **inicios de sesión** (también los fallidos).
- Tras 8 contraseñas mal en 15 minutos el correo queda frenado un rato (y 40 por IP).

Variables: `OO_ACCESO_HORAS`, `OO_INACTIVIDAD_HORAS`, `OO_MANTENER_DIAS`, `OO_ASISTENTE_LIMITE_HORA`, `OO_ASISTENTE_LIMITE_DIA`,
`OO_ASISTENTE_TOPE_MES`, `OO_ASISTENTE_TOKENS_MES` (ver `.env.example`).
