/* Editar puntos de las paredes (Tab con una pared elegida, doble clic sobre ella o «Editar puntos» del inspector): la pared y las que
   se le unen por los extremos se editan como una línea de puntos.
   - Bola azul en cada punto (extremo o esquina): se arrastra con imán (otros extremos, ejes, rejilla); las paredes que llegan ahí, el piso
     y el techo lo siguen (OOParedes.moverPuntos). Un clic la elige.
   - Cubo verde en el centro de cada pared: se arrastra a un lado para curvarla (la flecha y el radio se ven en vivo; cerca de 0 vuelve a recta).
   - Doble clic sobre una pared: punto nuevo ahí (la parte en dos, también si es curva).
   - Supr con un punto elegido: lo quita (une las dos paredes que llegan en una recta). Esc, Enter o Tab: salir.
   Las puertas y ventanas se quedan en su sitio del mundo: las cuentas son de paredes_calc.ts (OOParedesCalc), que es puro y pasará al
   motor en Rust. window.OOParedesPuntos. */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OOParedesCalc) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, C = window.OOParedesCalc;
  const nv = () => E.nuevos(), JUNTO = 0.05;
  const esMuro = (o: any) => !!o && tb(o.tipo) === 'muro';
  const enInput = () => { const a: any = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); };
  const cerca = (p: number[], q: number[], t = JUNTO) => Math.hypot(p[0] - q[0], p[1] - q[1]) < t;

  let wm: any = null;   // {raiz: id de la pared elegida, sel: índice del punto elegido o -1}
  let arr: any = null;  // arrastre en curso

  /* ---------- la línea de paredes ---------- */
  function cadena(id: string): string[] {
    const o0 = nv().get(id); if (!esMuro(o0)) return [];
    const y = +o0.datos.y || 0, muros = [...nv().values()].filter((o: any) => esMuro(o) && Math.abs((+o.datos.y || 0) - y) < 0.3);
    const fuera = new Set<string>([id]), cola = [o0];
    while (cola.length) {
      const s = C.seg(cola.pop().datos);
      for (const o of muros) { if (fuera.has(o.id)) continue; const t = C.seg(o.datos); if ([s.a, s.b].some(p => cerca(p, t.a) || cerca(p, t.b))) { fuera.add(o.id); cola.push(o); } }
    }
    return [...fuera];
  }
  function vertices(ids: string[]) {
    const vs: any[] = [];
    for (const id of ids) {
      const o = nv().get(id); if (!o) continue; const s = C.seg(o.datos), top = (+o.datos.y || 0) + (+o.datos.sy || 2.6);
      [s.a, s.b].forEach((p: number[], cual: number) => { let v = vs.find(x => cerca(x.p, p)); if (!v) vs.push(v = { p: p.slice(), usos: [], top: 0, y: +o.datos.y || 0 }); v.usos.push({ id, cual }); v.top = Math.max(v.top, top); });
    }
    return vs;
  }
  const ids = () => (wm ? cadena(wm.raiz) : []);

  /* ---------- asas ---------- */
  const grupo = new T.Group(); A.scene.add(grupo);
  const lineas = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0x4ea3ff, depthTest: false, transparent: true, opacity: 0.9 }));
  lineas.renderOrder = 62; lineas.frustumCulled = false; lineas.visible = false; A.scene.add(lineas);
  const geoS = new T.SphereGeometry(0.5, 14, 10), geoC = new T.BoxGeometry(1, 1, 1);
  let asas: any[] = [];
  function limpiar() { while (grupo.children.length) { const m: any = grupo.children.pop(); m.material?.dispose(); } asas = []; lineas.visible = false; A.marcar(); }
  function asa(a: any) {
    const m = new T.Mesh(a.tipo === 'punto' ? geoS : geoC, new T.MeshBasicMaterial({ color: a.color, depthTest: false, transparent: true, opacity: 0.95 }));
    m.renderOrder = 63; m.position.copy(a.pos); a.malla = m; grupo.add(m); asas.push(a);
  }
  (function bucle() { for (const a of asas) { const k = Math.max(0.03, (a.tipo === 'punto' ? 11 : 9) * A.metrosPorPixel(a.malla.position)); if (Math.abs(a.malla.scale.x - k) > k * 0.03) { a.malla.scale.setScalar(k); A.marcar(); } } requestAnimationFrame(bucle); })();
  function asaBajo(e: any) {
    const r = A.dom.getBoundingClientRect(); let mejor = null, md = 14;
    for (const a of asas) { const v = a.malla.position.clone().project(A.cam); if (v.z > 1) continue; const d = Math.hypot(e.clientX - (r.left + (v.x + 1) / 2 * r.width), e.clientY - (r.top + (1 - v.y) / 2 * r.height)); if (d < md) { md = d; mejor = a; } }
    return mejor;
  }
  /** recorrido de la pared en lo alto (el arco en tramos si es curva) */
  function recorrido(d: any, y: number): number[][] {
    const L = C.largo(d), n = C.arco(d) ? 24 : 1, out: number[][] = [];
    for (let k = 0; k <= n; k++) { const p = C.enS(d, -L / 2 + L * k / n); out.push([p.x, y, p.z]); }
    return out;
  }
  function pintar() {
    limpiar(); if (!wm) return; const lista = ids(); if (!lista.length) { salir(); return; }
    const seg: number[][] = [];
    for (const id of lista) {
      const o = nv().get(id), top = (+o.datos.y || 0) + (+o.datos.sy || 2.6) + 0.05, rc = recorrido(o.datos, top);
      for (let k = 1; k < rc.length; k++) seg.push(rc[k - 1], rc[k]);
      const m = C.enS(o.datos, 0); asa({ tipo: 'curva', id, color: 0x2e9e5b, pos: new V3(m.x, top, m.z) });
    }
    vertices(lista).forEach((v: any, i: number) => asa({ tipo: 'punto', i, v, color: i === wm.sel ? 0xff8a1f : 0x1f6feb, pos: new V3(v.p[0], v.top + 0.05, v.p[1]) }));
    const arr32 = new Float32Array(seg.length * 3); seg.forEach((p, i) => arr32.set(p, i * 3)); lineas.geometry.dispose(); lineas.geometry = new T.BufferGeometry(); lineas.geometry.setAttribute('position', new T.BufferAttribute(arr32, 3)); lineas.visible = true;
    A.marcar();
  }

  /* ---------- aviso del modo ---------- */
  const aviso = document.createElement('div'); aviso.className = 'oo-modo-edicion oo-modo-paredes'; aviso.hidden = true; A.vistaEl.appendChild(aviso);
  function pintarAviso() {
    if (!wm) { aviso.hidden = true; return; }
    const v = wm.sel >= 0 ? vertices(ids())[wm.sel] : null;
    aviso.innerHTML = `<span>✎ <b>Puntos de pared</b> · ${v ? 'punto (' + A.fmt(v.p[0]) + ', ' + A.fmt(v.p[1]) + ') · <kbd>Supr</kbd> lo quita' : 'arrastra un punto o el cubo verde (curva) · doble clic en una pared: punto nuevo'}</span><button data-pp="salir">Listo (Esc)</button>`;
    aviso.hidden = false;
  }
  aviso.addEventListener('click', (e: any) => { if (e.target.closest('[data-pp="salir"]')) salir(); });

  function entrar(id?: string): boolean {
    id = id || (A.sel.length === 1 && A.sel[0][0] === 'n' ? A.sel[0].slice(1) : ''); const o = id ? nv().get(id) : null;
    if (!esMuro(o)) { A.pista('Editar puntos de pared: elige una pared.'); return false; }
    if (window.OOEdicion && OOEdicion.modo() === 'puntos') OOEdicion.salirPuntos();
    wm = { raiz: id, sel: -1 }; if (A.sel.length !== 1 || A.sel[0] !== 'n' + id) A.seleccionar(['n' + id]);
    A.tc.detach(); pintar(); pintarAviso(); A.colocarPivote(); if (window.OOAsas) OOAsas.actualizar(); return true;
  }
  function salir() { if (!wm) return; wm = null; arr = null; limpiar(); A.etqVivas = []; pintarAviso(); A.colocarPivote(); if (window.OOAsas) OOAsas.actualizar(); A.renderPanel(); }
  const activo = () => !!wm;

  /* ---------- operaciones (también para las pruebas) ---------- */
  function moverPunto(i: number, p: number[]): number {
    const v = vertices(ids())[i]; if (!v) return 0;
    const l = OOParedes.moverPuntos([{ de: v.p, a: [r3(p[0]), r3(p[1])] }], v.y); if (!l) { A.pista('Así una habitación quedaría cruzada: no se mueve.'); return 0; }
    const base = new Map<any, any>(l.map((x: any) => [x.o.id, x.o.datos])); return OOParedes.confirmar(l, base, 'Mover un punto de pared');
  }
  function partir(id: string, p: number[]) { const o = nv().get(id); if (!esMuro(o)) return null; return OOParedes.partirEn(o, { p }, 'Punto nuevo en la pared'); }
  function curvar(id: string, flecha: number) { const o = nv().get(id); if (!esMuro(o)) return null; return OOParedes.curvar(o, { flecha }); }
  function quitarPunto(i: number): boolean {
    const v = vertices(ids())[i]; if (!v) return false;
    if (v.usos.length === 1) { A.pista('Es el extremo suelto de una pared: no hay nada que unir. Para borrar la pared, sal (Esc) y pulsa Supr.'); return false; }
    if (v.usos.length > 2) { A.pista('A ese punto llegan ' + v.usos.length + ' paredes: solo se quita un punto entre dos.'); return false; }
    const [o1, o2] = v.usos.map((u: any) => nv().get(u.id)); const ef = A.efectivos(), W1 = ef.get(o1.docId), W2 = ef.get(o2.docId); if (!W1 || !W2) return false;
    const r = C.calcular({ calc: 'pared_quitar_punto', paredes: [{ id: o1.id, datos: o1.datos }, { id: o2.id, datos: o2.datos }], aberturas: OOParedes.aberturasCalc([o1.id, o2.id]) });
    if (!r.ok) { A.pista(r.error); return false; }
    const res: any[] = [{ id: o1.docId, data: Object.assign({}, W1, { datos: A.limpiarDatos(r.paredes[0].datos, W1.tipo), actualizado: A.ahora() }) }, { id: o2.docId, data: null }];
    for (const a of r.aberturas) { const ao = nv().get(a.id), D = ao && ef.get(ao.docId); if (D) res.push({ id: ao.docId, data: Object.assign({}, D, { datos: a.datos, actualizado: A.ahora() }) }); }
    /* el piso y el techo que tenían esa esquina la pierden también */
    for (const o of nv().values()) {
      const b = tb(o.tipo); if (b !== 'habitacion' && b !== 'techo') continue; const d = o.datos; if (b === 'habitacion' && Math.abs((+d.y || 0) - v.y) > 0.3) continue;
      const w = A.puntosMundoHab({ datos: d }); if (!w || w.length < 4 || !w.some((p: number[]) => cerca(p, v.p))) continue;
      const nuevo = w.filter((p: number[]) => !cerca(p, v.p)), g = (+d.giroY || 0) * DEG, c = Math.cos(g), s = Math.sin(g);
      const loc = nuevo.map(([X, Z]: number[]) => { const dx = X - d.x, dz = Z - d.z; return [r3(dx * c - dz * s), r3(dx * s + dz * c)]; });
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of nuevo) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const D = ef.get(o.docId); if (D) res.push({ id: o.docId, data: Object.assign({}, D, { datos: Object.assign({}, d, { puntos: loc, area: r3(A.areaPol(nuevo)), sx: r3(x1 - x0), sz: r3(z1 - z0) }), actualizado: A.ahora() }) });
    }
    A.guardar(res, { etiqueta: 'Quitar un punto de pared' }); if (wm) { if (wm.raiz === o2.id) wm.raiz = o1.id; wm.sel = -1; } A.seleccionar(['n' + o1.id]);
    A.pista('Punto quitado: queda una pared de ' + A.fmt(r.paredes[0].datos.sx) + ' m.' + (r.avisos.length ? ' ' + r.avisos.join(' ') : '')); return true;
  }

  /* ---------- imán de un punto ---------- */
  function iman(e: any, v: any, yAsa: number): number[] | null {
    const raw = A.puntoPlano(e, yAsa); if (!raw) return null; let p = [raw.x, raw.z]; const tol = 10 * A.metrosPorPixel(raw);
    const mios = new Set<string>(v.usos.map((u: any) => u.id)), otros: number[][] = [], vecinos: number[][] = [];
    for (const o of nv().values()) { if (!esMuro(o) || Math.abs((+o.datos.y || 0) - v.y) > 0.3) continue; const s = C.seg(o.datos); if (mios.has(o.id)) { for (const q of [s.a, s.b]) if (!cerca(q, v.p)) vecinos.push(q); } else otros.push(s.a, s.b); }
    for (const q of otros) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < tol) return [q[0], q[1]];
    let ex = false, ez = false; for (const q of vecinos) { if (!ex && Math.abs(q[0] - p[0]) < tol) { p[0] = q[0]; ex = true; } if (!ez && Math.abs(q[1] - p[1]) < tol) { p[1] = q[1]; ez = true; } }
    if (A.AJ.ajuste) { const s = A.AJ.paso || 0.25; if (!ex) p[0] = Math.round(p[0] / s) * s; if (!ez) p[1] = Math.round(p[1] / s) * s; }
    return p;
  }
  const largosEn = (l: any[], p: number[]) => l.filter((x: any) => esMuro(x.o)).map((x: any) => A.fmt(C.largo(x.datos))).join(' · ') + ' m';

  /* ---------- ratón y teclado ---------- */
  A.vistaEl.addEventListener('pointerdown', (e: any) => {
    if (!wm || e.button !== 0 || e.target !== A.dom) return; const a = asaBajo(e); if (!a) return;
    e.stopImmediatePropagation(); e.preventDefault(); A.dom.style.cursor = 'grabbing';
    if (a.tipo === 'punto') {
      wm.sel = a.i; const v = a.v, base = new Map<any, any>(); for (const x of OOParedes.moverPuntos([{ de: v.p, a: v.p }], v.y) || []) base.set(x.o.id, x.o.datos);
      arr = { a, base, x: e.clientX, y: e.clientY, movido: false }; pintarAviso(); a.malla.material.color.setHex(0xff8a1f); A.marcar();
    } else {
      const o = nv().get(a.id); arr = { a, o, base: { datos: o.datos, abs: OOParedes.aberturasCalc([o.id]) }, x: e.clientX, y: e.clientY, movido: false };
    }
  }, true);
  window.addEventListener('pointermove', (e: any) => {
    if (!wm) return;
    if (!arr) { if (e.target === A.dom && A.herramienta === 'sel') { const a = asaBajo(e); A.dom.style.cursor = a ? 'grab' : ''; } return; }
    if (!arr.movido && Math.hypot(e.clientX - arr.x, e.clientY - arr.y) < 3) return; arr.movido = true;
    const a = arr.a;
    if (a.tipo === 'punto') {
      const v = a.v, p = iman(e, v, a.pos.y); if (!p) return;
      for (const [id, d] of arr.base) { const x = nv().get(id); if (x) x.datos = d; }
      const l = OOParedes.moverPuntos([{ de: v.p, a: [r3(p[0]), r3(p[1])] }], v.y, { base: arr.base });
      if (!l) { arr.ult = null; A.etqVivas = [{ p: new V3(p[0], a.pos.y + 0.5, p[1]), t: 'No vale: cruzaría la habitación', c: 'cota' }]; A.renderTodo(); return; }
      arr.ult = l; OOParedes.previa(l); a.malla.position.set(p[0], a.pos.y, p[1]);
      A.etqVivas = [{ p: new V3(p[0], a.pos.y + 0.5, p[1]), t: largosEn(l, p), c: 'vivo' }];
    } else {
      const raw = A.puntoPlano(e, a.pos.y); if (!raw) return; const o = arr.o, s = C.seg(arr.base.datos), paso = A.AJ.ajuste ? Math.min(0.25, A.AJ.paso || 0.25) : 0.05;
      let f = (raw.x - s.x) * -s.uz + (raw.z - s.z) * s.ux; f = Math.round(f / paso) * paso; if (Math.abs(f) < 0.05) f = 0;
      const r = OOParedes.curvar(o, { flecha: f }, true, arr.base); if (!r) return; arr.flecha = r.flecha;
      const m = C.enS(o.datos, 0); a.malla.position.set(m.x, a.pos.y, m.z);
      A.etqVivas = [{ p: new V3(m.x, a.pos.y + 0.5, m.z), t: r.flecha ? 'curva ' + A.fmt(Math.abs(r.flecha)) + ' m · radio ' + A.fmt(r.radio) + ' m · largo ' + A.fmt(r.largo) + ' m' : 'recta · ' + A.fmt(r.largo) + ' m', c: 'vivo' }];
    }
  }, true);
  window.addEventListener('pointerup', (e: any) => {
    if (!arr) return; const x = arr; arr = null; A.dom.style.cursor = ''; A.etqVivas = []; e.stopImmediatePropagation();
    if (x.a.tipo === 'punto') { if (x.movido && x.ult) OOParedes.confirmar(x.ult, x.base, 'Mover un punto de pared'); else { for (const [id, d] of x.base) { const o = nv().get(id); if (o) o.datos = d; } A.renderTodo(); } }
    else if (x.movido) { const o = x.o; o.datos = x.base.datos; for (const a of x.base.abs) { const ao = nv().get(a.id); if (ao) ao.datos = a.datos; } OOParedes.curvar(o, { flecha: x.flecha || 0 }); }
    pintar(); pintarAviso();
  }, true);
  A.vistaEl.addEventListener('dblclick', (e: any) => {
    if (e.target !== A.dom || A.herramienta !== 'sel' || A.vista === 'caminar') return;
    const h = A.pickEvento(e), id = h && h.key[0] === 'n' ? h.key.slice(1) : '', o = id ? nv().get(id) : null;
    if (wm) { if (esMuro(o) && ids().includes(id)) { e.stopImmediatePropagation(); partir(id, [h.point.x, h.point.z]); } return; }
    if (esMuro(o) && A.sel.length === 1 && A.sel[0] === 'n' + id) { e.stopImmediatePropagation(); entrar(id); }
  }, true);
  window.addEventListener('keydown', (e: any) => {
    if (enInput()) return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && A.herramienta === 'sel' && A.vista !== 'caminar') {
      if (wm) { e.preventDefault(); e.stopImmediatePropagation(); salir(); return; }
      if (A.sel.length === 1 && A.sel[0][0] === 'n' && esMuro(nv().get(A.sel[0].slice(1)))) { e.preventDefault(); e.stopImmediatePropagation(); entrar(); return; }
    }
    if (!wm) return;
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      if (arr) { const x = arr; arr = null; A.etqVivas = []; if (x.a.tipo === 'punto') { for (const [id, d] of x.base) { const o = nv().get(id); if (o) o.datos = d; } } else { x.o.datos = x.base.datos; for (const a of x.base.abs) { const ao = nv().get(a.id); if (ao) ao.datos = a.datos; } } A.renderTodo(); pintar(); return; }
      salir(); return;
    }
    if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); salir(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && wm.sel >= 0) { e.preventDefault(); e.stopImmediatePropagation(); quitarPunto(wm.sel); }
  }, true);

  /* ---------- refresco: sale si la selección deja la línea de paredes ---------- */
  let tRef = 0;
  function programar() { if (tRef) return; tRef = window.setTimeout(() => { tRef = 0; refrescar(); }, 0); }
  function refrescar() {
    if (!wm || arr) return;
    if (!nv().get(wm.raiz)) { const s = A.sel.length === 1 && A.sel[0][0] === 'n' ? nv().get(A.sel[0].slice(1)) : null; if (esMuro(s)) wm.raiz = s.id; else { salir(); return; } }
    const lista = ids(); if (A.herramienta !== 'sel' || A.vista === 'caminar' || A.sel.length !== 1 || !lista.includes(A.sel[0].slice(1))) { salir(); return; }
    wm.raiz = A.sel[0].slice(1); if (wm.sel >= vertices(lista).length) wm.sel = -1; pintar(); pintarAviso();
  }
  ['seleccion', 'recompute', 'herramienta', 'vista'].forEach(ev => E.on(ev, programar));

  window.OOParedesPuntos = {
    activo, entrar, salir, moverPunto, partir, curvar, quitarPunto, cadena: () => ids(),
    vertices: () => vertices(ids()).map((v: any) => ({ p: v.p.map(r3), n: v.usos.length })),
    elegir: (i: number) => { if (wm) { wm.sel = i; pintar(); pintarAviso(); } },
    asas: () => asas.map(a => ({ tipo: a.tipo, i: a.i, id: a.id, pos: a.pos.toArray().map(r3) })),
  };
})();
