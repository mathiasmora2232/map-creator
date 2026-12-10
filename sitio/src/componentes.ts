/* Utilizables (armas, vehículos, herramientas, llaves, consumibles, recogibles) y efectos (estelas, luces, partículas, decals, niebla y
   postprocesado): el limpiador de la tabla nucleo/src/componentes.json (docs/DISENO_UTILIZABLES_EFECTOS.md).
   Gemelos: nucleo/src/componentes.rs y api/app/componentes.py; los tres pasan nucleo/src/casos_componentes.json
   (node sitio/pruebas/prueba_componentes.mjs). El editor lo recibe empaquetado como window.OOComponentes (editor/js/lib/componentes.js). */
import TABLA_JSON from '../../nucleo/src/componentes.json';

export type Def = { t: string; def?: unknown; min?: number; max?: number; opciones?: string[] };
type Clase = { nombre: string; plural?: string; recoger?: boolean; campos: Record<string, Def> };
export interface Tabla {
  version: number;
  comunes_utilizable: Record<string, Def>;
  utilizables: Record<string, Clase>;
  efectos: Record<string, Clase>;
  presets_particulas: Record<string, Record<string, unknown>>;
  catalogo_utilizables: Record<string, { n: string; tam: number[]; u: Record<string, unknown> }>;
}
export type Objeto = Record<string, unknown>;

export const TABLA = TABLA_JSON as unknown as Tabla;
export const MAX_PUNTOS = 16, MAX_COMPONENTES = 8;
const COLOR = /^#[0-9a-fA-F]{6}$/;

/** = r3 del editor y de Rust (la mitad sube) */
export const r3 = (x: number): number => { const r = Math.floor(x * 1000 + 0.5) / 1000; return r === 0 ? 0 : r; };
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const rango = (d: Def, x: number): number => Math.max(d.min ?? -Infinity, Math.min(d.max ?? Infinity, x));
const copia = <T>(v: T): T => v === undefined ? v : JSON.parse(JSON.stringify(v));
const esObj = (v: unknown): v is Objeto => !!v && typeof v === 'object' && !Array.isArray(v);

function punto(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const out: number[] = [];
  for (const x of v.slice(0, 3)) { const n = num(x); if (n == null) return null; out.push(r3(Math.max(-50, Math.min(50, n)))); }
  return out;
}
function rueda(v: unknown): Objeto | null {
  if (!esObj(v)) return null;
  const p = punto(v.p); if (!p) return null;
  const r = num(v.radio);
  return { p, radio: r == null ? 0.35 : r3(Math.max(0.05, Math.min(5, r))), motriz: v.motriz === true, gira: v.gira === true };
}
function campo(d: Def, v: unknown, extra?: unknown): unknown {
  const defecto = copia(extra !== undefined && extra !== null ? extra : d.def);
  switch (d.t) {
    case 'num': { const n = num(v); return n == null ? defecto : r3(rango(d, n)); }
    case 'entero': { const n = num(v); return n == null ? defecto : rango(d, Math.floor(n + 0.5)); }
    case 'bool': return typeof v === 'boolean' ? v : defecto;
    case 'texto': return typeof v === 'string' ? Array.from(v.trim()).slice(0, 60).join('') : defecto;
    case 'opcion': return typeof v === 'string' && (d.opciones || []).includes(v) ? v : defecto;
    case 'color': return typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : defecto;
    case 'punto': return punto(v) ?? defecto;
    case 'puntos': return Array.isArray(v) ? v.map(punto).filter((p): p is number[] => !!p).slice(0, MAX_PUNTOS) : defecto;
    case 'ruedas': return Array.isArray(v) ? v.map(rueda).filter((r): r is Objeto => !!r).slice(0, MAX_PUNTOS) : defecto;
  }
  return null;
}
function campos(defs: Record<string, Def>, v: unknown, extra?: Objeto | null): Objeto {
  const o = esObj(v) ? v : {}, out: Objeto = {};
  for (const [k, d] of Object.entries(defs)) out[k] = campo(d, o[k], extra ? extra[k] : undefined);
  return out;
}

/** {clase, …campos, peso, recoger} de un utilizable, o null si la clase no existe */
export function utilizable(v: unknown): Objeto | null {
  if (!esObj(v) || typeof v.clase !== 'string' || !TABLA.utilizables[v.clase]) return null;
  const d = TABLA.utilizables[v.clase];
  return { clase: v.clase, ...campos(d.campos, v), ...campos(TABLA.comunes_utilizable, v, typeof d.recoger === 'boolean' ? { recoger: d.recoger } : null) };
}
/** los campos de un efecto (sin la clase), o null si la clase no existe */
export function fx(clase: unknown, v: unknown): Objeto | null {
  const d = typeof clase === 'string' ? TABLA.efectos[clase] : undefined; if (!d) return null;
  let extra: Objeto | null = null;
  if (clase === 'particulas') extra = TABLA.presets_particulas[esObj(v) && typeof v.preset === 'string' ? v.preset : 'fuego'] || null;
  return campos(d.campos, v, extra);
}
function listaNum(v: unknown, n: number, def: number, mn: number, mx: number): number[] {
  const l = Array.isArray(v) ? v : [], out: number[] = [];
  for (let i = 0; i < n; i++) { const x = i < l.length ? num(l[i]) : null; out.push(x == null ? def : r3(Math.max(mn, Math.min(mx, x)))); }
  return out;
}
/** un efecto pegado a un objeto: {clase, p, giro, tam, fx} */
export function componente(v: unknown): Objeto | null {
  if (!esObj(v) || typeof v.clase !== 'string') return null;
  const f = fx(v.clase, v.fx); if (!f) return null;
  return { clase: v.clase, p: punto(v.p) || [0, 0, 0], giro: listaNum(v.giro, 2, 0, -360, 360), tam: listaNum(v.tam, 3, 1, 0.01, 200), fx: f };
}
export const componentes = (v: unknown): Objeto[] => (Array.isArray(v) ? v : []).map(componente).filter((c): c is Objeto => !!c).slice(0, MAX_COMPONENTES);

const valida = (v: unknown): v is Objeto => esObj(v) && typeof v.clase === 'string' && !!TABLA.utilizables[v.clase];
/** props.utilizable (gana campo a campo), si no el del asset, si no el del catálogo; con props.utilizable = false (o null) es un prop */
export function utilizableDe(props: unknown, asset?: unknown, catalogo?: unknown): Objeto | null {
  const p = esObj(props) ? props : {};
  if ('utilizable' in p && (p.utilizable === null || p.utilizable === false)) return null;   /* prop a propósito (false: el editor no guarda null) */
  const fuentes = [catalogo, asset, p.utilizable];
  const top = [...fuentes].reverse().find(valida); if (!top) return null;
  const junto: Objeto = {};
  for (const f of fuentes) if (valida(f) && f.clase === top.clase) Object.assign(junto, f);
  return utilizable(junto);
}
export function deCatalogo(subtipo: unknown): Objeto | null {
  const it = TABLA.catalogo_utilizables[String(subtipo || '')]; return it ? copia(it.u) : null;
}
export const nombreUtilizable = (clase: string): string => TABLA.utilizables[clase]?.nombre || clase;
export const nombreEfecto = (clase: string): string => TABLA.efectos[clase]?.nombre || clase;
