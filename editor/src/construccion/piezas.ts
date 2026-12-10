/* Piezas reutilizables en el editor del mapa (docs/DISENO_PIEZAS.md). Construir → «Piezas»:
   - guardar la selección como pieza (también menú contextual y Ctrl+Mayús+P): sus objetos tal cual, relativos al centro de su base, con
     una miniatura y partes aproximadas (cajas) para poder meterla en un asset;
   - insertar: elegir una pieza (búsqueda y categorías), vista previa que sigue al ratón, R gira 90° (Mayús: 15°), clic la pone. Una pieza
     hecha en el creador (solo partes) entra como modelo GLB del mapa;
   - copias enlazadas: cada objeto lleva props.pieza = {id, v, ins, o}; cada inserción es un grupo. Si la pieza cambia de versión, un
     aviso ofrece actualizar las copias en su sitio; desde una copia se puede guardar el cambio en la pieza (solo su dueño).
   Las cuentas de colocar son las de objetos_para en api/app/piezas.py (el MCP y el asistente del panel): si cambias una, cambia la otra. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, T = A.THREE, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, nv = () => E.nuevos();
  const PROYECTO = new URLSearchParams(location.search).get('p');
  let lista: any[] = [], pedido = 0, actual: any = null, giro = 0, fantasma: any = null, filtro = { q: '', cat: '' }, cats: any[] = [];
  const cache = new Map<string, any>();

  async function pedir(url: string, metodo = 'GET', cuerpo?: any): Promise<any> {
    const r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j && (j.error || (j.detail && j.detail.error))) || 'Error ' + r.status);
    return j;
  }
  async function completa(id: string, fresca = false): Promise<any> {
    if (!fresca && cache.get(id)?.contenido) return cache.get(id);
    const p = await pedir('/api/piezas/' + encodeURIComponent(id)); cache.set(id, p); return p;
  }

  /* ───────────── girar (como giroY del editor: positivo = antihorario visto desde arriba) ───────────── */
  function girar(x: number, z: number, g: number): [number, number] { const r = g * DEG, c = Math.cos(r), s = Math.sin(r); return [x * c + z * s, -x * s + z * c]; }
  function cambiarIds(v: any, ids: Map<string, string>): any {
    if (typeof v === 'string') return ids.get(v) ?? v;
    if (Array.isArray(v)) return v.map(w => cambiarIds(w, ids));
    if (v && typeof v === 'object') { const o: any = {}; for (const k in v) o[k] = cambiarIds(v[k], ids); return o; }
    return v;
  }

  /** objetos de la pieza colocados en (x, y, z) con giro g → [{id, tipo, datos, props}]. Igual que objetos_para en piezas.py. */
  function colocar(pz: any, x: number, y: number, z: number, g: number, ins?: string): any[] {
    const objs = pz.contenido?.objetos || [], base = A.nuevoId(), insId = ins || 'i' + Math.random().toString(36).slice(2, 10);
    const ids = new Map<string, string>(); objs.forEach((o: any, j: number) => { if (o.id) ids.set(o.id, base + 'p' + j); });
    const nuevosIds = new Set(ids.values());
    return objs.map((o: any, j: number) => {
      const d = cambiarIds(JSON.parse(JSON.stringify(o.datos)), ids);
      if (typeof d.muro === 'string' && !nuevosIds.has(d.muro)) delete d.muro;
      const [px, pz2] = girar(+d.x || 0, +d.z || 0, g);
      d.x = r3(x + px); d.z = r3(z + pz2); d.y = r3(y + (+d.y || 0));
      d.giroY = r3(((+d.giroY || 0) + g + 540) % 360 - 180);
      for (const k of ['x1', 'z1', 'x2', 'z2', 'puntos_mundo']) delete d[k];
      const props = Object.assign({}, o.props || {}, { pieza: { id: pz.id, v: pz.version, ins: insId, o: [r3(x), r3(y), r3(z), r3(g)] } });
      return { id: ids.get(o.id) || base + 'p' + j, tipo: o.tipo, datos: d, props };
    });
  }

  /* ───────────── guardar la selección ───────────── */
  function caja(k: string): any { try { return A.cajaEntidad(k); } catch (e) { return null; } }
  /** objetos elegidos relativos a la base (centro en planta, y de abajo), partes aproximadas y la caja */
  function desdeSeleccion(keys: string[]): any {
    const box = new T.Box3(); for (const k of keys) { const b = caja(k); if (b && !b.isEmpty()) box.union(b); }
    if (box.isEmpty()) return null;
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, y0 = box.min.y;
    const objetos: any[] = [], partes: any[] = [];
    const sumarParte = (k: string, d: any) => {
      const color = /^#[0-9a-f]{6}$/i.test(d?.color || '') ? d.color : '#9aa3ad';
      if (d && +d.sx > 0 && +d.sy > 0 && +d.sz > 0) {
        const cy = d.origen === 'centro' ? +d.y : (+d.y || 0) + (+d.sy) / 2;
        partes.push({ forma: 'caja', centro: [r3(+d.x - cx), r3(cy - y0), r3(+d.z - cz)], tamano: [r3(+d.sx), r3(+d.sy), r3(+d.sz)], giro: [0, r3(+d.giroY || 0), 0], color });
      } else { const b = caja(k); if (b && !b.isEmpty()) { const c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3()); partes.push({ forma: 'caja', centro: [r3(c.x - cx), r3(c.y - y0), r3(c.z - cz)], tamano: [r3(Math.max(0.01, s.x)), r3(Math.max(0.01, s.y)), r3(Math.max(0.01, s.z))], color }); } }
    };
    const refs = keys.filter(k => k[0] === 'p');
    if (refs.length) for (const it of A.plantillas(refs)) {   // piezas del mapa base: una «copia» con sus partes
      const d = JSON.parse(JSON.stringify(it.datos)); sumarParte(refs[0], d);
      d.x = r3(+d.x - cx); d.z = r3(+d.z - cz); d.y = r3(+d.y - y0); objetos.push({ tipo: it.tipo, datos: d });
    }
    for (const k of keys) {
      if (k[0] !== 'n') continue; const o = nv().get(k.slice(1)); if (!o || tb(o.tipo) === 'nota') continue;
      const d = JSON.parse(JSON.stringify(o.datos)); sumarParte(k, d);
      d.x = r3((+d.x || 0) - cx); d.z = r3((+d.z || 0) - cz); d.y = r3((+d.y || 0) - y0);
      for (const c of ['x1', 'z1', 'x2', 'z2', 'puntos_mundo']) delete d[c];
      const props: any = {}; for (const [pk, pv] of Object.entries(o.props || {})) if (pk !== 'pieza' && pk !== 'ia') props[pk] = pv;
      objetos.push(Object.assign({ id: o.id, tipo: o.tipo, datos: d }, Object.keys(props).length ? { props } : {}));
    }
    return { objetos, partes: partes.slice(0, 400), centro: [cx, y0, cz] };
  }

  /** miniatura: las partes aproximadas en una escena aparte, con el mismo renderizador (fondo transparente) */
  function miniatura(partes: any[]): string | null {
    const R = A.renderer; if (!R || !partes.length) return null;
    const W = 192, H = 144, rt = new T.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4), esc = new T.Scene();
    esc.add(new T.HemisphereLight(0xffffff, 0x8a8f96, 1.1)); const l = new T.DirectionalLight(0xffffff, 1.4); l.position.set(5, 9, 7); esc.add(l);
    const g = new T.Group(), geo = new T.BoxGeometry(1, 1, 1);
    for (const p of partes) { const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: p.color, roughness: 0.8 })); m.position.set(p.centro[0], p.centro[1], p.centro[2]); m.scale.set(p.tamano[0], p.tamano[1], p.tamano[2]); if (p.giro) m.rotation.set(p.giro[0] * DEG, p.giro[1] * DEG, p.giro[2] * DEG); g.add(m); }
    esc.add(g);
    const b = new T.Box3().setFromObject(g), s = b.getBoundingSphere(new T.Sphere()), cam = new T.PerspectiveCamera(35, W / H, 0.05, 5000);
    cam.position.copy(s.center).add(new T.Vector3(1, 0.8, 1.25).normalize().multiplyScalar(Math.max(0.5, s.radius) * 3)); cam.lookAt(s.center);
    const fondo = new T.Color(), alfa = R.getClearAlpha(), antes = R.getRenderTarget(); R.getClearColor(fondo);
    R.setClearColor(0x000000, 0); R.setRenderTarget(rt); R.clear(); R.render(esc, cam); R.readRenderTargetPixels(rt, 0, 0, W, H, px);
    R.setRenderTarget(antes); R.setClearColor(fondo, alfa); rt.dispose(); geo.dispose(); g.children.forEach((m: any) => m.material.dispose());
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c2 = cv.getContext('2d'); if (!c2) return null;
    const img = c2.createImageData(W, H); for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    c2.putImageData(img, 0, 0); return cv.toDataURL('image/png');
  }

  async function guardarSeleccion(opc?: { nombre?: string; categoria?: string; etiquetas?: string; sinPreguntar?: boolean; keys?: string[] }): Promise<any> {
    const keys = (opc && opc.keys) || A.sel.slice();
    const s = keys.length ? desdeSeleccion(keys) : null;
    if (!s || !s.objetos.length) { A.pista('Elige lo que quieres guardar como pieza (una ventana, una torre, una escalera…).'); return null; }
    let datos = { nombre: opc?.nombre || '', categoria: opc?.categoria || 'general', etiquetas: opc?.etiquetas || '' };
    if (!opc?.sinPreguntar) {
      const nombre0 = (keys.length === 1 && keys[0][0] === 'n' && (nv().get(keys[0].slice(1))?.props?.nombre)) || 'Mi pieza';
      datos = { nombre: nombre0, categoria: 'general', etiquetas: '' };
      const html = `<div class="cab">Guardar como pieza</div><div class="cont">
        <label class="campo"><span>Nombre</span><input type="text" data-pzg="nombre" data-foco maxlength="80" value="${A.esc(nombre0)}"></label>
        <label class="campo"><span>Categoría</span><input type="text" data-pzg="categoria" list="pzCats" maxlength="40" value="general"></label>
        <datalist id="pzCats">${cats.map(c => `<option value="${A.esc(c.id)}">`).join('')}</datalist>
        <label class="campo"><span>Etiquetas</span><input type="text" data-pzg="etiquetas" maxlength="300" placeholder="separadas por comas"></label>
        <p class="ayuda">${s.objetos.length} objeto(s). Queda en tus piezas (privada): la puedes insertar en cualquier mapa o asset y publicarla desde el panel → Piezas.</p></div>
        <div class="pie"><button data-a="m-no">Cancelar</button><button class="prim" data-a="m-si">Guardar pieza</button></div>`;
      const leer = (e: any) => { const k = e.target?.dataset?.pzg; if (k) (datos as any)[k] = e.target.value; };
      document.addEventListener('input', leer);
      const ok = await A.abrirModal(html);
      document.removeEventListener('input', leer);
      if (ok !== true || !datos.nombre.trim()) return null;
    }
    try {
      const p = await pedir('/api/piezas', 'POST', { nombre: datos.nombre, categoria: datos.categoria, etiquetas: datos.etiquetas, origen: 'mapa', contenido: { objetos: s.objetos, partes: s.partes }, miniatura: miniatura(s.partes) });
      cache.set(p.id, p);
      // lo elegido pasa a ser una copia enlazada (los objetos nuevos; las piezas del mapa base no se tocan)
      const ins = 'i' + Math.random().toString(36).slice(2, 10), docs: any[] = [], miembros: string[] = [];
      for (const k of keys) {
        if (k[0] !== 'n') continue; const o = nv().get(k.slice(1)); if (!o || tb(o.tipo) === 'nota') continue;
        const doc = A.docActualizado(o, { props: Object.assign({}, o.props || {}, { pieza: { id: p.id, v: p.version, ins, o: [r3(s.centro[0]), r3(s.centro[1]), r3(s.centro[2]), 0] } }) });
        if (doc) { docs.push(doc); miembros.push(k); }
      }
      if (docs.length) { A.guardar(docs, { etiqueta: 'Guardar como pieza' }); sellar(ins); }
      A.pista('Pieza «' + p.nombre + '» guardada. Está en Construir → Piezas.');
      refrescar();
      return p;
    } catch (e) { A.pista((e as Error).message); return null; }
  }

  /* ───────────── insertar ───────────── */
  function quitarFantasma() { if (fantasma) { A.scene.remove(fantasma); fantasma.traverse((m: any) => { if (m.material) m.material.dispose(); }); fantasma = null; } }
  function hacerFantasma(pz: any) {
    quitarFantasma(); const ps = pz.contenido?.partes || []; if (!ps.length) return;
    const g = new T.Group(), geo = new T.BoxGeometry(1, 1, 1);
    for (const p of ps) { const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.45, depthWrite: false })); m.position.set(p.centro[0], p.centro[1], p.centro[2]); m.scale.set(p.tamano[0], p.tamano[1], p.tamano[2]); if (p.giro) m.rotation.set(p.giro[0] * DEG, p.giro[1] * DEG, p.giro[2] * DEG); g.add(m); }
    g.renderOrder = 5; fantasma = g; fantasma.visible = false; A.scene.add(g);
  }

  async function insertar(pz: any, x: number, y: number, z: number, g = 0): Promise<string[]> {
    if (!pz.contenido?.objetos?.length) return insertarModelo(pz, x, y, z, g);
    const filas = colocar(pz, x, y, z, g);
    A.guardar(filas.map(f => ({ id: f.id, data: A.docNuevo(f.id, f.tipo, f.datos, { props: f.props }) })), { etiqueta: 'Insertar pieza «' + pz.nombre + '»' });
    if (filas.length > 1) A.guardarColPaso('grupos', 'grp-' + filas[0].props.pieza.ins, { mapa: A.mapa, nombre: pz.nombre, miembros: filas.map(f => 'n' + f.id), capa: A.capaActiva || 'General', creado: new Date().toISOString(), pieza: pz.id }, { unir: true });
    sellar(filas[0].props.pieza.ins);
    pedir('/api/piezas/' + encodeURIComponent(pz.id) + '/usada', 'POST').catch(() => undefined);
    return filas.map(f => f.id);
  }
  /** pieza hecha en el creador: su GLB pasa a ser un modelo del mapa y se coloca como un asset (enlazado igual) */
  async function insertarModelo(pz: any, x: number, y: number, z: number, g: number, ins?: string): Promise<string[]> {
    if (!PROYECTO) throw new Error('Abre un mapa guardado para insertar piezas de modelo.');
    const r = await pedir('/api/piezas/' + encodeURIComponent(pz.id) + '/a-proyecto', 'POST', { proyecto: PROYECTO });
    for (let i = 0; i < 50 && !A.efectivos('assets').get(r.asset_proyecto); i++) await new Promise(ok => setTimeout(ok, 120));
    const it = A.itemPorId('asset:' + r.asset_proyecto) || A.itemPorId('modelo:' + r.asset_proyecto);
    const t = r.tamano || pz.tamano || [1, 1, 1];
    const tipo = it ? it.tipo : 'modelo:' + r.asset_proyecto, datos = Object.assign({}, it ? it.datos : { sx: t[0], sy: t[1], sz: t[2], color: '#ffffff' }, { x: r3(x), y: r3(y), z: r3(z), giroY: r3(g), origen: 'base' });
    const id = A.nuevoId();
    const insId = ins || 'i' + Math.random().toString(36).slice(2, 10);
    A.guardar([{ id, data: A.docNuevo(id, tipo, datos, { props: { nombre: pz.nombre, pieza: { id: pz.id, v: r.version, ins: insId, o: [r3(x), r3(y), r3(z), r3(g)] } } }) }], { etiqueta: 'Insertar pieza «' + pz.nombre + '»' });
    sellar(insId);
    return [id];
  }

  /* ───────────── copias ───────────── */
  const enlace = (o: any) => o && o.props && o.props.pieza;
  function copiaDeSeleccion(): string | null {
    const ins = new Set<string>(); for (const k of A.sel) { if (k[0] !== 'n') return null; const e = enlace(nv().get(k.slice(1))); if (!e) return null; ins.add(e.ins); }
    return ins.size === 1 ? [...ins][0] : null;
  }
  const objetosDe = (ins: string) => [...nv().values()].filter((o: any) => enlace(o)?.ins === ins);
  /* Cambios locales de una copia: firma de su forma que no cambia al mover o girar la copia entera (posiciones y giros relativos al
     primer objeto, ids internos por su orden, números a 2 decimales). Se sella (props.pieza.f) al insertar, actualizar o guardar; si la
     firma de ahora no coincide, la copia tiene cambios locales y «Actualizar copias» no la pisa. */
  const NO_FIRMA = new Set(['x', 'y', 'z', 'giroY', 'x1', 'z1', 'x2', 'z2', 'puntos_mundo', 'area']);
  function firma(objs: any[]): string {
    const l = objs.slice().sort((a: any, b: any) => String(a.id).localeCompare(String(b.id))); if (!l.length) return '';
    const ids = new Map<string, string>(l.map((o: any, j: number) => [o.id, '#' + j])), ref = l[0].datos, g0 = +ref.giroY || 0;
    const red = (v: any): any => typeof v === 'number' ? Math.round(v * 100) / 100 : Array.isArray(v) ? v.map(red) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, red(v[k])])) : v;
    const filas = l.map((o: any) => {
      const d = o.datos, [dx, dz] = girar((+d.x || 0) - (+ref.x || 0), (+d.z || 0) - (+ref.z || 0), -g0), resto: any = {};
      for (const k of Object.keys(d)) if (!NO_FIRMA.has(k)) resto[k] = d[k];
      return [o.tipo, red(dx), red(dz), red((+d.y || 0) - (+ref.y || 0)), red((((+d.giroY || 0) - g0) % 360 + 540) % 360 - 180), red(cambiarIds(resto, ids))];
    });
    const t = JSON.stringify(filas); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36) + '.' + l.length;
  }
  /** guarda la firma de ahora en cada objeto de la copia (en el mismo paso de deshacer que lo que la cambió) */
  function sellar(ins: string): void {
    const objs = objetosDe(ins); if (!objs.length) return; const f = firma(objs), rf = refDe(objs);
    const docs = objs.filter((o: any) => enlace(o).f !== f || JSON.stringify(enlace(o).rf) !== JSON.stringify(rf)).map((o: any) => A.docActualizado(o, { props: Object.assign({}, o.props, { pieza: Object.assign({}, enlace(o), { f, rf }) }) })).filter(Boolean);
    if (docs.length) A.guardar(docs, { unir: true });
  }
  /** primer objeto de la copia (el de la firma): x, y, z y giro, para saber cuánto se movió la copia entera después */
  function refDe(objs: any[]): number[] { const d = objs.slice().sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)))[0].datos; return [r3(+d.x || 0), r3(+d.y || 0), r3(+d.z || 0), r3(+d.giroY || 0)]; }
  /** dónde está ahora el origen de la copia (si se movió o giró entera después de sellarla) */
  function origenActual(objs: any[]): number[] {
    const e = enlace(objs[0]), o = e.o || [objs[0].datos.x, objs[0].datos.y, objs[0].datos.z, 0]; if (!e.rf) return o;
    const ahora = refDe(objs), dg = ahora[3] - e.rf[3], [rx, rz] = girar(o[0] - e.rf[0], o[2] - e.rf[2], dg);
    return [r3(ahora[0] + rx), r3(o[1] + ahora[1] - e.rf[1]), r3(ahora[2] + rz), r3((((o[3] || 0) + dg) % 360 + 540) % 360 - 180)];
  }
  /** ¿la copia se cambió a mano desde que salió de la pieza? (las copias viejas sin firma cuentan como sin cambios) */
  function conCambios(ins: string): boolean { const objs = objetosDe(ins); const e = objs.length ? enlace(objs[0]) : null; return !!(e && e.f) && firma(objs) !== e.f; }
  let saltadas = 0;

  /** borra las copias de esa pieza con versión vieja (o solo una inserción) y pone la versión de ahora en su sitio */
  /** pone la versión de ahora de la pieza en sus copias. Las que tienen cambios locales no se tocan (salen en `saltadas`) salvo con
      forzar (= «Revertir a la pieza», que también vale si ya tiene la última versión). */
  async function actualizar(id: string, soloIns?: string, forzar = false): Promise<number> {
    const pz = await completa(id, true), porIns = new Map<string, any[]>();
    for (const o of nv().values() as any) { const e = enlace(o); if (e && e.id === id && (e.v < pz.version || forzar) && (!soloIns || e.ins === soloIns)) { if (!porIns.has(e.ins)) porIns.set(e.ins, []); porIns.get(e.ins)!.push(o); } }
    saltadas = 0;
    for (const [ins, objs] of [...porIns]) if (!forzar && conCambios(ins)) { porIns.delete(ins); saltadas++; }
    for (const [ins, objs] of porIns) {
      const o = origenActual(objs);
      const borrar = objs.map((x: any) => ({ id: x.docId, data: null }));
      if (pz.contenido?.objetos?.length) {
        const filas = colocar(pz, o[0], o[1], o[2], o[3] || 0, ins);
        A.guardar(borrar.concat(filas.map(f => ({ id: f.id, data: A.docNuevo(f.id, f.tipo, f.datos, { props: f.props }) }))), { etiqueta: 'Actualizar «' + pz.nombre + '»' });
        A.guardarColPaso('grupos', 'grp-' + ins, filas.length > 1 ? { mapa: A.mapa, nombre: pz.nombre, miembros: filas.map(f => 'n' + f.id), capa: A.capaActiva || 'General', creado: new Date().toISOString(), pieza: pz.id } : null, { unir: true });
        sellar(ins);
      } else { A.guardar(borrar, { etiqueta: 'Actualizar «' + pz.nombre + '»' }); await insertarModelo(pz, o[0], o[1], o[2], o[3] || 0, ins); }
    }
    return porIns.size;
  }

  async function guardarCambios(): Promise<any> {
    const ins = copiaDeSeleccion(); if (!ins) return null;
    const objs = objetosDe(ins), e = enlace(objs[0]), o = origenActual(objs);
    const pz = await completa(e.id, true);
    if (!pz.mia) { A.pista('Esa pieza es de otra persona: guarda la selección como pieza nueva.'); return null; }
    if (!pz.contenido?.objetos?.length) { A.pista('Esta copia es un modelo del creador: cámbialo en el creador de assets.'); return null; }
    const ok = await A.abrirModal(`<div class="cab">Guardar cambios en «${A.esc(pz.nombre)}»</div><div class="cont"><p style="margin:0">Esta copia pasa a ser la versión ${pz.version + 1} de la pieza. Las demás copias (en este y otros mapas) podrán actualizarse.</p></div><div class="pie"><button data-a="m-no">Cancelar</button><button class="prim" data-a="m-si">Guardar versión nueva</button></div>`);
    if (ok !== true) return null;
    const ids = new Map<string, string>(objs.map((x: any, j: number) => [x.id, 'o' + j]));
    const objetos = objs.map((x: any, j: number) => {
      const d = cambiarIds(JSON.parse(JSON.stringify(x.datos)), ids);
      const [lx, lz] = girar((+d.x || 0) - o[0], (+d.z || 0) - o[2], -(o[3] || 0));
      d.x = r3(lx); d.z = r3(lz); d.y = r3((+d.y || 0) - o[1]); d.giroY = r3(((+d.giroY || 0) - (o[3] || 0) + 540) % 360 - 180);
      for (const c of ['x1', 'z1', 'x2', 'z2', 'puntos_mundo']) delete d[c];
      const props: any = {}; for (const [pk, pv] of Object.entries(x.props || {})) if (pk !== 'pieza' && pk !== 'ia') props[pk] = pv;
      return Object.assign({ id: 'o' + j, tipo: x.tipo, datos: d }, Object.keys(props).length ? { props } : {});
    });
    const rel = desdeSeleccion(objs.map((x: any) => 'n' + x.id));
    try {
      const nueva = await pedir('/api/piezas/' + encodeURIComponent(pz.id), 'PATCH', { contenido: { objetos, partes: rel ? rel.partes : [] }, miniatura: rel ? miniatura(rel.partes) : undefined });
      cache.set(nueva.id, nueva);
      A.guardar(objs.map((x: any) => A.docActualizado(x, { props: Object.assign({}, x.props, { pieza: Object.assign({}, enlace(x), { v: nueva.version, o }) }) })).filter(Boolean), { etiqueta: 'Aplicar al original' });
      sellar(ins);
      A.pista('Guardada la versión ' + nueva.version + ' de «' + nueva.nombre + '».');
      setTimeout(revisar, 300);
      return nueva;
    } catch (ex) { A.pista((ex as Error).message); return null; }
  }
  function desenlazar(): void {
    const ins = copiaDeSeleccion(); if (!ins) return;
    const objs = objetosDe(ins);
    A.guardar(objs.map((x: any) => { const p = Object.assign({}, x.props); delete p.pieza; return A.docActualizado(x, { props: p }); }).filter(Boolean), { etiqueta: 'Desenlazar copia' });
    // sigue siendo un grupo (se mueve junto), pero ya no es una copia de la pieza
    const g = A.efectivos('grupos').get('grp-' + ins);
    if (g) { const g2 = Object.assign({}, g); delete g2.pieza; A.guardarColPaso('grupos', 'grp-' + ins, g2, { unir: true }); }
    A.pista('Copia desvinculada: sigue agrupada, pero ya no se actualiza con la pieza.');
  }

  let avisoEl: HTMLElement | null = null, revisando = false;
  async function revisar(): Promise<any[]> {
    if (revisando) return []; revisando = true;
    try {
      const viejas = new Map<string, number>();
      for (const o of nv().values() as any) { const e = enlace(o); if (e) viejas.set(e.id, Math.min(viejas.get(e.id) ?? Infinity, e.v)); }
      const pend: any[] = [];
      for (const [id, v] of viejas) { try { const p = await completa(id, true); if (p.version > v) pend.push(p); } catch (e) { /* borrada o sin permiso */ } }
      avisoEl?.remove(); avisoEl = null;
      if (!pend.length) return [];
      const locales = new Set<string>(); for (const o of nv().values() as any) { const e = enlace(o); if (e && pend.some(p => p.id === e.id) && !locales.has(e.ins) && conCambios(e.ins)) locales.add(e.ins); }
      const el = document.createElement('div'); el.id = 'ooAvisoPiezas'; el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:40;display:flex;gap:8px;align-items:center;max-width:min(720px,92vw);padding:8px 12px;border:1px solid var(--acc,#e2690b);border-radius:10px;background:var(--panel,#fff);color:var(--fg,#222);box-shadow:0 6px 24px rgba(0,0,0,.2);font-size:13px';
      el.innerHTML = `<span style="flex:1">Hay versión nueva de ${pend.map(p => '«' + A.esc(p.nombre) + '» (v' + p.version + ')').join(', ')}. Al actualizar, cada copia se cambia por la pieza nueva en su sitio.${locales.size ? ` ${locales.size === 1 ? 'Una copia tiene' : locales.size + ' copias tienen'} cambios locales: esas no se tocan (en su panel: «Revertir a la pieza» o «Aplicar al original»).` : ''}</span>
        <button class="prim" data-pz-act="1">Actualizar copias</button><button data-pz-ign="1">Ahora no</button>`;
      document.body.appendChild(el); avisoEl = el;
      el.querySelector('[data-pz-act]')!.addEventListener('click', async () => { let n = 0, s2 = 0; for (const p of pend) { n += await actualizar(p.id); s2 += saltadas; } el.remove(); A.pista((n === 1 ? 'Copia actualizada.' : n + ' copias actualizadas.') + (s2 ? ' ' + s2 + ' con cambios locales sin tocar.' : '')); });
      el.querySelector('[data-pz-ign]')!.addEventListener('click', () => el.remove());
      return pend;
    } finally { revisando = false; }
  }

  /* ───────────── lista ───────────── */
  async function refrescar(): Promise<void> {
    const n = ++pedido;
    try {
      const [r, c] = await Promise.all([pedir('/api/piezas?' + new URLSearchParams({ q: filtro.q, categoria: filtro.cat }).toString()), cats.length ? Promise.resolve({ categorias: cats }) : pedir('/api/piezas/categorias')]);
      if (n !== pedido) return; lista = r.piezas; cats = c.categorias;
    } catch (e) { lista = []; }
    if (A.herramienta === 'pieza' && A.renderPanel) A.renderPanel();
  }

  function herramienta() {
    const punto = (e: any) => { const h = A.pickEvento(e); return h ? h.point : (A.puntoSuelo ? A.puntoSuelo(e) : null); };
    return {
      n: 'Piezas', ic: 'objeto',
      pista: 'Elige una pieza y haz clic donde va. R gira 90° (Mayús + R: 15°). Para crear una, elige objetos y «Guardar la selección como pieza».',
      opciones: () => { refrescar(); },
      move: (e: any) => { if (!actual || !fantasma) return; const p = punto(e); if (!p) { fantasma.visible = false; return; } fantasma.visible = true; fantasma.position.set(p.x, p.y, p.z); fantasma.rotation.set(0, giro * DEG, 0); },
      up: async (e: any, mov: number) => {
        if (mov > 6) return; if (!actual) { A.pista('Primero elige una pieza en el panel.'); return; }
        const p = punto(e); if (!p) return;
        try { const ids = await insertar(actual, p.x, p.y, p.z, giro); A.seleccionar(ids.map(i => 'n' + i), { sinTab: true }); A.pista('«' + actual.nombre + '» insertada (enlazada a la pieza).'); }
        catch (ex) { A.pista((ex as Error).message); }
      },
      fin: () => { quitarFantasma(); },
      panel: () => {
        const tarjetas = lista.map(p => `<button class="muestra${actual && actual.id === p.id ? ' on' : ''}" data-pz-id="${A.esc(p.id)}" title="${A.esc(p.nombre + (p.mia ? '' : ' · de ' + p.autor) + (p.origen === 'modelo' ? ' · modelo del creador' : ''))}" style="display:flex;flex-direction:column;align-items:stretch;gap:2px;padding:4px">
          <span style="display:block;aspect-ratio:4/3;border-radius:5px;background:var(--bg2,#eef1f4) center/contain no-repeat${p.miniatura ? `;background-image:url('${A.esc(p.miniatura)}')` : ''}"></span><span style="font-size:12px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${A.esc(p.nombre)}</span></button>`).join('');
        return `<div class="campos"><label class="campo"><span>Buscar</span><input type="search" data-pz-q value="${A.esc(filtro.q)}" placeholder="ventana, torre…"></label>
          <label class="campo"><span>Categoría</span><select data-pz-cat><option value="">Todas</option>${cats.map(c => `<option value="${A.esc(c.id)}"${c.id === filtro.cat ? ' selected' : ''}>${A.esc(c.id)}${c.n ? ' (' + c.n + ')' : ''}</option>`).join('')}</select></label></div>
          <div class="muestras" id="pzLista" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${tarjetas || '<p class="ayuda" style="grid-column:1/-1">No hay piezas. Elige objetos del mapa y guárdalos como pieza.</p>'}</div>
          ${actual ? `<p class="ayuda">Colocando «${A.esc(actual.nombre)}» · giro ${giro}° (R)</p>` : ''}
          <div class="fila"><button data-pz-guardar="1"${A.sel.length ? '' : ' disabled'}>Guardar la selección como pieza</button></div>`;
      },
    };
  }
  E.agregarHerramientaPropia('pieza', herramienta());
  E.agregarHerramienta('construir', { h: 'pieza', n: 'Piezas reutilizables' });

  document.addEventListener('click', async (e: any) => {
    const t = e.target; if (!t.closest) return;
    const b = t.closest('[data-pz-id]');
    if (b) { try { actual = await completa(b.dataset.pzId); giro = 0; hacerFantasma(actual); if (A.renderPanel) A.renderPanel(); A.pista('Clic en el mapa para poner «' + actual.nombre + '». R gira.'); } catch (ex) { A.pista((ex as Error).message); } return; }
    if (t.closest('[data-pz-guardar]')) { guardarSeleccion(); return; }
    if (t.closest('[data-pz-cambios]')) { guardarCambios(); return; }
    if (t.closest('[data-pz-desenlazar]')) { desenlazar(); return; }
    if (t.closest('[data-pz-esta]')) { const ins = copiaDeSeleccion(); if (!ins) return; const ee = enlace(objetosDe(ins)[0]); try { const n = await actualizar(ee.id, ins); A.pista(n ? 'Copia actualizada.' : 'Esta copia ya tiene la última versión.'); } catch (ex) { A.pista((ex as Error).message); } return; }
    if (t.closest('[data-pz-revertir]')) { const ins = copiaDeSeleccion(); if (!ins) return; const ee = enlace(objetosDe(ins)[0]); try { await actualizar(ee.id, ins, true); A.pista('Copia revertida: otra vez igual que la pieza (Ctrl+Z lo deshace).'); } catch (ex) { A.pista((ex as Error).message); } return; }
    if (t.closest('[data-pz-todo]')) { const ins = copiaDeSeleccion() || (A.sel[0] && enlace(nv().get(A.sel[0].slice(1)))?.ins); if (ins) A.seleccionar(objetosDe(ins).map((o: any) => 'n' + o.id)); }
  });
  let tq: any;
  document.addEventListener('input', (e: any) => { if (e.target?.dataset?.pzQ !== undefined) { filtro.q = e.target.value; clearTimeout(tq); tq = setTimeout(refrescar, 250); } });
  document.addEventListener('change', (e: any) => { if (e.target?.dataset?.pzCat !== undefined) { filtro.cat = e.target.value; refrescar(); } });
  document.addEventListener('keydown', (e: any) => {
    const enCampo = e.target && e.target.matches && e.target.matches('input, textarea, select');
    if (enCampo) return;
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); guardarSeleccion(); return; }
    if (A.herramienta === 'pieza' && actual && e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation(); giro = ((giro + (e.shiftKey ? 15 : 90)) + 540) % 360 - 180;
      if (fantasma) fantasma.rotation.set(0, giro * DEG, 0); if (A.renderPanel) A.renderPanel();
    }
  }, true);

  /* inspector: sección de la copia */
  E.on('panel', () => {
    const cont = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!cont || !A.sel.length) return;
    const o1 = A.sel[0][0] === 'n' ? nv().get(A.sel[0].slice(1)) : null, e1 = enlace(o1), ins = copiaDeSeleccion();
    const div = document.createElement('div');
    if (e1) {
      const info = cache.get(e1.id);
      if (!info) completa(e1.id).then(() => { if (A.renderPanel) A.renderPanel(); }).catch(() => undefined);
      div.innerHTML = `<details class="sec" open data-sec="pieza"><summary>Pieza reutilizable</summary><div class="campos">
        <p class="ayuda">Copia de ${info ? '«' + A.esc(info.nombre) + '»' : 'una pieza'} · versión ${e1.v}${info && info.version > e1.v ? ` (hay versión ${info.version})` : ''}.${ins && conCambios(ins) ? ' <b data-pz-local="1">Con cambios locales</b>: solo esta copia; las demás no cambian.' : ''}</p>
        <div class="fila" style="flex-wrap:wrap;gap:4px">${ins ? `<button data-pz-cambios="1" title="Esta copia pasa a ser la pieza (versión nueva); las demás copias podrán actualizarse">Aplicar al original</button>${conCambios(ins) ? '<button data-pz-revertir="1" title="Deshace los cambios locales: vuelve a ser igual que la pieza">Revertir a la pieza</button>' : info && info.version > e1.v ? '<button data-pz-esta="1">Actualizar esta copia</button>' : ''}<button data-pz-desenlazar="1" title="Deja de ser copia: ya no se actualiza (sigue agrupada)">Desvincular</button>` : ''}
        <button data-pz-todo="1">Elegir toda la copia</button></div></div></details>`;
    } else div.innerHTML = `<details class="sec" data-sec="pieza"><summary>Pieza reutilizable</summary><div class="campos"><button data-pz-guardar="1">Guardar como pieza</button></div></details>`;
    cont.appendChild(div.firstElementChild as HTMLElement);
  });

  /* al abrir el mapa: ¿hay copias con versión vieja? */
  let revisado = false;
  E.on('col', (col: string) => { if (revisado || col !== 'cambios') return; revisado = true; setTimeout(revisar, 1500); });
  setTimeout(() => { if (!revisado) { revisado = true; revisar(); } }, 6000);

  window.OOPiezas = { firma, conCambios, get saltadas() { return saltadas; }, colocar, insertar, guardarSeleccion, desdeSeleccion, actualizar, guardarCambios, desenlazar, revisar, refrescar, completa, miniatura,
    get actual() { return actual; }, elegir: async (id: string) => { actual = await completa(id); hacerFantasma(actual); return actual; } };
})();
