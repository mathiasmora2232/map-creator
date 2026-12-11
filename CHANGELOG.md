# Novedades

Lo que cambia en Map Creator en cada versión, de la más nueva a la más vieja.

## [0.12.1] - 2026-12-11
<!-- production: #90 #94 #95 · main: #86 #87 #88 #89 #91 #92 #93 -->
### Agregado
- **Página Novedades.** En Ayuda → Novedades ves lo que cambió en cada versión, con la fecha y las versiones que todavía no habías visto marcadas. La primera vez que entras después de una versión nueva aparece un aviso con lo principal, y el número de versión se ve en el pie del menú y de la portada.
- **Publicar desde una conexión con IA, solo si tú lo permites.** Cada conexión (Claude, ChatGPT y otras) tiene la casilla «Puede publicar», apagada de inicio. Antes de publicar se revisa la ficha, la miniatura y el modelo, y si algo falta se explica qué. Cada publicación queda en el historial del asset.
- **Personajes listos para Unity.** Al exportar eliges la calidad (alta, media o baja) y el personaje sale más liviano, con su color, como Humanoid, con las animaciones en bucle y cuatro nuevas: atacar, lanzar hechizo, recibir un golpe y morir. En la nueva pestaña Juego del creador pones su rol, clase y vida.
- **Bajar al punto caminable.** Si pones una llave, un cofre o un enemigo en una ladera demasiado empinada, el editor te avisa y un botón de la pestaña Juego lo baja al sitio caminable más cercano.
- **Aviso de paso estrecho.** El revisor de la construcción avisa cuando un objeto deja menos de 80 cm delante de una puerta, y el aviso también llega a Unity.
- **Catálogo con mejores modelos.** Muebles de oficina y cocina, vegetación, vehículos y piezas de calle tienen un modelo nuevo más detallado, con acabados de madera, metal, tela o piedra y texturas con relieve. Lo que ya habías colocado no cambia hasta que pulses «Actualizar al modelo nuevo» en el inspector, y siempre puedes volver al anterior.
- **Paredes con zócalo y cubiertas con textura.** Las paredes nuevas llevan un zócalo, el remate es opcional y las cubiertas de tejas o chapa se ven con su textura real.
- **Herramientas de administración para la IA.** Los administradores pueden crear tokens de desarrollo que vencen, se revocan y se limitan por IP, para que una IA ayude a administrar la plataforma. Todo lo que hace queda en el registro de actividad.
### Cambiado
- **La versión pasa a 0.x.** Map Creator todavía es una base en construcción hacia la 1.0, así que su número pasa de 1.12 a 0.12. Las versiones anteriores conservan sus notas con el número nuevo (la 1.12.0 es ahora la 0.12.0).
- **Mapas en Unity sin espejo.** El modelo del mapa ya llega a Unity con la misma orientación que en el editor. Si tenías scripts propios que corregían el espejo, hay que quitarles esa corrección.
### Arreglado
- **La barra de vida va aparte en Unity.** Se separa del modelo al exportar, también en los modelos guardados antes, y Unity la apaga al importar.
- **Escaleras que no llegaban al piso.** El editor y el asistente las recolocan solas, y el revisor de la construcción marca las que quedan con hueco, con un botón «Arreglar».

## [0.12.0] - 2026-12-10
<!-- production: #82 #83 #85 · main: #78 #81 #84 -->
### Agregado
- **Armas, vehículos y otros objetos utilizables.** Ahora se distinguen los objetos de decoración de los que se usan en el juego (armas, vehículos, herramientas, llaves, consumibles y recogibles), cada uno con sus datos: daño, munición, asientos, velocidad y más. Se editan en la nueva pestaña Juego del inspector o con el botón «Uso en el juego» del creador, y se pueden filtrar en Mis assets, la Biblioteca y el editor.
- **Efectos con vista previa.** Puedes añadir estelas, luces, focos, partículas (fuego, humo, chispas, polvo y magia), calcomanías, niebla local y zonas de postprocesado, sueltos o pegados a un objeto, como los faros de un coche o la estela de una espada. En el editor se ven en vivo y las partículas se pueden pausar.
- **Utilizables y efectos llegan a Unity y Godot.** Al exportar se crean como luces, partículas, estelas, calcomanías y volúmenes propios de cada motor, listos para usar.
- **El asistente pone efectos y marca utilizables.** Basta con pedírselo en el chat del editor, del creador o desde una conexión externa.
- **Enlaces de registro que se pueden volver a ver.** Los administradores pueden copiar cada enlace cuando quieran, descargar su código QR y ver cuántos usos lleva y quién lo usó. Para los enlaces antiguos hay un botón «Crear uno igual».
- **Rol y permisos desde el enlace.** Al crear un enlace de registro eliges si quien entra será editor o solo lectura, y qué puede hacer en cada sección; la página del enlace se lo explica antes de registrarse.
### Cambiado
- **Panel de administración más claro.** Nueva pestaña Roles y permisos con lo que da cada rol, buscador y filtros de usuarios, y una ficha de usuario ordenada por bloques, con tema oscuro.
### Arreglado
- **El editor respeta siempre el permiso de exportar.** Sin ese permiso, el botón Exportar ya no aparece ni por un momento y tampoco se puede exportar desde otros menús.
- **El panel en el móvil.** Una tabla ancha ya no estira toda la página.

## [0.11.0] - 2026-12-10
<!-- production: #79 #80 · main: #75 #76 #77 -->
### Agregado
- **Conectar con Claude en un clic.** En Cuenta → Conexiones, el botón abre claude.ai con el conector de Map Creator ya rellenado: solo hay que pulsar Añadir, Conectar y Aceptar. También está el comando listo para copiar en Claude Code, sin token.
- **Conexión con ChatGPT, Codex y Gemini.** Cuenta → Conexiones explica los pasos para cada uno y da su configuración exacta con un botón Copiar.
- **Deformar una caja por sus esquinas.** Con Tab en un objeto aparecen sus 8 esquinas para moverlas en planta o en altura, o escribir su posición; «Recto» lo deja como estaba. Funciona también con modelos y se exporta igual.
- **Lo que construye el asistente queda ordenado.** Cada objeto va a la capa de su tipo y lo construido queda en un grupo, que se deshace en un solo paso.
### Arreglado
- **Construcción más fiel a lo pedido.** Las paredes guardan su nombre, las ventanas toman el color de su pared, los estilos de puerta traen sus colores (la de madera ya no sale gris) y las medidas negativas o cero se rechazan con un aviso.
- **Avisos más claros.** Al borrar un objeto de un grupo de dos se avisa que el grupo se deshace, y un estilo de puerta desconocido muestra la lista de los válidos.
- **Partir paredes dentro de un grupo.** Con «Puntos de pared» activo, el doble clic parte la pared aunque esté agrupada.

## [0.10.0] - 2026-12-10
<!-- production: #71 #74 · main: #70 #72 #73 -->
### Agregado
- **Todo lo que guardas se puede deshacer desde el historial.** Los cambios hechos en el editor, a mano o con su asistente, quedan en el historial junto con los de las conexiones externas.
- **Más herramientas para las conexiones externas.** Espejo, duplicar en círculo, restar, inclinar, deformar, alinear y distribuir; ordenar un mapa entero en capas y grupos, y marcar avisos del revisor como hechos a propósito.
### Cambiado
- **El editor va más fluido en mapas grandes.** Los mapas con muchos modelos repetidos se mueven con menos tirones, las sombras solo se recalculan cuando cambia algo y el mapa se rehace mucho más rápido.
### Arreglado
- **Escalar ya no mueve los objetos.** En el modo Escalar, arrastrar siempre cambia el tamaño. Las asas son nuevas: más fáciles de agarrar, con resaltado, cursor de redimensionar y la medida en vivo al lado.
- **Asas en muros finos y modelos.** La esquina de un muro fino ya no agarra la de atrás, y las asas siguen al modelo cuando cambia de tamaño.
- **Revisión y copias más acertadas.** El revisor clasifica los objetos por su tipo y no por su nombre, analiza lo construido, no avisa de uniones normales entre muros y torres, y actualizar una copia de pieza ya no pierde sus cambios.

## [0.9.1] - 2026-12-10
<!-- production: #67 #69 · main: #66 #68 -->
### Arreglado
- **Exportar a Unity sin cajas ni colores raros.** Se espera a que carguen todos los modelos antes de exportar (y se avisa de los que faltan), los colores salen bien y las texturas de suelos y terreno se conservan.
- **Más del mapa llega a Unity.** Las escaleras se pueden subir, las puertas abiertas salen abiertas, los nombres largos no se cortan y se incluyen las luces (también de braseros y antorchas) y el ambiente: hora, cielo y niebla.
- **Importación en Unity más limpia.** Las colisiones se ponen solo donde hacen falta, las barras de vida dibujadas se apagan, los datos de juego llegan como campos y hay avisos para llaves o enemigos en laderas muy empinadas.
- **Personajes vuelve a abrir.** Ya no muestra «El motor es de otra versión: recarga la página».

## [0.9.0] - 2026-12-10
<!-- production: #60 #61 #63 #65 · main: #58 #59 #62 #64 -->
### Agregado
- **Portada nueva.** Con video y capturas reales, las funciones principales, preguntas frecuentes y modo oscuro. El botón «Pedir acceso» envía una solicitud que los administradores ven en Administración → Solicitudes.
- **Miniaturas reales de tus mapas.** Continuar y Mis mapas muestran una vista real de cada mapa, y Nuevo mapa enseña cómo son las plantillas.
- **Conecta Claude a tu cuenta sin copiar tokens.** El conector de claude.ai entra iniciando sesión y aceptando el permiso; las apps conectadas se ven y se quitan en Cuenta → Conexiones.
- **Conector mucho más completo.** Muchas herramientas nuevas, una vista del mapa en planta, la opción de probar un cambio sin aplicarlo y una papelera para recuperar objetos borrados.
- **Historial de cambios externos en el editor.** Lo que hacen el asistente y las conexiones queda en Historial → «Cambios del MCP y del asistente» y se puede deshacer, sin pisar lo que otra persona cambió después.
### Cambiado
- **Mejor en pantallas de laptop.** Las barras de la vista 3D, los paneles y el minimapa caben bien en pantallas bajas y con zoom.
### Arreglado
- **Conectar desde claude.ai.** Ya no aparece «Permission denied» tras aceptar ni «Origen no permitido» al pulsar Aceptar.

## [0.8.0] - 2026-12-09
<!-- production: #56 #57 · main: #54 #55 -->
### Agregado
- **Editar paredes por puntos.** Con Tab en una pared puedes mover sus extremos, partirla con doble clic, curvarla arrastrando el cubo verde y quitar un punto con Supr; las paredes unidas, el piso y el techo la siguen.
- **Puertas y ventanas que no se mueven de su sitio.** Al partir, estirar o curvar una pared, sus aberturas se quedan donde estaban, y las paredes curvas ya abren el hueco de sus puertas y ventanas.
### Seguridad
- **Las conexiones externas respetan los permisos.** El conector y el chat del panel solo dejan hacer lo que permite cada sección de la cuenta, y todo lo que cambian queda en el registro de actividad.

## [0.7.0] - 2026-12-09
<!-- production: #53 · main: #51 #52 -->
### Agregado
- **Escalar por un lado.** En el modo Escalar (K) hay asas en caras y esquinas: el lado opuesto queda fijo, Alt escala desde el centro, Mayús de forma proporcional, y puedes escribir la medida (por ejemplo «+20») y pulsar Enter. Incluye el panel «Tamaño por lado».
- **Editar puntos de suelos, losas, plataformas y techos.** Mueve vértices o lados, añade y quita puntos, usa formas como polígono, triángulo o estrella, y convierte cualquier caja en polígono.
- **Entrar a un grupo.** Con doble clic editas una pieza sin romper el grupo; agrupar y desagrupar ahora se pueden deshacer.
- **Copias de pieza con cambios propios.** «Actualizar copias» respeta las que cambiaste, y cada copia tiene «Revertir», «Aplicar al original» y «Desvincular».
- **Varios objetos a la vez.** Cambia el material de todo lo elegido y usa Aislar, Ocultar y Mostrar todo.
### Arreglado
- **Losas y plataformas con textura** se eligen otra vez con un clic.
- **Pantallas de laptop.** El menú Exportar, el menú del clic derecho, la barra lateral, el botón «Nuevo mapa» y las tarjetas de mapas ya no se aplastan ni se salen de la pantalla.

## [0.6.0] - 2026-12-09
<!-- production: #48 #49 #50 · main: #45 #46 #47 -->
### Agregado
- **Piezas reutilizables.** Guarda una selección como pieza, insértala con vista previa y sus copias quedan enlazadas: si cambias la pieza, puedes actualizarlas todas. Se administran en el panel → Piezas y también funcionan en el creador; el asistente las reutiliza antes de construir de cero.
- **Modelado en el creador.** Con Tab puedes extruir, biselar, hacer cortes en bucle, mover y escalar con medidas exactas, aplicar simetría, unir y separar.
- **Juegos con niveles.** Agrupa tus mapas como niveles en orden, con título, descripción y objetivo, recursos y personajes; en el editor pasas al nivel anterior o siguiente con las flechas.
- **Exportar el juego entero.** Un solo zip con todos los niveles para Godot, Unity, glTF, FBX u OBJ.
- **Carpetas.** Agrupan mapas, assets, archivos de referencia y conversaciones con instrucciones comunes, que el asistente tiene en cuenta.
- **Creador de personajes.** Personas realistas con cuerpo, cara, colores, peinados, barbas, ropa y accesorios, un botón «Al azar» y cinco animaciones. Se guardan con historial, se exportan a GLB, FBX y Unity, y se llevan a un mapa, donde se mueven animados.
- **El asistente crea juegos y personajes.** Puede armar juegos y crear o cambiar personajes, pero nunca publica nada.

## [0.5.0] - 2026-12-09
<!-- production: #43 #44 · main: #39 #41 -->
### Agregado
- **Escaleras nuevas.** Eliges un estilo (madera, caracol, castillo, industrial y más), haces clic en la salida y en la llegada, y la escalera siempre sale cómoda y posible. Si no cabe, te propone las formas que sí caben; las barandas se eligen por lado.
- **Balcones, terrazas, pasarelas y almenas.** El balcón se pega a la pared, toma el nivel del piso, abre la salida y pone baranda solo donde hace falta.
- **Revisar construcción.** Construir → «Revisar construcción» avisa de huecos, bordes con caída sin baranda, objetos flotando o metidos unos en otros, y puertas o arcos que no dejan pasar, diciendo qué los bloquea.
- **Puertas y ventanas con estilo.** Medievales de una o dos hojas, portón de castillo con arco, modernas, ventanas de arco, emplomadas y aspilleras. El asistente pone las ventanas solo en muros exteriores y mirando afuera.
- **Suelos más detallados.** Tierra, pasto, roca, adoquín, madera, arena, grava, nieve y losas con relieve, y el terreno mezcla varios por zonas.
- **Caminar más vivo.** Pasos que suenan según el suelo, ambiente dentro y fuera, puertas que crujen, E enciende o apaga luces, Z acerca la vista, P saca una foto, M silencia y B activa la cámara viva.
### Cambiado
- **Etiquetas de metros cuadrados ordenadas.** Se ocultan detrás de los muros, no se montan unas sobre otras y en Caminar solo sale el cuarto donde estás.
### Arreglado
- **Caminar sobre terreno con relieve.** Ya no se camina bajo tierra y se suben bien las escaleras y rampas apoyadas en lomas, incluidos los escalones altos.

## [0.4.0] - 2026-12-09
<!-- production: #42 · main: #40 -->
### Agregado
- **Panel de administración.** Roles de administrador, editor y solo lectura, más permisos por sección (mapas, biblioteca, assets, juegos, personajes, exportar, conexiones y asistente).
- **Límites del asistente por persona.** Acceso, llamadas por hora y por día, tope de gasto y consumo de cada usuario.
- **Gestión de cuentas.** Suspender y reactivar, cerrar sus sesiones, borrar la cuenta y ver el último inicio de sesión.
- **Registro de actividad.** Quién hizo qué y cuándo, con filtros.
### Seguridad
- **Sesiones más seguras.** La sesión se renueva sola y se cierra tras 2 horas sin uso, o tras 7 días si eliges «Mantener sesión 7 días». Puedes ver y cerrar tus sesiones abiertas y revisar tus inicios de sesión.
- **Límite de intentos al entrar.** Se frenan los intentos repetidos de adivinar contraseñas. Con esta versión todos tuvieron que volver a entrar una vez.

## [0.3.1] - 2026-12-09
<!-- production: #38 · main: #36 -->
### Arreglado
- **Los techos se ven en Caminar.** En primera persona los techos se muestran siempre; «Ocultar techos» (T) queda como opción y se recuerda.
- **Habitaciones sin 0 m².** Las habitaciones que hace el asistente muestran su superficie real, y sus paredes se juntan solas cuando casi se tocan.
- **El revisor avisa de habitaciones abiertas.** Detecta habitaciones sin superficie y paredes que no llegan a cerrar.

## [0.3.0] - 2026-12-09
<!-- production: #33 #37 · main: #32 #34 #35 -->
### Agregado
- **Proponer mejoras.** Pide «mejora este mapa» y el asistente muestra una lista priorizada con casillas y un botón «Ver»; solo aplica lo que eliges y se puede deshacer. Funciona en el editor, el panel y el creador.
- **Ideas al terminar.** Cuando el asistente acaba un encargo, sugiere dos o tres ideas como botones, sin hacerlas.
- **Exportar a FBX, OBJ y Unity.** Nuevos formatos para Unreal, Blender y Unity. El paquete de Unity crea los materiales, el mapa con colisiones y la escena, y al exportar otra vez actualiza en lugar de duplicar.
### Cambiado
- **Menú Exportar más claro.** Una línea por destino; si algo falla, ofrece el GLB de siempre.

## [0.2.0] - 2026-12-08
<!-- production: #29 #30 · main: #28 #31 -->
### Agregado
- **Versiones en vez de duplicados.** Pedirle al asistente que mejore un asset cambia ese mismo asset y guarda una versión. En Mis assets → Historial ves cada versión con su miniatura y puedes volver a cualquiera.
- **Interiores más realistas.** El revisor encuentra piezas flotando dentro de coches o casas, hundidas en el piso o vidrios que atraviesan algo, y las corrige.
- **Vista en vivo del asistente.** En el editor se resalta lo que pone, cambia o quita; «Seguir» lleva la cámara a cada cambio y cada paso se puede deshacer por separado o todo el encargo.
- **Puertas nuevas y muro bajo.** Garaje seccional y basculante, granero, de bolsillo, de vidrio, puerta pequeña, trampilla, puerta y escalera de sótano. Las de garaje y las corredizas se abren solas al acercarte en Caminar.
- **Adjuntos en el chat.** Pega, arrastra o adjunta imágenes, PDF y modelos 3D; si un archivo no sirve, te dice por qué y qué hacer. Una imagen se puede guardar como textura y un modelo queda en Mis assets.
### Arreglado
- **Objetos del asistente bajo el terreno.** Ya no quedan enterrados en lomas y, al moverlos, siguen la altura del terreno.
- **Minimapa real.** Ahora es una foto desde arriba con texturas, materiales y modelos, con el norte arriba, también en Caminar.
- **Encargos que se quedaban esperando al editor.** Ya siguen solos cuando la pestaña termina lo anterior.

## [0.1.0] - 2026-12-04
<!-- production: #26 · main: #24 -->
### Agregado
- **El asistente sigue trabajando aunque cierres la pestaña.** El trabajo continúa si cambias de página o se corta la conexión, y al volver ves lo que ya hizo y cómo sigue en vivo.
- **Botón Detener.** Corta al momento lo que está haciendo el asistente.
- **Topes por mensaje.** Cada mensaje tiene un límite de pasos y de gasto; al llegar, el asistente se detiene y basta con escribirle «sigue».
- **Se recupera solo.** Si la IA está saturada reintenta sola, y si algo falla muestra un mensaje claro con Reintentar. Funciona igual en el editor, el panel y el creador.

## [0.0.1] - 2026-12-04
<!-- production: #22 #25 · main: #23 #27 -->
### Arreglado
- **Conversaciones viejas con el asistente.** Vuelven a funcionar después de una actualización en lugar de dar error.
- **Aviso de «otra pestaña» sin motivo.** Ya no aparece con una sola pestaña abierta, y un mensaje reenviado no se duplica.
- **El asistente del editor ya no se corta** con «se agotó el tiempo» en tareas largas, y los errores se explican con un texto claro.
- **Enlaces de los assets.** Llevan a Mis assets con el asset marcado, y al salir del creador vuelves a donde estabas.

## [0.0.0] - 2026-12-04
<!-- production: #21 · main: #18 #19 #20 -->
### Agregado
- **Asistente más realista.** Burbuja flotante, modelos más realistas, medidas exactas y un revisor automático que corrige antes de terminar.
- **Construcción más completa.** Escaleras con una sola herramienta, huecos en cualquier techo o piso, empujar paredes y estirar puertas y ventanas por sus bordes, y separar un modelo en piezas.
- **Agua, caminos y más aberturas.** Piscinas, estanques, lagos y caminos, más puertas y ventanas, y tus propios assets como puertas y ventanas.
- **Color y textura por cara.** En el editor y en el creador de assets, que ahora edita pieza por pieza y permite subir imágenes propias.
- **Mis assets ordenado.** Guardados, publicados, borradores, archivados y papelera.
- **Bibliotecas de assets y mapas.** Cada una con Base, Comunidad y Lo mío; publicar y despublicar con versiones fijas, duplicar con crédito y reportar.
### Seguridad
- **Lo publicado solo lo ve quien tiene cuenta.** Nunca gente sin cuenta ni buscadores, y nada se publica solo, tampoco la IA.
