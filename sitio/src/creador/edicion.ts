/* Modo edición de mallas del creador (Tab), como en Blender: elegir vértices, aristas o caras de una pieza «malla» y extruir, biselar,
   cortar en bucle, mover y escalar con medidas exactas, simetría (modificador espejo) y separar. Las cuentas están en modelado.ts
   (puras, con pruebas en node); aquí va lo que se ve: puntos, aristas y caras elegidas encima de la pieza, la elección con el ratón y
   el panel de la derecha. */
import * as THREE from 'three';
import type { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { esc } from '../comun';
import type { Pieza, V3 } from '../tipos';
import * as MD from './modelado';

export type ModoSel = 'vertice' | 'arista' | 'cara';
export interface Anfitrion {
  escena: THREE.Scene;
  camara: THREE.Camera;
  lienzo: HTMLCanvasElement;
  gizmo: TransformControls;
  acento: THREE.Color;
  /** la pieza que se edita (una sola elegida) y su malla en la escena */
  actual(): { p: Pieza; m: THREE.Mesh } | null;
  /** cambia la pieza elegida; confirmar = paso de deshacer */
  poner(p: Pieza, confirmar: boolean): void;
  /** sustituye la pieza elegida por varias (separar) */
  repartir(ps: Pieza[]): void;
  aviso(t: string, tipo?: string): void;
  panel(): void;
}

const num = (v: number, d = 3): string => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');
const leer = (id: string, defecto: number): number => {
  const el = document.getElementById(id) as HTMLInputElement | null;
  const n = el ? parseFloat(el.value.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : defecto;
};

export function iniciarEdicion(a: Anfitrion) {
  let activo = false, modo: ModoSel = 'cara';
  let verts = new Set<number>(), caras = new Set<number>(), ars: MD.Arista[] = [];
  const valores = { extruir: 0.2, bisel: 0.05, corte: 0.5, cortes: 1, escala: 1 };
  const capa = new THREE.Group(); capa.matrixAutoUpdate = false; capa.renderOrder = 10;
  const ancla = new THREE.Object3D();      // el gizmo mueve lo elegido arrastrando este punto
  let anclaAntes = new THREE.Vector3(), arrastrando = false;
  a.escena.add(capa, ancla);
  let elegible: THREE.Mesh | null = null, triCara: number[] = [];

  const edit = (): MD.Edit | null => { const c = a.actual(); return c && c.p.forma === 'malla' ? MD.desdePieza(c.p) : null; };
  const todasVerts = (e: MD.Edit): number[] => modo === 'vertice' ? [...verts] : modo === 'arista' ? MD.verticesDe(e, [], ars) : MD.verticesDe(e, [...caras]);

  /* ───────────── dibujo ───────────── */
  function limpiarCapa(): void {
    for (const h of [...capa.children]) { capa.remove(h); const o = h as THREE.Mesh; o.geometry?.dispose(); ([] as THREE.Material[]).concat(o.material || []).forEach(m => m.dispose()); }
  }
  function dibujar(): void {
    limpiarCapa();
    const c = a.actual();
    if (!activo || !c || c.p.forma !== 'malla') { a.gizmo.detach(); return; }
    const V = (c.p.vertices || []) as V3[], F = c.p.poligonos || [];
    const elegidas = new Set(todasVerts(MD.desdePieza(c.p)));
    // caras elegidas (translúcidas) y la malla para elegir con el ratón (solo la mitad que se edita)
    const pos: number[] = [], posSel: number[] = [];
    triCara = [];
    F.forEach((f, i) => {
      for (let j = 1; j < f.length - 1; j++) {
        const tri = [V[f[0]], V[f[j]], V[f[j + 1]]].flat();
        pos.push(...tri); triCara.push(i);
        if (modo === 'cara' && caras.has(i)) posSel.push(...tri);
      }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    elegible = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
    capa.add(elegible);
    if (posSel.length) {
      const gs = new THREE.BufferGeometry(); gs.setAttribute('position', new THREE.Float32BufferAttribute(posSel, 3));
      capa.add(new THREE.Mesh(gs, new THREE.MeshBasicMaterial({ color: a.acento, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide })));
    }
    // aristas (las elegidas, en el color de acento)
    const lin: number[] = [], linSel: number[] = [], selA = new Set(ars.map(([x, y]) => x < y ? x + ',' + y : y + ',' + x));
    for (const [x, y] of MD.aristas({ V, F })) {
      const k = x < y ? x + ',' + y : y + ',' + x, enCara = modo === 'cara' && [...caras].some(i => F[i].includes(x) && F[i].includes(y));
      ((modo === 'arista' && selA.has(k)) || enCara || (modo === 'vertice' && elegidas.has(x) && elegidas.has(y)) ? linSel : lin).push(...V[x], ...V[y]);
    }
    const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.Float32BufferAttribute(lin, 3));
    capa.add(new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ color: 0x1b1f24, transparent: true, opacity: 0.75, depthTest: false })));
    const gls = new THREE.BufferGeometry(); gls.setAttribute('position', new THREE.Float32BufferAttribute(linSel, 3));
    capa.add(new THREE.LineSegments(gls, new THREE.LineBasicMaterial({ color: a.acento, depthTest: false })));
    // vértices
    const pv: number[] = [], pvs: number[] = [];
    V.forEach((v, i) => (elegidas.has(i) ? pvs : pv).push(...v));
    if (modo === 'vertice' || pvs.length) {
      const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.Float32BufferAttribute(modo === 'vertice' ? pv : [], 3));
      capa.add(new THREE.Points(gp, new THREE.PointsMaterial({ color: 0x1b1f24, size: 6, sizeAttenuation: false, depthTest: false })));
      const gps = new THREE.BufferGeometry(); gps.setAttribute('position', new THREE.Float32BufferAttribute(pvs, 3));
      capa.add(new THREE.Points(gps, new THREE.PointsMaterial({ color: a.acento, size: 8, sizeAttenuation: false, depthTest: false })));
    }
    for (const h of capa.children) h.renderOrder = 10;
    seguir();
    // el gizmo mueve lo elegido
    if (elegidas.size && !arrastrando) {
      const e = MD.desdePieza(c.p), med = MD.medidas(e, [...elegidas]);
      c.m.updateMatrixWorld();
      ancla.position.copy(new THREE.Vector3(...med.centro).divide(c.m.scale).applyMatrix4(c.m.matrixWorld));
      ancla.quaternion.copy(c.m.quaternion);
      anclaAntes = ancla.position.clone();
      a.gizmo.setMode('translate'); a.gizmo.setSpace('local'); a.gizmo.attach(ancla);
    } else if (!elegidas.size) a.gizmo.detach();
  }
  /** la capa sigue a la pieza (se llama en cada cuadro) */
  function seguir(): void {
    const c = a.actual();
    if (!activo || !c) return;
    c.m.updateMatrixWorld(); capa.matrix.copy(c.m.matrixWorld); capa.matrixWorldNeedsUpdate = true;
  }

  a.gizmo.addEventListener('dragging-changed', (ev: any) => {
    if (!activo || a.gizmo.object !== ancla) return;
    arrastrando = !!ev.value;
    if (!ev.value) { const c = a.actual(); if (c) a.poner(c.p, true); dibujar(); a.panel(); }
  });
  a.gizmo.addEventListener('objectChange', () => {
    if (!activo || a.gizmo.object !== ancla) return;
    const c = a.actual(); if (!c) return;
    const dWorld = ancla.position.clone().sub(anclaAntes); anclaAntes = ancla.position.clone();
    const dLocal = dWorld.applyQuaternion(c.m.quaternion.clone().invert());
    const e = MD.desdePieza(c.p);
    a.poner(MD.aPieza(c.p, MD.mover(e, todasVerts(e), [dLocal.x, dLocal.y, dLocal.z])), false);
    dibujarSinGizmo();
  });
  function dibujarSinGizmo(): void { const g = arrastrando; arrastrando = true; dibujar(); arrastrando = g; }

  /* ───────────── elegir con el ratón ───────────── */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function clic(ev: MouseEvent): boolean {
    if (!activo) return false;
    const c = a.actual(); if (!c || !elegible) return true;
    const r = a.lienzo.getBoundingClientRect();
    ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, a.camara);
    capa.updateMatrixWorld(true);
    const hit = ray.intersectObject(elegible, false)[0];
    const sumar = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    if (!hit || hit.faceIndex == null) { if (!sumar) { verts.clear(); caras.clear(); ars = []; } dibujar(); a.panel(); return true; }
    const fi = triCara[hit.faceIndex], e = MD.desdePieza(c.p), f = e.F[fi];
    const local = hit.point.clone().applyMatrix4(c.m.matrixWorld.clone().invert()).multiply(c.m.scale);   // en metros locales
    const P: V3 = [local.x, local.y, local.z];
    const d2 = (q: V3) => (q[0] - P[0]) ** 2 + (q[1] - P[1]) ** 2 + (q[2] - P[2]) ** 2;
    if (modo === 'cara') {
      if (!sumar) caras.clear();
      if (caras.has(fi) && sumar) caras.delete(fi); else caras.add(fi);
    } else if (modo === 'vertice') {
      const v = f.reduce((m, i) => d2(e.V[i]) < d2(e.V[m]) ? i : m, f[0]);
      if (!sumar) verts.clear();
      if (verts.has(v) && sumar) verts.delete(v); else verts.add(v);
    } else {
      let mejor: MD.Arista = [f[0], f[1]], dm = Infinity;
      f.forEach((x, j) => {
        const y = f[(j + 1) % f.length], A = e.V[x], B = e.V[y], ab: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * ab[0] + (P[1] - A[1]) * ab[1] + (P[2] - A[2]) * ab[2]) / ((ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2) || 1)));
        const d = d2([A[0] + ab[0] * t, A[1] + ab[1] * t, A[2] + ab[2] * t]);
        if (d < dm) { dm = d; mejor = [x, y]; }
      });
      const igual = (q: MD.Arista) => (q[0] === mejor[0] && q[1] === mejor[1]) || (q[0] === mejor[1] && q[1] === mejor[0]);
      if (!sumar) ars = [];
      if (sumar && ars.some(igual)) ars = ars.filter(q => !igual(q)); else ars.push(mejor);
    }
    dibujar(); a.panel();
    return true;
  }

  /* ───────────── operaciones ───────────── */
  function hacer(nombre: string, f: (p: Pieza, e: MD.Edit) => Pieza | void): void {
    const c = a.actual(); if (!c) return;
    try {
      const r = f(c.p, MD.desdePieza(c.p));
      if (r) a.poner(r, true);
    } catch (ex) { a.aviso((ex instanceof MD.ErrorModelado ? '' : nombre + ': ') + (ex as Error).message, 'err'); return; }
    dibujar(); a.panel();
  }
  const ops = {
    extruir(d = valores.extruir) {
      hacer('Extruir', (p, e) => {
        if (modo !== 'cara') throw new MD.ErrorModelado('Para extruir, cambia a Caras (3) y elige una o más.');
        return MD.aPieza(p, MD.extruir(e, [...caras], d).e);
      });
    },
    biselar(w = valores.bisel) {
      hacer('Biselar', (p, e) => {
        if (modo !== 'arista') throw new MD.ErrorModelado('Para biselar, cambia a Aristas (2) y elige una o más.');
        const r = MD.aPieza(p, MD.biselar(e, ars, w)); ars = []; return r;
      });
    },
    cortar(t = valores.corte, n = valores.cortes) {
      hacer('Corte en bucle', (p, e) => {
        if (modo !== 'arista' || ars.length !== 1) throw new MD.ErrorModelado('Para el corte en bucle, elige una sola arista (modo Aristas, 2): el anillo la cruza.');
        const r = MD.cortarBucle(e, ars[0], t, n); ars = r.nuevas; return MD.aPieza(p, r.e);
      });
    },
    mover(d: V3) {
      hacer('Mover', (p, e) => {
        const vs = todasVerts(e); if (!vs.length) throw new MD.ErrorModelado('Elige algo para moverlo.');
        return MD.aPieza(p, MD.mover(e, vs, d));
      });
    },
    escalar(k: number) {
      hacer('Escalar', (p, e) => {
        const vs = todasVerts(e); if (vs.length < 2) throw new MD.ErrorModelado('Elige al menos dos vértices (o una cara) para escalar.');
        if (!(k > 0)) throw new MD.ErrorModelado('El factor de escala tiene que ser mayor que 0.');
        return MD.aPieza(p, MD.escalar(e, vs, [k, k, k]));
      });
    },
    medida(eje: number, metros: number) {   // la selección pasa a medir exactamente eso en un eje
      hacer('Medida', (p, e) => {
        const vs = todasVerts(e), t = MD.medidas(e, vs).tamano[eje];
        if (vs.length < 2 || t < 1e-6) throw new MD.ErrorModelado('Lo elegido no tiene medida en ese eje.');
        const k: V3 = [1, 1, 1]; k[eje] = metros / t;
        return MD.aPieza(p, MD.escalar(e, vs, k));
      });
    },
    simetria(eje: 'x' | 'y' | 'z') { hacer('Simetría', p => { verts.clear(); caras.clear(); ars = []; return MD.alternarSimetria(p, eje); }); },
    aplicarSimetria() { hacer('Aplicar simetría', p => MD.aplicarSimetria(p)); },
    separar() {
      const c = a.actual(); if (!c) return;
      try { const ps = MD.separar(c.p, modo === 'cara' ? [...caras] : []); caras.clear(); verts.clear(); ars = []; salir(); a.repartir(ps); }
      catch (ex) { a.aviso((ex as Error).message, 'err'); }
    },
    todo() {
      const e = edit(); if (!e) return;
      if (modo === 'cara') caras = new Set(e.F.map((_, i) => i)); else if (modo === 'vertice') verts = new Set(e.V.map((_, i) => i)); else ars = MD.aristas(e);
      dibujar(); a.panel();
    },
    nada() { verts.clear(); caras.clear(); ars = []; dibujar(); a.panel(); },
  };

  function cambiarModo(m: ModoSel): void {
    const e = edit();
    if (e && m !== modo) {   // la selección pasa de un modo a otro (como en Blender)
      const vs = new Set(todasVerts(e));
      verts = vs;
      caras = new Set(e.F.map((f, i) => f.every(v => vs.has(v)) ? i : -1).filter(i => i >= 0));
      ars = MD.aristas(e).filter(([x, y]) => vs.has(x) && vs.has(y));
    }
    modo = m; dibujar(); a.panel();
  }

  function entrar(): boolean {
    const c = a.actual();
    if (!c) { a.aviso('Elige una sola pieza para editar su malla.', 'err'); return false; }
    if (c.p.forma !== 'malla') {
      const tenia = c.p.textura || c.p.caras;
      a.poner(MD.convertir(c.p), true);
      a.aviso('La pieza pasó a ser una malla editable' + (c.p.forma === 'caja' ? '' : ' (con el mismo aspecto)') + (tenia ? '. La textura por caras se quitó.' : '.'));
    }
    activo = true; verts.clear(); caras.clear(); ars = [];
    document.body.classList.add('cr-editando');
    dibujar(); a.panel();
    return true;
  }
  function salir(): void {
    if (!activo) return;
    activo = false; limpiarCapa(); elegible = null; a.gizmo.detach();
    document.body.classList.remove('cr-editando');
    a.panel();
  }

  /* ───────────── panel ───────────── */
  function panel(): string {
    const c = a.actual(); if (!c) return '';
    const e = MD.desdePieza(c.p), vs = todasVerts(e), med = MD.medidas(e, vs), sim = c.p.simetria || '';
    const n = modo === 'cara' ? caras.size : modo === 'arista' ? ars.length : verts.size;
    const que = { cara: ['cara', 'caras'], arista: ['arista', 'aristas'], vertice: ['vértice', 'vértices'] }[modo];
    const campo = (id: string, v: number, paso: number, unidad: string, et: string) =>
      `<label class="cr-campo"><span>${et}</span><input type="number" id="${id}" step="${paso}" value="${v}" aria-label="${esc(et)}"><em>${unidad}</em></label>`;
    return `<h2>Editar malla</h2>
      <p class="cr-ayuda">Clic para elegir, Mayús + clic para sumar. Arrastra las flechas para mover lo elegido. ${sim ? 'Con simetría se edita la mitad positiva y la otra la sigue.' : ''}</p>
      <div class="cr-acabados cr-modos-malla" role="group" aria-label="Qué eliges">
        <button data-ed="modo-vertice" class="${modo === 'vertice' ? 'activa' : ''}" title="1">Vértices</button>
        <button data-ed="modo-arista" class="${modo === 'arista' ? 'activa' : ''}" title="2">Aristas</button>
        <button data-ed="modo-cara" class="${modo === 'cara' ? 'activa' : ''}" title="3">Caras</button></div>
      <dl class="cr-datos" id="crEdDatos"><dt>Elegido</dt><dd>${n} ${n === 1 ? que[0] : que[1]}</dd>
        ${vs.length > 1 ? `<dt>Medidas</dt><dd class="mono">${num(med.tamano[0])} × ${num(med.tamano[1])} × ${num(med.tamano[2])} m</dd>` : ''}
        <dt>Malla</dt><dd>${e.V.length} vértices · ${e.F.length} caras</dd></dl>
      <div class="cr-botones"><button class="btn peq" data-ed="todo" title="A">Todo</button><button class="btn peq" data-ed="nada" title="Esc">Nada</button>
        <button class="btn peq" data-ed="salir" title="Tab">Terminar</button></div>
      <h3 class="cr-sub">Extruir <small class="mono">E</small></h3>
      <div class="cr-fila-op">${campo('crEdExt', valores.extruir, 0.01, 'm', 'Distancia')}<button class="btn peq" data-ed="extruir"${modo === 'cara' && caras.size ? '' : ' disabled'}>Extruir</button></div>
      <h3 class="cr-sub">Biselar <small class="mono">Ctrl+B</small></h3>
      <div class="cr-fila-op">${campo('crEdBis', valores.bisel, 0.005, 'm', 'Ancho')}<button class="btn peq" data-ed="biselar"${modo === 'arista' && ars.length ? '' : ' disabled'}>Biselar</button></div>
      <h3 class="cr-sub">Corte en bucle <small class="mono">Ctrl+R</small></h3>
      <div class="cr-fila-op">${campo('crEdCorte', valores.corte, 0.05, '0–1', 'Posición')}${campo('crEdCortes', valores.cortes, 1, '', 'Cortes')}
        <button class="btn peq" data-ed="cortar"${modo === 'arista' && ars.length === 1 ? '' : ' disabled'}>Cortar</button></div>
      <h3 class="cr-sub">Mover exacto</h3>
      <div class="cr-xyz">${['x', 'y', 'z'].map(k => `<label><span>${k.toUpperCase()}</span><input type="number" step="0.01" id="crEdM${k}" value="0"></label>`).join('')}</div>
      <button class="btn peq ancho" data-ed="mover"${vs.length ? '' : ' disabled'}>Mover lo elegido (m)</button>
      ${vs.length > 1 ? `<h3 class="cr-sub">Medida exacta de lo elegido</h3>
      <div class="cr-xyz">${['x', 'y', 'z'].map((k, j) => `<label><span>${k.toUpperCase()}</span><input type="number" step="0.01" min="0" data-ed-medida="${j}" value="${Math.round(med.tamano[j] * 1000) / 1000}"></label>`).join('')}</div>
      <div class="cr-fila-op">${campo('crEdEsc', valores.escala, 0.05, '×', 'Escalar')}<button class="btn peq" data-ed="escalar">Escalar</button></div>` : ''}
      <h3 class="cr-sub">Simetría (espejo)</h3>
      <div class="cr-acabados">${(['x', 'y', 'z'] as const).map(k => `<button data-ed="sim-${k}" class="${sim.includes(k) ? 'activa' : ''}" title="Refleja en el plano ${k.toUpperCase()} = 0 de la pieza">${k.toUpperCase()}</button>`).join('')}
        <button data-ed="aplicar-sim"${sim ? '' : ' disabled'} title="La mitad reflejada pasa a ser malla de verdad">Aplicar</button></div>
      <h3 class="cr-sub">Separar <small class="mono">P</small></h3>
      <button class="btn peq ancho" data-ed="separar">${modo === 'cara' && caras.size ? 'Separar las caras elegidas' : 'Separar por partes sueltas'}</button>`;
  }

  function leerValores(): void {
    valores.extruir = leer('crEdExt', valores.extruir); valores.bisel = leer('crEdBis', valores.bisel);
    valores.corte = leer('crEdCorte', valores.corte); valores.cortes = leer('crEdCortes', valores.cortes); valores.escala = leer('crEdEsc', valores.escala);
  }
  function botonPanel(b: HTMLElement): boolean {
    const k = b.dataset.ed; if (!k || !activo) return false;
    leerValores();
    if (k.startsWith('modo-')) cambiarModo(k.slice(5) as ModoSel);
    else if (k.startsWith('sim-')) ops.simetria(k.slice(4) as 'x');
    else if (k === 'aplicar-sim') ops.aplicarSimetria();
    else if (k === 'mover') ops.mover([leer('crEdMx', 0), leer('crEdMy', 0), leer('crEdMz', 0)]);
    else if (k === 'salir') salir();
    else if (k in ops) (ops as any)[k]();
    return true;
  }
  function campoPanel(el: HTMLInputElement): boolean {
    if (!activo || el.dataset.edMedida === undefined) return false;
    const v = parseFloat(el.value.replace(',', '.'));
    if (v > 0) ops.medida(+el.dataset.edMedida, v);
    return true;
  }

  function tecla(ev: KeyboardEvent): boolean {
    const k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
    if (k === 'tab') { ev.preventDefault(); if (activo) salir(); else entrar(); return true; }
    if (!activo) return false;
    if (ctrl && k === 'b') { ev.preventDefault(); leerValores(); ops.biselar(); return true; }
    if (ctrl && k === 'r') { ev.preventDefault(); leerValores(); ops.cortar(); return true; }
    if (ctrl && k === 'a') { ev.preventDefault(); ops.todo(); return true; }
    if (ctrl) return false;      // deshacer y rehacer los lleva el creador
    if (k === '1' || k === '2' || k === '3') { cambiarModo((['vertice', 'arista', 'cara'] as ModoSel[])[+k - 1]); return true; }
    if (k === 'e') { leerValores(); ops.extruir(); return true; }
    if (k === 'a') { ops.todo(); return true; }
    if (k === 'p') { ops.separar(); return true; }
    if (k === 'escape') { if (verts.size || caras.size || ars.length) ops.nada(); else salir(); return true; }
    if (k === 'delete' || k === 'backspace' || k === 'm' || k === 'w' || k === 'r') return true;   // no borrar ni duplicar la pieza entera
    return false;
  }

  return {
    activo: () => activo, entrar, salir, panel, clic, tecla, botonPanel, campoPanel, seguir, ops,
    /** tras deshacer, cargar u otro cambio desde fuera: si la pieza ya no es una malla, sale */
    refrescar(): void {
      if (!activo) return;
      const c = a.actual(); if (!c || c.p.forma !== 'malla') { salir(); return; }
      const e = MD.desdePieza(c.p);
      verts = new Set([...verts].filter(i => i < e.V.length)); caras = new Set([...caras].filter(i => i < e.F.length));
      ars = ars.filter(([x, y]) => x < e.V.length && y < e.V.length);
      dibujar();
    },
    /** para las pruebas: elegir por índice */
    elegir(m: ModoSel, indices: number[] | MD.Arista[]): void {
      modo = m; verts.clear(); caras.clear(); ars = [];
      if (m === 'cara') caras = new Set(indices as number[]); else if (m === 'vertice') verts = new Set(indices as number[]); else ars = (indices as MD.Arista[]).map(x => [x[0], x[1]]);
      dibujar(); a.panel();
    },
    estado: () => ({ activo, modo, verts: [...verts], caras: [...caras], aristas: ars.map(x => [...x]) }),
  };
}
export type Edicion = ReturnType<typeof iniciarEdicion>;
