/* Las piezas en three.js. Las mallas salen de mallas.ts (gemela de api/app/mallas.py): lo que se ve en el creador es lo que se guarda. La pieza se coloca con position = centro, rotation = giro (grados, XYZ) y scale = tamano. */
import * as THREE from 'three';
import { caraDe, clave, unitaria, uvTextura, type Cara, type Malla } from './mallas';
import type { FormaPieza, Pieza, TexturaPieza } from '../tipos';

const cache = new Map<string, THREE.BufferGeometry>();

/* Con textura, la geometría lleva coordenadas (dependen del tamaño en metros) y, si la caja cambia alguna cara, un grupo por textura. */
const conTextura = (p: Pieza): boolean => !!(p.textura || (p.caras && Object.keys(p.caras).length));
const ajuste = (t: TexturaPieza) => ({ escala: t.escala || escalaBase(t.id), giro: t.giro || 0, mover: t.mover || [0, 0] as [number, number] });
const texDeCara = (p: Pieza, c: Cara): TexturaPieza | undefined => (p.caras && p.caras[c]) || p.textura;
const claveTex = (t?: TexturaPieza): string => (t ? JSON.stringify([t.id, t.escala, t.giro, t.mover, t.tinte, t.brillo]) : '');

export function geometria(p: Pieza): THREE.BufferGeometry {
  if (conTextura(p)) return geometriaTextura(p);
  const k = clave(p);
  let g = cache.get(k);
  if (!g) {
    let m: Malla;
    try { m = unitaria(p); } catch { m = unitaria({ forma: 'caja', centro: [0, 0, 0], tamano: [1, 1, 1], color: '#999999' }); }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m[0].flat(), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(m[1].flat(), 3));
    g.setIndex(m[2].flat());
    if (cache.size > 600) cache.clear();
    cache.set(k, g);
  }
  return g;
}

function geometriaTextura(p: Pieza): THREE.BufferGeometry {
  const k = 'tx' + clave(p) + JSON.stringify([p.tamano, p.textura, p.caras]);
  const hay = cache.get(k); if (hay) return hay;
  let m: Malla;
  try { m = unitaria(p); } catch { m = unitaria({ forma: 'caja', centro: [0, 0, 0], tamano: [1, 1, 1], color: '#999999' }); }
  const [v, n, t] = m, s = p.tamano, conCaras = !!(p.caras && Object.keys(p.caras).length);
  const texV = v.map((_, i) => (conCaras ? texDeCara(p, caraDe(n[i], s)) : p.textura));
  const uv: number[] = [];
  v.forEach((q, i) => { const tx = texV[i]; const [a, b] = tx ? uvTextura(q, n[i], s, ajuste(tx)) : [0, 0]; uv.push(a, -b); });
  // triángulos ordenados por textura: el grupo k usa el material k de materialesDe(p)
  const claves = texturasDe(p).map(claveTex), cubos: number[][][] = claves.map(() => []);
  for (const tri of t) cubos[Math.max(0, claves.indexOf(claveTex(texV[tri[0]])))].push(tri);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const idx: number[] = []; cubos.forEach((c, i) => { const ini = idx.length; for (const tri of c) idx.push(...tri); g.addGroup(ini, idx.length - ini, i); });
  g.setIndex(idx);
  if (cache.size > 600) cache.clear();
  cache.set(k, g);
  return g;
}

/* Las texturas distintas de una pieza (la primera, la de la pieza o «sin textura»), en orden fijo. */
function texturasDe(p: Pieza): (TexturaPieza | undefined)[] {
  const out: (TexturaPieza | undefined)[] = [p.textura], vistas = new Set([claveTex(p.textura)]);
  for (const c of ['derecha', 'izquierda', 'arriba', 'abajo', 'frente', 'atras'] as Cara[]) {
    const t = p.caras && p.caras[c]; if (t && !vistas.has(claveTex(t))) { vistas.add(claveTex(t)); out.push(t); }
  }
  return out;
}

/* Imágenes de las texturas (piden sesión, como toda la biblioteca). Una textura que no carga deja la pieza con su color. */
const imagenes = new Map<string, THREE.Texture>();
let escalas: Record<string, number> = {};
export function fijarEscalas(e: Record<string, number>): void { escalas = e; }
function escalaBase(id: string): number { return escalas[id] || 1; }
function imagen(id: string, tipo: 'color' | 'normal'): THREE.Texture {
  const k = id + '/' + tipo; let t = imagenes.get(k);
  if (!t) {
    t = new THREE.TextureLoader().load(`/api/biblioteca/texturas/${encodeURIComponent(id)}/${tipo}.jpg`, undefined, undefined, () => { /* sin imagen: se ve el color */ });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    if (tipo === 'color') t.colorSpace = THREE.SRGBColorSpace;
    imagenes.set(k, t);
  }
  return t;
}


function materialTextura(p: Pieza, t: TexturaPieza): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  pintarMaterial(m, p);
  m.map = imagen(t.id, 'color'); m.normalMap = imagen(t.id, 'normal');
  m.color.set(t.tinte || '#ffffff');
  m.roughness = Math.max(0.04, (p.rugosidad ?? 0.8) * (1 - 0.85 * (t.brillo || 0)));
  m.needsUpdate = true;
  return m;
}

/* Material (o lista de materiales, uno por grupo de la geometría) de una pieza. */
export function materialesDe(p: Pieza): THREE.Material | THREE.Material[] {
  if (!conTextura(p)) return material(p);
  const ts = texturasDe(p);
  return ts.length === 1 && ts[0] ? materialTextura(p, ts[0]) : ts.map(t => (t ? materialTextura(p, t) : material(p)));
}

/* Repinta una malla ya hecha (al cambiar color, textura o tamaño). */
export function pintarMalla(o: THREE.Mesh, p: Pieza): void {
  for (const m of ([] as THREE.Material[]).concat(o.material)) m.dispose();
  o.material = materialesDe(p);
}

export function material(p: Pieza): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  pintarMaterial(m, p);
  return m;
}

export function pintarMaterial(m: THREE.MeshStandardMaterial, p: Pieza): void {
  const opa = p.opacidad ?? 1;
  m.color.set(p.color);
  m.roughness = p.rugosidad ?? 0.75;
  m.metalness = p.metal ?? 0;
  m.opacity = opa;
  m.transparent = opa < 1;
  m.depthWrite = opa >= 1;
  m.side = opa < 1 ? THREE.DoubleSide : THREE.FrontSide;
  m.emissive.set(p.brillo ? p.color : '#000000');
  m.emissiveIntensity = p.brillo ? 1 : 0;
  m.needsUpdate = true;
}

const R = THREE.MathUtils.degToRad;
export function colocar(o: THREE.Object3D, p: Pieza): void {
  o.position.set(p.centro[0], p.centro[1], p.centro[2]);
  const g = p.giro || [0, 0, 0];
  o.rotation.set(R(g[0]), R(g[1]), R(g[2]), 'XYZ');
  o.scale.set(p.tamano[0], p.tamano[1], p.tamano[2]);
}

export function malla(p: Pieza): THREE.Mesh {
  const m = new THREE.Mesh(geometria(p), materialesDe(p));
  m.castShadow = true; m.receiveShadow = true;
  colocar(m, p);
  return m;
}

export const ICONOS: Record<FormaPieza, string> = {
  caja: '<svg viewBox="0 0 32 32"><path d="M16 4 27 9.5v13L16 28 5 22.5v-13z" fill="currentColor" fill-opacity=".14"/><path d="M5 9.5 16 15l11-5.5M16 15v13M16 4 27 9.5v13L16 28 5 22.5v-13z"/></svg>',
  cilindro: '<svg viewBox="0 0 32 32"><ellipse cx="16" cy="8" rx="9" ry="3.5" fill="currentColor" fill-opacity=".14"/><path d="M7 8v16c0 2 4 3.5 9 3.5s9-1.5 9-3.5V8"/><ellipse cx="16" cy="8" rx="9" ry="3.5"/></svg>',
  cono: '<svg viewBox="0 0 32 32"><path d="M16 4 25 24c0 2-4 3.5-9 3.5S7 26 7 24z" fill="currentColor" fill-opacity=".14"/><path d="M16 4 25 24M16 4 7 24"/><path d="M7 24c0 2 4 3.5 9 3.5s9-1.5 9-3.5"/></svg>',
  esfera: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="currentColor" fill-opacity=".14"/><circle cx="16" cy="16" r="11"/><path d="M5 16c0 3 5 5 11 5s11-2 11-5" stroke-dasharray="2 2"/></svg>',
  cupula: '<svg viewBox="0 0 32 32"><path d="M5 22a11 11 0 0 1 22 0z" fill="currentColor" fill-opacity=".14"/><path d="M5 22a11 11 0 0 1 22 0"/><ellipse cx="16" cy="22" rx="11" ry="3.5"/></svg>',
  prisma: '<svg viewBox="0 0 32 32"><path d="M3 25 11 11l8 14z" fill="currentColor" fill-opacity=".14"/><path d="M3 25 11 11l8 14zM11 11l9-4 8 14-9 4"/></svg>',
  torno: '<svg viewBox="0 0 32 32"><path d="M11 4h10c0 5-3 5-3 9s7 5 7 10c0 3-4 5-9 5s-9-2-9-5c0-5 7-6 7-10s-3-4-3-9z" fill="currentColor" fill-opacity=".14"/><path d="M11 4h10c0 5-3 5-3 9s7 5 7 10c0 3-4 5-9 5s-9-2-9-5c0-5 7-6 7-10s-3-4-3-9z"/></svg>',
  extrusion: '<svg viewBox="0 0 32 32"><path d="M4 12h9v8h8v8H4z" fill="currentColor" fill-opacity=".14"/><path d="M4 12h9v8h8v8H4zM4 12l7-7h9l-7 7M20 5v8l-7 7M21 20l7-7h-8M28 13v8l-7 7"/></svg>',
  tubo: '<svg viewBox="0 0 32 32"><path d="M4 24c10 0 8-16 24-16M4 29c14 0 12-16 24-16" /><ellipse cx="28" cy="10.500" rx="1.500" ry="2.500"/><ellipse cx="4" cy="26.500" rx="1.500" ry="2.500"/></svg>',
  loft: '<svg viewBox="0 0 32 32"><path d="M3 20c2-4 6-5 9-6 3-4 11-4 13 0 3 1 4 3 4 6v3H3z" fill="currentColor" fill-opacity=".14"/><path d="M3 20c2-4 6-5 9-6 3-4 11-4 13 0 3 1 4 3 4 6v3H3z"/></svg>',
  malla: '<svg viewBox="0 0 32 32"><path d="M6 10 16 5l10 5v12l-10 5-10-5z" fill="currentColor" fill-opacity=".14"/><path d="M6 10 16 5l10 5v12l-10 5-10-5zM6 10l10 5 10-5M16 15v12M11 7.5v12l10 5M21 7.5v12l-10 5"/><circle cx="16" cy="15" r="1.6" fill="currentColor"/></svg>',
};

export const NOMBRES: Record<FormaPieza, string> = { caja: 'Caja', cilindro: 'Cilindro', cono: 'Cono', esfera: 'Esfera', cupula: 'Cúpula', prisma: 'Tejado', torno: 'Torneado', extrusion: 'Perfil', tubo: 'Tubo', loft: 'Carrocería', malla: 'Malla' };
export const PISTAS: Record<FormaPieza, string> = {
  caja: 'Paredes, tablas, patas, mesas', cilindro: 'Postes, troncos, ruedas, columnas', cono: 'Pinos, puntas, conos de tráfico',
  esfera: 'Copas de árbol, bolas, lámparas', cupula: 'Cúpulas, tapas, iglús', prisma: 'Tejados a dos aguas, rampas', torno: 'Jarrones, ruedas, balaustres, copas', extrusion: 'Letras, soportes, perfiles con contorno propio',
  tubo: 'Barandillas, cables, manillares, ramas', loft: 'Carrocerías, cascos, cuerpos curvos', malla: 'Malla editable: extruir, biselar, cortar (Tab)',
};
