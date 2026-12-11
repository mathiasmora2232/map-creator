/* Creador de assets (/creador): un editor sencillo para hacer objetos 3D con piezas (caja, cilindro, cono, esfera, cúpula, tejado),
   pensado para quien no sabe modelar. Plantillas para empezar, formas con un clic, flechas para mover/girar/escalar, colores y
   acabados con botones, deshacer, borrador automático y la IA para crear o cambiar el modelo con palabras.
   Guarda en la biblioteca (POST /api/biblioteca/modelos, PUT /api/biblioteca/modelos/{id}) con las piezas, así se puede volver a abrir
   (?id=<asset>). El .glb y la miniatura los genera el servidor (api/app/modelos.py) con las mismas formas que pinta formas.ts. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { api, aviso, esc, ErrorApi, rutaSegura, urlCreador, urlMisAssets } from '../comun';
import { $, $$, ls } from '../dom';
import type { CaraCaja, FormaPieza, Pieza, Proyecto, TexturaBiblioteca, TexturaPieza, V3 } from '../tipos';
import { colocar, fijarEscalas, geometria, ICONOS, malla, NOMBRES, pintarMalla, PISTAS } from './formas';
import { chatGuardado, iniciarChat } from './chat';
import { ACABADOS, acabadoDe, CATEGORIAS, EJEMPLOS_IA, PALETA, PLANTILLAS } from './plantillas';
import { iniciarEdicion } from './edicion';
import { iniciarPiezas } from './piezas';
import { iniciarUtilizable } from './utilizable';
import { nombreUtilizable } from '../componentes';
import * as MD from './modelado';
import { botonFallos, deLienzo } from '../fallos';

const FORMAS: FormaPieza[] = ['caja', 'cilindro', 'cono', 'esfera', 'cupula', 'prisma', 'torno', 'extrusion', 'tubo', 'loft'];
const TAM_INICIAL: Record<FormaPieza, V3> = { caja: [1, 1, 1], cilindro: [0.6, 1, 0.6], cono: [0.8, 1.2, 0.8], esfera: [0.8, 0.8, 0.8], cupula: [1, 0.5, 1], prisma: [1.4, 0.7, 1.2], torno: [0.6, 1, 0.6], extrusion: [1, 1, 0.3], tubo: [1.2, 0.8, 0.4], loft: [1, 0.8, 2], malla: [1, 1, 1] };
/* Lo que necesita cada forma nueva para existir (se puede pedir otra cosa al asistente o copiar de una plantilla). */
const GEO_INICIAL: Partial<Record<FormaPieza, Partial<Pieza>>> = {
  torno: { perfil: [[0.5, 0], [0.55, 0.06], [0.25, 0.18], [0.35, 0.5], [0.9, 0.75], [1, 1]] },
  extrusion: { perfil: [[0, 0], [1, 0], [1, 0.25], [0.3, 0.4], [0.25, 1], [0, 1]] },
  tubo: { camino: [[0, 0, 0.5], [0.05, 0.8, 0.5], [0.5, 1, 0.5], [0.95, 0.8, 0.5], [1, 0, 0.5]], radio: 0.03 },
  loft: { secciones: [[0, 0.6, 0.15, 0.7, 0.8, 0.5], [0.3, 1, 0, 1, 0.85, 0.35], [0.7, 1, 0, 0.9, 0.85, 0.35], [1, 0.5, 0.1, 0.5, 0.9, 0.6]] },
};
const PROPIOS = ['arriba', 'bisel', 'perfil', 'camino', 'radio', 'secciones', 'recto', 'irregular', 'semilla', 'vertices', 'poligonos', 'simetria'] as const;
function ponerForma(p: Pieza, f: FormaPieza): void { for (const k of PROPIOS) delete p[k]; p.forma = f; Object.assign(p, structuredClone(GEO_INICIAL[f] || {})); }
let claveBorrador = 'mc-creador-borrador';   // + id del usuario (arrancar): cada cuenta tiene su borrador en este navegador
const MAX_HISTORIA = 120;
const r2 = (v: number, d = 3): number => Math.round(v * 10 ** d) / 10 ** d;
const num = (v: number): string => r2(v, 2).toString().replace('.', ',');
const GRAD = THREE.MathUtils.radToDeg;

/* ───────────── estado ───────────── */
let piezas: Pieza[] = [];
let mallas: THREE.Mesh[] = [];
let sel: number[] = [];
let assetId: string | null = null;     // asset que se está editando (si es mío, Guardar lo actualiza)
let assetMio = false;
type Meta = { descripcion: string; categoria: string; visibilidad: string; uso?: string; apoyo?: string; subcategoria?: string; estilo?: string; materiales?: string[]; version?: number; mini?: string; utilizable?: Record<string, any> | null };
const META0: Meta = { descripcion: '', categoria: 'general', visibilidad: 'privada' };
let meta: Meta = { ...META0 };
const USOS: [string, string][] = [['', '—'], ['puerta', 'Puerta'], ['ventana', 'Ventana'], ['baranda', 'Baranda'], ['mueble', 'Mueble'], ['decoracion', 'Decoración'], ['iluminacion', 'Iluminación'], ['vegetacion', 'Vegetación'], ['vehiculo', 'Vehículo'], ['estructura', 'Estructura'], ['señal', 'Señal'], ['equipo', 'Equipo'], ['otro', 'Otro']];
const APOYOS: [string, string][] = [['', '—'], ['suelo', 'En el suelo'], ['pared', 'En la pared'], ['techo', 'Colgado del techo'], ['mesa', 'Sobre una mesa'], ['agua', 'En el agua']];
let historia: string[] = [], hPos = -1;
let iman = true, guardadoEn = '';
let iaActiva = false, iaOcupada = false;
const params = new URLSearchParams(location.search);

/* ───────────── escena ───────────── */
const vista = $('#crVista');
/* Si el navegador no puede crear gráficos 3D (WebGL apagado, driver agotado…), lo dice en vez de quedarse en negro. */
function sinGraficos(perdidos = false): void {
  if (document.getElementById('sinGraficos')) return;
  const d = document.createElement('div'); d.id = 'sinGraficos'; d.className = 'cr-sin-graficos'; d.setAttribute('role', 'alert');
  d.innerHTML = `<div><h2>${perdidos ? 'Se perdieron los gráficos 3D' : 'Tu navegador no pudo activar los gráficos 3D'}</h2>
    <p>${perdidos ? 'El navegador apagó los gráficos 3D (WebGL). Recarga la página; lo que guardaste no se pierde.'
      : 'El creador necesita WebGL. Reinicia el navegador o revisa que la aceleración por hardware esté activada en sus ajustes.'}</p>
    <button class="btn prim" type="button">Recargar</button></div>`;
  d.querySelector('button')?.addEventListener('click', () => location.reload());
  document.body.appendChild(d);
}
let rendererCreado: THREE.WebGLRenderer;
try { rendererCreado = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); }
catch (e) { sinGraficos(); throw e; }
const renderer = rendererCreado;
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); sinGraficos(true); });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
vista.prepend(renderer.domElement);

const escena = new THREE.Scene();
const oscuro = (): boolean => getComputedStyle(document.documentElement).colorScheme.includes('dark');
const pmrem = new THREE.PMREMGenerator(renderer);
escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const camara = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
camara.position.set(4.5, 3.5, 6);

const sol = new THREE.DirectionalLight(0xffffff, 1.6);
sol.position.set(6, 10, 7);
sol.castShadow = true;
sol.shadow.mapSize.set(2048, 2048);
sol.shadow.bias = -0.0004;
escena.add(sol, sol.target, new THREE.HemisphereLight(0xffffff, 0x8a8f96, 0.5));

const suelo = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.18 }));
suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true;
escena.add(suelo);
let rejilla = new THREE.GridHelper(20, 40);
function colores(): void {
  const o = oscuro();
  escena.background = new THREE.Color(o ? 0x16191d : 0xe9ecef);
  escena.remove(rejilla);
  rejilla = new THREE.GridHelper(20, 40, o ? 0x4a525c : 0xa9b0b8, o ? 0x2a3037 : 0xd2d7dc);
  (rejilla.material as THREE.Material).transparent = true; (rejilla.material as THREE.Material).opacity = 0.9;
  escena.add(rejilla);
}
colores();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colores);

// persona de 1,75 m para comparar tamaños (no se guarda)
const persona = new THREE.Group();
{
  const m = new THREE.MeshStandardMaterial({ color: 0x8d969e, roughness: 0.8, transparent: true, opacity: 0.4, depthWrite: false });
  const cuerpo = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.95, 4, 12), m); cuerpo.position.y = 0.2 + 0.475 + 0.15; cuerpo.scale.set(1, 1, 0.65);
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), m); cabeza.position.y = 1.63;
  persona.add(cuerpo, cabeza);
  persona.userData.ignorar = true;
}
escena.add(persona);

const orbita = new OrbitControls(camara, renderer.domElement);
orbita.enableDamping = true; orbita.target.set(0, 0.8, 0);
orbita.maxPolarAngle = Math.PI * 0.495;

const gizmo = new TransformControls(camara, renderer.domElement);
gizmo.setSize(0.9);
escena.add(gizmo.getHelper());
const pivote = new THREE.Object3D();   // para mover varias piezas a la vez
escena.add(pivote);
let pivoteAntes = new THREE.Vector3();
const marcos: THREE.BoxHelper[] = [];
const acento = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#e2690b');

function ajustarIman(): void {
  gizmo.setTranslationSnap(iman ? 0.05 : null);
  gizmo.setRotationSnap(iman ? THREE.MathUtils.degToRad(15) : null);
  gizmo.setScaleSnap(iman ? 0.05 : null);
}
ajustarIman();

/* modo edición de mallas (Tab): edicion.ts */
const edicion = iniciarEdicion({
  escena, camara, lienzo: renderer.domElement, gizmo, acento,
  actual: () => sel.length === 1 && piezas[sel[0]] && mallas[sel[0]] ? { p: piezas[sel[0]], m: mallas[sel[0]] } : null,
  poner: (p, conf) => {
    if (sel.length !== 1) return;
    piezas[sel[0]] = p; actualizarMalla(sel[0]);
    for (const b of marcos) b.update();
    if (conf) { confirmar(); lista(); } else medidas();
  },
  repartir: ps => {
    if (sel.length !== 1) return;
    const i = sel[0]; piezas.splice(i, 1, ...ps);
    pintarTodo(); seleccionar(ps.map((_, k) => i + k)); confirmar();
    aviso(ps.length + ' piezas separadas.');
  },
  aviso: (t, tipo) => aviso(t, tipo as 'err' | undefined),
  panel: () => panelPropiedades(),
});

// La barra de la IA tapa la parte de abajo: el centro de la imagen se sube a la mitad del hueco libre (entre la barra de herramientas
// y la de la IA), así «Encuadrar» deja el modelo a la vista.
let libre = 1;   // parte de la altura (virtual) de la imagen que queda a la vista entre las dos barras
function redimensionar(): void {
  const w = vista.clientWidth, h = Math.max(1, vista.clientHeight);
  renderer.setSize(w, h, false);
  const abajo = ($('#crIa').offsetHeight || 0) + 12, arriba = ($('.cr-herr').offsetHeight || 0) + 10;
  const off = Math.max(0, Math.min(h * 0.3, abajo - arriba));
  libre = Math.max(0.35, (h - abajo - arriba) / (h + off));
  camara.aspect = w / h;
  if (off > 0) camara.setViewOffset(w, h + off, 0, off, w, h); else camara.clearViewOffset();
  camara.updateProjectionMatrix();
}
new ResizeObserver(redimensionar).observe(vista);
new ResizeObserver(redimensionar).observe($('#crIa'));

function bucle(): void {
  orbita.update();
  for (const m of marcos) m.update();
  edicion.seguir();
  renderer.render(escena, camara);
  requestAnimationFrame(bucle);
}

/* ───────────── piezas ↔ mallas ───────────── */
const grupo = new THREE.Group();
escena.add(grupo);

/* «Uso en el juego» (utilizable.ts): se guarda con el asset; si ya es mío y está guardado, al momento */
async function ponerUtilizable(u: Record<string, any> | null): Promise<void> {
  meta = { ...meta, utilizable: u }; guardarBorrador(); botonJuego();
  if (assetId && assetMio) {
    try { await api('/api/biblioteca/assets/' + encodeURIComponent(assetId), { method: 'PATCH', json: { utilizable: u } }); aviso(u ? 'Guardado como ' + nombreUtilizable(u.clase).toLowerCase() + '.' : 'Guardado como prop.'); }
    catch (e) { aviso((e as Error).message || 'No se pudo guardar el uso en el juego.', 'err'); }
  }
}
function botonJuego(): void { const b = document.querySelector<HTMLElement>('[data-a=juego]'); if (b) b.textContent = meta.utilizable ? nombreUtilizable(meta.utilizable.clase) : 'Uso en el juego'; }
const utilCr = iniciarUtilizable({ escena, piezas: () => piezas, sel: () => sel, obtener: () => meta.utilizable || null, poner: u => { void ponerUtilizable(u); } });

function pintarTodo(): void {
  for (const m of mallas) { grupo.remove(m); for (const x of ([] as THREE.Material[]).concat(m.material)) x.dispose(); }
  mallas = piezas.map((p, i) => { const m = malla(p); m.userData.i = i; grupo.add(m); return m; });
  sel = sel.filter(i => i < piezas.length);
  seleccionar(sel, false);
}

function actualizarMalla(i: number): void {
  const p = piezas[i], m = mallas[i];
  if (!m) return;
  m.geometry = geometria(p);
  pintarMalla(m, p);
  colocar(m, p);
}

function desdeMalla(i: number): void {
  const m = mallas[i], p = piezas[i];
  p.centro = [r2(m.position.x), r2(m.position.y), r2(m.position.z)];
  const g: V3 = [r2(GRAD(m.rotation.x), 1), r2(GRAD(m.rotation.y), 1), r2(GRAD(m.rotation.z), 1)];
  if (g.some(v => v !== 0)) p.giro = g; else delete p.giro;
  m.scale.set(Math.max(0.01, Math.abs(m.scale.x)), Math.max(0.01, Math.abs(m.scale.y)), Math.max(0.01, Math.abs(m.scale.z)));
  p.tamano = [r2(m.scale.x), r2(m.scale.y), r2(m.scale.z)];
}

function caja(): THREE.Box3 {
  const b = new THREE.Box3();
  for (const m of mallas) b.expandByObject(m);
  return b;
}

/* ───────────── selección ───────────── */
function seleccionar(indices: number[], repintarPanel = true): void {
  const nuevos = [...new Set(indices)].filter(i => i >= 0 && i < mallas.length);
  if (edicion.activo() && !(nuevos.length === 1 && nuevos[0] === sel[0])) edicion.salir();
  sel = nuevos;
  for (const b of marcos) { escena.remove(b); b.dispose(); }
  marcos.length = 0;
  for (const i of sel) { const b = new THREE.BoxHelper(mallas[i], acento); escena.add(b); marcos.push(b); }
  if (edicion.activo()) { edicion.refrescar(); }
  else if (sel.length === 1) gizmo.attach(mallas[sel[0]]);
  else if (sel.length > 1) {
    const c = new THREE.Vector3();
    for (const i of sel) c.add(mallas[i].position);
    pivote.position.copy(c.divideScalar(sel.length)); pivote.rotation.set(0, 0, 0); pivote.scale.set(1, 1, 1);
    pivoteAntes = pivote.position.clone();
    gizmo.setMode('translate'); marcarModo('translate');
    gizmo.attach(pivote);
  } else gizmo.detach();
  if (repintarPanel) { panelPropiedades(); lista(); }
}

gizmo.addEventListener('dragging-changed', (e: any) => {
  orbita.enabled = !e.value;
  if (!e.value) confirmar();
});
gizmo.addEventListener('objectChange', () => {
  if (gizmo.object === pivote) {
    const d = pivote.position.clone().sub(pivoteAntes);
    pivoteAntes = pivote.position.clone();
    for (const i of sel) { mallas[i].position.add(d); desdeMalla(i); }
  } else if (sel.length === 1) desdeMalla(sel[0]);
  medidas();
  if (sel.length === 1) refrescarCampos();
});

// clic en la vista: elegir (Mayús o Ctrl para añadir a la selección); un arrastre mueve la cámara y no cambia la selección
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let abajo: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('pointerdown', e => { abajo = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!abajo || Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 5 || (gizmo as any).dragging) { abajo = null; return; }
  abajo = null;
  if (edicion.clic(e)) return;
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camara);
  const hit = ray.intersectObjects(mallas, false)[0];
  const i = hit ? (hit.object.userData.i as number) : -1;
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    if (i < 0) return;
    seleccionar(sel.includes(i) ? sel.filter(j => j !== i) : [...sel, i]);
  } else seleccionar(i < 0 ? [] : [i]);
});

/* ───────────── historia y borrador ───────────── */
function confirmar(): void {
  const s = JSON.stringify(piezas);
  if (historia[hPos] === s) { medidas(); return; }
  historia = historia.slice(0, hPos + 1); historia.push(s);
  if (historia.length > MAX_HISTORIA) historia.shift();
  hPos = historia.length - 1;
  despuesDeCambio();
}
function despuesDeCambio(): void {
  medidas(); lista(); botonesHistoria(); guardarBorrador();
  $('#crGuia').hidden = piezas.length > 0 || ls('mc-creador-guia') === 'no';
  estado();
}
function irHistoria(paso: number): void {
  const n = hPos + paso;
  if (n < 0 || n >= historia.length) return;
  hPos = n; piezas = JSON.parse(historia[hPos]);
  pintarTodo(); edicion.refrescar(); panelPropiedades(); despuesDeCambio();
}
function botonesHistoria(): void {
  $('[data-a=deshacer]').toggleAttribute('disabled', hPos <= 0);
  $('[data-a=rehacer]').toggleAttribute('disabled', hPos >= historia.length - 1);
}
function guardarBorrador(): void {
  try { localStorage.setItem(claveBorrador, JSON.stringify({ id: assetId, mio: assetMio, nombre: nombre(), meta, piezas })); } catch { /* sin almacenamiento */ }
}
/* Salir del creador lleva a donde estaba la persona: lo que diga ?volver= (Mis assets, la Biblioteca, el chat…), si no el mapa del que vino
   (?proyecto=), y si no Mis assets con este asset marcado. */
const urlAqui = (): string => urlCreador({ id: assetId, proyecto: params.get('proyecto'), volver: params.get('volver') });
function destinoSalir(): string {
  const pid = params.get('proyecto');
  return rutaSegura(params.get('volver'), pid ? '/editor/?p=' + encodeURIComponent(pid) : urlMisAssets(assetMio ? assetId : null));
}
function estado(): void {
  const salir = $('#crSalir') as unknown as HTMLAnchorElement | null;
  if (salir) { salir.href = destinoSalir(); salir.title = params.get('proyecto') && !params.get('volver') ? 'Volver al mapa' : 'Volver al panel'; }
  const s = JSON.stringify(piezas) + nombre();
  const chats = $('#crChats') as unknown as HTMLAnchorElement;
  chats.hidden = !assetId || !assetMio;
  if (assetId) chats.href = '/app#asistente?asset=' + encodeURIComponent(assetId);
  $('#crEstado').textContent = !piezas.length ? '' : guardadoEn === s ? 'Guardado' : assetId && assetMio ? 'Cambios sin guardar' : 'Sin guardar';
}
const nombre = (): string => ($('#crNombre') as HTMLInputElement).value.trim() || 'Mi objeto';

function cargar(ps: Pieza[], opciones: { nombre?: string; encuadrar?: boolean; reiniciar?: boolean } = {}): void {
  piezas = JSON.parse(JSON.stringify(ps));
  if (opciones.nombre) ($('#crNombre') as HTMLInputElement).value = opciones.nombre;
  sel = [];
  edicion.salir();
  pintarTodo(); panelPropiedades();
  if (opciones.reiniciar) { historia = []; hPos = -1; }
  confirmar();
  if (opciones.encuadrar !== false) encuadrar();
}

/* ───────────── acciones sobre piezas ───────────── */
function anadir(forma: FormaPieza): void {
  const t = [...TAM_INICIAL[forma]] as V3;
  let centro: V3 = [0, t[1] / 2, 0];
  if (sel.length) {   // encima de lo elegido
    const b = new THREE.Box3(); for (const i of sel) b.expandByObject(mallas[i]);
    const c = b.getCenter(new THREE.Vector3());
    centro = [r2(c.x), r2(b.max.y + t[1] / 2), r2(c.z)];
  } else if (piezas.length) {   // al lado del modelo, en el suelo
    const b = caja();
    centro = [r2(b.max.x + t[0] / 2 + 0.3), t[1] / 2, r2((b.min.z + b.max.z) / 2)];
  }
  const ultimo = sel.length ? piezas[sel[sel.length - 1]] : null;
  piezas.push({ forma, centro, tamano: t, color: ultimo?.color || '#c8a273', nombre: NOMBRES[forma], ...structuredClone(GEO_INICIAL[forma] || {}) });
  pintarTodo(); seleccionar([piezas.length - 1]); confirmar();
}

function duplicar(espejo = false): void {
  if (!sel.length) return;
  const nuevas = sel.map(i => {
    const p: Pieza = JSON.parse(JSON.stringify(piezas[i]));
    if (espejo) {
      p.centro[0] = r2(-p.centro[0]);
      if (p.giro) p.giro = [p.giro[0], r2(-p.giro[1], 1), r2(-p.giro[2], 1)];
    } else { p.centro[0] = r2(p.centro[0] + 0.25); p.centro[2] = r2(p.centro[2] + 0.25); }
    return p;
  });
  const desde = piezas.length;
  piezas.push(...nuevas);
  pintarTodo(); seleccionar(nuevas.map((_, k) => desde + k)); confirmar();
  if (espejo && nuevas.every(p => Math.abs(p.centro[0]) < 0.01)) aviso('La copia en espejo cae en el mismo sitio: la pieza está en el centro (X = 0).');
}

function borrar(): void {
  if (!sel.length) return;
  const fuera = new Set(sel);
  piezas = piezas.filter((_, i) => !fuera.has(i));
  sel = []; pintarTodo(); panelPropiedades(); confirmar();
}

function alSuelo(): void {
  if (!sel.length) return;
  const b = new THREE.Box3(); for (const i of sel) b.expandByObject(mallas[i]);
  for (const i of sel) { mallas[i].position.y -= b.min.y; desdeMalla(i); }
  confirmar(); refrescarCampos();
}

function cambiar(f: (p: Pieza) => void, guardar = true): void {
  for (const i of sel) { f(piezas[i]); actualizarMalla(i); }
  medidas();
  if (guardar) confirmar();
}

/* ───────────── panel izquierdo ───────────── */
function panelIzquierdo(): void {
  $('#crFormas').innerHTML = FORMAS.map(f => `<button class="cr-forma" data-forma="${f}" title="${esc(PISTAS[f])}">${ICONOS[f]}<span>${NOMBRES[f]}</span></button>`).join('');
  $('#crPlantillas').innerHTML = PLANTILLAS.map(p => `<button class="cr-plantilla" data-plantilla="${p.id}"><span class="cr-pl-mini" data-mini="${p.id}"></span><span>${esc(p.nombre)}</span></button>`).join('')
    + '<button class="cr-plantilla vacia" data-plantilla=""><span class="cr-pl-mini">+</span><span>Vacío</span></button>';
  miniPlantillas();
}

// miniaturas de las plantillas: se pintan una vez con el mismo renderizador de la vista, en una textura aparte (otro renderizador
// gastaría otro contexto WebGL y el navegador solo da unos pocos)
function miniPlantillas(): void {
  for (const p of PLANTILLAS) {
    const el = document.querySelector<HTMLElement>(`[data-mini="${p.id}"]`), src = fotoPiezas(p.piezas);
    if (el && src) el.innerHTML = `<img src="${src}" alt="">`;
  }
}
/** Foto de unas piezas (fondo transparente, PNG) con el mismo renderizador: miniaturas de plantillas y de piezas reutilizables. */
function fotoPiezas(ps: Pieza[], W = 160, H = 120): string | null {
  if (!ps.length) return null;
  const destino = new THREE.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4);
  const lienzo = document.createElement('canvas'); lienzo.width = W; lienzo.height = H;
  const g2 = lienzo.getContext('2d'); if (!g2) return null;
  const img = g2.createImageData(W, H);
  const e = new THREE.Scene(); e.environment = escena.environment;
  e.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 0.8));
  const l = new THREE.DirectionalLight(0xffffff, 1.6); l.position.set(5, 8, 6); e.add(l);
  const c = new THREE.PerspectiveCamera(35, W / H, 0.05, 500);
  const fondo = new THREE.Color(), alfa = renderer.getClearAlpha(); renderer.getClearColor(fondo);
  renderer.setClearColor(0x000000, 0);
  let url: string | null = null;
  {
    const g = new THREE.Group(); ps.forEach(q => g.add(malla(q))); e.add(g);
    const b = new THREE.Box3().setFromObject(g), s = b.getBoundingSphere(new THREE.Sphere());
    c.position.copy(s.center).add(new THREE.Vector3(1, 0.7, 1.25).normalize().multiplyScalar(s.radius * 3)); c.lookAt(s.center);
    renderer.setRenderTarget(destino); renderer.render(e, c);
    renderer.readRenderTargetPixels(destino, 0, 0, W, H, px);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);   // la textura viene de abajo arriba
    g2.putImageData(img, 0, 0);
    url = lienzo.toDataURL('image/png');
    e.remove(g);
  }
  renderer.setRenderTarget(null); renderer.setClearColor(fondo, alfa);
  destino.dispose();
  return url;
}

/* piezas reutilizables: piezas.ts */
let piezasCr: ReturnType<typeof iniciarPiezas> | null = null;
function hueco(t: V3): V3 {
  if (!piezas.length) return [0, 0, 0];
  const b = caja();
  return [r2(b.max.x + t[0] / 2 + 0.3), 0, r2((b.min.z + b.max.z) / 2)];
}

function lista(): void {
  $('#crNPiezas').textContent = piezas.length ? `(${piezas.length})` : '';
  $('#crLista').innerHTML = piezas.length ? piezas.map((p, i) => `<li><button data-pieza="${i}" class="${sel.includes(i) ? 'activa' : ''}">
      <i style="background:${esc(p.color)}"></i><span>${esc(p.nombre || NOMBRES[p.forma])}</span><small>${NOMBRES[p.forma]}</small></button></li>`).join('')
    : '<li class="cr-vacia">Todavía no hay piezas.</li>';
}

/* ───────────── panel de propiedades ───────────── */
const deslizador = (campo: string, etiqueta: string, v: number, min: number, max: number, paso: number, unidad = 'm'): string =>
  `<label class="cr-desl"><span>${etiqueta}</span><input type="range" data-campo="${campo}" min="${min}" max="${max}" step="${paso}" value="${v}">
   <input type="number" data-campo="${campo}" step="${paso}" value="${v}" aria-label="${etiqueta}"><em>${unidad}</em></label>`;

function panelPropiedades(): void {
  const el = $('#crProps');
  if (edicion.activo()) { el.innerHTML = edicion.panel(); return; }
  if (!sel.length) {
    const b = caja(), t = b.isEmpty() ? null : b.getSize(new THREE.Vector3());
    el.innerHTML = `<h2>El modelo</h2>
      ${t ? `<dl class="cr-datos"><dt>Ancho</dt><dd>${num(t.x)} m</dd><dt>Alto</dt><dd>${num(t.y)} m</dd><dt>Fondo</dt><dd>${num(t.z)} m</dd><dt>Piezas</dt><dd>${piezas.length}</dd></dl>
        <button class="btn peq ancho" data-a="todo">Elegir todas las piezas</button>` : '<p class="cr-ayuda">Añade una forma o elige una plantilla para empezar.</p>'}
      <h3 class="cr-sub">Cómo se usa</h3>
      <ul class="cr-trucos">
        <li><b>Clic</b> en una pieza para elegirla; <b>Mayús + clic</b> para elegir varias.</li>
        <li>Arrastra con el <b>botón izquierdo</b> para girar la cámara, con el <b>derecho</b> para desplazarla y la <b>rueda</b> para acercarte.</li>
        <li>Las flechas de colores mueven la pieza; cambia a <b>Girar</b> o <b>Tamaño</b> arriba.</li>
        <li>La base del objeto queda en el suelo al guardarlo, y el frente mira hacia ti (eje Z).</li>
      </ul>
      <h3 class="cr-sub">Atajos</h3>
      <dl class="cr-atajos mono"><dt>W E R</dt><dd>Mover · Girar · Tamaño</dd><dt>Ctrl+D</dt><dd>Duplicar</dd><dt>M</dt><dd>Copia en espejo</dd><dt>Supr</dt><dd>Borrar</dd>
        <dt>Ctrl+Z / Y</dt><dd>Deshacer / Rehacer</dd><dt>F</dt><dd>Encuadrar</dd><dt>Flechas</dt><dd>Mover 5 cm (Mayús: 50 cm)</dd><dt>Esc</dt><dd>Soltar selección</dd></dl>`;
    return;
  }
  const p = piezas[sel[0]], varias = sel.length > 1, ac = acabadoDe(p), g = p.giro || [0, 0, 0];
  const tmax = (v: number) => Math.max(4, Math.ceil(v * 2));
  el.innerHTML = `<h2>${varias ? sel.length + ' piezas' : `<input type="text" class="cr-nombre-pieza" data-campo="nombre" value="${esc(p.nombre || '')}" placeholder="${NOMBRES[p.forma]}" maxlength="40" aria-label="Nombre de la pieza">`}</h2>
    <div class="cr-botones">
      <button class="btn peq" data-a="duplicar" title="Ctrl+D">Duplicar</button>
      <button class="btn peq" data-a="espejo" title="Copia al otro lado (M)">Espejo</button>
      <button class="btn peq" data-a="suelo" title="Bajar hasta el suelo">Al suelo</button>
      <button class="btn peq peligro" data-a="borrar" title="Supr">Borrar</button>
    </div>
    <div class="cr-botones cr-modelar">${varias ? '<button class="btn peq" data-a="unir" title="Ctrl+J: una sola malla">Unir en una malla</button>'
      : `<button class="btn peq prim" data-a="editar-malla" title="Tab: extruir, biselar, cortar en bucle, simetría">${p.forma === 'malla' ? 'Editar malla' : 'Convertir y editar malla'}</button>${p.forma === 'malla' ? '<button class="btn peq" data-a="separar-partes" title="Cada parte suelta, una pieza">Separar partes</button>' : ''}`}</div>
    ${piezasCr ? piezasCr.panel() : ''}
    ${varias ? '' : `<h3 class="cr-sub">Forma</h3><div class="cr-formas mini">${FORMAS.map(f => `<button class="cr-forma${f === p.forma ? ' activa' : ''}" data-cambiar-forma="${f}" title="${NOMBRES[f]}">${ICONOS[f]}</button>`).join('')}</div>`}
    <h3 class="cr-sub">Color</h3>
    <div class="cr-paleta">${PALETA.map(c => `<button data-color="${c}" style="background:${c}" class="${c === p.color.toLowerCase() ? 'activa' : ''}" title="${c}" aria-label="Color ${c}"></button>`).join('')}
      <label class="cr-color-libre" title="Otro color"><input type="color" data-campo="color" value="${esc(p.color)}"><span>+</span></label></div>
    ${panelTextura(p)}
    <h3 class="cr-sub">Acabado</h3>
    <div class="cr-acabados">${ACABADOS.map(a => `<button data-acabado="${a.id}" class="${a.id === ac ? 'activa' : ''}"><i class="ac-${a.id}" style="--c:${esc(p.color)}"></i>${a.nombre}</button>`).join('')}</div>
    ${varias ? '<p class="cr-ayuda">Con varias piezas elegidas puedes moverlas juntas y cambiarles el color y el acabado. Para el tamaño y el giro, elige una sola.</p>' : `
    <h3 class="cr-sub">Tamaño</h3>
    ${deslizador('tx', 'Ancho', p.tamano[0], 0.02, tmax(p.tamano[0]), 0.01)}
    ${deslizador('ty', 'Alto', p.tamano[1], 0.02, tmax(p.tamano[1]), 0.01)}
    ${deslizador('tz', 'Fondo', p.tamano[2], 0.02, tmax(p.tamano[2]), 0.01)}
    ${p.forma === 'cilindro' ? deslizador('arriba', 'Punta', p.arriba ?? 1, 0, 2, 0.05, '×') : ''}
    ${['caja', 'cilindro', 'cono', 'extrusion'].includes(p.forma) ? deslizador('bisel', 'Borde', p.bisel ?? 0, 0, r2(Math.max(0.01, Math.min(...p.tamano) / 2)), 0.002) : ''}
    ${['esfera', 'cupula', 'torno'].includes(p.forma) ? deslizador('irregular', 'Irregular', p.irregular ?? 0, 0, 0.5, 0.02, '') : ''}
    ${p.forma === 'tubo' ? deslizador('radio', 'Grosor', p.radio ?? 0.02, 0.002, 0.3, 0.002) : ''}
    <h3 class="cr-sub">Detalle</h3>
    <div class="cr-acabados">${([['basico', 'Básico'], ['medio', 'Medio'], ['alto', 'Alto']] as const).map(([d, n]) => `<button data-detalle="${d}" class="${d === (p.detalle || 'medio') ? 'activa' : ''}">${n}</button>`).join('')}</div>
    <h3 class="cr-sub">Posición</h3>
    <div class="cr-xyz">${['x', 'y', 'z'].map((k, j) => `<label><span>${k.toUpperCase()}</span><input type="number" step="0.05" data-campo="c${k}" value="${p.centro[j]}"></label>`).join('')}</div>
    <h3 class="cr-sub">Giro</h3>
    ${deslizador('gy', 'Girar', g[1], -180, 180, 1, '°')}
    ${deslizador('gx', 'Inclinar ↕', g[0], -180, 180, 1, '°')}
    ${deslizador('gz', 'Inclinar ↔', g[2], -180, 180, 1, '°')}
    <details class="cr-fino"><summary>Ajuste fino del material</summary>
      ${deslizador('rugosidad', 'Rugosidad', p.rugosidad ?? 0.75, 0, 1, 0.05, '')}
      ${deslizador('metal', 'Metal', p.metal ?? 0, 0, 1, 0.05, '')}
      ${deslizador('opacidad', 'Opacidad', p.opacidad ?? 1, 0.05, 1, 0.05, '')}
    </details>`}`;
}

/* ───────────── texturas (la misma base que paredes y suelos del editor; ver api/app/texturas.py) ───────────── */
let texs: TexturaBiblioteca[] = [], caraTex: CaraCaja | '' = '';
const NOMBRE_CARA: Record<CaraCaja, string> = { arriba: 'Arriba', abajo: 'Abajo', frente: 'Frente', atras: 'Atrás', izquierda: 'Izquierda', derecha: 'Derecha' };
async function cargarTexturas(): Promise<void> {
  try { texs = await api<TexturaBiblioteca[]>('/api/biblioteca/texturas'); fijarEscalas(Object.fromEntries(texs.map(t => [t.id, t.escala]))); } catch { texs = []; }
}
const texActual = (p: Pieza): TexturaPieza | undefined => (caraTex ? p.caras?.[caraTex] : p.textura);
function panelTextura(p: Pieza): string {
  if (p.forma !== 'caja' || sel.length > 1) caraTex = '';
  const t = texActual(p), heredada = caraTex && !t && p.textura;
  const caras = p.forma === 'caja' && sel.length === 1 ? `<div class="cr-acabados cr-caras"><button data-tex-cara="" class="${caraTex ? '' : 'activa'}">Toda la pieza</button>${(Object.keys(NOMBRE_CARA) as CaraCaja[]).map(c =>
    `<button data-tex-cara="${c}" class="${c === caraTex ? 'activa' : ''}${p.caras?.[c] ? ' con' : ''}">${NOMBRE_CARA[c]}</button>`).join('')}</div>` : '';
  const muestras = `<div class="cr-texturas"><button data-tex="" class="${t ? '' : 'activa'}" title="${caraTex ? 'Como el resto de la pieza' : 'Sin textura: solo el color'}"><i class="sin"></i><span>${caraTex ? 'Igual' : 'Ninguna'}</span></button>${texs.map(x =>
    `<button data-tex="${esc(x.id)}" class="${t?.id === x.id ? 'activa' : ''}" title="${esc(x.nombre)}"><i style="background-image:url('${esc(x.color)}');background-color:${esc(x.color_medio)}"></i><span>${esc(x.nombre)}</span></button>`).join('')}
    <button data-a="subir-textura" title="JPG, PNG o WebP. Se guarda privada y sin los datos de la foto."><i class="mas">+</i><span>Tu imagen</span></button></div>`;
  const aj = t ? `${deslizador('tx-escala', 'Escala', t.escala ?? (texs.find(x => x.id === t.id)?.escala || 1), 0.05, 10, 0.05)}
    ${deslizador('tx-giro', 'Girar', t.giro || 0, -180, 180, 1, '°')}
    ${deslizador('tx-mx', 'Mover ↔', t.mover?.[0] || 0, -1, 1, 0.01, '')}
    ${deslizador('tx-my', 'Mover ↕', t.mover?.[1] || 0, -1, 1, 0.01, '')}
    ${deslizador('tx-brillo', 'Brillo', t.brillo || 0, 0, 1, 0.05, '')}
    <label class="cr-desl"><span>Tinte</span><input type="color" data-campo="tx-tinte" value="${esc(t.tinte || '#ffffff')}"><button class="btn peq fantasma" data-tex-sintinte="1"${t.tinte ? '' : ' disabled'}>Sin tinte</button></label>` : '';
  return `<h3 class="cr-sub">Textura</h3>${caras}${heredada ? '<p class="cr-ayuda">Esta cara usa la textura de la pieza. Elige otra para cambiar solo esta cara.</p>' : ''}${muestras}${aj}`;
}
function ponerTextura(p: Pieza, t: TexturaPieza | undefined): void {
  if (caraTex) { const c = { ...(p.caras || {}) }; if (t) c[caraTex] = t; else delete c[caraTex]; if (Object.keys(c).length) p.caras = c; else delete p.caras; }
  else if (t) p.textura = t; else delete p.textura;
}
function aplicarTex(k: string, valor: string): void {
  const n = parseFloat(valor);
  cambiar(p => {
    const t = texActual(p); if (!t) return; const u = { ...t };
    if (k === 'tx-tinte') u.tinte = valor.toLowerCase() === '#ffffff' ? undefined : valor;
    else if (!Number.isFinite(n)) return;
    else if (k === 'tx-escala') u.escala = Math.max(0.02, n);
    else if (k === 'tx-giro') u.giro = n || undefined;
    else if (k === 'tx-brillo') u.brillo = n || undefined;
    else if (k === 'tx-mx' || k === 'tx-my') { const m: [number, number] = [...(u.mover || [0, 0])] as [number, number]; m[k === 'tx-mx' ? 0 : 1] = n; u.mover = m[0] || m[1] ? m : undefined; }
    for (const x of Object.keys(u) as (keyof TexturaPieza)[]) if (u[x] === undefined) delete u[x];
    ponerTextura(p, u);
  }, false);
}
async function subirTextura(): Promise<void> {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    aviso('Subiendo «' + f.name + '»…');
    try {
      const r = await fetch('/api/biblioteca/texturas', { method: 'POST', body: f, credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Nombre': encodeURIComponent(f.name) } });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'No se pudo subir.');
      texs.push(j as TexturaBiblioteca); cambiar(p => ponerTextura(p, { id: j.id })); panelPropiedades(); aviso('Textura subida. Es privada hasta que publiques un asset que la use.');
    } catch (ex) { aviso((ex as Error).message, 'err'); }
  };
  inp.click();
}

// valores de los campos tras mover con el gizmo (sin repintar el panel: no se pierde el foco)
function refrescarCampos(): void {
  if (sel.length !== 1) return;
  const p = piezas[sel[0]], g = p.giro || [0, 0, 0];
  const v: Record<string, number> = { tx: p.tamano[0], ty: p.tamano[1], tz: p.tamano[2], cx: p.centro[0], cy: p.centro[1], cz: p.centro[2], gx: g[0], gy: g[1], gz: g[2] };
  for (const el of $$('#crProps [data-campo]')) {
    const k = el.dataset.campo as string;
    if (k in v && el !== document.activeElement) {
      if (el.type === 'range' && +el.max < v[k]) el.max = String(Math.ceil(v[k] * 2));
      el.value = String(v[k]);
    }
  }
}

function aplicarCampo(k: string, valor: string): void {
  const n = parseFloat(valor);
  cambiar(p => {
    if (k === 'nombre') { if (valor.trim()) p.nombre = valor.trim().slice(0, 40); else delete p.nombre; return; }
    if (k === 'color') { p.color = valor; return; }
    if (!Number.isFinite(n)) return;
    if (k[0] === 't' && k.length === 2) p.tamano['xyz'.indexOf(k[1])] = Math.max(0.01, n);
    else if (k[0] === 'c' && k.length === 2) p.centro['xyz'.indexOf(k[1])] = n;
    else if (k[0] === 'g' && k.length === 2) { const g = p.giro || [0, 0, 0]; g['xyz'.indexOf(k[1])] = n; p.giro = g; }
    else if (k === 'arriba' || k === 'bisel' || k === 'irregular' || k === 'radio') p[k] = n;
    else if (k === 'rugosidad' || k === 'metal' || k === 'opacidad') p[k] = n;
  }, false);
  for (const b of marcos) b.update();
}

const props = $('#crProps');
props.addEventListener('input', e => {
  const el = e.target as HTMLInputElement, k = el.dataset.campo;
  if (!k) return;
  if (k.startsWith('tx-')) aplicarTex(k, el.value); else aplicarCampo(k, el.value);
  // el deslizador y la casilla del mismo campo van juntos
  for (const o of $$(`#crProps [data-campo="${k}"]`)) if (o !== el) o.value = el.value;
  if (k === 'nombre') lista();
});
props.addEventListener('change', e => { if (edicion.campoPanel(e.target as HTMLInputElement)) return; if ((e.target as HTMLElement).dataset.campo) confirmar(); });
props.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  if (edicion.botonPanel(b)) return;
  if (b.dataset.color) { cambiar(p => { p.color = b.dataset.color as string; }); panelPropiedades(); }
  else if (b.dataset.texCara !== undefined) { caraTex = b.dataset.texCara as CaraCaja | ''; panelPropiedades(); }
  else if (b.dataset.tex !== undefined) { const id = b.dataset.tex; cambiar(p => ponerTextura(p, id ? { ...(texActual(p)?.id === id ? texActual(p) : {}), id } : undefined)); panelPropiedades(); }
  else if (b.dataset.texSintinte) { aplicarTex('tx-tinte', '#ffffff'); confirmar(); panelPropiedades(); }
  else if (b.dataset.a === 'subir-textura') subirTextura();
  else if (b.dataset.acabado) {
    const a = ACABADOS.find(x => x.id === b.dataset.acabado);
    if (a) { cambiar(p => { Object.assign(p, a.valores); if (!p.brillo) delete p.brillo; }); panelPropiedades(); }
  } else if (b.dataset.detalle) {
    cambiar(p => { p.detalle = b.dataset.detalle as Pieza['detalle']; if (p.detalle === 'medio') delete p.detalle; }); panelPropiedades();
  } else if (b.dataset.cambiarForma) {
    cambiar(p => { ponerForma(p, b.dataset.cambiarForma as FormaPieza); if (!p.nombre || Object.values(NOMBRES).includes(p.nombre)) p.nombre = NOMBRES[p.forma]; });
    panelPropiedades(); lista();
  }
});

/* ───────────── medidas y cámara ───────────── */
function medidas(): void {
  const b = caja();
  if (b.isEmpty()) { $('#crMedidas').textContent = ''; persona.position.set(-1, 0, 0); return; }
  const t = b.getSize(new THREE.Vector3());
  $('#crMedidas').textContent = `${num(t.x)} × ${num(t.y)} × ${num(t.z)} m · ${piezas.length} ${piezas.length === 1 ? 'pieza' : 'piezas'}` + (b.min.y > 0.005 || b.min.y < -0.005 ? ' · se apoyará en el suelo al guardar' : '');
  persona.position.set(b.min.x - 0.6, 0, (b.min.z + b.max.z) / 2);
}

function encuadrar(dir?: THREE.Vector3): void {
  const b = caja();
  const s = b.isEmpty() ? new THREE.Sphere(new THREE.Vector3(-0.5, 0.9, 0), 2.6) : b.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(0.6, s.radius);
  const d = (dir || camara.position.clone().sub(orbita.target)).normalize();
  // ángulo útil: el vertical que dejan libre las barras o el horizontal si la vista es estrecha (móvil)
  const tV = Math.tan(THREE.MathUtils.degToRad(camara.fov / 2)), tU = Math.min(tV * libre, tV * camara.aspect);
  orbita.target.copy(s.center);
  camara.position.copy(s.center).add(d.multiplyScalar(r / Math.sin(Math.atan(tU)) * 1.08));
  camara.near = Math.max(0.01, r / 100); camara.far = r * 200; camara.updateProjectionMatrix();
}

function marcarModo(m: string): void { for (const b of $$('[data-modo]')) b.classList.toggle('activa', b.dataset.modo === m); }
function modo(m: 'translate' | 'rotate' | 'scale'): void {
  if (sel.length > 1 && m !== 'translate') { aviso('Para girar o cambiar el tamaño, elige una sola pieza.'); return; }
  gizmo.setMode(m); marcarModo(m);
}

/* ───────────── IA ───────────── */
async function pedirIa(texto: string): Promise<void> {
  if (iaOcupada || !texto.trim()) return;
  const cambiarActual = piezas.length > 0 && ($('#crIaCambiar') as HTMLInputElement).checked;
  iaOcupada = true;
  const btn = $('#crIaBtn'), msj = $('#crIaMsj'), campo = $('#crIaTexto') as HTMLInputElement;
  btn.setAttribute('disabled', ''); campo.disabled = true; btn.innerHTML = '<span class="cr-giro"></span>Pensando…';
  msj.hidden = false; msj.className = 'cr-ia-msj'; msj.textContent = cambiarActual ? 'La IA está cambiando tu modelo… puede tardar un minuto.' : 'La IA está diseñando el objeto… puede tardar un minuto.';
  try {
    const r = await fetch('/api/asistente/piezas', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pedido: texto, piezas: cambiarActual ? piezas : null, nombre: nombre(), seleccion: cambiarActual ? sel : [] }),
    });
    const j = await r.json().catch(() => ({ error: 'Respuesta no válida del servidor.' }));
    if (!r.ok || j.error) throw new ErrorApi(j.error || 'Algo salió mal (' + r.status + ').', j.status || r.status);
    if (!j.piezas) { msj.textContent = j.mensaje; return; }
    cargar(j.piezas, { nombre: cambiarActual && nombre() !== 'Mi objeto' ? undefined : j.nombre, encuadrar: !cambiarActual });
    msj.textContent = (j.mensaje || 'Listo.') + ' Si no te gusta, pulsa Deshacer.';
    campo.value = '';
    ($('#crIaCambiar') as HTMLInputElement).checked = true;
  } catch (e) {
    msj.className = 'cr-ia-msj err'; msj.textContent = e.message || 'No se pudo generar.';
  } finally {
    iaOcupada = false; btn.removeAttribute('disabled'); campo.disabled = false; btn.textContent = 'Generar';
    iaOpciones();
  }
}
function iaOpciones(): void {
  $('#crIaCambiarL').hidden = !piezas.length;
  $('#crIaEj').innerHTML = (piezas.length ? EJEMPLOS_IA.slice(2) : EJEMPLOS_IA.slice(0, 2)).map(t => `<button type="button" data-ejemplo="${esc(t)}">${esc(t)}</button>`).join('');
}

/* ───────────── guardar ───────────── */
async function abrirGuardar(): Promise<void> {
  if (!piezas.length) { aviso('Añade alguna pieza antes de guardar.', 'err'); return; }
  const d = $('#crGuardar') as unknown as HTMLDialogElement, f = $('#crGuardarForm') as unknown as HTMLFormElement;
  (f.elements.namedItem('nombre') as HTMLInputElement).value = nombre();
  ($('#crCategoria') as HTMLSelectElement).innerHTML = CATEGORIAS.map(c => `<option${c === meta.categoria ? ' selected' : ''}>${esc(c)}</option>`).join('');
  (f.elements.namedItem('descripcion') as HTMLTextAreaElement).value = meta.descripcion;
  if (!(assetId && assetMio) && !meta.uso) {   // ficha propuesta por el servidor (sin IA): la persona la corrige
    try { const p = await api<{ categoria: string; subcategoria: string; uso: string; apoyo: string; materiales: string[] }>('/api/biblioteca/ficha-propuesta', { method: 'POST', json: { nombre: nombre(), piezas } });
      meta = { ...meta, ...p, categoria: meta.categoria !== 'general' ? meta.categoria : p.categoria }; } catch { /* sin propuesta */ }
    if (!CATEGORIAS.includes(meta.categoria)) ($('#crCategoria') as HTMLSelectElement).insertAdjacentHTML('afterbegin', `<option selected>${esc(meta.categoria)}</option>`);
    else ($('#crCategoria') as HTMLSelectElement).value = meta.categoria;
  }
  ($('#crUso') as HTMLSelectElement).innerHTML = USOS.map(([k, n]) => `<option value="${k}"${k === (meta.uso || '') ? ' selected' : ''}>${n}</option>`).join('');
  ($('#crApoyo') as HTMLSelectElement).innerHTML = APOYOS.map(([k, n]) => `<option value="${k}"${k === (meta.apoyo || '') ? ' selected' : ''}>${n}</option>`).join('');
  (f.elements.namedItem('subcategoria') as HTMLInputElement).value = meta.subcategoria || '';
  (f.elements.namedItem('estilo') as HTMLInputElement).value = meta.estilo || '';
  (f.elements.namedItem('materiales') as HTMLInputElement).value = (meta.materiales || []).join(', ');
  $('#crGuardarErr').textContent = '';
  $('#crGuardarOk').textContent = assetId && assetMio ? 'Guardar cambios' : 'Guardar';
  $('#crGuardarCopia').hidden = !(assetId && assetMio);
  d.showModal();
  try {
    const ps = (await api<Proyecto[]>('/api/proyectos')).filter(p => p.rol !== 'lector' && !p.archivado);
    const elegido = params.get('proyecto') || '';
    ($('#crProyecto') as HTMLSelectElement).innerHTML = '<option value="">— Ninguno —</option>'
      + ps.map(p => `<option value="${esc(p.id)}"${p.id === elegido ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('');
  } catch { /* sin proyectos: se guarda solo en la biblioteca */ }
}

async function guardar(comoNuevo: boolean): Promise<void> {
  const f = $('#crGuardarForm') as unknown as HTMLFormElement, fd = new FormData(f);
  const nom = String(fd.get('nombre') || '').trim() || nombre(), proyecto = String(fd.get('proyecto') || '') || null;
  meta = { ...meta, descripcion: String(fd.get('descripcion') || ''), categoria: String(fd.get('categoria') || 'general'), uso: String(fd.get('uso') || ''), apoyo: String(fd.get('apoyo') || ''),
    subcategoria: String(fd.get('subcategoria') || ''), estilo: String(fd.get('estilo') || ''), materiales: String(fd.get('materiales') || '').split(',').map(x => x.trim()).filter(Boolean) };
  const ficha = { uso: meta.uso, apoyo: meta.apoyo, subcategoria: meta.subcategoria, estilo: meta.estilo, materiales: meta.materiales }, borrador = fd.get('borrador') === 'on';
  const utilizable = meta.utilizable || null;
  ($('#crNombre') as HTMLInputElement).value = nom;
  const btns = $$('#crGuardar .cr-dialogo-pie .btn'); btns.forEach(b => b.setAttribute('disabled', ''));
  try {
    const actualizar = assetId && assetMio && !comoNuevo;
    const r = actualizar
      ? await api(`/api/biblioteca/modelos/${encodeURIComponent(assetId as string)}`, { method: 'PUT', json: { piezas, nombre: nom, descripcion: meta.descripcion, categoria: meta.categoria, proyecto } })
      : await api('/api/biblioteca/modelos', { method: 'POST', json: { piezas, nombre: nom, descripcion: meta.descripcion, categoria: meta.categoria, proyecto, ficha, borrador, utilizable } });
    assetId = r.asset.id; assetMio = true;
    if (actualizar) await api('/api/biblioteca/assets/' + encodeURIComponent(assetId as string), { method: 'PATCH', json: { ...ficha, utilizable, ...(borrador ? { estado: 'borrador' } : {}) } });
    meta.visibilidad = r.asset.visibilidad; meta.version = r.asset.version; meta.mini = r.asset.mini;
    botonPublicar();
    chatGuardado(r.asset.id);
    // el servidor apoya el modelo en el suelo y lo centra: el creador enseña lo que quedó guardado
    if (Array.isArray(r.piezas) && JSON.stringify(r.piezas) !== JSON.stringify(piezas)) { const s = sel; cargar(r.piezas, { encuadrar: false }); seleccionar(s); }
    history.replaceState(null, '', urlAqui());
    guardadoEn = JSON.stringify(piezas) + nombre();
    guardarBorrador(); estado();
    ($('#crGuardar') as unknown as HTMLDialogElement).close();
    aviso(proyecto ? `Guardado y añadido al mapa. En el editor: catálogo → Importados.` : (actualizar ? 'Cambios guardados.' : 'Guardado en Mis assets, privado.') + (meta.visibilidad === 'publica' ? ' Lo publicado no cambia hasta que vuelvas a publicar.' : ''));
  } catch (e) {
    $('#crGuardarErr').textContent = e.message || 'No se pudo guardar.';
  } finally { btns.forEach(b => b.removeAttribute('disabled')); }
}

async function descargar(): Promise<void> {
  if (!piezas.length) { aviso('Todavía no hay nada que descargar.', 'err'); return; }
  try {
    const r = await fetch('/api/biblioteca/modelos/glb', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ piezas, nombre: nombre() }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'No se pudo generar el .glb.'); }
    const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
    a.href = url; a.download = nombre().replace(/[^\w.\- ]+/g, '_') + '.glb'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { aviso(e.message, 'err'); }
}

/* ───────────── eventos ───────────── */
document.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const b = t.closest<HTMLElement>('[data-a],[data-forma],[data-plantilla],[data-pieza],[data-modo],[data-vista],[data-pestana],[data-ejemplo]');
  if (!b || b.closest('#crProps') && !b.dataset.a) return;
  if (b.dataset.forma) anadir(b.dataset.forma as FormaPieza);
  else if (b.dataset.plantilla !== undefined) {
    const p = PLANTILLAS.find(x => x.id === b.dataset.plantilla);
    if (piezas.length && !confirm('¿Cambiar el modelo actual por esta plantilla? (Puedes deshacerlo con Ctrl+Z.)')) return;
    cargar(p ? p.piezas : [], { nombre: p ? p.nombre : 'Mi objeto' });
    if (!assetMio) assetId = null;
    $('#crIaMsj').hidden = true;
  } else if (b.dataset.pieza !== undefined) {
    const i = +b.dataset.pieza;
    seleccionar((e as MouseEvent).shiftKey || (e as MouseEvent).ctrlKey ? (sel.includes(i) ? sel.filter(j => j !== i) : [...sel, i]) : [i]);
  } else if (b.dataset.modo) modo(b.dataset.modo as 'translate');
  else if (b.dataset.vista) {
    const v = b.dataset.vista;
    encuadrar(v === 'frente' ? new THREE.Vector3(0, 0.15, 1) : v === 'lado' ? new THREE.Vector3(1, 0.15, 0) : v === 'arriba' ? new THREE.Vector3(0, 1, 0.001) : undefined);
  } else if (b.dataset.pestana) {
    for (const x of $$('[data-pestana]')) { x.classList.toggle('activa', x === b); x.setAttribute('aria-selected', String(x === b)); }
    for (const x of $$('[data-panel]')) x.hidden = x.dataset.panel !== b.dataset.pestana;
  } else if (b.dataset.ejemplo) { ($('#crIaTexto') as HTMLInputElement).value = b.dataset.ejemplo; ($('#crIaTexto') as HTMLInputElement).focus(); }
  else switch (b.dataset.a) {
    case 'deshacer': irHistoria(-1); break;
    case 'rehacer': irHistoria(1); break;
    case 'duplicar': duplicar(); break;
    case 'espejo': duplicar(true); break;
    case 'borrar': borrar(); break;
    case 'suelo': alSuelo(); break;
    case 'todo': seleccionar(piezas.map((_, i) => i)); break;
    case 'guardar': abrirGuardar(); break;
    case 'publicar': abrirPublicarCr(); break;
    case 'juego': utilCr.abrir(); break;
    case 'descargar': descargar(); break;
    case 'editar-malla': edicion.entrar(); break;
    case 'unir': unirElegidas(); break;
    case 'separar-partes': separarPartes(); break;
    case 'iman': iman = !iman; b.classList.toggle('activa', iman); ajustarIman(); break;
    case 'persona': persona.visible = !persona.visible; b.classList.toggle('activa', persona.visible); break;
    case 'cerrar-guia': ls('mc-creador-guia', 'no'); $('#crGuia').hidden = true; break;
    case 'ver-plantillas': e.preventDefault(); (document.querySelector('[data-pestana=plantillas]') as HTMLElement).click(); break;
    case 'nuevo':
      if (piezas.length && guardadoEn !== JSON.stringify(piezas) + nombre() && !confirm('¿Empezar un objeto nuevo? Lo que no hayas guardado se pierde.')) return;
      assetId = null; assetMio = false; meta = { ...META0 }; guardadoEn = ''; botonPublicar(); utilCr.pintarPuntos();
      history.replaceState(null, '', urlAqui());
      cargar([], { nombre: 'Mi objeto', reiniciar: true });
      $('#crIaMsj').hidden = true;
      break;
    default: if (b.dataset.a && piezasCr) piezasCr.accion(b.dataset.a); break;
  }
});

function unirElegidas(): void {
  if (sel.length < 2) { aviso('Elige al menos dos piezas (Mayús + clic) para unirlas.', 'err'); return; }
  try {
    const orden = [...sel].sort((x, y) => x - y), nueva = MD.unir(orden.map(i => piezas[i]));
    piezas = piezas.filter((_, i) => !orden.includes(i)); piezas.splice(orden[0], 0, nueva);
    sel = []; pintarTodo(); seleccionar([orden[0]]); confirmar();
    aviso('Unidas en una malla. Tab para editarla.');
  } catch (ex) { aviso((ex as Error).message, 'err'); }
}
function separarPartes(): void {
  if (sel.length !== 1) return;
  try { const i = sel[0], ps = MD.separar(piezas[i]); piezas.splice(i, 1, ...ps); pintarTodo(); seleccionar(ps.map((_, k) => i + k)); confirmar(); aviso(ps.length + ' piezas separadas.'); }
  catch (ex) { aviso((ex as Error).message, 'err'); }
}

$('#crNombre').addEventListener('input', () => { guardarBorrador(); estado(); });
$('#crIa').addEventListener('submit', e => { e.preventDefault(); pedirIa(($('#crIaTexto') as HTMLInputElement).value); });
/* Publicar va aparte de Guardar: enseña cómo lo verán los demás antes de compartirlo (solo con quien tiene cuenta). */
function botonPublicar(): void {
  const b = $('#crPublicarBtn'); if (!b) return; b.hidden = !(assetId && assetMio);
  b.textContent = meta.visibilidad === 'publica' ? 'Publicado · v' + (meta.version || 1) : 'Publicar';
}
async function abrirPublicarCr(): Promise<void> {
  if (!assetId || !assetMio) { aviso('Guárdalo primero.', 'err'); return; }
  if (guardadoEn !== JSON.stringify(piezas) + nombre()) { aviso('Tienes cambios sin guardar: guárdalos antes de publicar.', 'err'); return; }
  const pub = meta.visibilidad === 'publica', d = $('#crPublicar') as unknown as HTMLDialogElement;
  $('#crPublicarTit').textContent = pub ? 'Ya está publicado' : 'Publicar «' + nombre() + '»';
  const ficha = [meta.categoria !== 'general' ? meta.categoria : '', meta.subcategoria, meta.uso, meta.apoyo, meta.estilo, (meta.materiales || []).join(', ')].filter(Boolean).map(x => esc(String(x))).join(' · ');
  $('#crPublicarCuerpo').innerHTML = (pub ? `<p>Las personas con cuenta lo ven en la Comunidad (versión ${meta.version || 1}). Puedes publicar los cambios guardados como versión nueva o despublicarlo.</p>`
    : '<p>Así lo verán las personas con cuenta en la <b>Comunidad</b>. Nunca lo verán personas sin cuenta ni buscadores.</p>')
    + `<div class="cr-previa-pub">${meta.mini ? `<img src="${esc(meta.mini)}" alt="">` : ''}<div><b>${esc(nombre())}</b><br><small>${ficha || 'Sin ficha: complétala al guardar para que lo encuentren.'}</small>${meta.descripcion ? `<p>${esc(meta.descripcion)}</p>` : ''}</div></div>`;
  $('#crPublicarOk').textContent = pub ? 'Publicar versión nueva' : 'Publicar';
  const f = $('#crPublicarForm') as unknown as HTMLFormElement;
  f.querySelector('[value="despublicar"]')?.remove();
  if (pub) f.querySelector('.cr-dialogo-pie')!.insertAdjacentHTML('afterbegin', '<button class="btn fantasma" value="despublicar">Despublicar</button>');
  $('#crPublicarErr').textContent = ''; d.showModal();
}
$('#crPublicarForm').addEventListener('submit', async e => {
  const v = (e as SubmitEvent).submitter?.getAttribute('value'); if (v === 'cancelar') return; e.preventDefault();
  try {
    const r = await api<{ visibilidad: string; version: number }>(`/api/biblioteca/assets/${encodeURIComponent(assetId as string)}/${v === 'despublicar' ? 'despublicar' : 'publicar'}`, { method: 'POST' });
    meta.visibilidad = r.visibilidad; meta.version = r.version; botonPublicar(); ($('#crPublicar') as unknown as HTMLDialogElement).close();
    aviso(v === 'despublicar' ? 'Despublicado. Quien ya lo tenía conserva su versión.' : 'Publicado (versión ' + r.version + ') para las personas con cuenta.');
  } catch (ex) { $('#crPublicarErr').textContent = ex.message || 'No se pudo.'; }
});
$('#crGuardarForm').addEventListener('submit', e => {
  const v = (e as SubmitEvent).submitter?.getAttribute('value');
  if (v === 'cancelar') return;
  e.preventDefault();
  guardar(v === 'copia');
});

document.addEventListener('keydown', e => {
  const t = e.target as HTMLElement;
  if ((t instanceof HTMLElement && t.matches('input, textarea, select')) || ($('#crGuardar') as unknown as HTMLDialogElement).open || document.querySelector('dialog[open]')) return;
  if (edicion.tecla(e)) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === 'j') { e.preventDefault(); unirElegidas(); return; }
  if (ctrl && k === 'z') { e.preventDefault(); irHistoria(e.shiftKey ? 1 : -1); }
  else if (ctrl && k === 'y') { e.preventDefault(); irHistoria(1); }
  else if (ctrl && k === 'd') { e.preventDefault(); duplicar(); }
  else if (ctrl && k === 'a') { e.preventDefault(); seleccionar(piezas.map((_, i) => i)); }
  else if (ctrl && k === 's') { e.preventDefault(); abrirGuardar(); }
  else if (ctrl) return;
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); borrar(); }
  else if (k === 'escape') seleccionar([]);
  else if (k === 'w') modo('translate');
  else if (k === 'e') modo('rotate');
  else if (k === 'r') modo('scale');
  else if (k === 'm') duplicar(true);
  else if (k === 'f') encuadrar();
  else if (k.startsWith('arrow') || k === 'pageup' || k === 'pagedown') {
    if (!sel.length) return;
    e.preventDefault();
    const d = e.shiftKey ? 0.5 : 0.05;
    const v = { arrowleft: [-d, 0, 0], arrowright: [d, 0, 0], arrowup: [0, 0, -d], arrowdown: [0, 0, d], pageup: [0, d, 0], pagedown: [0, -d, 0] }[k] as number[];
    for (const i of sel) { mallas[i].position.add(new THREE.Vector3(v[0], v[1], v[2])); desdeMalla(i); }
    if (sel.length > 1) pivote.position.add(new THREE.Vector3(v[0], v[1], v[2])), pivoteAntes.copy(pivote.position);
    refrescarCampos(); confirmar();
  }
});

window.addEventListener('beforeunload', e => {
  if (piezas.length && assetId && guardadoEn && guardadoEn !== JSON.stringify(piezas) + nombre()) e.preventDefault();
});

/* ───────────── arranque ───────────── */
async function arrancar(): Promise<void> {
  panelIzquierdo(); redimensionar(); bucle();
  piezasCr = iniciarPiezas({
    piezas: () => piezas, sel: () => sel, foto: ps => fotoPiezas(ps, 192, 144), hueco,
    anadir: ps => { const desde = piezas.length; piezas.push(...ps); pintarTodo(); seleccionar(ps.map((_, k) => desde + k)); confirmar(); encuadrar(); },
    cargar: ps => { const s = sel; piezas = ps; pintarTodo(); seleccionar(s); confirmar(); },
  });
  piezasCr.categorias(); piezasCr.refrescar();
  // para las pruebas en el navegador (sitio/pruebas/prueba_creador_nav.mjs)
  (window as unknown as { __creador: unknown }).__creador = { piezas: () => piezas, sel: () => sel, seleccionar, cargar, edicion, piezasCr, camara, mallas: () => mallas };
  api<{ asistente?: boolean }>('/api/config').then(c => {
    iaActiva = !!c.asistente;
    $('#crIa').classList.toggle('apagada', !iaActiva);
    if (!iaActiva) $('#crIa').innerHTML = '<p class="cr-ia-off">La IA no está activada en este servidor: el administrador tiene que añadir la clave de Claude. Todo lo demás funciona.</p>';
  }).catch(() => { /* sin config: se queda la barra; si falla, lo dirá al pedir */ });
  iaOpciones();

  try { const yo = await api<{ id: string }>('/api/cuenta/yo'); claveBorrador += ':' + yo.id; } catch { /* sin sesión: api() ya redirige */ }
  await cargarTexturas();
  const id = params.get('id');
  if (id) {
    try {
      const a = await api<{ id: string; nombre: string; descripcion: string; categoria: string; visibilidad: string; mio: boolean; piezas: Pieza[] }>(`/api/biblioteca/assets/${encodeURIComponent(id)}/piezas`);
      const copia = params.get('copia') === '1' || !a.mio;
      assetId = copia ? null : a.id; assetMio = !copia;
      meta = { descripcion: a.descripcion, categoria: a.categoria, visibilidad: copia ? 'privada' : a.visibilidad };
      if (!copia) { try { const f = await api<Meta & { uso: string }>(`/api/biblioteca/assets/${encodeURIComponent(id)}`); meta = { ...meta, uso: f.uso, apoyo: f.apoyo, subcategoria: f.subcategoria, estilo: f.estilo, materiales: f.materiales, version: f.version, mini: f.mini, utilizable: f.utilizable || null }; } catch { /* sin ficha */ } }
      botonPublicar(); botonJuego(); utilCr.pintarPuntos();
      cargar(a.piezas, { nombre: copia ? a.nombre + ' (copia)' : a.nombre, reiniciar: true });
      if (!copia) guardadoEn = JSON.stringify(piezas) + nombre();
      estado();
      if (copia) { history.replaceState(null, '', urlAqui()); aviso('Es una copia: al guardarla se crea un modelo nuevo tuyo.'); }
      return;
    } catch (e) { aviso(e.message || 'No se pudo abrir ese modelo.', 'err'); }
  }
  let b: any = null;
  try { b = JSON.parse(localStorage.getItem(claveBorrador) || 'null'); } catch { /* nada */ }
  if (b && Array.isArray(b.piezas) && b.piezas.length) {
    assetId = b.id || null; assetMio = !!b.mio; if (b.meta) meta = b.meta;
    if (assetId) {   // ¿sigue existiendo y es mío? si no, el borrador se guardará como un modelo nuevo
      const a = await api<{ mio: boolean }>(`/api/biblioteca/assets/${encodeURIComponent(assetId)}`, { sinRedirigir: true }).catch(() => null);
      if (!a || !a.mio) { assetId = null; assetMio = false; }
    }
    cargar(b.piezas, { nombre: b.nombre, reiniciar: true }); botonJuego(); utilCr.pintarPuntos();
    if (assetId) history.replaceState(null, '', urlAqui());
    aviso('Recuperado tu último borrador.');
  } else cargar([], { reiniciar: true, encuadrar: true });
}

arrancar().finally(() => {
  piezasCr?.revisar();
  api<{ asistente?: boolean }>('/api/config').then(c => {
    if (!c.asistente) return;
    iniciarChat({
      modelo: () => ({ nombre: nombre(), piezas, seleccionadas: sel }),
      seleccionar: (indices) => seleccionar(indices.filter((i) => i < piezas.length)),
      definir: (ps, n) => { const vacio = !piezas.length; cargar(ps, { nombre: n && (vacio || nombre() === 'Mi objeto') ? n : undefined, encuadrar: vacio }); iaOpciones(); },
      asset: () => assetMio ? assetId : null,
      marcarUtilizable: async (u) => utilCr.poner(u),
      insertarPieza: async (id, donde) => {
        if (!piezasCr) throw new Error('Las piezas no están disponibles.');
        const r = await piezasCr.insertarEn(id, donde); return { nombre: r.pieza.nombre, version: r.pieza.version, indices: r.indices };
      },
      guardarPieza: async (indices, datos) => {
        if (!piezasCr) throw new Error('Las piezas no están disponibles.');
        const p = await piezasCr.guardarIndices(indices, datos); return { id: p.id, nombre: p.nombre, version: p.version };
      },
    });
  }).catch(() => { /* sin asistente */ });
});

/* «Reportar un fallo» (sitio/src/fallos.ts): con la vista del modelo y el asset abierto */
document.querySelector('.cr-acciones')?.prepend(botonFallos({
  donde: 'creador', contexto: () => ({ asset: assetId ? { id: assetId } : undefined }), captura: () => deLienzo(renderer.domElement),
}, 'btn icono fantasma', ''));
