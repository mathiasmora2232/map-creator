/* Map Creator: Personajes (/personajes). Crear y guardar personas realistas con parámetros (cuerpo, cara, colores, pelo, ropa y
   accesorios), con esqueleto humanoide y las animaciones quieto, caminar, correr, sentarse y saludar. El modelo lo arma el motor de Rust
   (nucleo/src/personaje) en un worker; aquí solo se ve con three y se guarda o exporta (GLB, FBX y .unitypackage para juegos con nucleo::personaje::unity: reducido, LODs, textura y datos de juego).
   ?id=<personaje> abre uno: si es tuyo se edita; si es de la base o de otra persona, Guardar hace una copia tuya. */
import '../comun';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { api, aviso, esc, fechaRel, rutaSegura } from '../comun';
import { $, $$ } from '../dom';
import type { ParametrosPersonaje, Personaje, Prenda, Proyecto, TablaPersonajes, Usuario, VersionPersonaje } from '../tipos';
import { armar, exportarJuego } from './motor';
import { botonFallos, deLienzo } from '../fallos';
import { ANIMACIONES, CALIDADES, ETIQUETAS, GRUPOS, OPCION, PALETAS, ROLES, UNA_VEZ, ZONAS, azar } from './tabla';

/** Tamaño de celda del motor: 0,006 m es el fino (el que se guarda). Mientras se arrastra un deslizador se usa uno más grueso. */
const PASO = 0.006, PASO_RAPIDO = 0.011;

const qs = new URLSearchParams(location.search);
const volver = rutaSegura(qs.get('volver'), '/app#personajes');
($('#pjSalir') as HTMLAnchorElement).href = volver;

let tabla: TablaPersonajes;
let yo: Usuario | null = null;
let actual: Personaje | null = null;            // el guardado que está abierto (null = nuevo)
let params: ParametrosPersonaje = {};
let glbActual: Uint8Array | null = null;          // el último armado con PASO fino (lo que se guarda y exporta)
let pasoActual = 0;
let cambiado = false;
const deshacer: string[] = [], rehacer: string[] = [];

/* ───────────── visor ───────────── */
const vista = $('#pjVista');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);   // detrás se ve el degradado de la vista (CSS)
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
vista.prepend(renderer.domElement);
const escena = new THREE.Scene();
escena.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camara = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
camara.position.set(0.9, 1.25, 4.2);
const controles = new OrbitControls(camara, renderer.domElement);
controles.target.set(0, 0.95, 0);
controles.enableDamping = true;
controles.minDistance = 0.4; controles.maxDistance = 9;
const sol = new THREE.DirectionalLight(0xffffff, 1.6);
sol.position.set(2.5, 4, 3); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024);
Object.assign(sol.shadow.camera, { left: -1.5, right: 1.5, top: 2.5, bottom: -0.5 });
escena.add(sol, new THREE.HemisphereLight(0xdfe8ff, 0x6b5a48, 0.5));
const suelo = new THREE.Mesh(new THREE.CircleGeometry(1.4, 48), new THREE.ShadowMaterial({ opacity: 0.22 }));
suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; escena.add(suelo);

let modelo: THREE.Object3D | null = null;
let mezclador: THREE.AnimationMixer | null = null;
let clips: THREE.AnimationClip[] = [];
let unaVez: { accion: THREE.AnimationAction; hasta: number } | null = null;
let girar = false;
const reloj = new THREE.Clock();

function medir(): void {
  const r = vista.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camara.aspect = r.width / Math.max(1, r.height); camara.updateProjectionMatrix();
}
new ResizeObserver(medir).observe(vista);
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, reloj.getDelta());
  if (mezclador) mezclador.update(dt);
  // las de una vez se repiten en la vista tras una pausa en la pose final
  if (unaVez && !unaVez.accion.isRunning()) {
    if (!unaVez.hasta) unaVez.hasta = performance.now() + 900;
    else if (performance.now() > unaVez.hasta) { unaVez.accion.reset().play(); unaVez.hasta = 0; }
  }
  if (girar && modelo) modelo.rotation.y += dt * 0.6;
  controles.update();
  renderer.render(escena, camara);
});

function animar(nombre: string): void {
  $$('#pjAnims button').forEach(b => b.classList.toggle('activa', b.dataset.anim === nombre));
  if (!mezclador || !modelo) return;
  mezclador.stopAllAction();
  const c = clips.find(x => x.name === nombre) || clips[0];
  if (!c) return;
  const a = mezclador.clipAction(c).reset();
  if (UNA_VEZ.includes(c.name)) {
    // atacar, golpeado, morir…: una vez, se queda en la pose final un momento y vuelve a empezar (en el juego van una vez)
    a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
    unaVez = { accion: a, hasta: 0 };
  } else { a.setLoop(THREE.LoopRepeat, Infinity); unaVez = null; }
  a.play();
  // caminar y correr avanzan en el sitio: el clip lleva la cadera, no la raíz
}

async function mostrar(glb: Uint8Array): Promise<void> {
  const copia = glb.slice().buffer;
  const g = await new GLTFLoader().parseAsync(copia, '');
  const viejo = modelo;
  modelo = g.scene;
  modelo.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; (o as THREE.Mesh).frustumCulled = false; } });
  if (viejo) { modelo.rotation.y = viejo.rotation.y; escena.remove(viejo); soltar(viejo); }
  escena.add(modelo);
  clips = g.animations;
  mezclador = new THREE.AnimationMixer(modelo);
  animar(params.animacion || 'quieto');
}
function soltar(o: THREE.Object3D): void {
  o.traverse(x => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of ([] as THREE.Material[]).concat(m.material)) { for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose(); mat.dispose(); }
  });
}

function encuadrar(que: 'cuerpo' | 'cara'): void {
  const h = valor('cuerpo', 'altura_m');
  if (que === 'cara') { controles.target.set(0, h * 0.93, 0); camara.position.set(0.12, h * 0.94, 0.75); }
  else { controles.target.set(0, h * 0.53, 0); camara.position.set(h * 0.5, h * 0.7, h * 2.4); }
}

/* ───────────── armar (en el worker) ───────────── */
let pedido = 0, temporizador: ReturnType<typeof setTimeout> | undefined;
const cargando = $('#pjCargando');

/** Vuelve a armar: rápido mientras se cambia algo y fino al parar (es el que se guarda). */
function rearmar(rapido = false): void {
  glbActual = null;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => ejecutar(rapido ? PASO_RAPIDO : PASO).then(() => { if (rapido) rearmar(false); }), rapido ? 30 : 250);
}
async function ejecutar(paso: number): Promise<Uint8Array | null> {
  const n = ++pedido;
  cargando.hidden = false;
  $('#pjCargandoTxt').textContent = paso === PASO ? 'Armando el personaje…' : 'Vista previa…';
  try {
    const h = await armar(params, nombreModelo(), paso);
    if (n !== pedido) return null;             // ya hay otro más nuevo
    await mostrar(h.datos);
    pasoActual = paso;
    if (paso === PASO) glbActual = h.datos;
    $('#pjInfo').textContent = `${Math.round(h.datos.byteLength / 1024).toLocaleString('es')} KB · ${h.ms} ms`;
    return h.datos;
  } catch (ex: any) {
    if (n === pedido) aviso(ex.message, 'err');
    return null;
  } finally { if (n === pedido) cargando.hidden = true; }
}
/** El GLB fino de lo que se ve (lo arma si hace falta). */
async function glbFino(): Promise<Uint8Array | null> {
  if (glbActual && pasoActual === PASO) return glbActual;
  clearTimeout(temporizador);
  return ejecutar(PASO);
}
const nombreModelo = (): string => ($('#pjNombre') as HTMLInputElement).value.trim() || 'Personaje';

/* ───────────── parámetros ───────────── */
function valor(grupo: 'cuerpo' | 'cara', nombre: string): number {
  const v = params[grupo]?.[nombre];
  const f = tabla[grupo].find(x => x[0] === nombre);
  return typeof v === 'number' ? v : f ? f[3] : 0;
}
function color(nombre: string): string {
  const c = params.colores?.[nombre];
  if (c) return c;
  if (nombre === 'barba') return color('pelo');
  return tabla.colores.find(x => x[0] === nombre)?.[1] || '#888888';
}
function apuntar(): void {
  deshacer.push(JSON.stringify(params));
  if (deshacer.length > 80) deshacer.shift();
  rehacer.length = 0;
  marcarCambio();
}
function marcarCambio(): void {
  cambiado = true;
  $('#pjEstado').textContent = 'Sin guardar';
}
function cambiar(f: () => void, rapido = false): void {
  apuntar(); f(); pintarResumen(); rearmar(rapido);
}

/* ───────────── controles ───────────── */
function deslizador(grupo: 'cuerpo' | 'cara', f: [string, number, number, number, string]): string {
  const [nombre, min, max, , desc] = f;
  const paso = nombre === 'altura_m' ? 0.01 : nombre === 'edad' ? 1 : 0.01;
  return `<div class="pj-deslizador"><label for="pj-${nombre}" title="${esc(desc)}">${esc(ETIQUETAS[nombre] || nombre)}</label>
    <output id="pjo-${nombre}"></output><input type="range" id="pj-${nombre}" data-grupo="${grupo}" data-p="${nombre}" min="${min}" max="${max}" step="${paso}"></div>`;
}
function formato(nombre: string, v: number): string {
  if (nombre === 'altura_m') return v.toFixed(2).replace('.', ',') + ' m';
  if (nombre === 'edad') return Math.round(v) + ' años';
  if (nombre === 'sexo') return v < 0.2 ? 'hombre' : v > 0.8 ? 'mujer' : Math.round(v * 100) + '%';
  return Math.round(v * 100) + '%';
}

function pintarControles(): void {
  const grupos = (grupo: 'cuerpo' | 'cara') => GRUPOS[grupo].map(([titulo, nombres]) =>
    `<h3 class="pj-grupo-t">${esc(titulo)}</h3>` + nombres.map(n => { const f = tabla[grupo].find(x => x[0] === n); return f ? deslizador(grupo, f) : ''; }).join('')).join('');
  $('#pjCuerpo').innerHTML = grupos('cuerpo');
  $('#pjCara').innerHTML = grupos('cara');
  $('#pjPelo').innerHTML = `<h3 class="pj-grupo-t">Peinado</h3><div class="pj-opciones">${tabla.pelo.map(p => `<button class="pj-op" data-pelo="${esc(p)}">${esc(OPCION[p] || p)}</button>`).join('')}</div>
    <h3 class="pj-grupo-t">Barba</h3><div class="pj-opciones">${tabla.barba.map(p => `<button class="pj-op" data-barba="${esc(p)}">${esc(OPCION[p] || p)}</button>`).join('')}</div>`;
  $('#pjRopa').innerHTML = ZONAS.map(([zona, titulo]) => {
    const piezas = tabla.ropa.filter(r => r[1] === zona);
    if (!piezas.length) return '';
    return `<div class="pj-zona" data-zona="${zona}"><h4>${esc(titulo)}</h4><div class="pj-opciones">
      ${piezas.map(r => `<button class="pj-op" data-pieza="${esc(r[0])}" title="${esc(r[3])}">${esc(OPCION[r[0]] || r[0])}</button>`).join('')}</div>
      <div class="pj-colorfila" hidden><input type="color" data-color-pieza="color" aria-label="Color"><span>Color</span>
      <input type="color" data-color-pieza="color2" aria-label="Segundo color" hidden><span data-c2 hidden>Detalle</span></div></div>`;
  }).join('');
  $('#pjColores').innerHTML = tabla.colores.map(([n, , desc]) => `<label class="pj-color"><input type="color" data-color="${n}" title="${esc(desc)}"><span>${esc(ETIQUETAS[n] || n)}</span></label>
    ${PALETAS[n] ? `<div class="pj-paleta">${PALETAS[n].map(c => `<button style="background:${c}" data-color-rapido="${n}" data-valor="${c}" title="${c}" aria-label="${c}"></button>`).join('')}</div>` : ''}`).join('');
  const vida = tabla.juego?.vida || [1, 100000, 100];
  $('#pjJuego').innerHTML = `<div class="pj-juego">
    <label>Rol <select id="pjRol">${(tabla.juego?.roles || Object.keys(ROLES)).map(r => `<option value="${esc(r)}">${esc(ROLES[r] || r)}</option>`).join('')}</select></label>
    <label>Clase <input id="pjClase" maxlength="40" placeholder="Hechicero, guardia, aldeano…"></label>
    <label>Vida <input id="pjVida" type="number" min="${vida[0]}" max="${vida[1]}" step="1" placeholder="${vida[2]}"></label></div>`;
  $('#pjCalidad').innerHTML = CALIDADES.map(([n, t]) => `<option value="${n}"${n === 20000 ? ' selected' : ''}>${esc(t)}</option>`).join('');
  $('#pjAnims').innerHTML = tabla.animaciones.map(a => `<button data-anim="${esc(a)}" title="Ver la animación">${esc(ANIMACIONES[a] || a)}</button>`).join('');
}

function prendaDe(zona: string): Prenda | undefined {
  return (params.ropa || []).find(p => tabla.ropa.find(r => r[0] === p.pieza)?.[1] === zona);
}
function colorPrenda(p: Prenda, cual: 'color' | 'color2'): string {
  const r = tabla.ropa.find(x => x[0] === p.pieza);
  return p[cual] || (cual === 'color' ? r?.[2] : '#222222') || '#888888';
}

/** Pone los controles como están los parámetros. */
function sincronizar(): void {
  for (const grupo of ['cuerpo', 'cara'] as const) for (const f of tabla[grupo]) {
    const el = $('#pj-' + f[0]) as HTMLInputElement | null;
    if (!el) continue;
    const v = valor(grupo, f[0]);
    el.value = String(v); $('#pjo-' + f[0]).textContent = formato(f[0], v);
  }
  $$('[data-pelo]').forEach(b => b.classList.toggle('activa', b.dataset.pelo === (params.pelo || 'corto')));
  $$('[data-barba]').forEach(b => b.classList.toggle('activa', b.dataset.barba === (params.barba || 'ninguna')));
  $$('.pj-zona').forEach(z => {
    const p = prendaDe(z.dataset.zona || '');
    z.querySelectorAll<HTMLElement>('[data-pieza]').forEach(b => b.classList.toggle('activa', !!p && b.dataset.pieza === p.pieza));
    const fila = z.querySelector<HTMLElement>('.pj-colorfila');
    if (!fila) return;
    fila.hidden = !p;
    if (!p) return;
    const con2 = /color2/.test(tabla.ropa.find(r => r[0] === p.pieza)?.[3] || '');
    const c1 = fila.querySelector<HTMLInputElement>('[data-color-pieza="color"]'), c2 = fila.querySelector<HTMLInputElement>('[data-color-pieza="color2"]');
    if (c1) c1.value = colorPrenda(p, 'color');
    if (c2) { c2.value = colorPrenda(p, 'color2'); c2.hidden = !con2; }
    const s2 = fila.querySelector<HTMLElement>('[data-c2]'); if (s2) s2.hidden = !con2;
  });
  $$('[data-color]').forEach(el => { (el as HTMLInputElement).value = color(el.dataset.color || ''); });
  $$('#pjAnims button').forEach(b => b.classList.toggle('activa', b.dataset.anim === (params.animacion || 'quieto')));
  const j = params.juego || {};
  ($('#pjRol') as HTMLSelectElement).value = j.rol || 'npc';
  ($('#pjClase') as HTMLInputElement).value = j.clase || '';
  ($('#pjVida') as HTMLInputElement).value = j.vida ? String(j.vida) : '';
  pintarResumen();
}

function pintarResumen(): void {
  const partes: string[] = [];
  partes.push(valor('cuerpo', 'sexo') > 0.5 ? 'Mujer' : 'Hombre', formato('edad', valor('cuerpo', 'edad')), formato('altura_m', valor('cuerpo', 'altura_m')));
  partes.push('pelo ' + (OPCION[params.pelo || 'corto'] || params.pelo || 'corto').toLowerCase());
  if (params.barba && params.barba !== 'ninguna') partes.push('barba ' + (OPCION[params.barba] || params.barba).toLowerCase());
  const ropa = (params.ropa || []).map(p => (OPCION[p.pieza] || p.pieza).toLowerCase());
  if (ropa.length) partes.push(ropa.join(', '));
  $('#pjResumen').textContent = partes.join(' · ');
}

/* ───────────── eventos de los controles ───────────── */
document.addEventListener('input', e => {
  const t = e.target as HTMLInputElement;
  if (t.matches('input[type=range][data-p]')) {
    const grupo = t.dataset.grupo as 'cuerpo' | 'cara', n = t.dataset.p || '';
    if (!arrastrando) { apuntar(); arrastrando = true; }
    params[grupo] = { ...(params[grupo] || {}), [n]: +t.value };
    $('#pjo-' + n).textContent = formato(n, +t.value);
    pintarResumen();
    rearmar(true);
  } else if (t.matches('[data-color]')) {
    if (!arrastrando) { apuntar(); arrastrando = true; }
    params.colores = { ...(params.colores || {}), [t.dataset.color || '']: t.value };
    rearmar(true);
  } else if (t.matches('[data-color-pieza]')) {
    const zona = t.closest<HTMLElement>('.pj-zona')?.dataset.zona || '', p = prendaDe(zona);
    if (!p) return;
    if (!arrastrando) { apuntar(); arrastrando = true; }
    const cual = t.dataset.colorPieza as 'color' | 'color2';
    params.ropa = (params.ropa || []).map(x => x === p ? { ...x, [cual]: t.value } : x);
    rearmar(true);
  } else if (t.id === 'pjClase' || t.id === 'pjVida' || t.id === 'pjRol') {
    if (!arrastrando) { apuntar(); arrastrando = true; }
    const vida = +($('#pjVida') as HTMLInputElement).value;
    params.juego = { rol: ($('#pjRol') as HTMLSelectElement).value, clase: ($('#pjClase') as HTMLInputElement).value.trim().slice(0, 40), ...(vida > 0 ? { vida: Math.round(vida) } : {}) };
  } else if (t.id === 'pjNombre' || t.id === 'pjDescripcion') marcarCambio();
});
let arrastrando = false;
document.addEventListener('change', e => {
  const t = e.target as Element;
  if (t.matches('input[type=range], input[type=color]')) { arrastrando = false; rearmar(false); }
  else if (t.matches('#pjClase, #pjVida, #pjRol')) arrastrando = false;
});

document.addEventListener('click', e => {
  const t = e.target as Element;
  const b = t.closest<HTMLElement>('button, a[data-a]');
  if (!t.closest('.pj-menu-exportar')) $('#pjExportar').hidden = true;
  if (!b) return;
  if (b.dataset.pestana) {
    $$('.pj-pestanas button').forEach(x => { x.classList.toggle('activa', x === b); x.setAttribute('aria-selected', String(x === b)); });
    $$('.pj-izq section[data-panel]').forEach(s => { s.hidden = s.dataset.panel !== b.dataset.pestana; });
    if (b.dataset.pestana === 'cara') encuadrar('cara'); else if (b.dataset.pestana === 'cuerpo') encuadrar('cuerpo');
    return;
  }
  if (b.dataset.pelo) { const v = b.dataset.pelo; cambiar(() => { params.pelo = v; }); sincronizar(); return; }
  if (b.dataset.barba) { const v = b.dataset.barba; cambiar(() => { params.barba = v; }); sincronizar(); return; }
  if (b.dataset.pieza) {
    const pieza = b.dataset.pieza, zona = tabla.ropa.find(r => r[0] === pieza)?.[1];
    cambiar(() => {
      const ya = (params.ropa || []).find(p => p.pieza === pieza);
      const otras = (params.ropa || []).filter(p => tabla.ropa.find(r => r[0] === p.pieza)?.[1] !== zona);
      params.ropa = ya ? otras : [...otras, { pieza }];
    });
    sincronizar(); return;
  }
  if (b.dataset.colorRapido) {
    const n = b.dataset.colorRapido, v = b.dataset.valor || '';
    cambiar(() => { params.colores = { ...(params.colores || {}), [n]: v }; }); sincronizar(); return;
  }
  if (b.dataset.anim) { params.animacion = b.dataset.anim; marcarCambio(); animar(b.dataset.anim); return; }
  if (b.dataset.vista) { girar = false; $('[data-a="girar"]').classList.remove('activa'); encuadrar(b.dataset.vista as 'cuerpo' | 'cara'); return; }
  if (b.dataset.formato) { $('#pjExportar').hidden = true; exportar(b.dataset.formato as 'glb' | 'fbx' | 'unitypackage'); return; }
  if (b.dataset.volverA) { volverA(+b.dataset.volverA); return; }
  switch (b.dataset.a) {
    case 'deshacer': paso(deshacer, rehacer); break;
    case 'rehacer': paso(rehacer, deshacer); break;
    case 'azar': cambiar(() => { params = azar(tabla); }); sincronizar(); break;
    case 'girar': girar = !girar; b.classList.toggle('activa', girar); break;
    case 'exportar': $('#pjExportar').hidden = !$('#pjExportar').hidden; break;
    case 'guardar': guardar(); break;
    case 'publicar': publicar(); break;
    case 'historial': abrirHistorial(); break;
    case 'a-mapa': aMapa(); break;
  }
});

function paso(de: string[], a: string[]): void {
  const s = de.pop();
  if (!s) return;
  a.push(JSON.stringify(params));
  params = JSON.parse(s);
  marcarCambio(); sincronizar(); rearmar(false);
}

document.addEventListener('keydown', e => {
  const enCampo = (e.target as Element).matches('input[type=text], textarea');
  if ((e.ctrlKey || e.metaKey) && !enCampo) {
    if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); paso(deshacer, rehacer); }
    else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); paso(rehacer, deshacer); }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); guardar(); }
});
addEventListener('beforeunload', e => { if (cambiado) e.preventDefault(); });

/* ───────────── guardar, publicar, exportar ───────────── */
const puede = (nivel: 'ver' | 'editar' | 'publicar'): boolean => {
  const n = yo?.permisos?.personajes;
  const orden = ['ninguno', 'ver', 'editar', 'publicar'];
  return n === undefined ? true : orden.indexOf(n) >= orden.indexOf(nivel);
};

/** Foto de frente para la miniatura (3:4, fondo claro). */
function miniatura(): string {
  const w = 240, h = 320, h0 = valor('cuerpo', 'altura_m');
  const cam = new THREE.PerspectiveCamera(24, w / h, 0.05, 50);
  cam.position.set(0, h0 * 0.56, h0 * 3.2); cam.lookAt(0, h0 * 0.5, 0);
  const rt = new THREE.WebGLRenderTarget(w * 2, h * 2, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  const giro = modelo ? modelo.rotation.y : 0;
  if (modelo) modelo.rotation.y = 0.35;
  const fondo = escena.background;
  escena.background = new THREE.Color(0xeef0f3);
  renderer.setRenderTarget(rt); renderer.render(escena, cam); renderer.setRenderTarget(null);
  escena.background = fondo;
  if (modelo) modelo.rotation.y = giro;
  const px = new Uint8Array(w * 2 * h * 2 * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w * 2, h * 2, px);
  rt.dispose();
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w * 2, h * 2);
  for (let y = 0; y < h * 2; y++) img.data.set(px.subarray((h * 2 - 1 - y) * w * 8, (h * 2 - y) * w * 8), y * w * 8);   // la textura viene al revés
  ctx.putImageData(img, 0, 0);
  const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
  c2.getContext('2d')?.drawImage(c, 0, 0, w, h);
  return c2.toDataURL('image/webp', 0.85);
}

const b64 = (u8: Uint8Array): Promise<string> => new Promise((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',', 2)[1] || ''); r.onerror = () => mal(r.error);
  r.readAsDataURL(new Blob([u8 as BlobPart]));
});

let guardando = false;
async function guardar(): Promise<Personaje | null> {
  if (guardando) return null;
  if (!puede('editar')) { aviso('No tienes permiso para guardar personajes.', 'err'); return null; }
  guardando = true;
  const btn = $('#pjGuardarBtn') as HTMLButtonElement; btn.disabled = true;
  $('#pjEstado').textContent = 'Guardando…';
  try {
    const glb = await glbFino();
    if (!glb) throw new Error('No se pudo armar el personaje.');
    animar('quieto');
    if (mezclador) mezclador.update(0.0001);
    const mini = miniatura();
    animar(params.animacion || 'quieto');
    const cuerpo = { nombre: nombreModelo(), descripcion: ($('#pjDescripcion') as HTMLTextAreaElement).value, parametros: params, mini, glb_base64: await b64(glb) };
    const nuevo = !actual || !actual.mio;
    const d = nuevo ? await api<Personaje>('/api/personajes', { method: 'POST', json: cuerpo })
      : await api<Personaje>('/api/personajes/' + actual!.id, { method: 'PUT', json: cuerpo });
    actual = d; params = d.parametros; cambiado = false;
    history.replaceState(null, '', '?id=' + d.id + (qs.get('volver') ? '&volver=' + encodeURIComponent(volver) : ''));
    pintarEstado();
    aviso(nuevo ? 'Guardado en tus personajes.' : 'Guardado.');
    return d;
  } catch (ex: any) { aviso(ex.message, 'err'); $('#pjEstado').textContent = 'Sin guardar'; return null; }
  finally { guardando = false; btn.disabled = false; }
}

function pintarEstado(): void {
  const mio = !!actual?.mio;
  $('#pjEstado').textContent = !actual ? 'Nuevo' : cambiado ? 'Sin guardar' : actual.publicado ? 'Guardado · publicado v' + actual.version : 'Guardado';
  ($('#pjHistorialBtn') as HTMLElement).hidden = !mio;
  const pub = $('#pjPublicarBtn') as HTMLButtonElement;
  pub.hidden = !mio || !puede('publicar');
  pub.textContent = actual?.publicado ? 'Despublicar' : 'Publicar';
  $('#pjGuardarBtn').textContent = actual && !mio ? 'Guardar una copia' : 'Guardar';
  ($('#pjGuardarBtn') as HTMLButtonElement).hidden = !puede('editar');
  if (actual && !mio) $('#pjEstado').textContent = actual.biblioteca === 'base' ? 'De la base · se guarda como copia tuya' : 'De ' + actual.autor + ' · se guarda como copia tuya';
}

async function publicar(): Promise<void> {
  if (!actual?.mio) return;
  if (cambiado) { const d = await guardar(); if (!d) return; }
  const quitar = actual.publicado;
  if (!quitar && !confirm('Publicar «' + actual.nombre + '»: lo podrán ver y usar las personas con cuenta en Map Creator (nunca gente sin cuenta). ¿Seguir?')) return;
  try {
    actual = await api<Personaje>('/api/personajes/' + actual.id + (quitar ? '/despublicar' : '/publicar'), { method: 'POST' });
    pintarEstado(); aviso(quitar ? 'Ya no está publicado.' : 'Publicado.');
  } catch (ex: any) { aviso(ex.message, 'err'); }
}

function descargar(datos: Uint8Array | Blob, nombre: string, tipo = 'application/octet-stream'): void {
  const url = URL.createObjectURL(datos instanceof Blob ? datos : new Blob([datos as BlobPart], { type: tipo }));
  const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function exportar(formato: 'glb' | 'fbx' | 'unitypackage'): Promise<void> {
  const base = nombreModelo().replace(/[^\p{L}\p{N}_.-]+/gu, '_').slice(0, 60) || 'Personaje';
  const triangulos = +($('#pjCalidad') as HTMLSelectElement).value || 0, lods = ($('#pjLods') as HTMLInputElement).checked;
  aviso('Preparando ' + (formato === 'unitypackage' ? 'el paquete de Unity' : formato.toUpperCase()) + (triangulos ? ' (' + triangulos.toLocaleString('es') + ' triángulos)' : '') + '…');
  try {
    const h = await exportarJuego(formato, params, base, triangulos, lods);
    descargar(h.datos, base + (formato === 'glb' ? '.glb' : formato === 'fbx' ? '.fbx' : '.unitypackage'), formato === 'glb' ? 'model/gltf-binary' : 'application/octet-stream');
  } catch (ex: any) { aviso(ex.message, 'err'); }
}

/* ───────────── historial ───────────── */
async function abrirHistorial(): Promise<void> {
  if (!actual?.mio) return;
  const dlg = $('#pjDlgHistorial') as HTMLDialogElement;
  $('#pjHistorial').innerHTML = '<li>Cargando…</li>';
  dlg.showModal();
  try {
    const h = await api<VersionPersonaje[]>('/api/personajes/' + actual.id + '/historial');
    const ORIGEN: Record<string, string> = { creador: 'tú', asistente: 'el asistente', volver: 'vuelta atrás', inicio: 'inicio' };
    $('#pjHistorial').innerHTML = h.map(v => `<li>${v.mini ? `<img src="${esc(v.mini)}" alt="">` : '<img alt="">'}<div><b>v${v.version}</b> ${esc(v.nota || '')}
      <small>${esc(ORIGEN[v.origen] || v.origen)} · ${fechaRel(v.creado)} · ${esc(v.resumen)}</small></div>
      ${v.actual ? '<span class="insignia">Actual</span>' : `<button class="btn peq" data-volver-a="${v.version}">Volver aquí</button>`}</li>`).join('') || '<li>Sin versiones.</li>';
  } catch (ex: any) { $('#pjHistorial').innerHTML = `<li>${esc(ex.message)}</li>`; }
}
async function volverA(version: number): Promise<void> {
  if (!actual) return;
  try {
    actual = await api<Personaje>('/api/personajes/' + actual.id + '/historial/' + version + '/volver', { method: 'POST' });
    params = actual.parametros; ($('#pjNombre') as HTMLInputElement).value = actual.nombre;
    cambiado = false; sincronizar(); pintarEstado(); rearmar(false);
    ($('#pjDlgHistorial') as HTMLDialogElement).close();
    aviso('Vuelto a la versión ' + version + '. Guarda para subir su modelo.');
    // el servidor deja el archivo vacío al cambiar los parámetros: lo subimos cuando esté armado
    const glb = await glbFino();
    if (glb && actual) actual = await api<Personaje>('/api/personajes/' + actual.id, { method: 'PUT', json: { glb_base64: await b64(glb), mini: miniatura() } });
  } catch (ex: any) { aviso(ex.message, 'err'); }
}

/* ───────────── llevar a un mapa ───────────── */
async function cargarMapas(): Promise<void> {
  try {
    const ps = await api<Proyecto[]>('/api/proyectos');
    const sel = $('#pjMapa') as HTMLSelectElement;
    sel.innerHTML = '<option value="">Elige un mapa…</option>' + ps.filter(p => p.rol !== 'lector')
      .map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('');
  } catch { /* sin mapas: el selector queda vacío */ }
}
async function aMapa(): Promise<void> {
  const proyecto = ($('#pjMapa') as HTMLSelectElement).value;
  if (!proyecto) { aviso('Elige un mapa.', 'err'); return; }
  let d = actual;
  if (!d || cambiado || !d.mio || !d.con_glb) d = await guardar();
  if (!d) return;
  try {
    const r = await api<{ tipo_para_colocar: string }>('/api/personajes/' + d.id + '/a-proyecto', { method: 'POST', json: { proyecto } });
    aviso('Añadido al mapa: está en Construir → Mis assets (' + r.tipo_para_colocar + ').');
  } catch (ex: any) { aviso(ex.message, 'err'); }
}

/* ───────────── arranque ───────────── */
async function iniciar(): Promise<void> {
  [tabla, yo] = await Promise.all([api<TablaPersonajes>('/api/personajes/opciones'), api<Usuario>('/api/cuenta/yo').catch(() => null)]);
  if (yo && !puede('ver')) { document.body.innerHTML = '<div class="vacio"><h3>No tienes acceso a Personajes</h3><p>Pídeselo a un administrador.</p><a class="btn" href="/app">Volver</a></div>'; return; }
  pintarControles();
  const id = qs.get('id');
  if (id) {
    try {
      actual = await api<Personaje>('/api/personajes/' + encodeURIComponent(id));
      params = actual.parametros || {};
      ($('#pjNombre') as HTMLInputElement).value = actual.nombre + (actual.mio ? '' : ' (copia)');
      ($('#pjDescripcion') as HTMLTextAreaElement).value = actual.descripcion || '';
    } catch (ex: any) { aviso(ex.message, 'err'); }
  } else params = { pelo: 'corto', ropa: [{ pieza: 'camiseta' }, { pieza: 'vaquero' }, { pieza: 'zapatillas' }], animacion: 'quieto' };
  sincronizar(); pintarEstado(); medir(); encuadrar('cuerpo');
  // si el guardado tiene su GLB, se ve al momento; el fino se vuelve a armar igual (el motor puede haber mejorado)
  if (actual?.con_glb) {
    try {
      const r = await fetch(actual.url, { credentials: 'same-origin' });
      if (r.ok) { await mostrar(new Uint8Array(await r.arrayBuffer())); }
    } catch { /* se arma abajo */ }
  }
  const glb = await ejecutar(PASO);
  // tuyo y sin modelo (lo creó el asistente o se volvió a una versión): se sube el que acabamos de armar
  if (glb && actual?.mio && !actual.con_glb && puede('editar')) {
    try { actual = await api<Personaje>('/api/personajes/' + actual.id, { method: 'PUT', json: { glb_base64: await b64(glb), mini: miniatura() } }); pintarEstado(); }
    catch { /* se subirá al guardar */ }
  }
  cargarMapas();
}
iniciar().catch(ex => aviso(ex.message, 'err'));

/* «Reportar un fallo» (sitio/src/fallos.ts): con la vista del personaje y el guardado abierto */
document.querySelector('.cr-acciones')?.prepend(botonFallos({
  donde: 'personajes', contexto: () => ({ personaje: actual ? { id: actual.id } : undefined }), captura: () => deLienzo(renderer.domElement),
}, 'btn icono fantasma', ''));
