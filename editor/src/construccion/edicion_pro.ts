/* Editor del mapa: edición directa como en un programa de modelado (docs/AUDITORIA_EDICION.md). Tres modos, cada uno marcado en la vista:
   1. Caja de escalado (modo Escalar del gizmo, K): asas en las 6 caras y en las 4 esquinas de arriba de la selección (en los ejes del objeto
      si es uno, del mapa si son varios). Al tirar de una cara el lado opuesto queda fijo; Alt desde el centro, Mayús proporcional, Esc
      cancela. Mientras arrastras ves la medida; escribe «40» (total) o «+20» (sumar) y Enter para la exacta. Panel «Tamaño» en el
      inspector con ancho, alto y fondo exactos y ancla (izquierda, centro, derecha). Igual con 1 o N objetos. Los suelos, techos y
      plataformas con polígono escalan sus puntos (también el escalón de un solo lado).
   2. Editar puntos (Tab, doble clic sobre un suelo, techo o plataforma elegido, o el botón del inspector): mover un vértice o una arista,
      doble clic en una arista añade un punto, Supr quita el elegido. Imán a la rejilla, a los vértices y bordes de lo demás y a los ejes de
      los puntos vecinos; medidas de los lados y ángulo en vivo. Formas paramétricas: rectángulo, polígono de N lados, estrella con radio
      interno y esquinas redondeadas. Una plataforma rectangular pasa a polígono al entrar.
   3. Dentro de un grupo (doble clic en un grupo o «Entrar al grupo»): un clic elige una pieza del grupo; lo demás queda bloqueado. El grupo
      no se rompe. Esc o «Salir del grupo».
   Todo va en un paso de deshacer por acción (A.guardar / A.confirmarEdicion).
   API: OOEdicion.escalar(F, ancla, opts), exacto(eje, valor, ancla), cajaSel(), entrarPuntos(k), salirPuntos(), puntos(), moverPunto(i, [x, z]),
        insertarPunto(lado, t), quitarPunto(i), forma(tipo, opts), entrarGrupo(gid), salirGrupo(), modo(). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, clon = A.clon, fmt = A.fmt;
  const nv = () => E.nuevos();
  const enInput = () => /INPUT|TEXTAREA|SELECT/.test((document.activeElement || ({} as any)).tagName || '') || (document.activeElement as any)?.isContentEditable;

  /* ───────────── polígonos de los objetos ───────────── */
  const POLI = ['habitacion', 'techo', 'fundacion'];
  const esPoli = (o: any) => !!o && POLI.includes(tb(o.tipo)) && (tb(o.tipo) !== 'fundacion' || o.datos.forma === 'poligono') && Array.isArray(o.datos.puntos) && o.datos.puntos.length >= 3;
  const puedePuntos = (o: any) => !!o && POLI.includes(tb(o.tipo)) && !(tb(o.tipo) === 'techo' && o.datos.forma && !['plano', 'losa'].includes(o.datos.forma) && o.datos.pendiente);
  /* Las cuentas (caja, escalado, puntos y formas) son del motor en Rust (nucleo/src/operaciones/calc.rs), las mismas que usa el MCP en el
     servidor: aquí no hay copia. Sin el motor, la edición directa avisa y no hace nada. */
  let avisado = 0;
  function M(calc: string, x: any): any {
    const r = window.OOMotor ? OOMotor.calcular(Object.assign({ calc }, x)) : null;
    if (!r) { if (Date.now() - avisado > 4000) { avisado = Date.now(); A.pista('La edición directa necesita el motor (motor.wasm) y no cargó: recarga la página.'); } return null; }
    if (!r.ok) { A.pista(r.error); return null; }
    return r;
  }
  const ptsDe = (o: any): number[][] => (M('mundo', { tipo: o.tipo, datos: o.datos }) || { puntos: [] }).puntos;
  const areaPol = (p: number[][]) => { let a = 0; for (let j = 0; j < p.length; j++) { const q = p[(j + 1) % p.length]; a += p[j][0] * q[1] - q[0] * p[j][1]; } return a / 2; };

  /* ───────────── asas propias: capa SVG encima de la vista (como Figma o Blender) ─────────────
     Tamaño fijo en pantalla, borde oscuro y relleno claro (se ven sobre cualquier fondo), resaltado al pasar, cursor de redimensionar
     según hacia dónde tiran y una zona de clic generosa. Cada asa guarda su punto del mundo (a.pos; a.malla.position es el punto vivo
     mientras se arrastra) y la capa lo proyecta en cada cuadro. Las líneas de la caja van dobles: oscura debajo y clara encima. */
  const SVG = 'http://www.w3.org/2000/svg';
  const capa = document.createElementNS(SVG, 'svg') as SVGSVGElement; capa.setAttribute('class', 'oo-asa-escala'); capa.setAttribute('aria-hidden', 'true');
  const gLin = document.createElementNS(SVG, 'g'), linBajo = document.createElementNS(SVG, 'path'), linAlto = document.createElementNS(SVG, 'path'), gAsas = document.createElementNS(SVG, 'g');
  linBajo.setAttribute('class', 'bajo'); linAlto.setAttribute('class', 'alto'); gLin.append(linBajo, linAlto); capa.append(gLin, gAsas);
  const medida = document.createElement('div'); medida.className = 'oo-asa-medida'; medida.hidden = true;
  A.vistaEl.append(capa, medida);
  let asas: any[] = [], segs: number[][] = [], hoverAsa: any = null;
  const COLOR_EJE: any = { x: '#ff5b4f', y: '#4fd16a', z: '#4aa8ff' };
  function limpiarAsas() { while (gAsas.firstChild) gAsas.removeChild(gAsas.firstChild); asas = []; hoverAsa = null; }
  function el(tag: string, at: any) { const e = document.createElementNS(SVG, tag); for (const k in at) e.setAttribute(k, String(at[k])); return e; }
  function ponerAsa(a: any) {
    a.malla = { position: a.pos.clone() };   // punto vivo (se mueve con el arrastre)
    const g = el('g', { 'data-asa': asas.length, class: 'asa ' + a.tipo });
    g.appendChild(el('circle', { r: 17, class: 'zona' }));   // zona de clic generosa e invisible
    const forma = el('g', { class: 'forma' });
    if (a.tipo === 'esquina') forma.appendChild(el('rect', { x: -6.5, y: -6.5, width: 13, height: 13, rx: 2.5, class: 'relleno' }));
    else if (a.tipo === 'cara') {   // flecha doble a lo largo del eje (se gira en cada cuadro)
      forma.appendChild(el('rect', { x: -12, y: -5.5, width: 24, height: 11, rx: 5.5, class: 'relleno', style: 'fill:' + COLOR_EJE[a.eje] }));
      forma.appendChild(el('path', { d: 'M-8.5 0 L-4.5 -3.2 L-4.5 3.2 Z M8.5 0 L4.5 -3.2 L4.5 3.2 Z', class: 'flecha' }));
    } else if (a.tipo === 'vertice') forma.appendChild(el('circle', { r: a.px >= 12 ? 7.5 : 6.5, class: 'relleno', style: 'fill:' + (a.color === 0xffe14d ? '#ffe14d' : '#ff8a1f') }));
    else forma.appendChild(el('rect', { x: -4.5, y: -4.5, width: 9, height: 9, rx: 1.5, class: 'relleno' }));
    g.appendChild(forma); gAsas.appendChild(g); a.el = g; a.forma = forma; asas.push(a); return a;
  }
  /** el asa se ve igual que si estuviera en el punto del mundo p: posición en pantalla (px de la capa) o null si queda detrás */
  function enPantalla(p: any, r: DOMRect): number[] | null { const v = p.clone().project(A.cam); if (v.z > 1 || v.z < -1) return null; return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; }
  const CURSOR = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  function cursorDe(dx: number, dy: number) { let ang = Math.atan2(dy, dx) * 180 / Math.PI; ang = ((ang % 180) + 180) % 180; return CURSOR[Math.round(ang / 45) % 4]; }
  /** dirección en pantalla hacia la que tira un asa de la caja (desde el centro de la caja), en px; null si no es de la caja */
  function direccion(a: any, r: DOMRect): number[] | null {
    if (!caja || (a.tipo !== 'cara' && a.tipo !== 'esquina')) return null;
    const c = enPantalla(aMundoC(caja, caja.mn.clone().add(caja.mx).multiplyScalar(0.5)), r), q = enPantalla(a.malla.position, r);
    return c && q ? [q[0] - c[0], q[1] - c[1]] : null;
  }
  function pintarCapa() {
    const r = A.dom.getBoundingClientRect(), rv = A.vistaEl.getBoundingClientRect();
    capa.style.left = (r.left - rv.left) + 'px'; capa.style.top = (r.top - rv.top) + 'px'; capa.style.width = r.width + 'px'; capa.style.height = r.height + 'px';
    A.cam.updateMatrixWorld();
    let d = ''; for (let i = 0; i + 1 < segs.length; i += 2) { const a = enPantalla(new V3().fromArray(segs[i]), r), b = enPantalla(new V3().fromArray(segs[i + 1]), r); if (a && b) d += `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; }
    linBajo.setAttribute('d', d); linAlto.setAttribute('d', d);
    const vistos: any[] = [];
    // de delante hacia atrás: si dos asas caen en el mismo punto (las esquinas de un muro fino), queda la más cercana a la cámara
    const prof = (a: any) => a.malla.position.clone().project(A.cam).z;
    for (const a of asas.slice().sort((x: any, y: any) => prof(x) - prof(y))) {
      const q = enPantalla(a.malla.position, r); let ver = !!q;
      let rot = 0;
      if (q && a.tipo === 'cara') {   // una cara que se ve de canto (su eje apunta a la cámara: arriba en planta) no se puede arrastrar: fuera
        const dir = direccion(a, r); if (!dir || Math.hypot(dir[0], dir[1]) < 14) ver = false; else rot = Math.atan2(dir[1], dir[0]) * 180 / Math.PI;
        a.cursor = dir ? cursorDe(dir[0], dir[1]) : 'pointer';
      } else if (q && a.tipo === 'esquina') { const dir = direccion(a, r); a.cursor = dir ? cursorDe(dir[0], dir[1]) : 'nwse-resize'; }
      else a.cursor = a.tipo === 'vertice' ? 'move' : 'grab';
      if (ver && q && vistos.some(v => v[2] === a.tipo && Math.hypot(v[0] - q[0], v[1] - q[1]) < 6)) ver = false;   // dos asas en el mismo punto: solo la primera
      a.visible = ver; a.xy = q;
      if (!ver || !q) { a.el.setAttribute('visibility', 'hidden'); continue; }
      vistos.push([q[0], q[1], a.tipo] as any); a.el.setAttribute('visibility', 'visible');
      a.el.setAttribute('transform', `translate(${q[0].toFixed(1)} ${q[1].toFixed(1)})`);
      a.forma.setAttribute('transform', (rot ? `rotate(${rot.toFixed(1)})` : '') + (a === hoverAsa || (arr && arr.asa === a) ? ' scale(1.22)' : ''));
      a.el.classList.toggle('on', a === hoverAsa || !!(arr && arr.asa === a)); (a.el as any).style.cursor = a.cursor;
    }
    if (arr && arr.asa && arr.asa.xy && !medida.hidden) { medida.style.left = (arr.asa.xy[0] + (r.left - rv.left) + 18) + 'px'; medida.style.top = (arr.asa.xy[1] + (r.top - rv.top) - 34) + 'px'; }
  }
  (function bucle() { if (asas.length || segs.length) pintarCapa(); requestAnimationFrame(bucle); })();
  /** el asa más cercana al ratón (en px de pantalla, con zona generosa) */
  function asaBajo(e: any, filtro?: (a: any) => boolean, md = 19): any {
    const r = A.dom.getBoundingClientRect(); let mejor = null;
    for (const a of asas) {
      if (filtro && !filtro(a)) continue; if (a.visible === false) continue; const q = enPantalla(a.malla.position, r); if (!q) continue;
      const d = Math.hypot(e.clientX - (r.left + q[0]), e.clientY - (r.top + q[1])); if (d < md) { md = d; mejor = a; }
    }
    return mejor;
  }
  function pintarLineas(seg: number[][]) { segs = seg.map(p => p.slice()); if (!seg.length) { linBajo.setAttribute('d', ''); linAlto.setAttribute('d', ''); } else pintarCapa(); A.marcar(); }
  function ponerHover(a: any) { if (a === hoverAsa) return; hoverAsa = a; pintarCapa(); }
  /** medida en vivo junto al asa que se arrastra */
  function ponerMedida(t: string) { medida.textContent = t; medida.hidden = !t; if (t) pintarCapa(); }
  /** punto de la recta (p0, u) más cercano al rayo del ratón */
  function puntoRecta(e: any, p0: any, u: any): number | null {
    const ray = A.rayDe(e).ray, w0 = p0.clone().sub(ray.origin), b = u.dot(ray.direction), d = u.dot(w0), ee = ray.direction.dot(w0), den = 1 - b * b;
    if (Math.abs(den) < 1e-6) return null; return (b * ee - d) / den;
  }
  /* lo que dibuja otro módulo (materiales con textura) se entera con un límite de 60 ms: tras el último movimiento, un repintado más */
  let tRep = 0;
  const repintarLuego = (todo: boolean) => { clearTimeout(tRep); tRep = window.setTimeout(() => { if (todo) A.renderTodo(); else A.marcarActualizado(); }, todo ? 140 : 90); };
  const etq = (p: any, t: string) => { A.etqVivas = [{ p, t, c: 'vivo' }]; A.marcar(); };

  /* ───────────── modos y aviso arriba ───────────── */
  const aviso = document.createElement('div'); aviso.className = 'oo-modo-edicion'; aviso.hidden = true; A.vistaEl.appendChild(aviso);
  const css = document.createElement('style');
  css.textContent = `.oo-modo-edicion{position:absolute;left:50%;bottom:66px;transform:translateX(-50%);z-index:30;background:#1b1f24ee;color:#fff;border:1px solid #ff8a1f;border-radius:10px;padding:6px 10px;font:13px system-ui;display:flex;gap:10px;align-items:center;box-shadow:0 4px 18px #0006;max-width:92%}
  .oo-modo-edicion[hidden],.oo-puntos[hidden]{display:none}.oo-modo-edicion b{color:#ffb066}.oo-modo-edicion button{background:#ff8a1f;color:#111;border:0;border-radius:7px;padding:4px 9px;font-weight:600;cursor:pointer}
  .oo-modo-edicion kbd{background:#333;border-radius:4px;padding:0 4px;font-size:11px}
  .oo-puntos{position:absolute;right:84px;top:66px;z-index:30;width:236px;max-height:calc(100% - 150px);overflow:auto;background:#1b1f24f2;color:#eee;border:1px solid #444;border-radius:10px;padding:10px;font:12px system-ui;box-shadow:0 6px 20px #0007}
  .oo-puntos h4{margin:0 0 6px;font-size:13px;color:#ffb066}.oo-puntos .fila{display:flex;gap:6px;align-items:center;margin:4px 0;flex-wrap:wrap}
  .oo-puntos input{width:62px;background:#111;color:#fff;border:1px solid #555;border-radius:5px;padding:2px 4px}.oo-puntos label{display:flex;gap:4px;align-items:center}
  .oo-puntos button{background:#2c333b;color:#fff;border:1px solid #555;border-radius:6px;padding:3px 7px;cursor:pointer}.oo-puntos button:hover{border-color:#ff8a1f}
  .oo-puntos .ayuda{color:#aaa;margin:4px 0 0;line-height:1.35}
  .oo-asa-escala{position:absolute;left:0;top:0;width:100%;height:100%;z-index:2;pointer-events:none;overflow:visible}
  .oo-asa-escala path.bajo{fill:none;stroke:#0d1014;stroke-opacity:.75;stroke-width:4;stroke-linecap:round}
  .oo-asa-escala path.alto{fill:none;stroke:#ffb366;stroke-width:1.6;stroke-linecap:round}
  .oo-asa-escala .asa{pointer-events:all}
  .oo-asa-escala .zona{fill:#000;fill-opacity:0;stroke:none}
  .oo-asa-escala .relleno{fill:#fff;stroke:#11151a;stroke-width:2;paint-order:stroke}
  .oo-asa-escala .flecha{fill:#fff;stroke:#11151a;stroke-width:.8}
  .oo-asa-escala .asa.on .relleno{fill:#ffe14d!important;stroke:#000}
  .oo-asa-escala .forma{transition:transform .08s}
  .oo-asa-medida{position:absolute;z-index:31;pointer-events:none;background:#11151af0;color:#fff;border:1px solid #ff8a1f;border-radius:7px;padding:3px 8px;font:600 12px system-ui;white-space:nowrap;box-shadow:0 3px 10px #0007}
  .oo-asa-medida[hidden]{display:none}`;
  document.head.appendChild(css);
  function pintarAviso() {
    if (pm) aviso.innerHTML = `<span>✎ <b>Editar puntos</b> · ${A.esc(A.nombreEntidades(['n' + pm.id]) || 'forma')} · doble clic en un lado añade · <kbd>Supr</kbd> quita</span><button data-ed="salir-puntos">Listo (Esc)</button>`;
    else if (dm) aviso.innerHTML = `<span>◇ <b>Deformar caja</b> · ${A.esc(A.nombreEntidades(['n' + dm.id]) || 'objeto')} · arrastra una esquina · <kbd>Mayús</kbd> en altura</span><button data-ed="salir-deformar">Listo (Esc)</button>`;
    else if (gAb) aviso.innerHTML = `<span>⧉ <b>Dentro del grupo</b> «${A.esc(gAb.nombre)}» · un clic elige una pieza · lo de fuera no se toca</span><button data-ed="salir-grupo">Salir del grupo (Esc)</button>`;
    aviso.hidden = !pm && !gAb && !dm;
  }
  aviso.addEventListener('click', (e: any) => { const b = e.target.closest('[data-ed]'); if (!b) return; if (b.dataset.ed === 'salir-puntos') salirPuntos(); else if (b.dataset.ed === 'salir-deformar') salirDeformar(); else if (b.dataset.ed === 'salir-grupo') salirGrupo(); });

  /* ═════════════ 1. caja de escalado ═════════════ */
  let caja: any = null;     // {O, q, qi, mn, mx, keys}
  let arr: any = null;      // arrastre en curso
  let ultima: any = null;   // última asa usada (para escribir la medida)
  let tecleo = '';
  const paredesPts = () => !!(window.OOParedesPuntos && OOParedesPuntos.activo());
  const activaCaja = () => !pm && !dm && !paredesPts() && A.herramienta === 'sel' && A.vista !== 'caminar' && A.gizmoModo === 'scale' && A.sel.length > 0 && A.AJ.gizmo !== false;

  /** lo que el motor necesita de cada entidad: estado (p, q, s), datos si es un objeto y sus esquinas reales (o el alto, si es un polígono) */
  function ent(k: string): any {
    const o = k[0] === 'n' ? nv().get(k.slice(1)) : null, st = A.estadoEnt(k), v = new V3();
    const e: any = { tipo: o ? o.tipo : '', p: st.p.toArray(), q: [st.q.x, st.q.y, st.q.z, st.q.w], s: st.s.toArray() };
    if (o) e.datos = clon(o.datos);
    if (o && esPoli(o)) { const bb = A.cajaEntidad(k); e.y = [bb.min.y, bb.max.y]; return e; }
    e.esquinas = []; for (const m of A.matricesEntidad(k)) for (let c = 0; c < 8; c++) e.esquinas.push(v.set(c & 1 ? 0.5 : -0.5, c & 2 ? 0.5 : -0.5, c & 4 ? 0.5 : -0.5).applyMatrix4(m).toArray());
    return e;
  }
  function cajaSel(keys = A.sel): any {
    if (!keys.length) return null;
    const ents = keys.map(ent), r = M('caja', { ents }); if (!r) return null;
    const cj = r.caja, q = new T.Quaternion(cj.q[0], cj.q[1], cj.q[2], cj.q[3]);
    return { O: new V3().fromArray(cj.o), q, qi: q.clone().invert(), mn: new V3().fromArray(cj.mn), mx: new V3().fromArray(cj.mx), keys: keys.slice(), ents, raw: cj };
  }
  const aMundoC = (c: any, l: any) => l.clone().applyQuaternion(c.q).add(c.O);
  const EJES = ['x', 'y', 'z'], COLOR: any = { x: 0xe53935, y: 0x43a047, z: 0x1e88e5 };
  function pintarCaja() {
    limpiarAsas(); caja = activaCaja() ? cajaSel() : null; if (!caja) { pintarLineas([]); return; }
    const { mn, mx } = caja, cen = mn.clone().add(mx).multiplyScalar(0.5);
    for (const a of EJES) for (const sg of [-1, 1]) {
      if (a === 'y' && caja.mx.y - caja.mn.y < 0.02) continue;
      const l = cen.clone(); (l as any)[a] = sg < 0 ? (mn as any)[a] : (mx as any)[a];
      ponerAsa({ tipo: 'cara', eje: a, sg, pos: aMundoC(caja, l), color: COLOR[a], px: 10 });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) ponerAsa({ tipo: 'esquina', sx, sz, pos: aMundoC(caja, new V3(sx < 0 ? mn.x : mx.x, mx.y, sz < 0 ? mn.z : mx.z)), color: 0xffffff, px: 8, bola: true });
    lineasCaja(caja, mn, mx);
  }
  function lineasCaja(c: any, mn: any, mx: any) {
    const c8 = [0, 1, 2, 3, 4, 5, 6, 7].map(i => aMundoC(c, new V3(i & 1 ? mx.x : mn.x, i & 2 ? mx.y : mn.y, i & 4 ? mx.z : mn.z)).toArray());
    const seg: number[][] = []; for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) seg.push(c8[i], c8[j]);
    pintarLineas(seg);
  }

  /* estado inicial de cada entidad, para escalar desde ahí (y cancelar) */
  function foto(keys: string[]) { return keys.map(k => { const o = k[0] === 'n' ? nv().get(k.slice(1)) : null; return { k, st: A.estadoEnt(k), datos: o ? clon(o.datos) : null, ent: ent(k) }; }); }
  function restaurar(f: any[]) { for (const x of f) { if (x.datos) { const o = nv().get(x.k.slice(1)); if (o) { o.datos = clon(x.datos); A.renderNuevo(o); } } else A.ponerEstado(x.k, x.st.p, x.st.q, x.st.s); } A.marcarActualizado(); A.actualizarContorno(); }
  /** aplica factores F (en los ejes de la caja c) con el punto fijo `anc` (local de la caja) a las entidades de `f` (las cuentas, en el motor) */
  function aplicar(c: any, f: any[], F: any, anc: any) {
    const r = M('escalar', { ents: f.map(x => x.ent), caja: c.raw, f: F.toArray(), anc: anc.toArray() }); if (!r) return;
    f.forEach((x, i) => {
      const e = r.ents[i], o = x.datos ? nv().get(x.k.slice(1)) : null, p = new V3().fromArray(e.p), s = new V3().fromArray(e.s);
      if (o && e.datos && (esPoli({ tipo: o.tipo, datos: x.datos }) || tb(o.tipo) === 'habitacion' || tb(o.tipo) === 'techo')) { o.datos = e.datos; A.renderNuevo(o); return; }
      if (o) {
        o.datos = clon(x.datos); A.ponerEstado(x.k, p, x.st.q, s, true);
        if (tb(o.tipo) === 'fundacion' && e.datos && e.datos.elevacion != null) o.datos.elevacion = e.datos.elevacion;
        A.renderNuevo(o);
      } else A.ponerEstado(x.k, p, x.st.q, s);
    });
    A.marcarActualizado(); A.actualizarContorno();
  }
  const MIN = 0.05;
  function nombreEje(a: string) { return a === 'x' ? 'Ancho' : a === 'y' ? 'Alto' : 'Fondo'; }

  /** escala la selección a una medida exacta: eje x|y|z, valor total (o +/− si rel), ancla 'min' | 'centro' | 'max' (lo que queda fijo) */
  function exacto(eje: string, valor: number, ancla: 'min' | 'centro' | 'max' = 'min', rel = false): boolean {
    const c = cajaSel(); if (!c || !isFinite(valor)) return false;
    const r = M('exacto', { ents: c.ents, eje, valor, ancla, rel }); if (!r) return false;
    aplicar(c, foto(c.keys), new V3().fromArray(r.f), new V3().fromArray(r.anc)); A.confirmarEdicion(); A.ponerEtiquetaUltima(nombreEje(eje) + ' ' + fmt(r.medida) + ' m'); A.colocarPivote(); programar();
    return true;
  }
  /** escala con factores F (V3 o [x, y, z]) y el punto fijo en `ancla` ([-1..1] por eje: −1 mínimo, 0 centro, 1 máximo) */
  function escalar(F: any, ancla: number[] = [0, -1, 0]): boolean {
    const c = cajaSel(); if (!c) return false; const f = Array.isArray(F) ? new V3(F[0], F[1], F[2]) : F;
    const r = M('factores', { ents: c.ents, f: f.toArray(), ancla }); if (!r) return false;
    aplicar(c, foto(c.keys), f, new V3().fromArray(r.anc)); A.confirmarEdicion(); A.colocarPivote(); programar(); return true;
  }

  function moverCaja(e: any) {
    const a = arr, c = a.c, { mn, mx } = c, cen = mn.clone().add(mx).multiplyScalar(0.5), F = new V3(1, 1, 1), anc = cen.clone();
    let texto = '';
    if (a.asa.tipo === 'cara') {
      const eje = a.asa.eje, sg = a.asa.sg, u = new V3(eje === 'x' ? 1 : 0, eje === 'y' ? 1 : 0, eje === 'z' ? 1 : 0).applyQuaternion(c.q);
      let t = puntoRecta(e, a.asa.pos, u); if (t == null) return;
      if (a.t0 == null) a.t0 = a.cuerpo ? t : 0;   // agarrada desde el cuerpo: cuenta lo que se mueve el ratón, sin saltar al asa
      t -= a.t0;
      // imán: un vértice o borde de otra cosa (inferencias del editor) proyectado sobre el eje
      if (eje !== 'y' && !a.cuerpo) { const inf = A.inferir(e, null, { y: a.asa.pos.y }); if (inf && inf.tipo && inf.tipo !== 'libre') t = inf.p.clone().sub(a.asa.pos).dot(u); else A.ocultarInferencia(); }
      const L = (mx as any)[eje] - (mn as any)[eje], cara = (sg > 0 ? (mx as any)[eje] : (mn as any)[eje]) + t;
      let L2: number;
      if (e.altKey) { L2 = Math.max(MIN, 2 * Math.abs(cara - (cen as any)[eje])); (anc as any)[eje] = (cen as any)[eje]; }
      else { const fija = sg > 0 ? (mn as any)[eje] : (mx as any)[eje]; L2 = Math.max(MIN, sg * (cara - fija)); (anc as any)[eje] = fija; }
      if (A.AJ.ajuste && eje !== 'y') { const s = A.AJ.paso || 0.25; L2 = Math.max(MIN, Math.round(L2 / s) * s); }
      const k = L2 / (L || 1);
      if (e.shiftKey) { F.setScalar(k); if (!e.altKey) EJES.forEach(x => { if (x !== eje) (anc as any)[x] = x === 'y' ? (mn as any).y : (cen as any)[x]; }); } else (F as any)[eje] = k;
      const d = L2 - L; texto = `${nombreEje(eje)} ${fmt(L2)} m (${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))})`;
      a.ultimo = { eje, sg, alt: e.altKey };
    } else {
      const y = a.asa.pos.y, opW = aMundoC(c, new V3(a.asa.sx > 0 ? mn.x : mx.x, mx.y, a.asa.sz > 0 ? mn.z : mx.z));
      let pw: any;
      if (a.cuerpo) { const pp = A.puntoPlano(e, y); if (!pp) return; if (!a.d0) a.d0 = a.asa.pos.clone().sub(pp); pw = pp.add(a.d0); }
      else { const inf = A.inferir(e, e.altKey ? aMundoC(c, cen.clone().setY(mx.y)) : opW, { y }); if (!inf) return; pw = inf.p.clone(); }
      const l = pw.sub(c.O).applyQuaternion(c.qi), Lx = mx.x - mn.x, Lz = mx.z - mn.z;
      let nx: number, nz: number;
      if (e.altKey) { nx = 2 * Math.abs(l.x - cen.x); nz = 2 * Math.abs(l.z - cen.z); }
      else { anc.x = a.asa.sx > 0 ? mn.x : mx.x; anc.z = a.asa.sz > 0 ? mn.z : mx.z; nx = a.asa.sx * (l.x - anc.x); nz = a.asa.sz * (l.z - anc.z); }
      nx = Math.max(MIN, nx); nz = Math.max(MIN, nz);
      if (e.shiftKey) { const k = Math.max(nx / (Lx || 1), nz / (Lz || 1)); F.setScalar(k); anc.y = mn.y; nx = Lx * k; nz = Lz * k; } else { F.x = nx / (Lx || 1); F.z = nz / (Lz || 1); }
      texto = `${fmt(nx)} × ${fmt(nz)} m`; a.ultimo = { esquina: true, sx: a.asa.sx, sz: a.asa.sz, alt: e.altKey };
    }
    aplicar(c, a.f, F, anc); a.movido = true; repintarLuego(a.f.some((x: any) => x.datos && esPoli({ tipo: nv().get(x.k.slice(1))?.tipo || '', datos: x.datos })));
    // la caja y las asas siguen al tamaño nuevo mientras se arrastra
    const n = (l: any) => l.clone().sub(anc).multiply(F).add(anc), mn2 = n(mn), mx2 = n(mx), lo = mn2.clone().min(mx2), hi = mn2.clone().max(mx2);
    lineasCaja(c, lo, hi);
    for (const h of asas) { const l = h.pos.clone().sub(c.O).applyQuaternion(c.qi); h.malla.position.copy(aMundoC(c, n(l))); }
    ponerMedida(texto + (tecleo ? ' · ' + tecleo + '▌' : ''));
  }

  /* ═════════════ 2. editar puntos ═════════════ */
  let pm: any = null;       // {id, sel: índice elegido}
  const panel = document.createElement('div'); panel.className = 'oo-puntos'; panel.hidden = true; A.vistaEl.appendChild(panel);
  const objPm = () => (pm ? nv().get(pm.id) : null);
  function entrarPuntos(k?: string): boolean {
    k = k || (A.sel.length === 1 ? A.sel[0] : ''); if (!k || k[0] !== 'n') return false;
    const o = nv().get(k.slice(1)); if (!puedePuntos(o)) { A.pista('Editar puntos: elige un suelo, una losa, una plataforma o un techo plano.'); return false; }
    if (gAb && !gAb.miembros.has(k)) salirGrupo();
    if (tb(o.tipo) === 'fundacion' && o.datos.forma !== 'poligono') {   // un rectángulo pasa a polígono (mismo sitio, mismas medidas)
      const r = M('a_poligono', { tipo: o.tipo, datos: o.datos }); if (!r) return false;
      o.datos = r.datos; A.guardar([A.docActualizado(o)], { etiqueta: 'Convertir en polígono' });
    }
    pm = { id: o.id, sel: -1 }; A.tc.detach(); pintarAviso(); pintarPuntos(); pintarPanel(); A.marcar();
    return true;
  }
  function salirPuntos() { if (!pm) return; pm = null; panel.hidden = true; A.etqVivas = []; pintarAviso(); A.colocarPivote(); programar(); }
  const ptsMundo = ptsDe;
  const yPm = (o: any) => A.cajaEntidad('n' + o.id).max.y + 0.01;
  function pintarPuntos() {
    limpiarAsas(); const o = objPm(); if (!o) { salirPuntos(); return; }
    const w = ptsMundo(o), y = yPm(o), seg: number[][] = [];
    w.forEach(([x, z], i) => {
      ponerAsa({ tipo: 'vertice', i, pos: new V3(x, y, z), color: i === pm.sel ? 0xffe14d : 0xff8a1f, px: i === pm.sel ? 12 : 10, bola: true });
      const [x2, z2] = w[(i + 1) % w.length]; seg.push([x, y, z], [x2, y, z2]);
      ponerAsa({ tipo: 'arista', i, pos: new V3((x + x2) / 2, y, (z + z2) / 2), color: 0xffffff, px: 7 });
    });
    pintarLineas(seg);
  }
  /** guarda los puntos (mundo) en el objeto; sin guardar = solo vista en vivo */
  function ponerMundo(o: any, w: number[][], guardar: string | null) {
    const r = M('poner_mundo', { tipo: o.tipo, datos: o.datos, puntos: w }); if (!r) return;
    ponerDatos(o, r.datos, guardar);
  }
  function ponerDatos(o: any, datos: any, guardar: string | null) {
    o.datos = datos; A.renderNuevo(o); A.marcarActualizado(); A.actualizarContorno();
    if (guardar) { const d = A.docActualizado(o); if (d) A.guardar([d], { etiqueta: guardar }); }
  }
  /* imán de los puntos: vértices de otros polígonos y extremos (inferencias), ejes de los vecinos, rejilla */
  function imanPunto(e: any, o: any, i: number, w: number[][]): number[] | null {
    const y = yPm(o), raw = A.puntoPlano(e, y); if (!raw) return null; const R = 10 * A.metrosPorPixel(raw);
    let best: number[] | null = null, bd = R;
    for (const ob of nv().values() as any) { if (!esPoli(ob)) continue; ptsMundo(ob).forEach(([x, z], j) => { if (ob.id === o.id && j === i) return; const d = Math.hypot(x - raw.x, z - raw.z); if (d < bd) { bd = d; best = [x, z]; } }); }
    if (best) { const b: number[] = best; etq(new V3(b[0], y + 0.5, b[1]), 'en un vértice'); return b; }
    const inf = A.inferir(e, null, { y }); if (inf && inf.tipo && inf.tipo !== 'libre' && inf.tipo !== 'guia') return [inf.p.x, inf.p.z];
    A.ocultarInferencia();
    let x = raw.x, z = raw.z; const n = w.length, vec = [w[(i + n - 1) % n], w[(i + 1) % n]];
    let ax = false, az = false;
    for (const v of vec) { if (!ax && Math.abs(x - v[0]) < R) { x = v[0]; ax = true; } if (!az && Math.abs(z - v[1]) < R) { z = v[1]; az = true; } }
    if (A.AJ.ajuste) { const s = A.AJ.paso || 0.25; if (!ax) x = Math.round(x / s) * s; if (!az) z = Math.round(z / s) * s; }
    return [x, z];
  }
  function textoLados(w: number[][], i: number): string {
    const n = w.length, a = w[(i + n - 1) % n], b = w[i], c = w[(i + 1) % n];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const ang = Math.abs(Math.atan2((a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]), (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / DEG);
    return `${fmt(l1)} m · ${fmt(l2)} m · ${fmt(ang, 0)}°`;
  }
  function moverPunto(i: number, p: number[], etiqueta = 'Mover un punto'): boolean {
    const o = objPm() || (A.sel.length === 1 ? nv().get(A.sel[0].slice(1)) : null); if (!o || !esPoli(o) && !puedePuntos(o)) return false;
    const w = ptsMundo(o); if (!w[i]) return false;
    if (tb(o.tipo) === 'habitacion' && !o.datos.suelo && window.OOCuartos) return !!OOCuartos.moverEsquina(o.id, i, p);   // las paredes lo siguen
    const r = M('mover_punto', { tipo: o.tipo, datos: o.datos, i, p: [p[0], p[1]] }); if (!r) return false;
    ponerDatos(o, r.datos, etiqueta); if (pm) pintarPuntos(); return true;
  }
  function insertarPunto(lado: number, t = 0.5, p?: number[]): number {
    const o = objPm(); if (!o) return -1;
    const r = M('insertar_punto', { tipo: o.tipo, datos: o.datos, lado, t, p: p || null }); if (!r) return -1;
    ponerDatos(o, r.datos, 'Añadir un punto'); pm.sel = r.i; pintarPuntos(); pintarPanel(); return r.i;
  }
  function quitarPunto(i: number): boolean {
    const o = objPm(); if (!o) return false;
    const r = M('quitar_punto', { tipo: o.tipo, datos: o.datos, i }); if (!r) return false;
    ponerDatos(o, r.datos, 'Quitar un punto'); pm.sel = -1; pintarPuntos(); pintarPanel(); return true;
  }
  /** formas paramétricas, del tamaño y en el centro de la forma actual */
  function forma(tipo: string, op: any = {}): boolean {
    const o = objPm(); if (!o) return false;
    const nums: any = {}; for (const k of Object.keys(op)) nums[k] = +op[k] || 0;
    const r = M('forma', Object.assign(nums, { tipo: o.tipo, datos: o.datos, forma: tipo })); if (!r) return false;
    o.datos = r.datos; A.renderNuevo(o); const d = A.docActualizado(o); if (d) A.guardar([d], { etiqueta: 'Forma: ' + tipo });
    pm.sel = -1; pintarPuntos(); pintarPanel(); return true;
  }
  function pintarPanel() {
    const o = objPm(); if (!o) { panel.hidden = true; return; }
    const w = ptsMundo(o), i = pm.sel, p = w[i];
    panel.innerHTML = `<h4>Puntos (${w.length}) · ${fmt(Math.abs(areaPol(w)), 1)} m²</h4>
      ${p ? `<div class="fila"><b>Punto ${i + 1}</b><label>X <input type="number" step="0.05" data-pt="x" value="${r3(p[0])}"></label><label>Z <input type="number" step="0.05" data-pt="z" value="${r3(p[1])}"></label></div>
        <div class="fila">${A.esc(textoLados(w, i))}<button data-edf="quitar">Quitar (Supr)</button></div>` : '<p class="ayuda">Clic en un punto para elegirlo y escribir su posición.</p>'}
      <div class="fila"><button data-edf="rectangulo">Rectángulo</button><label>Ancho <input type="number" step="0.5" data-edp="ancho" placeholder="igual"></label><label>Fondo <input type="number" step="0.5" data-edp="fondo" placeholder="igual"></label></div>
      <div class="fila"><button data-edf="poligono">Polígono</button><label>lados <input type="number" min="3" max="64" data-edp="lados" value="6"></label><button data-edf="triangulo">Triángulo</button></div>
      <div class="fila"><button data-edf="estrella">Estrella</button><label>puntas <input type="number" min="3" max="32" data-edp="puntas" value="5"></label><label>interno % <input type="number" min="5" max="95" data-edp="interno" value="45"></label></div>
      <div class="fila"><button data-edf="redondear">Redondear esquinas</button><label>radio <input type="number" step="0.1" data-edp="radio" value="0.5"></label></div>
      <p class="ayuda">Arrastra un punto, o la marca blanca de un lado para moverlo entero. Imán: rejilla, vértices y ejes de los vecinos.</p>`;
    panel.hidden = false;
  }
  panel.addEventListener('change', (e: any) => {
    const k = e.target.dataset.pt; if (!k || !pm) return; const o = objPm(); const w = ptsMundo(o), p = w[pm.sel]; if (!p) return;
    const v = parseFloat(e.target.value); if (!isFinite(v)) return; moverPunto(pm.sel, k === 'x' ? [v, p[1]] : [p[0], v]); pintarPanel();
  });
  panel.addEventListener('click', (e: any) => {
    const b = e.target.closest('[data-edf]'); if (!b || !pm) return; const val = (k: string) => (panel.querySelector(`[data-edp="${k}"]`) as HTMLInputElement)?.value;
    if (b.dataset.edf === 'quitar') quitarPunto(pm.sel);
    else forma(b.dataset.edf, { ancho: val('ancho'), fondo: val('fondo'), lados: val('lados'), puntas: val('puntas'), interno: val('interno'), radio: val('radio') });
  });

  /** cualquier caja (objeto o pieza del mapa original) pasa a plataforma con puntos editables: misma huella, alto, giro y color */
  const convertible = (k: string) => { if (!k) return false; if (k[0] === 'p') { const z = A.P[+k.slice(1)]; return !!z && z.t === 0; } const o = nv().get(k.slice(1)); return !!o && !POLI.includes(tb(o.tipo)) && !['muro', 'puerta', 'ventana', 'hueco', 'escalera', 'rampa', 'baranda', 'nota', 'luz'].includes(tb(o.tipo)) && Array.isArray(o.partes) && o.partes.length === 1 && o.partes[0].f === 'b'; };   // una sola caja
  function convertir(k?: string): string | null {
    k = k || A.sel[0]; if (!k || !convertible(k)) { A.pista('Convertir en polígono: elige una caja (una losa, un bloque o una pieza del mapa).'); return null; }
    const c = cajaSel([k]); if (!c) return null; const st = A.estadoEnt(k), giro = (Math.atan2(2 * (st.q.w * st.q.y + st.q.x * st.q.z), 1 - 2 * (st.q.y * st.q.y + st.q.x * st.q.x)) / DEG);
    const cen = aMundoC(c, new V3((c.mn.x + c.mx.x) / 2, c.mn.y, (c.mn.z + c.mx.z) / 2)), w = c.mx.x - c.mn.x, dz = c.mx.z - c.mn.z, alto = Math.max(0.02, c.mx.y - c.mn.y);
    const color = k[0] === 'p' ? '#' + A.P[+k.slice(1)].c.getHexString() : (nv().get(k.slice(1)).datos.color || '#b9b4aa');
    const it = A.itemPorId('est_fundacion'), id = A.nuevoId();
    const datos = Object.assign({}, it ? it.datos : {}, { x: r3(cen.x), y: r3(cen.y), z: r3(cen.z), giroY: r3(giro), forma: 'poligono', puntos: [[-w / 2, -dz / 2], [w / 2, -dz / 2], [w / 2, dz / 2], [-w / 2, dz / 2]].map(p => p.map(r3)),
      sx: r3(w), sz: r3(dz), sy: r3(alto), elevacion: r3(alto), espesor: r3(Math.min(alto, 0.2)), color, colorSup: color, colorLat: color });
    A.guardar(A.docsBorrar([k]).concat([{ id, data: A.docNuevo(id, 'fundacion', datos) }]), { etiqueta: 'Convertir en polígono' });
    A.seleccionar(['n' + id]); entrarPuntos('n' + id); return 'n' + id;
  }

  /* ═════════════ 2b. deformar caja (Tab en un objeto que no es suelo ni techo) ═════════════
     Las 8 esquinas de su caja: arrastrar mueve una en planta, con Mayús en altura. La cuenta es del motor (op `deformar`, la misma del
     MCP: editar_vertices); el dibujo, construccion/deformar.ts. «Recto» la quita. */
  let dm: any = null;       // {id, sel}
  const NO_DEFORMA = ['puerta', 'ventana', 'hueco', 'trampilla', 'luz', 'nota', 'cota', 'vegetacion'];
  const puedeDeformar = (o: any) => !!o && !POLI.includes(tb(o.tipo)) && !NO_DEFORMA.includes(tb(o.tipo)) && !(o.datos && Array.isArray(o.datos.plantas));
  const objDm = () => (dm ? nv().get(dm.id) : null);
  function operarUno(o: any, op: any): any {
    const r = window.OOMotor ? OOMotor.operar({ mapa: '', objetos: [{ id: o.id, tipo: o.tipo, datos: o.datos, props: o.props || {}, capa: o.capa || 'General' }], operaciones: [Object.assign({ ids: [o.id] }, op)] }) : null;
    if (!r) { A.pista('Deformar necesita el motor (motor.wasm) y no cargó: recarga la página.'); return null; }
    if (!r.ok) { A.pista(r.error || 'No se pudo deformar.'); return null; }
    const c = (r.objetos || []).find((x: any) => x.id === o.id); return c && c.despues ? c.despues.datos : null;
  }
  function entrarDeformar(k?: string): boolean {
    k = k || (A.sel.length === 1 ? A.sel[0] : ''); if (!k || k[0] !== 'n') return false;
    const o = nv().get(k.slice(1)); if (!puedeDeformar(o) || !window.OODeformar) { A.pista('Deformar caja: elige un objeto añadido (muro, torre, caja, modelo…).'); return false; }
    salirPuntos(); if (paredesPts()) OOParedesPuntos.salir(); dm = { id: o.id, sel: -1 }; A.tc.detach(); pintarAviso(); pintarDm(); pintarPanelDm();
    if (window.OOAsas) OOAsas.actualizar();   // fuera las asas de los extremos del muro (asas.ts): se quedaban con el arrastre
    A.marcar(); return true;
  }
  function salirDeformar() { if (!dm) return; dm = null; limpiarAsas(); pintarLineas([]); panel.hidden = true; A.etqVivas = []; pintarAviso(); A.colocarPivote(); programar(); if (window.OOAsas) OOAsas.actualizar(); }
  const ARISTAS = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  function pintarDm(es?: any[]) {
    limpiarAsas(); const o = objDm(); if (!o) { salirDeformar(); return; }
    const e = es || OODeformar.esquinas(o);
    e.forEach((p: any, i: number) => ponerAsa({ tipo: 'vdef', i, pos: p.clone(), color: i === dm.sel ? 0xffe14d : 0x35c6ff, px: i === dm.sel ? 12 : 10, bola: true }));
    pintarLineas(ARISTAS.flatMap(([i, j]) => [[e[i].x, e[i].y, e[i].z], [e[j].x, e[j].y, e[j].z]]));
  }
  function pintarPanelDm() {
    const o = objDm(); if (!o) { panel.hidden = true; return; }
    const e = OODeformar.esquinas(o), i = dm.sel, p = e[i], hay = !!OODeformar.deformacion(o.datos);
    panel.innerHTML = `<h4>Deformar caja</h4>
      ${p ? `<div class="fila"><b>Esquina ${i}</b><label>X <input type="number" step="0.05" data-dfe="x" value="${r3(p.x)}"></label><label>Y <input type="number" step="0.05" data-dfe="y" value="${r3(p.y)}"></label><label>Z <input type="number" step="0.05" data-dfe="z" value="${r3(p.z)}"></label></div>`
        : '<p class="ayuda">Clic en una esquina para elegirla y escribir su posición.</p>'}
      <div class="fila"><button data-dfb="recto" ${hay ? '' : 'disabled'}>Recto (quitar la deformación)</button></div>
      <p class="ayuda">Arrastra una esquina para moverla en planta; con <kbd>Mayús</kbd>, en altura. Tab o Esc para salir.</p>`;
    panel.hidden = false;
  }
  function deformarA(i: number, p: any, guardar: string | null, d0?: any): boolean {
    const o = objDm(); if (!o) return false;
    const base = d0 ? Object.assign({}, o, { datos: d0 }) : o;
    const datos = operarUno(base, { op: 'deformar', esquina: i, x: r3(p.x), y: r3(p.y), z: r3(p.z) }); if (!datos) return false;
    ponerDatos(o, datos, guardar); return true;
  }
  panel.addEventListener('change', (e: any) => {
    const k = e.target.dataset.dfe; if (!k || !dm) return; const o = objDm(); const p = OODeformar.esquinas(o)[dm.sel]; if (!p) return;
    const v = parseFloat(e.target.value); if (!isFinite(v)) return; const q = p.clone(); (q as any)[k] = v;
    if (deformarA(dm.sel, q, 'Mover una esquina')) { pintarDm(); pintarPanelDm(); }
  });
  panel.addEventListener('click', (e: any) => {
    const b = e.target.closest('[data-dfb]'); if (!b || !dm) return; const o = objDm(); if (!o) return;
    const datos = operarUno(o, { op: 'deformar', quitar: true }); if (!datos) return;
    ponerDatos(o, datos, 'Quitar la deformación'); dm.sel = -1; pintarDm(); pintarPanelDm();
  });
  function moverDm(e: any) {
    const o = objDm(); if (!o) return; const a = arr;
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) < 3 && !a.movido) return; a.movido = true;
    const p0 = a.asa.pos; let q: any;
    if (e.shiftKey) { const t = puntoRecta(e, p0, new V3(0, 1, 0)); if (t == null) return; q = p0.clone(); q.y += A.AJ.ajuste ? Math.round(t / 0.05) * 0.05 : t; }
    else {
      const raw = A.puntoPlano(e, p0.y); if (!raw) return; q = new V3(raw.x, p0.y, raw.z);
      if (A.AJ.ajuste) { const s = A.AJ.paso || 0.25; q.x = p0.x + Math.round((q.x - p0.x) / s) * s; q.z = p0.z + Math.round((q.z - p0.z) / s) * s; }
    }
    if (!deformarA(a.asa.i, q, null, a.d0)) return;
    a.q = q; repintarLuego(false); pintarDm();
    etq(q.clone().add(new V3(0, 0.5, 0)), `esquina ${a.asa.i} · movida ${fmt(q.distanceTo(p0))} m${e.shiftKey ? ' en altura' : ''}`);
  }

  /* ═════════════ 3. dentro de un grupo ═════════════ */
  let gAb: any = null;    // {gid, nombre, miembros}
  E.bloqueos.push((k: string) => !!gAb && !gAb.miembros.has(k));
  function entrarGrupo(gid?: string): boolean {
    gid = gid || A.sel.map((k: string) => A.grupoDe(k)).find(Boolean); const g = gid && A.efectivos('grupos').get(gid); if (!g || !Array.isArray(g.miembros)) { A.pista('La selección no es un grupo.'); return false; }
    gAb = { gid, nombre: g.nombre || 'Grupo', miembros: new Set<string>(g.miembros) }; salirPuntos(); A.seleccionar([]); pintarAviso(); A.renderTodo();
    A.pista('Dentro del grupo: un clic elige una pieza. El grupo y las copias no se rompen.'); return true;
  }
  function salirGrupo() { if (!gAb) return; const m = [...gAb.miembros].filter((k: string) => A.existe(k)); gAb = null; pintarAviso(); A.renderTodo(); if (m.length) A.seleccionar(m); }
  E.on('col', (col: string) => { if (col === 'grupos' && gAb) { const g = A.efectivos('grupos').get(gAb.gid); if (!g) { gAb = null; pintarAviso(); } else gAb.miembros = new Set<string>(g.miembros); } });

  /* ───────────── ratón y teclado ───────────── */
  /** empieza a arrastrar el asa a; cuerpo = se agarró el objeto, no el asa (cuenta lo que se mueve el ratón) */
  function empezar(a: any, e: any, cuerpo = false) {
    e.stopImmediatePropagation(); e.preventDefault(); A.dom.style.cursor = 'grabbing';
    if (dm) { const o = objDm(); if (!o) return; arr = { asa: a, dm: true, d0: clon(o.datos), x: e.clientX, y: e.clientY }; dm.sel = a.i; pintarDm(); pintarPanelDm(); return; }
    if (pm) { const o = objPm(); arr = { asa: a, pm: true, w0: ptsMundo(o), d0: clon(o.datos), x: e.clientX, y: e.clientY }; if (a.tipo === 'vertice') { pm.sel = a.i; pintarPanel(); } return; }
    const c = cajaSel(); if (!c) return; tecleo = '';
    arr = { asa: a, c, f: foto(c.keys), movido: false, cuerpo }; ultima = null; pintarCapa();
  }
  /** en Escalar, el cuerpo de lo elegido: el asa de lado o esquina más cercana al ratón (nunca mover) */
  function asaDelCuerpo(e: any): any {
    if (!caja || pm) return null; const h = A.pickEvento(e); if (!h || !A.sel.includes(h.key)) return null;
    return asaBajo(e, (a: any) => a.tipo === 'esquina' || (a.tipo === 'cara' && a.eje !== 'y'), Infinity);
  }
  A.vistaEl.addEventListener('pointerdown', (e: any) => {
    if (e.button !== 0 || e.target !== A.dom || !asas.length || A.herramienta !== 'sel') return;
    const a = asaBajo(e); if (a) { empezar(a, e); return; }
    if (activaCaja() && !e.shiftKey) { const b = asaDelCuerpo(e); if (b) empezar(b, e, true); }
  }, true);
  /* las asas de la capa reciben el ratón directamente */
  capa.addEventListener('pointerdown', (e: any) => {
    const g = e.target.closest && e.target.closest('[data-asa]'); if (!g || e.button !== 0) return; const a = asaBajo(e) || asas[+g.dataset.asa]; if (!a) return;   // la más cercana, no la de encima
    try { capa.setPointerCapture(e.pointerId); } catch { }
    empezar(a, e);
  });
  capa.addEventListener('pointermove', (e: any) => { if (arr) return; const g = e.target.closest && e.target.closest('[data-asa]'); ponerHover(g ? asaBajo(e) || asas[+g.dataset.asa] : null); });
  capa.addEventListener('pointerout', (e: any) => { if (!arr && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-asa]'))) ponerHover(null); });
  capa.addEventListener('dblclick', (e: any) => {   // doble clic en el asa de un lado (Editar puntos): punto nuevo en medio
    const g = e.target.closest && e.target.closest('[data-asa]'); const a = g && asas[+g.dataset.asa]; if (!a || !pm || a.tipo !== 'arista') return;
    e.stopPropagation(); const o = objPm(); if (!o) return; const w = ptsMundo(o), p = w[a.i], q = w[(a.i + 1) % w.length]; insertarPunto(a.i, 0.5, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
  });
  let tCuerpo = 0;
  window.addEventListener('pointermove', (e: any) => {
    if (!arr) {
      if (asas.length && e.target === A.dom && A.herramienta === 'sel') {
        const a = asaBajo(e); ponerHover(a);
        if (a) A.dom.style.cursor = a.cursor || 'grab';
        else if (activaCaja() && Date.now() - tCuerpo > 60) { tCuerpo = Date.now(); const b = asaDelCuerpo(e); A.dom.style.cursor = b ? b.cursor || 'nwse-resize' : ''; }
      }
      return;
    }
    if (arr.dm) { moverDm(e); return; }
    if (!arr.pm) { moverCaja(e); return; }
    const o = objPm(); if (!o) return; const w = arr.w0.map((p: number[]) => p.slice()), n = w.length;
    if (Math.hypot(e.clientX - arr.x, e.clientY - arr.y) < 3 && !arr.movido) return; arr.movido = true;
    repintarLuego(true);
    if (arr.asa.tipo === 'vertice') { const p = imanPunto(e, o, arr.asa.i, w); if (!p) return; w[arr.asa.i] = p; ponerMundo(o, w, null); etq(new V3(p[0], yPm(o) + 0.6, p[1]), textoLados(w, arr.asa.i)); }
    else {   // arista entera: los dos extremos se mueven igual
      const y = yPm(o), raw = A.puntoPlano(e, y); if (!raw) return; const i = arr.asa.i, j = (i + 1) % n, m0 = arr.asa.pos;
      let dx = raw.x - m0.x, dz = raw.z - m0.z; if (A.AJ.ajuste) { const s = A.AJ.paso || 0.25; dx = Math.round(dx / s) * s; dz = Math.round(dz / s) * s; }
      w[i] = [arr.w0[i][0] + dx, arr.w0[i][1] + dz]; w[j] = [arr.w0[j][0] + dx, arr.w0[j][1] + dz]; ponerMundo(o, w, null);
      etq(new V3(raw.x, y + 0.6, raw.z), `lado ${fmt(Math.hypot(w[j][0] - w[i][0], w[j][1] - w[i][1]))} m · movido ${fmt(Math.hypot(dx, dz))} m`);
    }
    for (const a of asas) { if (a.tipo === 'vertice' && w[a.i]) a.malla.position.set(w[a.i][0], a.malla.position.y, w[a.i][1]); else if (a.tipo === 'arista') { const p = w[a.i], q = w[(a.i + 1) % n]; a.malla.position.set((p[0] + q[0]) / 2, a.malla.position.y, (p[1] + q[1]) / 2); } }
    const y = yPm(o), seg: number[][] = []; w.forEach((p: number[], i: number) => { const q = w[(i + 1) % n]; seg.push([p[0], y, p[1]], [q[0], y, q[1]]); }); pintarLineas(seg);
  }, true);
  window.addEventListener('pointerup', (e: any) => {
    if (!arr) return; const a = arr; arr = null; A.dom.style.cursor = ''; A.ocultarInferencia(); e.stopImmediatePropagation();
    if (a.dm) {   // se guarda una vez, al soltar (un paso de Deshacer)
      if (a.movido && a.q) { const o = objDm(); if (o) { o.datos = a.d0; deformarA(a.asa.i, a.q, 'Mover una esquina'); } }
      A.etqVivas = []; pintarDm(); pintarPanelDm(); return;
    }
    if (a.pm) {
      const o = objPm(); if (!o) return;
      if (a.movido) {
        const w = ptsMundo(o);
        if (a.asa.tipo === 'vertice' && tb(o.tipo) === 'habitacion' && !o.datos.suelo && window.OOCuartos) { o.datos = a.d0; A.renderNuevo(o); OOCuartos.moverEsquina(o.id, a.asa.i, w[a.asa.i]); }
        else { o.datos = a.d0; ponerMundo(o, w, a.asa.tipo === 'vertice' ? 'Mover un punto' : 'Mover un lado'); }
      }
      A.etqVivas = []; pintarPuntos(); pintarPanel(); return;
    }
    try { if (capa.hasPointerCapture(e.pointerId)) capa.releasePointerCapture(e.pointerId); } catch { }
    medida.hidden = true; hoverAsa = null;
    if (a.movido) { A.confirmarEdicion(); ultima = a.ultimo; A.colocarPivote(); }
    else A.etqVivas = [];
    programar();
  }, true);
  A.vistaEl.addEventListener('dblclick', (e: any) => {
    if (e.target !== A.dom || A.herramienta !== 'sel' || A.vista === 'caminar') return;
    if (paredesPts() || dm) return;   // en «Puntos de pared» el doble clic parte la pared (paredes_puntos.ts), aunque esté en un grupo
    if (pm) {   // doble clic en un lado: punto nuevo ahí
      const o = objPm(); const y = yPm(o), p = A.puntoPlano(e, y); if (!p) return; const w = ptsMundo(o); let best = -1, bd = 12 * A.metrosPorPixel(p), bt = 0.5;
      w.forEach((a, i) => { const b = w[(i + 1) % w.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / L2)); const d = Math.hypot(a[0] + dx * t - p.x, a[1] + dz * t - p.z); if (d < bd) { bd = d; best = i; bt = t; } });
      e.stopImmediatePropagation(); if (best >= 0) { const a = w[best], b = w[(best + 1) % w.length]; insertarPunto(best, bt, [a[0] + (b[0] - a[0]) * bt, a[1] + (b[1] - a[1]) * bt]); } return;
    }
    const h = A.pickEvento(e); if (!h) return;
    const gid = A.grupoDe(h.key);
    if (gid && !gAb) { e.stopImmediatePropagation(); entrarGrupo(gid); return; }
    if (h.key[0] === 'n' && A.sel.length <= 1) { const o = nv().get(h.key.slice(1)); if (puedePuntos(o)) { e.stopImmediatePropagation(); A.seleccionar([h.key]); entrarPuntos(h.key); } }
  }, true);
  window.addEventListener('keydown', (e: any) => {
    if (enInput()) return;
    if (e.key === 'Escape') {
      if (arr) { const a = arr; arr = null; A.dom.style.cursor = ''; if (a.pm) { const o = objPm(); if (o) { o.datos = a.d0; A.renderNuevo(o); pintarPuntos(); } } else restaurar(a.f); A.etqVivas = []; tecleo = ''; medida.hidden = true; e.stopImmediatePropagation(); programar(); return; }
      if (tecleo) { tecleo = ''; A.etqVivas = []; medida.hidden = true; A.marcar(); e.stopImmediatePropagation(); return; }
      if (pm) { salirPuntos(); e.stopImmediatePropagation(); return; }
      if (dm) { salirDeformar(); e.stopImmediatePropagation(); return; }
      if (gAb) { salirGrupo(); e.stopImmediatePropagation(); return; }
      return;
    }
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && A.herramienta === 'sel' && A.vista !== 'caminar') {
      if (pm) { salirPuntos(); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (A.sel.length === 1 && A.sel[0][0] === 'n' && puedePuntos(nv().get(A.sel[0].slice(1)))) { e.preventDefault(); e.stopImmediatePropagation(); entrarPuntos(); return; }
      if (dm) { salirDeformar(); e.preventDefault(); e.stopImmediatePropagation(); return; }
      /* en un muro, Tab es «Puntos de pared» (paredes_puntos.ts): deformarlo va por el botón del inspector */
      if (A.sel.length === 1 && A.sel[0][0] === 'n' && puedeDeformar(nv().get(A.sel[0].slice(1))) && tb(nv().get(A.sel[0].slice(1)).tipo) !== 'muro') { e.preventDefault(); e.stopImmediatePropagation(); entrarDeformar(); return; }
    }
    if (pm && (e.key === 'Delete' || e.key === 'Backspace') && pm.sel >= 0) { e.preventDefault(); e.stopImmediatePropagation(); quitarPunto(pm.sel); return; }
    if (pm && e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); salirPuntos(); return; }
    if (dm && e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); salirDeformar(); return; }
    // medida exacta tras tirar de un asa de la caja: «40», «+20», «-1,5»; con una esquina «12x8»
    if (ultima && activaCaja()) {
      if (/^[0-9.,+\-x×]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { tecleo += e.key; e.preventDefault(); e.stopImmediatePropagation(); mostrarTecleo(); return; }
      if (e.key === 'Backspace' && tecleo) { tecleo = tecleo.slice(0, -1); e.preventDefault(); e.stopImmediatePropagation(); mostrarTecleo(); return; }
      if (e.key === 'Enter' && tecleo) { e.preventDefault(); e.stopImmediatePropagation(); aplicarTecleo(); return; }
    }
  }, true);
  function mostrarTecleo() {
    const a = asas.find(h => ultima && (ultima.esquina ? h.tipo === 'esquina' && h.sx === ultima.sx && h.sz === ultima.sz : h.tipo === 'cara' && h.eje === ultima.eje && h.sg === ultima.sg));
    arr = null; medida.textContent = 'Medida: ' + tecleo + '▌ (Enter)'; medida.hidden = false;
    if (a && a.xy) { const r = A.dom.getBoundingClientRect(), rv = A.vistaEl.getBoundingClientRect(); medida.style.left = (a.xy[0] + r.left - rv.left + 18) + 'px'; medida.style.top = (a.xy[1] + r.top - rv.top - 34) + 'px'; }
  }
  function aplicarTecleo() {
    const u = ultima, t = tecleo.replace(/,/g, '.'); tecleo = ''; A.etqVivas = []; medida.hidden = true; if (!u) return;
    const ancla = (sg: number, alt: boolean): 'min' | 'centro' | 'max' => alt ? 'centro' : sg > 0 ? 'min' : 'max';
    if (u.esquina) { const [a, b] = t.split(/[x×]/).map(parseFloat); if (isFinite(a)) exacto('x', a, ancla(u.sx, u.alt), /^[+-]/.test(t)); if (isFinite(b)) exacto('z', b, ancla(u.sz, u.alt), /^[+-]/.test(t.split(/[x×]/)[1] || '')); }
    else { const v = parseFloat(t); if (isFinite(v)) exacto(u.eje, v, ancla(u.sg, u.alt), /^[+-]/.test(t)); }
  }

  /* ───────────── inspector: «Tamaño» (escala por lado) y botones de los modos ───────────── */
  const anclas: any = { x: 'min', y: 'min', z: 'min' };
  E.on('panel', () => {
    const c = document.querySelector('#objCuerpo [data-scope="sel"]') || document.querySelector('#objCuerpo'); if (!c || !A.sel.length) return;
    const cj = cajaSel(); if (!cj) return; const L = cj.mx.clone().sub(cj.mn);
    const o1 = A.sel.length === 1 && A.sel[0][0] === 'n' ? nv().get(A.sel[0].slice(1)) : null, g = A.sel.map((k: string) => A.grupoDe(k)).find(Boolean);
    const sel = (a: string) => `<select data-edan="${a}" aria-label="Ancla">${[['min', a === 'y' ? 'abajo' : a === 'x' ? 'izq.' : 'atrás'], ['centro', 'centro'], ['max', a === 'y' ? 'arriba' : a === 'x' ? 'der.' : 'delante']].map(([k, n]) => `<option value="${k}"${anclas[a] === k ? ' selected' : ''}>fijo ${n}</option>`).join('')}</select>`;
    const campo = (a: string) => `<label class="campo"><span>${nombreEje(a)} (m)</span><input type="text" inputmode="decimal" data-edt="${a}" value="${fmt((L as any)[a])}" title="Escribe la medida (40) o súmale (+20)">${sel(a)}</label>`;
    let html = `<details class="sec" open data-sec="tamano-lado"><summary>Tamaño por lado</summary><p class="ayuda">${A.sel.length > 1 ? A.sel.length + ' cosas a la vez. ' : ''}Escribe la medida o «+20»: el lado marcado como fijo no se mueve. En la vista, modo Escalar (K): asas en caras y esquinas (Alt: desde el centro, Mayús: proporcional).</p>
      <div class="campos">${campo('x')}${campo('y')}${campo('z')}</div><div class="fila">`;
    if (puedePuntos(o1)) html += `<button data-edb="puntos" title="Tab">Editar puntos (Tab)</button>`;
    else if (puedeDeformar(o1)) html += `<button data-edb="deformar" title="Mover las esquinas de su caja, también en altura">Deformar caja${tb(o1.tipo) === 'muro' ? '' : ' (Tab)'}</button>`;
    else if (A.sel.length === 1 && convertible(A.sel[0])) html += `<button data-edb="convertir" title="Pasa a una plataforma con puntos: mover esquinas, añadir puntos, estrella…">Convertir en polígono</button>`;
    if (g && !gAb) html += `<button data-edb="entrar" title="Doble clic">Entrar al grupo</button><button data-a="ctx-desagrupar">Desagrupar</button>`;
    if (gAb) html += `<button data-edb="salir-grupo">Salir del grupo</button>`;
    html += `</div></details>`;
    const div = document.createElement('div'); div.innerHTML = html; c.insertBefore(div.firstElementChild!, c.firstChild);
  });
  document.addEventListener('change', (e: any) => {
    const el = e.target; if (!el?.dataset) return;
    if (el.dataset.edan) { anclas[el.dataset.edan] = el.value; return; }
    const a = el.dataset.edt; if (!a) return; const t = String(el.value).trim().replace(',', '.'), v = parseFloat(t); if (!isFinite(v)) return;
    exacto(a, v, anclas[a], /^[+-]/.test(t)); A.renderPanel();
  });
  document.addEventListener('click', (e: any) => {
    const b = e.target.closest && e.target.closest('[data-edb]'); if (!b) return;
    if (b.dataset.edb === 'deformar') { entrarDeformar(); return; }
    if (b.dataset.edb === 'puntos') entrarPuntos(); else if (b.dataset.edb === 'convertir') convertir(); else if (b.dataset.edb === 'entrar') entrarGrupo(); else if (b.dataset.edb === 'salir-grupo') salirGrupo();
  });

  /* ───────────── refresco ───────────── */
  let tRef = 0;
  function programar() { if (tRef) return; tRef = window.setTimeout(() => { tRef = 0; refrescar(); }, 0); }
  function refrescar() {
    if (arr) return;
    if (pm) { const o = objPm(); if (!o || A.sel.length !== 1 || A.sel[0] !== 'n' + pm.id || A.herramienta !== 'sel') { salirPuntos(); return; } pintarPuntos(); return; }
    if (dm) { const o = objDm(); if (!o || A.sel.length !== 1 || A.sel[0] !== 'n' + dm.id || A.herramienta !== 'sel') { salirDeformar(); return; } pintarDm(); return; }
    pintarCaja();
  }
  ['seleccion', 'recompute', 'herramienta', 'vista', 'gizmo'].forEach(ev => E.on(ev, programar));
  /* lo que se dibuja tarde (un modelo GLB que se vuelve a cargar con su tamaño nuevo) mueve la caja sin avisar: las asas la siguen */
  let firma = '';
  setInterval(() => {
    if (arr || !caja || document.hidden) return;
    let f = ''; for (const k of caja.keys) { const b = A.cajaEntidad(k); if (b) f += b.min.toArray().concat(b.max.toArray()).map((v: number) => v.toFixed(3)).join(',') + ';'; }
    if (firma && f !== firma) programar(); firma = f;
  }, 300);
  E.on('seleccion', () => { firma = ''; });

  window.OOEdicion = {
    escalar, exacto, /** caja de la selección: mn y mx en sus ejes (los del objeto si es uno) y, para comparar entre cambios, mundo = mn/mx + origen si no está girado */
    cajaSel: () => { const c = cajaSel(); if (!c) return null; const g = Math.abs(c.q.w) > 0.99999; return { mn: c.mn.toArray().map(r3), mx: c.mx.toArray().map(r3), o: c.O.toArray().map(r3), mundo: g ? { mn: c.mn.clone().add(c.O).toArray().map(r3), mx: c.mx.clone().add(c.O).toArray().map(r3) } : null }; }, refrescar: programar,
    /** el gizmo de escalar lo lleva la caja (editor.ts no engancha el suyo) */
    tomaGizmo: () => activaCaja() || !!pm || !!dm || paredesPts(), tapaAsas: () => !!pm || !!dm || activaCaja() || paredesPts(),
    entrarDeformar, salirDeformar, puedeDeformar: (k: string) => !!k && k[0] === 'n' && puedeDeformar(nv().get(k.slice(1))),
    esquinas: () => { const o = objDm(); return o ? OODeformar.esquinas(o).map((p: any) => p.toArray().map(r3)) : null; },
    moverEsquina: (i: number, p: number[]) => (dm ? deformarA(i, new V3(p[0], p[1], p[2]), 'Mover una esquina') && (pintarDm(), true) : false),
    convertir, convertible, entrarPuntos, salirPuntos, puntos: () => { const o = objPm(); return o ? ptsMundo(o).map(p => p.map(r3)) : null; }, moverPunto, insertarPunto, quitarPunto, forma,
    elegirPunto: (i: number) => { if (pm) { pm.sel = i; pintarPuntos(); pintarPanel(); } },
    entrarGrupo, salirGrupo, get grupoAbierto() { return gAb ? gAb.gid : null; }, dentroDeGrupo: (k: string) => !!gAb && gAb.miembros.has(k),
    modo: () => (pm ? 'puntos' : dm ? 'deformar' : gAb ? 'grupo' : caja ? 'escalar' : ''), asas: () => asas.map(a => ({ tipo: a.tipo, eje: a.eje, sg: a.sg, sx: a.sx, sz: a.sz, i: a.i, pos: a.pos.toArray().map(r3), visible: a.visible !== false })),
  };
})();
