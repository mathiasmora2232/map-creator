# Map Creator — Roadmap hacia la 1.0 y más allá

xDec 10, 2026 · @mathias mora

## Resumen

Map Creator 0.12 ya hace lo que promete: crear mapas 3D, modelar assets con piezas, generar personajes con esqueleto, poner luces y efectos, y trabajar con una IA a través del MCP. Lo que falta para la 1.0 no es una lista de funciones nuevas, sino que **una persona que nunca diseñó logre un mapa que le guste en su primera hora, sin perderse en la interfaz**, y que ese mapa llegue igual a Unity o Godot.

**Qué es.** Un sandbox 3D multiuso en el navegador: mapas para videojuegos (Unity y Godot), renders de arquitectura, escenas para mostrar ideas. Se parece a mezclar SketchUp con un editor de niveles, más una IA que construye contigo.

**Para quién.** Gente que no sabe diseñar ni programar y quiere armar un mundo 3D: estudiantes, creadores indie, docentes, arquitectos que necesitan algo rápido. En segundo plano, devs que quieren acelerar el blockout de sus niveles.

**Dónde está.** Unos dos meses y medio de desarrollo. La versión pasó de 1.12 a 0.12 porque todavía es una base incompleta. El plan es abrir la beta cerrada desde la 0.14 y llegar a la 1.0 pública a mediados de 2027.

**Cómo se sostiene.** Suscripciones por niveles y un marketplace donde los creadores venden su trabajo y la plataforma cobra comisión. Los primeros beta testers entran como Fundadores, con beneficios permanentes.

## Diagnóstico de la 0.12

El núcleo es fuerte; los problemas están en tres lugares: la interfaz es difícil para un novato, algunos datos se rompen en silencio y lo que existe en el editor no siempre llega al MCP ni al export. Este diagnóstico sale de construir tres niveles completos por MCP (castillo, lava, nave espacial) y de lo que Mathias observó en la web. La auditoría de la sección 9 lo completa con capturas.

| Área | Funciona bien | Falla hoy | Falta |
| --- | --- | --- | --- |
| Edición de mapas | Paredes, pisos, techos, escaleras, puertas, ventanas y balcones; edición en lote; escalar con ancla; historial, deshacer, versiones y papelera | Los grupos se disuelven solos; los muros pierden el nombre; los IDs cambian al actualizar copias; copias de pieza desplazadas 25 cm | Girar objetos en X y Z dentro del mapa; alinear y distribuir visual |
| Assets con piezas | Muchas formas (loft, torno, malla, extrusión, tubo), materiales, texturas, repetir y espejo, revisión automática | Editar un asset no actualiza los mapas que lo usan; la revisión mueve piezas que estaban bien; avisos confusos («¿está en centímetros?») | Biblioteca propia de texturas y materiales para aplicar en muchos objetos; botón «actualizar a la última versión» en el mapa |
| Personajes | Humanos paramétricos con esqueleto de Unity y animaciones básicas | Varias cosas fallan fuera del mapa (según Mathias) | Esqueleto para criaturas hechas con piezas (enemigos, animales); animaciones dentro del mapa |
| Ambiente | Hora del día, orientación del sol, clima (despejado, nublado, niebla, lluvia), sombras; luces, partículas, niebla local y postprocesado | El ambiente no está en el MCP; los volúmenes de efectos cuentan como objetos sólidos y tapan la vista en planta | Cielo configurable (color, gradiente, estrellas, imagen); que sol, clima y cielo se exporten |
| Revisión del mapa | Detecta flotantes, hundidos y solapes; apoya lo que quedó en el aire | Clasifica por palabras del nombre; apoya objetos sobre techos; «fuera del mapa» mide contra el suelo base; límites calculados con centros; solapes duplicados | Revisión por tipo real de objeto y por zonas que el usuario marque |
| Terreno | Estilos de relieve con semilla | Se calcula en el navegador; colocar objetos los pega al terreno viejo; el suelo base es obligatorio (mínimo 5 m) | Mapas sin suelo (espacio, cielo); pintar terreno a mano |
| Interfaz | Algunas partes son claras y rápidas | Menús toscos o incoherentes; demasiadas cosas en pantalla a la vez; ocultar y volver a mostrar paneles es difícil | Modo simple y modo avanzado; buscador de comandos; guía para la primera vez |
| Exportar | Unity y Godot, con luces y efectos | Sin probar a fondo con escenas grandes | Plugin de Unity; exportación incremental; build web jugable |
| MCP e IA | Cerca de 70 herramientas; escrituras todo o nada; ensayo sin cambios (dry run); publicar con permiso aparte | Sin vista en 3D (solo planta); validaciones de entrada flojas; parámetros que se ignoran | Ambiente, cielo, captura desde una cámara, rotación en tres ejes |
| Comunidad | Publicar assets y personajes; biblioteca de la comunidad | — | Perfiles, galería de mapas, valoraciones, marketplace, moderación |

La lista completa de bugs encontrados por MCP (unos 20) ya la tiene Mathias. Aquí solo se agrupan para ubicarlos en el roadmap.

### Lo que el código ya tiene

Revisando el repositorio [mathiasmora2232/map-creator](https://github.com/mathiasmora2232/map-creator) aparecen varias cosas que el roadmap no tiene que construir desde cero, solo revisar y pulir:

- Registro cerrado con enlaces de invitación, roles (admin, editor, solo lectura), permisos por sección y por proyecto.
- Verificación de correo, recuperar contraseña y entrada en dos pasos (con SMTP configurado).
- Panel de administración: suspender, cerrar sesiones, borrar cuentas, registro de actividad.
- Asistente IA dentro del editor y del creador de assets, con límites por persona (por hora, día, mes y tokens). Es la base de los créditos por plan.
- Novedades dentro de la app: la versión sale del CHANGELOG, hay aviso de «Hay novedades» y un flujo de GitHub que frena el despliegue si la versión no sube.
- Biblioteca, plantillas, favoritos, papelera y duplicar mapas.
- Motor en Rust compilado a WebAssembly para el cálculo pesado, con pruebas en CI.

### Base técnica

| Aspecto | Hallazgo | Qué hacer |
| --- | --- | --- |
| Ritmo | 192 commits desde el 9 de noviembre; 105 solo en la última semana; 13 versiones (1.0.0 a 1.12.0) entre el 4 y el 10 de diciembre | Agrupar en lanzamientos quincenales con tema y dejar los parches para los arreglos (ver roadmap) |
| Números de versión | package.json dice 2.0.0, el CHANGELOG 1.12.0, el producto 0.12 y el motor 0.1.0 | Unificar en 0.x antes de la 0.13; el motor puede seguir con su propio número interno |
| Repositorio público sin licencia | Cualquiera puede leer y copiar el código y la configuración de despliegue | Pasarlo a privado antes de la beta, o elegir una licencia a propósito si la idea es abrirlo |
| Datos pesados en el repo | editor/local/datos\_usuario suma unos 9 MB de JSON (versiones, cambios, mapas base) | Moverlos a archivos de ejemplo livianos o fuera del repositorio |
| Archivos gigantes | editor/src/nucleo/editor.ts tiene unas 3.400 líneas | Dividirlo por herramienta cuando se toque la interfaz en la fase Experiencia |
| Stack | FastAPI con PostgreSQL 17, editor en TypeScript con three.js, motor Rust/WASM, Docker y Caddy, despliegue desde la rama production | Está bien elegido para crecer; no hace falta cambiarlo para la 1.0 |
| Pruebas | Unos 86 archivos de prueba (API, sitio, editor, motor) | Correr un conjunto mínimo en cada PR, no solo al publicar |

### Lo que Mathias ya vio en la web

- La vista previa de «Mis mapas» a veces no se dibuja.
- Las opciones del menú de tres puntos no son iguales en todas partes: algunas funcionan bien y otras no.
- Favoritos y plantillas necesitan mejorar.
- «Mis assets» se siente raro de usar.

La auditoría del 10 de diciembre confirmó varios de estos puntos; sus resultados están abajo.

### Auditoría con Claude en Chrome (10 de diciembre de 2026)

Un novato completó 9 de las 10 tareas en unos 22 minutos en total; la que quedó a medias fue ver la animación del personaje dentro del mapa. La base convence (plantillas, dibujar habitaciones, puertas con un clic, exportar con «¿Cuál elijo?», creador de personajes). Lo que frena es la cantidad de cosas en pantalla: 10 herramientas, más de 15 menús y 5 pestañas en el panel derecho, en una ventana de 1150 px donde el catálogo muestra una sola fila.

**Bugs encontrados**

| Bug | Cómo pasa | Gravedad | Versión |
| --- | --- | --- | --- |
| Visor 3D en negro | Paneles → desmarcar «Mostrar las columnas de paneles»: el lienzo queda con ancho 0 | Crítico | 0.13 |
| Se pierde el borrador del creador | Con un borrador abierto, Nuevo → Cancelar (Esc): el lienzo queda vacío igual | Crítico | 0.13 |
| Editor desplazado de lado | Abrir Ambiente o Vista mueve todo el editor 128 px; barra y 3D quedan recortados | Alto | 0.13 |
| Cuarto flotante | Dibujar un cuarto empezando sobre la pared de otro lo pone a 2,6 m de altura | Alto | 0.13 |
| Deshacer rápido se pierde | 5 clics seguidos en Deshacer solo deshacen 1 paso | Medio | 0.13 |
| Búsqueda del catálogo frágil | «lampara» y «alfombra» no dan nada; «cama» devuelve «Cámara»; «AUDIT» no halla «AUDIT – Silla» | Medio | 0.13 |
| Restaurar sin confirmar | Historial → Restaurar se aplica al instante (sí se puede deshacer) | Medio | 0.14 |
| La plantilla pisa el nombre | Nombrar un asset y después elegir plantilla lo renombra «Silla» | Bajo | 0.14 |
| Botón de paneles engañoso | Dice mostrar/ocultar pero abre un menú | Bajo | 0.15 |
| Entradas duplicadas al deshacer | Deshacer varias veces crea entradas nuevas del asistente | Bajo | 0.14 |

**Lo que confunde**

- «Piezas», «Assets» y «Biblioteca» parecen lo mismo.
- «Habitación» es una herramienta y «Edificio» una variante, pero están al mismo nivel en Construir.
- El techo solo se crea en planta; en vista iso dice «haz clic dentro» sin explicar.
- El contador de cambios cuenta 5 por una habitación y 0 por mover; los cambios de ambiente no entran al historial.
- «Mover exacto» recuerda el valor anterior; el historial tiene doble scroll; la barra del Inspector corta «Objeto».
- Seleccionar es «Clic» en Inicio y «Espacio» en el editor; la tecla «?» abre cosas distintas según la pantalla.
- «Asistente» y «Juegos» se quedaron en «Cargando…» durante la prueba.

**Qué falta auditar** (segunda vuelta antes de la 0.15): Notas, Zonas, Guías, Medir, Jerarquía, Minimapa, Recursos, el panel Juego con un objeto seleccionado, Comunidad, Administración, tema claro y oscuro, plantillas de la ventana Nuevo mapa y la animación del personaje dentro del mapa.

### Recorrido del editor (11 dic)

Usando el editor a mano aparecen problemas que las auditorías automáticas no ven: la herramienta funciona, pero se siente tosca y está desordenada. Cada hallazgo tiene su ID en el backlog.

| Área | Lo que pasa hoy | Por qué molesta | Backlog |
| --- | --- | --- | --- |
| Cámara | Con clic derecho orbita alrededor de un centro que no se ve; al bajar no se sabe cuál es el punto de anclaje; entrar a una habitación cuesta mucho | Es lo primero que toca cualquiera; si la cámara confunde, todo lo demás parece difícil | CAM-01 a CAM-10 |
| Arrastrar del catálogo | Al arrastrar se mueve la tarjeta PNG semitransparente sobre el visor, no el objeto; el modelo aparece recién al soltar | Se siente básico; no se ve dónde ni cómo va a quedar | COL-01 a COL-10 |
| Modo Construir | 8 paredes, 21 puertas, 13 ventanas, 13 tipos de piso o plataforma y 10 techos como botones sueltos; Fundación, Piso y Tarima hacen casi lo mismo | Parece duplicado; obliga a leer todo para elegir | CON-01 a CON-08 |
| Catálogo | 264 objetos en categorías planas (Construcción 41, Oficina 22, Bar 21, Comedor 5, Seguridad 11, Vehículos 8, Iluminación 3); filtros que esconden cosas sin avisar | Faltan subcategorías; vehículos y árboles con geometría muy simple | CAT-01 a CAT-12 |
| Texturas | Se importó una imagen dos veces y no apareció en ningún lado; no existe un lugar con las texturas del editor y las propias | El importador no cumple su función y las texturas quedan escondidas detrás de los materiales | TEX-01 a TEX-12 |
| Materiales | La cuadrícula de Mis materiales deja huecos (tarjetas sueltas en columnas distintas); hay 33 materiales de biblioteca y no se distingue qué es material y qué es textura | Se ve roto y confunde los dos conceptos | BIB-05, TEX-01 |
| Geometría | En las esquinas los muros se traspasan y se ven caras que parpadean (z-fighting); el asistente crea muros más largos de la cuenta; un piso de tierra creado en las pruebas quedó invisible y no se puede seleccionar | El editor no detecta ni corrige sus propios choques | GEO-01 a GEO-08 |
| Menús | Mucho contenido repartido en barras, paneles y popovers; a un novato le cuesta encontrar lo que ya existe | El problema no es que falten cosas, es que no se encuentran | UI-01 a UI-10 |
| Enemigos | Los enemigos son assets u objetos; no se pueden publicar como personajes ni animar dentro del editor | Bloquea niveles con vida y la reutilización | PER-01 a PER-12 |
| MCP | La IA no ve ni toca partes que el editor sí tiene (ambiente, texturas, cámara) y no tiene forma de saber qué le falta | Los niveles hechos por IA quedan incompletos | MCP-01 a MCP-16 |

## Principios que guían el roadmap

Cada versión se decide con estas siete reglas. Si una tarea no empuja ninguna, espera.

1. **La primera hora manda.** Alguien sin experiencia termina un mapa que le gusta en 60 minutos, sin tutorial externo.
2. **Menos en pantalla.** Modo Simple por defecto; el modo Avanzado muestra todo. Cada panel se oculta y vuelve con un clic o un atajo.
3. **Lo que ves es lo que exportas.** Si algo se ve en el editor (sol, cielo, efectos, animaciones), llega igual a Unity y Godot. Si no llega, el editor lo avisa.
4. **Paridad web y MCP.** Todo lo que se hace con el mouse se puede hacer por MCP, y al revés. La IA no puede ser ciudadana de segunda.
5. **Nada se rompe en silencio.** Errores claros en palabras simples, deshacer siempre disponible, ningún dato cambia sin que el usuario lo vea.
6. **Medir antes de decidir.** Cada beta deja datos: dónde se traban, qué usan, qué abandonan.
7. **Gratis lo que enamora, pago lo que cuesta.** Crear y aprender es gratis; lo que le cuesta dinero a la plataforma (IA, almacenamiento, render en servidor) y lo profesional se paga.

## Roadmap 0.13 → 1.0

Diecisiete lanzamientos quincenales, del 21 de diciembre de 2026 al 2 de agosto de 2027, y la 1.0 el 30 de agosto de 2027. La 1.0 se mueve dos meses respecto al plan anterior porque entran cinco bloques que hoy frenan a un novato: cámara, colocación, modo Construir, catálogo y texturas. Cada lanzamiento sale un lunes, sube el número menor (0.13, 0.14…) y tiene un tema. Entre lanzamientos salen todos los parches que hagan falta (0.13.1, 0.13.2…), solo con arreglos.

**Cómo se versiona**

- `main` recibe todo el trabajo diario, sin límite de commits.
- `production` recibe un lanzamiento cada dos semanas: versión menor nueva, novedades escritas para usuarios y una sola cosa destacada.
- Un arreglo urgente va directo a `production` como parche, en cualquier momento.
- Si una función no llega al lunes, pasa al siguiente lanzamiento; no se retrasa la fecha.
- Las fechas se ajustan con lo que digan la auditoría y las betas.

&#91;embedded content: fases del roadmap · 0.13 a 1.0 · 3 compuertas de acceso\]

La fase Experiencia es la más larga (0.15 a 0.20) porque es donde hoy se pierde la gente: llegar a un sitio con la cámara, poner un objeto, elegir la herramienta correcta y encontrar una textura. Mundo y juego (0.21 a 0.24) añade cielo, puntos de interés, vida y enemigos que son personajes. Las compuertas quedan en 0.14 (alfa de 5), 0.16 (beta cerrada de 12), 0.26 (beta ampliada) y 1.0.

| Versión | Fecha | Fase | Tema | Entregables principales | Criterio de salida |
| --- | --- | --- | --- | --- | --- |
| 0.13 | 21 dic 2026 | Cimientos | Datos que no se rompen | Los críticos de las auditorías (visor 3D en negro, borrador que vuelve encima de lo nuevo, MC-02); objetos invisibles que no se pueden seleccionar (el piso de tierra del lienzo de pruebas); importador de texturas que guarda la imagen y la muestra; editor desplazado; cuarto flotante; deshacer rápido; búsqueda sin acentos ni guiones; IDs estables; grupos que no se disuelven; «actualizar a la última versión» para assets en mapas; un solo número de versión (0.x); respaldo diario | Cero bugs críticos o altos abiertos y una semana sin pérdida de datos |
| 0.14 | 4 ene 2027 | Cimientos | Lista para 5 amigos | Confirmar antes de restaurar; la plantilla no pisa el nombre; historial sin duplicados; invitaciones, roles y dos pasos revisados; botón de feedback con captura; privacidad (política, borrar cuenta, exportar mis datos); telemetría básica; vista previa de «Mis mapas» y los «Cargando…» de Asistente y Juegos; auditoría visual automática con Playwright en cada lanzamiento | Alfa abierta y los 5 entran sin ayuda |
| 0.15 | 18 ene | Experiencia | Cámara que obedece | Pivote en el punto que está bajo el cursor, con un marcador visible; F enfoca la selección; vuelo con WASD mientras se mantiene clic derecho (como Unity); doble clic para viajar a un punto; muros y techos que se recortan cuando la cámara entra; clic en una habitación para entrar; velocidad que se adapta a la distancia; esquemas de control elegibles (Map Creator, Unity, Blender, Sims) | Un tester entra a una habitación cerrada y vuelve a la vista general en menos de 10 s |
| 0.16 | 1 feb | Experiencia | Biblioteca unificada | Un solo navegador de Contenido con pestañas Assets, Prefabs, Materiales, Texturas, Personajes, Efectos y Sonidos; filtros activos visibles con «limpiar filtros»; menú de tres puntos igual en todas partes; Mis mapas, Favoritos, Plantillas y Mis assets rediseñados; cuadrícula de Mis materiales sin huecos; atajos iguales en Inicio y en el editor | Beta cerrada abierta a 12; encuentran cualquier mapa, asset o textura en menos de 10 s |
| 0.17 | 15 feb | Experiencia | Construir sin duplicados | Modo Simple con 5 botones e Inspector de 3 campos; Construir con una herramienta por tipo (Pared, Piso, Puerta, Ventana, Techo, Escalera, Agua, Camino) y el estilo se elige en una galería de variantes: las 8 paredes, las 21 puertas y las 13 ventanas pasan a ser variantes; las plataformas (tarima, andén, muelle…) pasan a presets de Piso; buscador de comandos (Ctrl+K); popovers dentro del visor | El menú Construir cabe en una pantalla sin scroll |
| 0.18 | 1 mar | Experiencia | Colocar se siente bien | Al arrastrar desde el catálogo se ve el modelo 3D real siguiendo el cursor, no la tarjeta; se apoya en la superficie bajo el cursor y se alinea a paredes; giro con rueda visible; Shift para sellar varias copias; pincel de dispersión para vegetación y props; guías de alineación; Alt + arrastrar reemplaza la selección; autocorrección: muros que se solapan se unen, caras que parpadean (z-fighting) se detectan y se arreglan, objetos que se atraviesan se avisan | Amueblar una habitación con 20 objetos sin abrir el Inspector |
| 0.19 | 15 mar | Experiencia | Catálogo 2.0 | Categorías y subcategorías como en Los Sims o Paralives (por habitación, función y estilo); etiquetas de estilo (medieval, moderno, sci-fi, fantasía); variantes de color en la misma ficha; la IA clasifica cada asset al guardarlo; 600 objetos iniciales con mejor geometría (árboles por especie con niveles de detalle, vehículos detallados, más iluminación, señalización y naturaleza); packs temáticos | 600 objetos y ninguna categoría con menos de 15 |
| 0.20 | 29 mar | Experiencia | Texturas a la vista | Biblioteca de texturas (las del editor y las mías) con vista previa en esfera y cubo; importar PNG, JPG y EXR y detectar mapas PBR por nombre (color, normal, rugosidad, oclusión); escala, repetición y proyección triplanar; crear material desde una textura en un clic; exportar e importar packs; selector de texturas libres (Poly Haven, ambientCG); tutorial de 5 pasos y mapa de ejemplo comentado | Importar una textura y aplicarla a una pared en menos de 1 minuto |
| 0.21 | 12 abr | Mundo y juego | Cielo y ambiente 2.0 | Cielo procedural con atmósfera; HDRI y skybox propio (panorama o 6 caras); capas de nubes; estrellas, lunas, planetas y naves como objetos del cielo que no cuentan como sólidos; ciclo día y noche animado; niebla de altura; presets por bioma (espacio, lava, nieve, desierto, bosque); cambios de ambiente en el historial; export a Unity (material de skybox) y Godot (WorldEnvironment) | El mapa espacial se ve igual en el editor, en Unity y en Godot |
| 0.22 | 26 abr | Mundo y juego | Puntos de interés y export fiel | Marcadores con tipo (inicio, checkpoint, objetivo, botín, NPC, cámara, disparador, salida, zona de encuentro) y datos propios; rutas de patrulla dibujadas en el mapa; panel con la lista de puntos; export como objetos vacíos en Unity y Marker3D en Godot, con etiquetas y un JSON; escenas grandes probadas en los dos motores; plugin de Unity; exportación incremental | Tres mapas de testers abren sin arreglos y con todos sus puntos |
| 0.23 | 10 may | Mundo y juego | Mapas con vida | Animaciones simples (girar, flotar, recorrido, puertas); zonas que disparan eventos; prueba en primera persona con física básica; animación de personajes visible dentro del mapa; rotación en los tres ejes | Un nivel con puertas animadas se recorre en el navegador y llega animado a Unity |
| 0.24 | 24 may | Mundo y juego | Enemigos como personajes | Convertir un asset de piezas en personaje con esqueleto automático (humanoide, cuadrúpedo, robot, torreta); editor de animación con línea de tiempo y presets (quieto, caminar, atacar, morir); publicar como personaje reutilizable; comportamientos básicos (patrullar una ruta, perseguir, disparar) | El robot cápsula patrulla y dispara en Unity |
| 0.25 | 7 jun | Comunidad | MCP 2.0: la IA ve y descubre | Captura 3D desde una cámara; herramientas de ambiente, cielo, texturas, puntos de interés, animación y personajes; una herramienta que lista todo lo que el editor tiene y el MCP todavía no; revisión sin falsos positivos; asistente con las mismas capacidades | La IA arma un nivel completo con cielo, puntos y enemigos y lo revisa desde la vista del jugador |
| 0.26 | 21 jun | Comunidad | Compartir | Perfiles públicos; galería de mapas con «Usar como plantilla»; remezclar assets; valoraciones; comentarios con pin sobre el 3D; cursores en vivo; desafíos semanales; reportar contenido; licencias claras | Beta ampliada abierta y 50 mapas publicados |
| 0.27 | 5 jul | Lanzamiento | Rendimiento | Mapas grandes fluidos (instancias, niveles de detalle); carga rápida (menos de 20 peticiones al abrir el editor, hoy unas 110); mapas sin suelo base | 2.000 objetos a 60 fps en una laptop media |
| 0.28 | 19 jul | Lanzamiento | Alcance | Interfaz en inglés; visor para móvil y tablet; accesibilidad básica; tutoriales en video | Un tester que no habla español termina un mapa |
| 0.29 | 2 ago | Lanzamiento | Listo para cobrar | Planes y pagos; límites por plan; programa Fundadores; lista de espera por oleadas | Primer pago real procesado |
| 1.0 RC | 16 ago | Lanzamiento | Congelado | Solo arreglos; documentación; landing y campaña listas | Dos semanas sin bugs críticos |
| 1.0 | 30 ago 2027 | Lanzamiento | Público | Apertura general | Retención de 7 días por encima de 25 % en el primer mes |

Cada fila es el tema del lanzamiento, no todo lo que entra: el detalle vive en el backlog por áreas de abajo, con un ID por mejora y la versión donde se espera. Lo que no entra en un lunes pasa al siguiente sin mover la fecha.

## Backlog por áreas

El backlog reúne unas 190 mejoras en 15 áreas, cada una con ID, prioridad y versión prevista. P1 entra antes de la 1.0 y bloquea la compuerta de su fase; P2 entra antes de la 1.0 si hay tiempo; P3 va después de la 1.0. Una versión 1.x indica el lanzamiento posterior a la 1.0 donde encaja mejor. Cada lunes se toman primero los P1 del tema de esa versión.

### Cámara y navegación (CAM)

La cámara tiene que hacer obvio dónde está el centro de giro y llevar a cualquier sitio en dos gestos.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| CAM-01 | Pivote en el punto 3D que está bajo el cursor al empezar a orbitar, con un marcador que se ve mientras se gira | P1 | 0.15 |
| CAM-02 | F enfoca la selección y la deja como centro de giro; doble F encuadra todo el mapa | P1 | 0.15 |
| CAM-03 | Modo vuelo: clic derecho sostenido + WASD, Q/E para bajar y subir, rueda para cambiar la velocidad | P1 | 0.15 |
| CAM-04 | Doble clic en una superficie para viajar hasta ella con una transición suave | P1 | 0.15 |
| CAM-05 | Recorte automático: muros y techos entre la cámara y la selección se vuelven transparentes o se cortan (como Los Sims) | P1 | 0.15 |
| CAM-06 | Clic en una habitación del panel o del mapa para entrar con la cámara dentro, a altura de persona | P1 | 0.15 |
| CAM-07 | Esquemas de control elegibles: Map Creator, Unity, Blender, Sims; con una pantalla que muestra los gestos | P2 | 0.15 |
| CAM-08 | La velocidad de zoom y desplazamiento se adapta a la distancia al suelo | P2 | 0.15 |
| CAM-09 | Cubo de navegación clicable (caras, aristas y esquinas) en lugar de la brújula | P2 | 0.17 |
| CAM-10 | Marcadores de cámara guardados por mapa (vistas con nombre) y recorridos para presentar | P3 | 1.1 |
| CAM-11 | Soporte de mando y de ratón 3D | P3 | 1.3 |

### Colocar y arrastrar (COL)

Arrastrar algo al mundo debe mostrar el objeto real y dónde va a quedar antes de soltarlo.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| COL-01 | Al arrastrar desde el catálogo se ve el modelo 3D real siguiendo el cursor, no la tarjeta PNG | P1 | 0.18 |
| COL-02 | El objeto se apoya en la superficie bajo el cursor (suelo, mesa, estante) y se orienta según su normal | P1 | 0.18 |
| COL-03 | Los objetos de pared (cuadros, repisas, lámparas) se pegan a la pared más cercana | P1 | 0.18 |
| COL-04 | Giro con la rueda o R mientras se arrastra, con el ángulo a la vista | P1 | 0.18 |
| COL-05 | Shift al soltar deja el objeto y sigue con otra copia (sellar en serie) | P1 | 0.18 |
| COL-06 | Guías de alineación con objetos cercanos (bordes, centros, distancias iguales) | P2 | 0.18 |
| COL-07 | Pincel de dispersión para vegetación, rocas y props, con densidad, escala y giro al azar | P2 | 0.18 |
| COL-08 | Alt + arrastrar sobre un objeto lo reemplaza conservando posición y giro | P2 | 0.18 |
| COL-09 | Huella en el suelo que se pone roja si choca, y empuje automático al sitio libre más cercano | P2 | 0.18 |
| COL-10 | Colocar en matriz o a lo largo de una curva (vallas, farolas, columnas) | P3 | 1.1 |
| COL-11 | Gizmo de transformación con planos, rotación en tres ejes y valores numéricos al arrastrar | P2 | 0.23 |

### Modo Construir (CON)

Construir debe tener una herramienta por tipo de cosa, y el estilo se elige dentro de cada una.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| CON-01 | Una sola herramienta Pared con galería de estilos (exterior, tabique, bloque, bajo, valla, reja) | P1 | 0.17 |
| CON-02 | Una sola Puerta y una sola Ventana con galería de variantes; las 21 puertas y 13 ventanas pasan a variantes | P1 | 0.17 |
| CON-03 | Piso, Fundación, Tarima, Terraza, Andén y demás pasan a presets de una herramienta Piso o plataforma | P1 | 0.17 |
| CON-04 | Techos como una herramienta con forma (plano, una agua, dos aguas, cuatro aguas…) y techo automático por habitación | P1 | 0.17 |
| CON-05 | Huecos (en pared, piso, techo, trampilla) dentro de la herramienta Hueco | P2 | 0.17 |
| CON-06 | Muros que siguen al ratón con longitud y ángulo en vivo, y cierre automático de habitaciones | P2 | 0.17 |
| CON-07 | Pintar paredes y pisos por habitación con un clic (como Los Sims) | P2 | 0.20 |
| CON-08 | Plantas y pisos: cambiar de nivel con un selector y ver el de abajo en fantasma | P2 | 0.19 |
| CON-09 | Generador de edificios por parámetros (pisos, fachada, ventanas por tramo) | P3 | 1.2 |

### Autocorrección y geometría (GEO)

El editor tiene que detectar sus propios choques y arreglarlos solo, o proponer el arreglo con un clic.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| GEO-01 | Muros que se solapan o se cruzan se unen en una esquina limpia (en L, T o cruz) | P1 | 0.18 |
| GEO-02 | Detección de caras coplanares que parpadean (z-fighting) y corrección con un desplazamiento mínimo | P1 | 0.18 |
| GEO-03 | Aviso de objetos que se atraviesan, con «Separar» en un clic | P1 | 0.18 |
| GEO-04 | Objetos invisibles o sin tamaño: se listan y se pueden seleccionar desde el panel | P1 | 0.13 |
| GEO-05 | Ajuste de longitud: un muro que sobresale de otro se recorta al encuentro | P2 | 0.18 |
| GEO-06 | Panel «Salud del mapa» con flotantes, hundidos, solapes y fuera de límites, cada uno con arreglo | P2 | 0.19 |
| GEO-07 | La revisión del asistente y del MCP usa las mismas reglas y no repite falsos positivos | P1 | 0.25 |
| GEO-08 | Normales invertidas y caras duplicadas en assets se corrigen al guardar | P2 | 0.20 |

### Catálogo y contenido inicial (CAT)

El catálogo inicial pasa de 264 objetos en categorías planas a 600 con subcategorías, estilos y mejor geometría.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| CAT-01 | Árbol de categorías con subcategorías: Construcción › Paredes › Ladrillo; Hogar › Cocina › Electrodomésticos (modelo Sims y Paralives) | P1 | 0.19 |
| CAT-02 | Filtro por habitación (sala, cocina, baño, oficina, bodega, exterior) y por estilo (medieval, moderno, sci-fi, fantasía, industrial) | P1 | 0.19 |
| CAT-03 | Filtros activos siempre visibles como chips, con «limpiar»; nunca una categoría vacía sin explicación | P1 | 0.16 |
| CAT-04 | La IA clasifica cada asset al guardarlo (categoría, subcategoría, estilo, etiquetas) y se puede corregir | P1 | 0.19 |
| CAT-05 | Variantes de color y material en la misma ficha (una silla en 4 maderas, no 4 sillas) | P1 | 0.19 |
| CAT-06 | Naturaleza: árboles por especie (roble, pino, palmera, sauce, abedul) con 3 niveles de detalle, arbustos, flores, rocas, troncos | P1 | 0.19 |
| CAT-07 | Vehículos con ruedas, interiores y luces: de 8 a 25 modelos, con variantes de color | P2 | 0.19 |
| CAT-08 | Iluminación: de 3 a 30 piezas (lámparas de techo, apliques, neón, antorchas, focos, tiras LED) | P1 | 0.19 |
| CAT-09 | Seguridad, señalización y urbanismo: más de 40 piezas cada uno | P2 | 0.19 |
| CAT-10 | Packs temáticos completos: casa moderna, castillo, estación espacial, oficina, bosque, ciudad | P2 | 0.19 |
| CAT-11 | Personajes y criaturas base: humanos, zombis, robots, animales, con animaciones | P2 | 0.24 |
| CAT-12 | Objetos de juego: armas, cofres, llaves, monedas, puertas con cerradura, trampas, plataformas móviles | P2 | 0.23 |
| CAT-13 | Calidad mínima por objeto: escala real, pivote en la base, colisión simple, vista previa con luz uniforme | P1 | 0.19 |
| CAT-14 | Objetos sugeridos según la habitación seleccionada (en una cocina, primero la cocina) | P3 | 1.1 |

### Biblioteca de contenido (BIB)

Un solo lugar reúne todo lo que el editor trae y todo lo que la persona crea o importa.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| BIB-01 | Navegador de Contenido con pestañas: Assets, Prefabs, Materiales, Texturas, Personajes, Efectos, Sonidos, Plantillas | P1 | 0.16 |
| BIB-02 | Dos orígenes claros en cada pestaña: «Del editor» y «Míos» (y después «Comunidad») | P1 | 0.16 |
| BIB-03 | Prefabs: guardar un grupo de objetos como prefab, editarlo y que cambien todas sus copias | P1 | 0.16 |
| BIB-04 | Carpetas y colecciones propias; arrastrar entre ellas | P2 | 0.16 |
| BIB-05 | Cuadrícula sin huecos en Mis materiales y en todas las listas | P1 | 0.16 |
| BIB-06 | Ficha de cada elemento: vista previa, dónde se usa, versiones, licencia, descargar | P2 | 0.16 |
| BIB-07 | «Actualizar a la última versión» en todos los mapas que usan un asset | P1 | 0.13 |
| BIB-08 | Buscador único que encuentra mapas, assets, texturas y personajes a la vez | P2 | 0.16 |
| BIB-09 | Importar y exportar paquetes (.mcpack) con assets, materiales y texturas juntos | P2 | 0.20 |
| BIB-10 | Sonidos ambientales y efectos de sonido colocables en el mapa | P3 | 1.2 |

### Texturas y materiales (TEX)

Las texturas dejan de estar escondidas detrás de los materiales: tienen biblioteca propia, un importador que funciona y paso directo a material.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| TEX-01 | Separar conceptos en la interfaz: una textura es una imagen; un material junta texturas, color, rugosidad y metal | P1 | 0.16 |
| TEX-02 | Arreglar el importador: la imagen subida aparece al instante en Texturas › Mías, con aviso de error si falla | P1 | 0.13 |
| TEX-03 | Biblioteca de texturas con vista previa en esfera, cubo y plano, y filtro por tipo (suelo, pared, madera, metal, tela, naturaleza, sci-fi) | P1 | 0.20 |
| TEX-04 | Importar PNG, JPG, WebP y EXR; detectar mapas PBR por nombre (\_albedo, \_normal, \_roughness, \_ao, \_height) | P1 | 0.20 |
| TEX-05 | Crear material desde una textura en un clic, con los mapas ya conectados | P1 | 0.20 |
| TEX-06 | Escala en metros, repetición, giro y proyección triplanar para que no se estire en muros largos | P1 | 0.20 |
| TEX-07 | Selector de texturas libres de Poly Haven y ambientCG desde el editor, con su licencia | P2 | 0.20 |
| TEX-08 | Reemplazo masivo de material por mapa (ya existe) visible desde la biblioteca | P2 | 0.20 |
| TEX-09 | Exportar texturas y materiales con el mapa a Unity (URP y HDRP) y Godot sin perder mapas | P1 | 0.22 |
| TEX-10 | Pintar texturas por capas sobre el terreno (hierba, tierra, roca) con máscara | P2 | 0.21 |
| TEX-11 | Generador de texturas procedurales (ladrillo, baldosa, madera, ruido) con parámetros | P3 | 1.2 |
| TEX-12 | Pintar sobre un asset (calcas, suciedad, desgaste) | P3 | 1.4 |

### Modelado tipo Blender (MOD)

El creador de assets ya extruye, bisela y corta en bucle; falta convertirlo en un modelador completo pero guiado, que un novato use con presets y un usuario avanzado con atajos de Blender.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| MOD-01 | Modos vértice, arista y cara con selección por caja, lazo, bucle y anillo | P1 | 0.20 |
| MOD-02 | Atajos de Blender opcionales (G, R, S, E, I, Ctrl+R, K, Ctrl+B) con restricción por eje | P2 | 0.20 |
| MOD-03 | Edición proporcional (mover vértices con influencia suave) | P2 | 0.24 |
| MOD-04 | Cuchillo y bisección por plano | P2 | 0.24 |
| MOD-05 | Booleanas no destructivas (unión, diferencia, intersección) para ventanas, huecos y formas | P1 | 0.24 |
| MOD-06 | Modificadores apilables: espejo, matriz, subdivisión, bisel, solidificar, curva | P1 | 1.1 |
| MOD-07 | Desplegado UV automático y editor UV básico | P1 | 1.1 |
| MOD-08 | Pintar color por vértice y asignar varios materiales por cara | P2 | 1.1 |
| MOD-09 | Ajuste a vértices, aristas, caras y cuadrícula con medidas en vivo | P1 | 0.20 |
| MOD-10 | Escultura básica (inflar, suavizar, aplanar, pellizcar) para rocas, terreno y orgánico | P3 | 1.3 |
| MOD-11 | Reducción de polígonos y generación de niveles de detalle automática | P2 | 0.27 |
| MOD-12 | Importar FBX, OBJ, glTF/GLB y .blend con materiales; exportar el asset solo en GLB y FBX | P1 | 0.22 |
| MOD-13 | Presets paramétricos para novatos (mesa, estantería, escalera, arco, columna) que se convierten en malla editable | P2 | 0.20 |
| MOD-14 | Historial de operaciones del modelado con deshacer por paso | P1 | 0.20 |
| MOD-15 | Colisión del asset: automática (caja, cápsula, convexa) o dibujada | P1 | 0.22 |
| MOD-16 | Pivote y origen editables (base, centro, esquina) | P1 | 0.20 |
| MOD-17 | Generar un asset con IA desde texto o imagen y abrirlo en el modelador | P3 | 1.4 |

### Cielo y ambiente (CIE)

El editor ya tiene hora, sol, clima y sombras; falta un sistema de cielo de verdad, para que nadie tenga que construir paredes con estrellas como en el mapa espacial.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| CIE-01 | Cielo procedural con atmósfera física que responde a la hora y al sol | P1 | 0.21 |
| CIE-02 | Skybox propio: panorama HDRI o 6 caras, con rotación y exposición | P1 | 0.21 |
| CIE-03 | Capa de cielo con objetos lejanos (planetas, lunas, naves, montañas) que no cuentan como sólidos ni salen en la revisión | P1 | 0.21 |
| CIE-04 | Nubes por capas con cobertura, velocidad y altura; estrellas y vía láctea de noche | P2 | 0.21 |
| CIE-05 | Ciclo día y noche animado con duración configurable, que se exporta | P2 | 0.21 |
| CIE-06 | Presets por bioma: espacio, lava, nieve, desierto, bosque, ciudad nocturna, submarino | P1 | 0.21 |
| CIE-07 | Niebla de altura y volumétrica por zona | P2 | 0.21 |
| CIE-08 | Agua con olas, reflejos y orillas; lluvia y nieve que se acumulan | P3 | 1.2 |
| CIE-09 | Cielo y ambiente exportados: material de skybox en Unity y WorldEnvironment en Godot | P1 | 0.21 |
| CIE-10 | Zonas de ambiente: al entrar a una cueva o a la nave cambian luz, niebla y sonido | P3 | 1.1 |

### Puntos de interés y diseño de juego (POI)

Los puntos de interés convierten un escenario en un nivel: dónde se empieza, a dónde se va, qué se encuentra y por dónde patrullan los enemigos.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| POI-01 | Marcadores con tipo: inicio, checkpoint, objetivo, botín, NPC, cámara, disparador, salida, zona de encuentro | P1 | 0.22 |
| POI-02 | Panel de puntos de interés con lista, búsqueda, filtros por tipo y salto de cámara | P1 | 0.22 |
| POI-03 | Datos propios por punto (clave y valor) que llegan al motor | P1 | 0.22 |
| POI-04 | Rutas de patrulla y caminos dibujados como curvas con puntos de espera | P1 | 0.22 |
| POI-05 | Export: objetos vacíos con etiquetas en Unity, Marker3D con grupos en Godot y un JSON con todo | P1 | 0.22 |
| POI-06 | Vista de diseño: muestra el recorrido del jugador, distancias entre puntos y zonas sin cobertura | P2 | 0.23 |
| POI-07 | Navmesh: qué partes del mapa son caminables, exportado a los dos motores | P2 | 0.23 |
| POI-08 | Leyenda y mapa 2D del nivel exportable como imagen (para documentación de diseño) | P3 | 1.1 |
| POI-09 | Lógica visual sencilla: «al tocar la llave, abrir la puerta» | P3 | 1.3 |

### Personajes, enemigos y animación (PER)

Un enemigo hecho con piezas tiene que poder convertirse en personaje: con esqueleto, animaciones y la opción de publicarlo para reutilizarlo.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| PER-01 | «Convertir en personaje» desde cualquier asset de piezas | P1 | 0.24 |
| PER-02 | Esqueleto automático por plantilla: humanoide, cuadrúpedo, robot de ruedas, torreta, volador | P1 | 0.24 |
| PER-03 | Editor de animación con línea de tiempo, fotogramas clave y curvas | P1 | 0.24 |
| PER-04 | Animaciones preset: quieto, caminar, correr, atacar, recibir golpe, morir, disparar | P1 | 0.24 |
| PER-05 | Publicar enemigos como personajes reutilizables, no solo como assets u objetos | P1 | 0.24 |
| PER-06 | Ver las animaciones reproduciéndose dentro del mapa | P1 | 0.23 |
| PER-07 | Comportamientos básicos configurables: patrullar una ruta, perseguir, disparar, huir | P2 | 0.24 |
| PER-08 | Vida, daño y barra de vida exportados como componentes | P2 | 0.24 |
| PER-09 | Export a Unity con Animator Controller y a Godot con AnimationTree | P1 | 0.24 |
| PER-10 | Importar animaciones de Mixamo y aplicarlas a personajes humanoides | P2 | 1.1 |
| PER-11 | Personaje jugable con controlador en primera y tercera persona para probar en el navegador | P2 | 0.23 |
| PER-12 | Variantes de un personaje (colores, armas, accesorios) en la misma ficha | P3 | 1.2 |

### Interfaz y menús (UI)

El editor tiene mucho, pero repartido; la meta es que un novato vea poco y encuentre todo.

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| UI-01 | Modo Simple por defecto (Construir, Objetos, Pintar, Ambiente, Exportar) y modo Avanzado con todo lo actual | P1 | 0.17 |
| UI-02 | Buscador de comandos (Ctrl+K) que encuentra herramientas, ajustes, assets y ayuda | P1 | 0.17 |
| UI-03 | Paneles acoplables con distribución guardada (como Unity) y ocultar todo con Tab | P2 | 0.17 |
| UI-04 | Una sola barra superior: hoy conviven barra de herramientas, barra de vista y botones flotantes | P1 | 0.17 |
| UI-05 | Inspector por secciones plegables con lo básico arriba (tamaño, giro, material) | P1 | 0.17 |
| UI-06 | Ayuda contextual: cada herramienta muestra un GIF corto de cómo se usa | P2 | 0.20 |
| UI-07 | Estados vacíos que explican qué hacer («No hay zonas: dibuja una con…» ya existe; llevarlo a todo) | P2 | 0.16 |
| UI-08 | Tema claro y tamaño de interfaz ajustable | P3 | 0.28 |
| UI-09 | Notificaciones y progreso de tareas largas (export, importación, IA) en un solo lugar | P2 | 0.18 |
| UI-10 | Pantalla de inicio con «Continuar», plantillas y tutorial, no solo la lista de mapas | P2 | 0.16 |

### Rendimiento y estabilidad (RND)

| ID | Mejora | Prioridad | Versión |
| --- | --- | --- | --- |
| RND-01 | Menos de 20 peticiones al abrir el editor (hoy unas 110 a /api/db) | P1 | 0.27 |
| RND-02 | Instancias para objetos repetidos y niveles de detalle automáticos | P1 | 0.27 |
| RND-03 | Carga progresiva: primero lo cercano, después lo lejano | P2 | 0.27 |
| RND-04 | Auditoría visual con Playwright en cada lanzamiento (3 tamaños de pantalla, capturas con nombre, consola y red) | P1 | 0.14 |
| RND-05 | Pruebas de regresión del motor Rust y del MCP en cada PR | P1 | 0.14 |
| RND-06 | Modo sin conexión con sincronización al volver | P3 | 1.3 |

### Integraciones (INT)

Map Creator gana valor si conversa con las herramientas que la gente ya usa, en vez de reemplazarlas.

| ID | Integración | Qué hace | Prioridad | Versión |
| --- | --- | --- | --- | --- |
| INT-01 | Plugin de Unity | Importa el mapa con un clic, mantiene prefabs y reimporta solo lo que cambió | P1 | 0.22 |
| INT-02 | Plugin de Godot | Lo mismo en Godot 4, con escenas y recursos nativos | P2 | 0.22 |
| INT-03 | Add-on de Blender | Enviar un asset a Blender y traerlo de vuelta con sus materiales | P2 | 1.1 |
| INT-04 | Unreal Engine | Export por FBX o USD con colisiones y luces | P3 | 1.2 |
| INT-05 | glTF y USD | Export completo del mapa como escena estándar | P2 | 0.22 |
| INT-06 | Poly Haven y ambientCG | Texturas, HDRI y modelos libres desde el editor | P2 | 0.20 |
| INT-07 | Sketchfab | Importar modelos con licencia CC, con la atribución guardada | P3 | 1.2 |
| INT-08 | Mixamo | Animaciones para personajes humanoides | P2 | 1.1 |
| INT-09 | Discord | Bot que publica mapas nuevos y retos; inicio de sesión con Discord | P2 | 0.26 |
| INT-10 | GitHub | Guardar el mapa como archivos en un repo para trabajo en equipo con el juego | P3 | 1.2 |
| INT-11 | itch.io | Publicar el nivel jugable en el navegador | P3 | 1.3 |
| INT-12 | Pagos (Stripe o Paddle) | Suscripciones y marketplace con pagos desde Ecuador | P1 | 0.29 |
| INT-13 | API pública y webhooks | Que otros construyan herramientas sobre Map Creator | P3 | 1.4 |
| INT-14 | Clientes MCP | Guías probadas para Claude, Cursor, VS Code y otros clientes MCP | P2 | 0.25 |
| INT-15 | Roblox y Minecraft | Export experimental a sus formatos (para el público joven) | P3 | 1.5 |

## Después de la 1.0

Tras la 1.0 el foco pasa de «que funcione» a «que la gente gane con esto»: marketplace, colaboración y juegos que se prueban sin salir de la web. Es una dirección, no un compromiso; cada etapa se valida con datos de uso.

Después de la 1.0 los lanzamientos siguen cada dos semanas, agrupados en versiones mayores cada dos meses. Cada una toma los P3 del backlog que le corresponden.

| Versión | Cuándo | Tema | Qué entra (IDs del backlog) |
| --- | --- | --- | --- |
| 1.1 | sep a oct 2027 | Crear mejor | Modificadores y UV (MOD-06 a MOD-08), Mixamo (PER-10, INT-08), add-on de Blender (INT-03), zonas de ambiente (CIE-10), vistas guardadas (CAM-10), colocar en curva (COL-10), MCP de export y modelado (MCP-16, MCP-17) |
| 1.2 | nov a dic 2027 | Mundo más rico | Agua y clima que se acumula (CIE-08), sonidos (BIB-10), generador de edificios (CON-09), texturas procedurales (TEX-11), Unreal, Sketchfab y GitHub (INT-04, INT-07, INT-10), variantes de personaje (PER-12) |
| 1.3 | ene a feb 2028 | Lógica y juego | Lógica visual (POI-09), escultura (MOD-10), publicar en itch.io (INT-11), modo sin conexión (RND-06), mando y ratón 3D (CAM-11) |
| 1.4 | mar a abr 2028 | IA creadora | Assets generados desde texto o imagen (MOD-17), pintar sobre assets (TEX-12), API pública y webhooks (INT-13) |
| 1.5 | may a jun 2028 | Nuevas plataformas | Export experimental a Roblox y Minecraft (INT-15) y lo que pidan los datos de uso |

**A 6 meses de la 1.0 (fin de 2027)**

- Marketplace abierto: vender assets, personajes, plantillas y mapas, con comisión de la plataforma.
- Colaboración en tiempo real: varias personas en el mismo mapa, con cursores y chat.
- Importar modelos de afuera (GLB, FBX, OBJ y SketchUp) y convertirlos en assets editables.
- Plantillas por género: FPS, plataformas, RPG de mazmorras, carreras, arquitectura e interiores.
- IA que genera assets desde un texto o una imagen de referencia, con la misma calidad que los hechos a mano.

**A 12 meses (mediados de 2028)**

- Lógica visual sin código: eventos, interruptores, puertas con llave, enemigos con comportamiento simple.
- Exportar un juego web jugable y compartirlo con un enlace.
- Equipos y organizaciones: proyectos compartidos, permisos finos, facturación por equipo.
- Programa educativo: licencias para colegios y universidades, con lecciones listas.
- API pública para estudios que quieran integrar Map Creator en su flujo.

**A 24 meses (mediados de 2029)**

- Plataforma de publicación: los juegos hechos en Map Creator se juegan dentro de la comunidad, con perfiles de creador y seguidores.
- Modo arquitectura completo: planos con medidas, cortes, cotización de materiales y recorridos virtuales para clientes.
- Exportar a Unreal además de Unity y Godot.
- Ingresos compartidos para creadores top (destacados, colecciones curadas, concursos con premios).

## Fases de beta y comunidad

El acceso se abre en cuatro escalones, y cada uno se gana con datos del anterior. Los primeros se sienten pioneros porque lo son: tienen voz directa y beneficios que nadie más tendrá.

| Fase | Cuándo | Quiénes | Cuántos | Qué se busca | Pasa a la siguiente si |
| --- | --- | --- | --- | --- | --- |
| Alfa de amigos | 0.14 (ene 2027) | Amigos de confianza, perfiles mixtos (alguien que no sepa nada de 3D) | 5 | Encontrar dónde se traban y qué se rompe | Los 5 terminan un mapa y no hay bugs que pierdan datos |
| Beta cerrada | 0.16 a 0.25 (feb a jun) | Invitados por código: estudiantes, devs indie, algún docente | 12 | Validar interfaz, ambiente y export a Unity | Retención de 7 días por encima de 40 % y al menos 3 exports reales |
| Beta ampliada | 0.26 a 0.29 (jun a ago) | Lista de espera (wishlist) por oleadas semanales | 50 a 200 | Comunidad, galería, primeros pagos | 50 mapas publicados y precios validados |
| Lanzamiento | 1.0 (ago 2027) | Público general | Abierto | Crecer con marketing y creadores | — |

**Cómo escuchar a los testers**

- Botón de feedback dentro del editor que adjunta captura, mapa y versión.
- Un servidor de Discord con canales de bugs, ideas y galería.
- Una entrevista de 20 minutos por tester cada dos semanas, viéndolo usar la herramienta en vivo.
- Un reto semanal («mapa de terror en 1 hora») para que haya algo que hacer y mostrar.

**Programa Fundadores**

Todo el que entre antes de la 1.0 recibe la insignia de Fundador en su perfil, prioridad en soporte, acceso anticipado a funciones nuevas y un descuento permanente. Desde la invitación se dice claro que algunas funciones pasarán a ser de pago; así nadie se siente engañado cuando pase.

## Monetización

Dos fuentes de ingreso que se refuerzan: suscripciones por nivel desde la 0.29 y comisión del marketplace después de la 1.0. Los precios de abajo son hipótesis para validar con la beta ampliada, no decisiones.

| Plan | Precio de partida (hipótesis) | Para quién | Incluye |
| --- | --- | --- | --- |
| Gratis | US$ 0 | Quien está probando o aprendiendo | 3 mapas; biblioteca pública; export básico; IA con un cupo pequeño al mes; publicar en la galería |
| Creador | US$ 6 a 9 al mes | Estudiantes y creadores indie | Mapas ilimitados; texturas y materiales propios; export completo a Unity y Godot; más cupo de IA |
| Pro | US$ 15 a 20 al mes | Quien usa la IA a diario o vende | Asistente IA y MCP amplios; personajes y animaciones avanzadas; render en alta calidad; comisión menor al vender |
| Equipo | Por usuario al mes | Estudios pequeños, escuelas | Proyectos compartidos; roles y permisos; colaboración en tiempo real; facturación única |

**Qué se cobra y por qué.** Se limita lo que le cuesta dinero a la plataforma en cada uso: llamadas a la IA, almacenamiento de mapas pesados y render en servidor. Construir, aprender y publicar en la galería queda gratis, porque eso trae gente y contenido.

**Marketplace.** Los creadores ponen precio a sus assets, personajes, plantillas y mapas; la plataforma se queda con una comisión (por ejemplo, 20 % en plan Gratis y Creador, 12 % en Pro). Necesita antes: licencias de uso claras, revisión de contenido copiado de otras marcas, pagos a creadores y una forma de reportar.

**Trato a los Fundadores.** Seis meses del plan Creador gratis después de la 1.0, luego 50 % de descuento mientras mantengan la suscripción, comisión reducida de por vida en el marketplace y su nombre en los créditos de la 1.0. Las funciones que pasan a pago se anuncian con al menos un mes de aviso.

Antes de cobrar conviene revisar con un contador o abogado los temas de facturación, impuestos por país y los términos del marketplace; aquí solo está la estructura.

## MCP y asistente IA

El MCP ya es una ventaja real: una IA armó tres niveles completos con él. Para la 1.0 tiene que alcanzar al editor y «ver» lo que construye. Prioridades, de mayor a menor impacto:

| ID | Mejora | Por qué | Prioridad | Versión |
| --- | --- | --- | --- | --- |
| MCP-01 | Herramienta `capacidades`: lista todo lo que el editor tiene, qué expone el MCP y qué no, con la versión | Hoy la IA no sabe qué existe y no ve; adivina o se queda corta | P1 | 0.14 |
| MCP-02 | IDs estables y validación de entradas (parámetros desconocidos dan error, no se ignoran) | Los IDs que cambian rompen referencias; los parámetros ignorados confunden | P1 | 0.13 |
| MCP-03 | Actualizar las copias de un asset en un mapa y borrar assets propios | Hoy hay que reimportar el modelo dentro del mapa para ver la versión nueva | P1 | 0.13 |
| MCP-04 | Herramienta de ambiente y cielo: hora, sol, clima, skybox, niebla, presets y capa de cielo | El editor ya lo tiene; la IA no puede tocarlo ni leerlo | P1 | 0.21 |
| MCP-05 | Captura 3D desde una cámara (posición, dirección, hora) y recorrido en primera persona | Hoy la IA solo ve la planta; no puede juzgar cómo se ve un nivel desde el jugador | P1 | 0.25 |
| MCP-06 | Texturas: listar, importar desde URL o archivo, crear material desde textura | La IA no ve ni usa texturas, solo colores y materiales con nombre | P1 | 0.20 |
| MCP-07 | Puntos de interés y rutas: crear, listar, editar, exportar | Para armar niveles jugables, no solo escenarios | P1 | 0.22 |
| MCP-08 | Personajes desde assets, esqueleto, animación y publicar como personaje | Hoy los enemigos solo pueden ser assets u objetos | P1 | 0.24 |
| MCP-09 | Animaciones y eventos (girar, flotar, recorrido, disparadores) | Niveles con vida, no solo decorado | P2 | 0.23 |
| MCP-10 | Rotación en tres ejes y escala no uniforme por eje propio | Asteroides, naves en picada y escombros solo giran en Y | P1 | 0.23 |
| MCP-11 | Revisión sin falsos positivos con las mismas reglas que el editor (efectos no sólidos, límites reales, capa de cielo excluida) | Los avisos falsos ensucian cada respuesta | P1 | 0.25 |
| MCP-12 | Render por capas visibles, sin volúmenes de efectos, y render desde ángulo libre | La vista en planta queda tapada por cielo, niebla y postprocesado | P1 | 0.21 |
| MCP-13 | Operaciones de Construir con variantes (pared estilo X, puerta variante Y) en vez de tipos sueltos | Sigue la unificación del modo Construir | P2 | 0.17 |
| MCP-14 | Autocorrección por MCP: unir muros, quitar z-fighting, separar solapes | La IA crea muros que se traspasan y no tiene cómo arreglarlos | P1 | 0.18 |
| MCP-15 | Catálogo con subcategorías, estilos y variantes en `buscar_catalogo` | La IA elige mejor si ve la misma organización que la persona | P2 | 0.19 |
| MCP-16 | Exportar y verificar en Unity o Godot y devolver errores del motor | Cerrar el ciclo: la IA sabe si el mapa llega bien | P3 | 1.1 |
| MCP-17 | Modelado por MCP: booleanas, modificadores, UV | Assets más finos que hoy, que solo se arman con primitivas | P3 | 1.1 |

**Asistente dentro del editor.** Que use el mismo MCP por debajo, para mantener una sola lógica. Para un novato es la entrada principal: «haz una plaza medieval con mercado» y después ajusta a mano. Su uso se mide en créditos por plan, porque cada llamada cuesta.

**Guías para cualquier IA.** Publicar recetas probadas (castillo, nivel FPS, interior de casa, escena espacial) que cualquier IA conectada pueda seguir. Reduce errores y enseña a la comunidad lo que la herramienta puede hacer.

## Auditoría de la web con Claude en Chrome

La forma recomendada es que Claude en Chrome recorra map-creator.stellarcodestudio.com con tu sesión iniciada, como si fuera un usuario nuevo, y entregue un reporte con capturas. Es la que mejor ve la interfaz real; el MCP no ve menús ni paneles. Toma entre una y dos horas, así que conviene dejarla corriendo.

**Antes de empezar**

- [ ] Crear un mapa vacío llamado «AUDITORÍA — no borrar» para que pruebe sin tocar tus niveles.
- [ ] Dejar la sesión iniciada en Chrome y la extensión con permiso para el sitio.
- [ ] Pegar el prompt de abajo tal cual y dejarlo trabajar.

**Prompt para pegar en Claude en Chrome**

```
Eres un auditor de producto y UX. Vas a evaluar Map Creator (https://map-creator.stellarcodestudio.com), un editor 3D en el navegador para crear mapas de videojuegos (exporta a Unity y Godot), assets con piezas y personajes. Su público es gente que NO sabe diseñar ni programar. Estoy con mi sesión iniciada.

REGLAS
- No borres, publiques, compartas ni pagues nada. No cambies ajustes de la cuenta ni conexiones.
- Trabaja solo dentro del mapa «AUDITORÍA — no borrar» y en assets nuevos que crees con el prefijo «AUDIT –».
- Si algo pide confirmación destructiva, cancela y anótalo.
- Toma una captura de cada pantalla, menú y panel que abras, con nombre claro (ej. 07_editor_panel_ambiente.png). Graba un GIF de las tareas largas.

PARTE 1 — INVENTARIO
Recorre todo el sitio y lista cada sección, menú, panel, botón y atajo que encuentres: inicio/app, mapas, editor 3D (todas las barras, paneles, vistas Planta/Frente/Lateral/Iso/1.ª persona, capas, grilla, snap, colisiones, ejes, techos, paredes, notas, asistente, historial, versiones), ambiente (hora, sol, clima, sombras), terreno, efectos, assets y su creador, personajes y sus animaciones, texturas y materiales, biblioteca y comunidad, exportar, cuenta, conexiones y permisos. Para cada uno: qué hace, dónde está, si funcionó y captura.

PARTE 2 — TAREAS DE USUARIO NOVATO (cronometra cada una)
1. Crear un mapa nuevo desde cero y entender qué es cada parte de la pantalla.
2. Construir una casa de 2 cuartos con puerta, ventanas y techo.
3. Decorarla con 10 objetos de la biblioteca y moverlos, girarlos y escalarlos.
4. Cambiar el ambiente a atardecer con niebla y luego a noche.
5. Crear un asset simple (una silla) en el creador de assets y ponerlo en el mapa.
6. Aplicar una misma textura a varios objetos.
7. Crear un personaje y ponerlo en el mapa con una animación.
8. Ocultar todos los paneles para ver solo el 3D y volver a mostrarlos.
9. Deshacer 5 cambios y volver a una versión guardada.
10. Encontrar cómo exportar a Unity (sin descargar si pide algo raro).
Para cada tarea anota: tiempo, pasos, dónde te trabaste, qué no se entendía, errores y capturas.

PARTE 3 — EVALUACIÓN
Puntaje del 1 al 5 por sección en: claridad para un novato, utilidad, estabilidad, consistencia visual y velocidad.

ENTREGA UN REPORTE CON ESTA ESTRUCTURA
1. Resumen en 5 líneas: impresión general para un novato.
2. Tabla de secciones: sección | qué hace | puntajes | captura | comentario.
3. Resultado de las 10 tareas: tarea | tiempo | completó sí/no | dónde se trabó.
4. Lo que más me gustó (top 10) y por qué.
5. Lo que no me gustó o confunde (top 10), con captura.
6. Bugs: título | pasos para reproducir | resultado esperado | resultado real | gravedad (crítico, alto, medio, bajo) | captura.
7. Interfaz: menús incoherentes, nombres que no se entienden, demasiadas cosas en pantalla, paneles difíciles de ocultar; propuesta concreta de cómo reorganizarlos (modo simple vs avanzado).
8. Ideas para que alguien sin experiencia logre un mapa bonito en su primera hora.
9. Ideas para comunidad y colaboración con otros usuarios.
10. Lista priorizada de mejoras: impacto alto/bajo x esfuerzo alto/bajo.
Escribe en español, frases cortas, sin relleno.
```

**Después.** Comparte el reporte y las capturas aquí: se cruzan con este roadmap, se mueven tareas entre versiones y se suman los bugs a la 0.13. Si prefieres que lo haga yo directamente desde tu navegador, también se puede; solo tarda más y necesitas dejar la sesión abierta.

## Métricas, riesgos y próximos pasos

Seis números dicen si el roadmap va bien; se miden desde la 0.13 con telemetría básica y anónima.

| Métrica | Qué mide | Meta para la 1.0 |
| --- | --- | --- |
| Tiempo al primer mapa | Minutos desde crear la cuenta hasta guardar un mapa con al menos 20 objetos | Menos de 60 |
| Activación | Porcentaje de cuentas nuevas que terminan un mapa en su primera sesión | 50 % |
| Retención a 7 días | Porcentaje que vuelve a la semana | Por encima de 25 % |
| Exports exitosos | Mapas que abren en Unity o Godot sin arreglos | 90 % |
| Sesiones sin error | Sesiones sin fallos ni pérdida de datos | 99 % |
| Recomendación | Del 0 al 10, ¿lo recomendarías? (beta testers) | 8 o más de promedio |

**Riesgos**

- **Querer todo a la vez.** Una sola persona manteniendo cerca de 70 herramientas. Mitigación: cada versión tiene un objetivo y un criterio de salida; lo que no entra, espera.
- **Costo de la IA.** Si el asistente es gratis e ilimitado, cada usuario cuesta dinero. Mitigación: créditos por plan desde la beta ampliada.
- **Contenido copiado en el marketplace.** Personajes o marcas protegidas subidos para vender. Mitigación: términos claros, botón de reportar y revisión antes de publicar en venta.
- **Rendimiento en el navegador.** Mapas grandes que van lentos en laptops normales. Mitigación: la 0.27 entera dedicada a eso.
- **Dependencia de una sola persona.** Mitigación: documentar la arquitectura y los flujos clave antes de la beta ampliada.

**Próximos pasos**

- [ ] Correr la segunda vuelta de auditoría con lo que faltó revisar (Notas, Zonas, Guías, Comunidad, Administración y demás).
- [ ] Elegir a los 5 amigos de la alfa, con al menos uno que no sepa nada de 3D.
- [ ] Cerrar los bugs que cambian o pierden datos y sacar la 0.13.
- [ ] Decidir los nombres finales de los planes y validar precios con 5 conversaciones.
- [ ] Abrir el servidor de Discord y el formulario de lista de espera.
- [ ] Revisar este roadmap cada dos versiones con los datos de las betas.
