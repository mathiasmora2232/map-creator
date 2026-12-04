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
  [k: string]: unknown;
}

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  es_admin: boolean;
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
  ruta?: string;
  enviado?: boolean;
}

export interface Sesion {
  id: string;
  dispositivo: string;
  ip: string | null;
  creado: string;
  expira: string;
  actual: boolean;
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
  activos_7d: number;
  proyectos: number;
  documentos: number;
  bytes_archivos: number;
  bytes_base: number;
  registro_abierto: boolean;
  correo: boolean;
}

export interface UsuarioAdmin {
  id: string;
  nombre: string;
  email: string;
  es_admin: boolean;
  creado: string;
  ultimo_acceso: string | null;
  proyectos: number;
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
  retirado?: boolean;
  publicado?: boolean;
  biblioteca?: 'base' | 'comunidad' | 'mio';
  en_catalogo?: number | null;
  hay_version_nueva?: boolean;
  actualizado?: string;
}
export interface OpcionesFicha { usos: string[]; apoyos: string[]; licencias: Record<string, string>; estados: string[] }

/* Modelos con piezas (api/app/modelos.py): el creador de assets y crear_modelo */
export type FormaPieza = 'caja' | 'cilindro' | 'cono' | 'esfera' | 'cupula' | 'prisma' | 'torno' | 'extrusion' | 'tubo' | 'loft';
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
  textura?: TexturaPieza;                       // imagen sobre la pieza (api/app/texturas.py)
  caras?: Partial<Record<CaraCaja, TexturaPieza>>; // solo caja: otra textura en alguna cara
}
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
export interface TokenApi {
  id: string;
  nombre: string;
  prefijo: string;
  creado: string;
  ultimo_uso: string | null;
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
  mensajes?: any[];
  revisiones?: Record<string, string>;
}
