/* Nombres en pantalla y agrupación de los parámetros de Personajes. La tabla de verdad (rangos, valores por defecto, piezas) viene del
   servidor (GET /api/personajes/opciones = nucleo/src/personaje/parametros.json); aquí solo va cómo se presenta. */
import type { ParametrosPersonaje, TablaPersonajes } from '../tipos';

export const ETIQUETAS: Record<string, string> = {
  sexo: 'Hombre ↔ mujer', altura_m: 'Altura', edad: 'Edad', complexion: 'Complexión', musculo: 'Músculo', grasa: 'Grasa', hombros: 'Hombros',
  cadera: 'Cadera', pecho: 'Pecho', piernas: 'Largo de piernas', brazos: 'Largo de brazos', cuello: 'Cuello', cabeza: 'Tamaño de la cabeza',
  mandibula: 'Mandíbula', menton: 'Mentón', pomulos: 'Pómulos', nariz_largo: 'Largo de la nariz', nariz_ancho: 'Ancho de la nariz',
  ojos_tamano: 'Tamaño de los ojos', ojos_separacion: 'Separación de los ojos', boca_ancho: 'Ancho de la boca', labios: 'Labios',
  orejas: 'Orejas', cejas: 'Cejas', piel: 'Piel', ojos: 'Ojos', pelo: 'Pelo', barba: 'Barba'
};

export const GRUPOS: Record<'cuerpo' | 'cara', [string, string[]][]> = {
  cuerpo: [['Básico', ['sexo', 'edad', 'altura_m']], ['Forma', ['complexion', 'musculo', 'grasa', 'hombros', 'cadera', 'pecho']],
    ['Proporciones', ['piernas', 'brazos', 'cuello', 'cabeza']]],
  cara: [['Rostro', ['mandibula', 'menton', 'pomulos']], ['Nariz', ['nariz_largo', 'nariz_ancho']], ['Ojos y cejas', ['ojos_tamano', 'ojos_separacion', 'cejas']],
    ['Boca y orejas', ['boca_ancho', 'labios', 'orejas']]]
};

export const OPCION: Record<string, string> = {
  calvo: 'Calvo', rapado: 'Rapado', corto: 'Corto', medio: 'Media melena', largo: 'Largo', coleta: 'Coleta', mono: 'Moño', rizado: 'Rizado',
  ninguna: 'Sin barba', sombra: 'Sombra', bigote: 'Bigote', perilla: 'Perilla', corta: 'Corta', larga: 'Larga',
  camiseta: 'Camiseta', camisa: 'Camisa', sudadera: 'Sudadera', chaqueta: 'Chaqueta', chaleco_reflectivo: 'Chaleco de obra', abrigo: 'Abrigo',
  vestido: 'Vestido', falda: 'Falda', pantalon: 'Pantalón', vaquero: 'Vaquero', pantalon_corto: 'Pantalón corto', botas: 'Botas',
  zapatillas: 'Zapatillas', zapatos: 'Zapatos', casco_obra: 'Casco de obra', gorra: 'Gorra', sombrero: 'Sombrero', gorro: 'Gorro de lana',
  gafas: 'Gafas', gafas_sol: 'Gafas de sol', guantes: 'Guantes', cinturon: 'Cinturón', bufanda: 'Bufanda', mochila: 'Mochila'
};

export const ANIMACIONES: Record<string, string> = { quieto: 'Quieto', caminar: 'Caminar', correr: 'Correr', sentarse: 'Sentado', saludar: 'Saludar',
  atacar: 'Atacar', lanzar_hechizo: 'Hechizo', golpeado: 'Golpeado', morir: 'Morir' };
/** Las que se hacen una vez (en la vista se repiten con una pausa). */
export const UNA_VEZ = ['atacar', 'lanzar_hechizo', 'golpeado', 'morir'];
/** Roles de juego (la lista válida sale de parametros.json → juego.roles). */
export const ROLES: Record<string, string> = { npc: 'NPC', enemigo: 'Enemigo', jefe: 'Jefe', aliado: 'Aliado', jugador: 'Jugador' };
/** Calidad al exportar: triángulos del LOD0 (0 = sin reducir). */
export const CALIDADES: [number, string][] = [[30000, 'Alta · 30 000'], [20000, 'Media · 20 000'], [10000, 'Baja · 10 000'], [0, 'Sin reducir']];

/** Zonas de ropa en el orden en que se muestran. */
export const ZONAS: [string, string][] = [['torso', 'Torso'], ['abrigo', 'Encima'], ['chaleco', 'Chaleco'], ['piernas', 'Piernas'], ['pies', 'Pies'],
  ['cabeza', 'Cabeza'], ['cara', 'Cara'], ['cuello', 'Cuello'], ['manos', 'Manos'], ['cintura', 'Cintura'], ['espalda', 'Espalda']];

export const PALETAS: Record<string, string[]> = {
  piel: ['#f3d6c1', '#e8bf9f', '#d9a37e', '#c99a78', '#b07a52', '#8d5a3b', '#6b4329', '#4a2e1d'],
  ojos: ['#5a3b22', '#7a5230', '#3d6b8f', '#5b8a5a', '#8a8f96', '#2a1d14'],
  pelo: ['#1c1714', '#3b2a1e', '#6b4a2e', '#a0743f', '#d9b56e', '#b5502c', '#9a9a9a', '#e8e4dc']
};

const al = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
const entre = (a: number, b: number): number => a + Math.random() * (b - a);

/** Un personaje al azar creíble (ropa completa, colores de la paleta). */
export function azar(t: TablaPersonajes): ParametrosPersonaje {
  const mujer = Math.random() < 0.5;
  const cuerpo: Record<string, number> = {};
  for (const [n, min, max, def] of t.cuerpo) cuerpo[n] = +Math.min(max, Math.max(min, def + (Math.random() - 0.5) * (max - min) * 0.45)).toFixed(2);
  cuerpo.sexo = mujer ? +entre(0.85, 1).toFixed(2) : +entre(0, 0.15).toFixed(2);
  cuerpo.altura_m = +(mujer ? entre(1.55, 1.78) : entre(1.65, 1.92)).toFixed(2);
  cuerpo.edad = Math.round(entre(19, 70));
  const cara: Record<string, number> = {};
  for (const [n, min, max, def] of t.cara) cara[n] = +Math.min(max, Math.max(min, def + (Math.random() - 0.5) * 0.5)).toFixed(2);
  const color = (n: string): string => { const r = t.ropa.find(x => x[0] === n); return Math.random() < 0.4 && r ? r[2] : '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); };
  const ropa = [mujer && Math.random() < 0.3 ? 'vestido' : al(['camiseta', 'camisa', 'sudadera'])];
  if (ropa[0] !== 'vestido') ropa.push(mujer && Math.random() < 0.3 ? 'falda' : al(['pantalon', 'vaquero', 'pantalon_corto']));
  ropa.push(al(['zapatillas', 'zapatos', 'botas']));
  if (Math.random() < 0.25) ropa.push(al(['chaqueta', 'abrigo']));
  if (Math.random() < 0.2) ropa.push(al(['gorra', 'sombrero', 'gorro']));
  if (Math.random() < 0.2) ropa.push(al(['gafas', 'gafas_sol']));
  return {
    cuerpo, cara,
    colores: { piel: al(PALETAS.piel), ojos: al(PALETAS.ojos), pelo: cuerpo.edad > 58 && Math.random() < 0.6 ? '#9a9a9a' : al(PALETAS.pelo.slice(0, 6)) },
    pelo: mujer ? al(['medio', 'largo', 'coleta', 'mono', 'rizado', 'corto']) : al(['rapado', 'corto', 'corto', 'medio', 'rizado', 'calvo']),
    barba: mujer ? 'ninguna' : al(['ninguna', 'ninguna', 'sombra', 'bigote', 'perilla', 'corta', 'larga']),
    ropa: ropa.map(pieza => ({ pieza, color: color(pieza) })), animacion: 'quieto'
  };
}
