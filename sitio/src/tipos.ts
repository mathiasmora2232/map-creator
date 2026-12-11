/* Tipos de lo que devuelve la API (api/app/rutas/*.py). Si cambia un endpoint, se cambia aquí y tsc avisa dónde se usa. */

export type Rol = 'dueno' | 'editor' | 'lector';

export interface Preferencias {
  tema?: 'claro' | 'oscuro' | null;
  color_avatar?: string | null;
  vista_inicial?: '' | 'planta' | 'iso' | null;
  sin_recorridos?: boolean | null;
  recorrido_panel?: boolean | null;
  recorrido_editor?: boolean | null;
  pasos_ocultos?: boolean | null;
  enlace_creado?: boolean | null;
  novedades_vista?: string | null;   // última versión cuya página Novedades vio
  novedades_aviso?: string | null;   // última versión cuyo aviso «Hay novedades» cerró
  [k: string]: unknown;
}

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  es_admin: boolean;
  rol: RolCuenta;
  /** Nivel efectivo por sección (rol + lo propio): ninguno, ver, editar o publicar. */
  permisos: Record<string, Nivel>;
  mantener_sesion: boolean;
  preferencias: Preferencias;
  email_verificado: boolean;
  dos_pasos: boolean;
  bio: string;
  empresa: string;
  avatar_v: number;
  correo_activo: boolean;
  registro_abierto: boolean;
}

export interface Proyecto {
  id: string;
  nombre: string;
  descripcion: string;
  plantilla: string;
  mapa_inicial: string;
  creado: string;
  actualizado: string;
  archivado: string | null;
  rol: Rol;
  favorito: boolean;
  abierto: string | null;
  dueno_nombre: string;
  dueno_id: string;
  n_miembros: number;
  n_cambios: number;
  acceso_expira?: string | null;
  /** Vista real del mapa que sube el editor (null: vacío o todavía sin abrir; el panel dibuja un plano). */
  miniatura?: string | null;
  /** Si el mapa es un nivel de un juego (Panel → Juegos). */
  juego?: { id: string; titulo: string; nivel: number; total: number } | null;
}

export interface Plantilla {
  id: string;
  nombre: string;
  descripcion: string;
  etiqueta: string;
  origen: 'sistema' | 'usuario';
  mia?: boolean;
  autor?: string;
  visibilidad?: 'privada' | 'publica';
  usos?: number;
  n_documentos?: number;
}

export interface Miembro {
  id: string;
  nombre: string;
  email: string;
  avatar_v: number;
  rol: Rol;
  creado: string;
  expira: string | null;
  vencido: boolean;
  invitacion_id: string | null;
}

export type EstadoInvitacion = 'activa' | 'caducada' | 'agotada' | 'revocada';

/** «Pedir acceso» desde la portada (Administración → Solicitudes). */
export interface SolicitudAcceso { id: string; nombre: string; email: string; mensaje: string; estado: 'pendiente' | 'atendida' | 'descartada'; creado: string; atendida: string | null; atendida_por: string | null }
export interface Invitacion {
  id: string;
  proyecto_id: string | null;
  rol: 'editor' | 'lector' | null;
  nota: string;
  creado: string;
  expira: string | null;
  usos_max: number | null;
  usos: number;
  revocada: string | null;
  acceso_dias: number | null;
  creado_por_nombre: string;
  estado: EstadoInvitacion;
  usado_por: { id: string; nombre: string; email: string; fecha: string }[];
  token?: string;
  ruta?: string;               // siempre que se pueda recuperar (token cifrado en el servidor)
  enviado?: boolean;
  recuperable?: boolean;       // false: enlace de antes de la migración 024, no se puede volver a mostrar
  cuenta_rol?: 'editor' | 'lector' | null;           // enlaces de registro: rol con que entra la cuenta
  cuenta_permisos?: Partial<Record<string, Nivel>>;  // y sus permisos propios por sección
}

export type RolCuenta = 'admin' | 'editor' | 'lector';
export type Nivel = 'ninguno' | 'ver' | 'editar' | 'publicar';

export interface Sesion {
  id: string;
  dispositivo: string;
  ip: string | null;
  creado: string;
  ultimo_uso: string;
  actual?: boolean;
}

export interface EventoSesion {
  fecha: string;
  evento: string;
  texto: string;
  ip: string | null;
  dispositivo: string;
}

export interface Perfil {
  creado: string;
  mapas: number;
  compartidos: number;
  cambios: number;
  invitaciones: number;
}

export interface ResumenAdmin {
  usuarios: number;
  fallos_nuevos?: number;
  activos_7d: number;
  proyectos: number;
  documentos: number;
  bytes_archivos: number;
  bytes_base: number;
  registro_abierto: boolean;
  correo: boolean;
  suspendidos: number;
  gasto_ia_mes: number;
  llamadas_ia_mes: number;
  ia: boolean;
}

export interface UsuarioAdmin {
  id: string;
  nombre: string;
  email: string;
  es_admin: boolean;
  rol: RolCuenta;
  permisos: Record<string, Nivel>;
  permisos_propios: Record<string, Nivel>;
  suspendido: string | null;
  creado: string;
  ultimo_acceso: string | null;
  ultimo_login: string | null;
  sesiones_activas: number;
  mantener_sesion: boolean;
  proyectos: number;
  ia_llamadas_hora: number | null;
  ia_llamadas_dia: number | null;
  ia_tope_mes: number | null;
  ia_tokens_mes: number | null;
  llamadas_mes: number;
  tokens_mes: number;
  gasto_mes: number;
  fijo_admin: boolean;
}

export interface OpcionesAdmin {
  roles: RolCuenta[];
  secciones: { id: string; nombre: string; niveles: Nivel[] }[];
  por_rol: Record<RolCuenta, Record<string, Nivel>>;
  limites_servidor: { llamadas_hora: number; llamadas_dia: number; tope_mes: number; tokens_mes: number };
  eventos: Record<string, string>;
  sesion: { acceso_horas: number; inactividad_horas: number; mantener_dias: number };
}

export interface EventoAuditoria {
  id: number;
  creado: string;
  tipo: 'sesion' | 'admin' | 'plataforma';
  evento: string;
  usuario_id: string | null;
  usuario_nombre: string | null;
  usuario_email: string | null;
  actor_id: string | null;
  actor_nombre: string | null;
  ip: string | null;
  dispositivo: string;
  detalle: Record<string, any> | null;
}

export interface PaginaAuditoria {
  eventos: EventoAuditoria[];
  mas: boolean;
  siguiente: number | null;
}

export interface ActividadUsuario {
  usuario: UsuarioAdmin;
  sesiones: Sesion[];
  eventos: EventoAuditoria[];
  uso: { mes: string; llamadas: number; tokens_entrada: number; tokens_salida: number; gasto: number }[];
}

export interface InfoInvitacion {
  tipo: 'proyecto' | 'registro';
  invita: string;
  proyecto: string | null;
  descripcion: string;
  plantilla: string | null;
  rol: 'editor' | 'lector' | null;
  acceso_dias: number | null;
  registro_abierto: boolean;
  cuenta?: { rol: RolCuenta; permisos: Record<string, Nivel> } | null;   // enlaces de registro: con qué entra la cuenta
}

/* Respuestas de entrar/registro */
export interface RespuestaEntrada {
  id?: string;
  nombre?: string;
  email?: string;
  dos_pasos?: boolean;
  desafio?: string;
  verificar?: boolean;
  proyecto?: { id: string; mapa_inicial: string } | null;
}

/* Biblioteca de assets (api/app/rutas/biblioteca.py) */
export interface AssetBiblioteca {
  id: string;
  nombre: string;
  descripcion: string;
  categoria: string;
  etiquetas: string[];
  visibilidad: 'privada' | 'publica';
  tamano_m: number[] | null;
  escala: number;
  mini: string | null;
  bytes: number;
  usos: number;
  creado: string;
  autor: string;
  autor_id: string | null;
  mio: boolean;
  url: string;
  con_piezas?: boolean;
  estado?: 'borrador' | 'guardado' | 'archivado' | 'papelera';
  subcategoria?: string;
  uso?: string;
  apoyo?: string;
  estilo?: string;
  materiales?: string[];
  licencia?: string;
  version?: number;
  origen_id?: string | null;
  origen_autor?: string;
  utilizable?: { clase: string; [k: string]: unknown } | null;   // api/app/componentes.py: null = prop
  retirado?: boolean;
  publicado?: boolean;
  biblioteca?: 'base' | 'comunidad' | 'mio';
  en_catalogo?: number | null;
  hay_version_nueva?: boolean;
  actualizado?: string;
}
export interface OpcionesFicha { usos: string[]; apoyos: string[]; licencias: Record<string, string>; estados: string[]; utilizables?: Record<string, string> }

/* Modelos con piezas (api/app/modelos.py): el creador de assets y crear_modelo */
export type FormaPieza = 'caja' | 'cilindro' | 'cono' | 'esfera' | 'cupula' | 'prisma' | 'torno' | 'extrusion' | 'tubo' | 'loft' | 'malla';
export type Detalle = 'basico' | 'medio' | 'alto';
export type V3 = [number, number, number];
export interface Pieza {
  forma: FormaPieza;
  centro: V3;
  tamano: V3;
  giro?: V3;
  color: string;
  rugosidad?: number;
  metal?: number;
  opacidad?: number;
  brillo?: boolean;
  arriba?: number;
  nombre?: string;
  detalle?: Detalle;
  bisel?: number;        // m
  irregular?: number;
  semilla?: number;
  perfil?: number[][];   // torno [radio, y] · extrusion [x, y]
  camino?: number[][];   // tubo [x, y, z]
  radio?: number;        // tubo, m
  secciones?: number[][]; // loft [z, ancho, y0, y1, estrecho, redondo]
  recto?: boolean;
  vertices?: number[][];  // malla: [x, y, z] en el cubo unidad (−0,5…0,5)
  poligonos?: number[][]; // malla: índices de vértices, antihorario visto desde fuera
  simetria?: string;      // malla: ejes del modificador espejo ('x', 'xz'…), reflejado en el plano 0 (no confundir con espejo, que duplica la pieza)
  pieza?: EnlacePieza;    // si vino de una pieza reutilizable (docs/DISENO_PIEZAS.md)
  textura?: TexturaPieza;                       // imagen sobre la pieza (api/app/texturas.py)
  caras?: Partial<Record<CaraCaja, TexturaPieza>>; // solo caja: otra textura en alguna cara
}
export interface EnlacePieza { id: string; v: number; ins: string; o?: number[] }
export type CaraCaja = 'derecha' | 'izquierda' | 'arriba' | 'abajo' | 'frente' | 'atras';
export interface TexturaPieza {
  id: string;            // de la base («madera_clara») o tuya («u:<id>»)
  escala?: number;       // metros que ocupa la imagen
  giro?: number;         // grados
  mover?: [number, number];
  tinte?: string;        // #rrggbb que multiplica la imagen
  brillo?: number;       // 0–1
}
export interface TexturaBiblioteca { id: string; nombre: string; base: boolean; mia?: boolean; color_medio: string; escala: number; color: string; publicada?: boolean }

/* Tokens de acceso personales (api/app/rutas/tokens.py) */
/** Cuenta → Conexiones: una app conectada por OAuth (conector de claude.ai u otro cliente). */
export interface ConexionApp {
  id: string;
  app: string;
  sitio: string | null;
  creado: string;
  ultimo_uso: string | null;
  publicar: boolean;
}
export interface Conexiones {
  url_mcp: string | null;
  conexiones: ConexionApp[];
}

export interface TokenApi {
  id: string;
  nombre: string;
  prefijo: string;
  creado: string;
  ultimo_uso: string | null;
  publicar: boolean;
  token?: string;
}

/** Conversación con la IA (GET /api/asistente/sesiones). */
export interface SesionIA {
  id: string;
  origen: 'panel' | 'editor' | 'creador';
  titulo: string;
  n_mensajes: number;
  archivada: boolean;
  creado: string;
  actualizado: string;
  proyecto: { id: string; nombre: string; mapa: string; rol: string } | null;
  mapa: string | null;
  asset: { id: string; nombre: string } | null;
  carpeta?: { id: string; nombre: string; icono: string; juego: boolean } | null;
  mensajes?: any[];
  revisiones?: Record<string, string>;
}

/* Personajes (api/app/personajes.py; la tabla es nucleo/src/personaje/parametros.json) */
export type Prenda = { pieza: string; color?: string; color2?: string };
export interface ParametrosPersonaje {
  cuerpo?: Record<string, number>;
  cara?: Record<string, number>;
  colores?: Record<string, string>;
  pelo?: string;
  barba?: string;
  ropa?: Prenda[];
  animacion?: string;
  /** datos de juego (van al exportar: personaje.json de Unity) */
  juego?: { rol?: string; clase?: string; vida?: number };
}
export interface TablaPersonajes {
  formato: number;
  /** [nombre, mínimo, máximo, por defecto, descripción] */
  cuerpo: [string, number, number, number, string][];
  cara: [string, number, number, number, string][];
  /** [nombre, por defecto, descripción] */
  colores: [string, string, string][];
  pelo: string[];
  barba: string[];
  /** [pieza, zona, color por defecto, descripción] */
  ropa: [string, string, string, string][];
  /** roles válidos y vida [mínimo, máximo, por defecto] */
  juego?: { roles: string[]; vida: [number, number, number] };
  animaciones: string[];
}
export interface Personaje {
  id: string;
  autor_id: string | null;
  autor: string;
  nombre: string;
  descripcion: string;
  parametros: ParametrosPersonaje;
  mini: string | null;
  bytes: number;
  visibilidad: 'privada' | 'publica';
  version: number;
  estado: 'guardado' | 'papelera';
  usos: number;
  creado: string;
  actualizado: string;
  con_glb: boolean;
  mio: boolean;
  biblioteca: 'mio' | 'base' | 'comunidad';
  publicado: boolean;
  url: string;
  resumen: string;
  version_historial?: number | null;
}
export interface VersionPersonaje { version: number; nombre: string; mini: string | null; origen: string; nota: string; resumen: string; creado: string; actual: boolean }

/** Carpeta del asistente o juego (api/app/juegos.py). Un juego es una carpeta con niveles en orden. */
export interface Carpeta {
  id: string;
  es_juego: boolean;
  nombre: string;
  subtitulo: string;
  descripcion: string;
  icono: string;
  instrucciones: string;
  archivada: boolean;
  creado: string;
  actualizado: string;
  n_mapas: number;
  n_assets: number;
  n_archivos: number;
  n_conversaciones: number;
}

export interface MapaCarpeta {
  id: string;
  nivel: number;
  proyecto_nombre: string;
  mapa_inicial: string;
  rol: Rol | null;
  nombre: string;
  subtitulo: string;
  descripcion: string;
  objetivo: string;
  actualizado: string;
}

export interface AssetCarpeta {
  id: string;
  nombre: string;
  categoria: string;
  subcategoria: string;
  mini: string | null;
  tamano_m: number[] | null;
  personaje: boolean;
  propio: boolean;
  anadido_por: 'persona' | 'ia';
}

export interface CarpetaDetalle extends Carpeta {
  mapas: MapaCarpeta[];
  assets: AssetCarpeta[];
  archivos: { id: string; nombre: string; clase: string; mini?: string | null }[];
}

export interface ManifiestoJuego {
  formato: 'map-creator-juego';
  version: number;
  titulo: string;
  subtitulo: string;
  descripcion: string;
  instrucciones: string;
  niveles: { nivel: number; proyecto: string; mapa: string; nombre: string; subtitulo: string; descripcion: string; objetivo: string }[];
  recursos: { id: string; nombre: string; categoria: string; personaje: boolean; tamano_m: number[] | null; archivo: string }[];
}

/* Novedades (CHANGELOG.md → /api/novedades; mismo formato que api/app/novedades.py) */
export interface PuntoNovedad { titulo: string; texto: string }
export interface SeccionNovedad { nombre: 'Agregado' | 'Cambiado' | 'Arreglado' | 'Eliminado' | 'Seguridad'; puntos: PuntoNovedad[] }
export interface VersionApp { version: string; fecha: string; secciones: SeccionNovedad[] }
export interface Novedades { version: string; fecha: string | null; commit: string; vista: string | null; versiones: VersionApp[] }

/* Administración → Tokens de desarrollo (MCP de administración, /api/admin/tokens-desarrollo) */
export interface TokenDesarrollo {
  id: string; nombre: string; prefijo: string; scopes: string[]; ips: string[]; vence: string; creado: string;
  ultimo_uso: string | null; revocado: string | null; estado: 'activo' | 'vencido' | 'revocado'; dueno: string; dueno_id: string;
}
export interface ConexionMcpAdmin { url_mcp: string; comando: string; enlace_claude: string }
export interface ListaTokensDesarrollo extends ConexionMcpAdmin { tokens: TokenDesarrollo[]; scopes: { id: string; que: string }[]; dias_max: number }
export interface TokenDesarrolloNuevo extends TokenDesarrollo, ConexionMcpAdmin { token: string }

/* Reportes de fallos (api/app/fallos.py) */
export type EstadoFallo = 'nuevo' | 'visto' | 'en_arreglo' | 'arreglado' | 'no_se_reproduce' | 'duplicado';
export type GravedadFallo = 'molesto' | 'bloquea' | 'datos';
export interface Fallo {
  id: string; numero: number; que_paso: string; esperaba: string; gravedad: GravedadFallo; estado: EstadoFallo;
  duplicado_de: string | null; duplicado_numero: number | null; pagina: string; version_app: string; version_motor: string;
  creado: string; actualizado: string; respuesta: string | null; comentarios: number; captura: boolean; imagen: boolean; sin_leer: boolean;
  usuario_id?: string | null; autor?: string | null; autor_email?: string | null; comentario_nuevo?: boolean;
}
export interface ComentarioFallo { id: string; equipo: boolean; texto: string; cambio: string | null; autor: string | null; creado: string }
export interface FalloDetalle extends Fallo { contexto: Record<string, any>; hilo: ComentarioFallo[]; duplicados?: { id: string; numero: number }[] }
export interface ListaFallosAdmin { fallos: Fallo[]; por_estado: Record<string, number>; nuevos: number; versiones: string[] }
