/* Puertas que se mueven solas, trampillas y sótanos.
   - Puertas «móviles» (garaje enrollable, seccional y basculante; corrediza, de granero y de bolsillo): en Caminar se abren con E o,
     si tienen «Se abre sola», al acercarse a menos de 2,5 m, con su animación (las lamas suben, los paneles corren por la guía, la hoja
     se desliza…). No giran como una puerta normal: catalogo.ts dibuja cada estado con o.aperturaViva (0 cerrada … 90 abierta) y aquí
     solo se reescriben sus piezas (A.animarNuevo), sin rehacer el mapa. «Se abre sola»: datos.auto = 'si' | 'no' | '' (según el tipo).
   - Trampilla (tipo «trampilla»): un marco en el piso con su hoja de bisagra y, si se quiere, una escalerilla hacia abajo. Abre su hueco en
     la losa que tiene debajo igual que las escaleras (escaleras.ts → abreHueco). «Puerta de sótano»: dos hojas inclinadas sobre un murete.
   - Escalera al sótano: clic donde llega arriba y clic hacia donde baja; pone la escalera (y, si se pide, el piso del sótano). El piso de
     arriba se abre solo.
   API: OOPuertasAuto.partesTrampilla(e, col, o), maneja(o), alternar(o, abrir?), abierta(o), abiertas(), paso(dt, pos), crearTrampilla(d),
   crearSotano(arriba, dir, opts). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api, T = A.THREE, tb = A.tipoBase, r3 = A.r3, DEG = Math.PI / 180, OO = window.OO;
  const MOVILES = new Set(['persiana', 'seccional', 'basculante', 'corrediza', 'granero', 'bolsillo']);
  const SOLAS = new Set(['persiana', 'seccional', 'basculante', 'corrediza']);   /* «según el tipo»: garaje y corredizas, sí */
  const VEL: Record<string, number> = { persiana: 0.35, seccional: 0.45, basculante: 0.5, corrediza: 1.2, granero: 1.0, bolsillo: 1.2, trampilla: 0.9 };
  const CERCA = 2.5;

  const maneja = (o?) => !!o && ((tb(o.tipo) === 'puerta' && MOVILES.has(o.datos.estilo) && !o.datos.modelo) || tb(o.tipo) === 'trampilla');
  const sola = (o?) => tb(o.tipo) === 'puerta' && (o.datos.auto === 'si' || (o.datos.auto !== 'no' && SOLAS.has(o.datos.estilo)));
  /* estado de cada una: f actual y objetivo (0..1), y si alguien la abrió o cerró a mano (entonces no se mueve sola hasta alejarse) */
  const est = new Map<string, { f: number; obj: number; mano: boolean }>();
  const base = (o?) => Math.max(0, Math.min(1, (+o.datos.apertura || 0) / 90));
  function estado(o?) { let s = est.get(o.id); if (!s) { s = { f: base(o), obj: base(o), mano: false }; est.set(o.id, s); } return s; }
  function pintar(o?, f?) { o.aperturaViva = f * 90; if (!A.animarNuevo(o)) A.renderNuevo(o); }
  function alternar(o?, abrir?) {
    if (!maneja(o)) return false; const s = estado(o);
    if (abrir == null) abrir = s.obj < 0.5;
    s.obj = abrir ? 1 : 0; s.mano = true; A.marcar(); return true;
  }
  const abierta = (o?) => !!o && est.has(o.id) && est.get(o.id).f > 0.6;
  const abiertas = () => [...est.entries()].filter(([, s]) => s.f > 0.6).map(([id]) => 'n' + id);
  const centro = (o?) => new T.Vector3(+o.datos.x || 0, +o.datos.y || 0, +o.datos.z || 0);
  /* cada fotograma de Caminar (caminar_pro.ts): las «solas» miran si hay alguien cerca; todas avanzan hacia su objetivo */
  function paso(dt?, pos?) {
    let mov = false;
    for (const o of E.nuevos().values()) {
      if (!maneja(o)) continue;
      if (sola(o) && pos) {
        const c = centro(o), cerca = Math.hypot(pos.x - c.x, pos.z - c.z) < CERCA && pos.y > c.y - 0.5 && pos.y < c.y + (+o.datos.sy || 2.2) + 1.5;
        const s = estado(o);
        if (!s.mano) s.obj = cerca ? 1 : 0; else if (!cerca && s.obj === 1) s.mano = false; /* tras abrirla a mano, al alejarse vuelve a lo automático */
      }
    }
    for (const [id, s] of est) {
      if (s.f === s.obj) continue; const o = E.nuevos().get(id); if (!o) { est.delete(id); continue; }
      const v = (VEL[tb(o.tipo) === 'trampilla' ? 'trampilla' : o.datos.estilo] || 1) * dt;
      s.f = Math.abs(s.obj - s.f) <= v ? s.obj : s.f + Math.sign(s.obj - s.f) * v;
      pintar(o, s.f); mov = true;
    }
    return mov;
  }
  /* al salir de Caminar todo vuelve a como está guardado */
  function reiniciar() { for (const [id] of est) { const o = E.nuevos().get(id); if (o && o.aperturaViva != null) { delete o.aperturaViva; A.renderNuevo(o); } } est.clear(); }
  let vistaAntes = A.vista;
  E.on('render', () => { if (vistaAntes === 'caminar' && A.vista !== 'caminar') reiniciar(); vistaAntes = A.vista; });
  E.on('mapa', () => est.clear());

  /* ---------- trampillas ---------- */
  const B = (x, y, z, sx, sy, sz, c, o?) => OO.B(x, y, z, sx, sy, sz, c, o);
  function partesTrampilla(e?, col?, o?) {
    const w = Math.max(0.3, +e.sx || 0.9), l = Math.max(0.3, +e.sz || 0.9), a = w / 2, b = l / 2, k = 0.06, hoja = e.hoja || '#7a5a3c', marco = col || '#55595e';
    const ap = (o && o.aperturaViva != null ? +o.aperturaViva : +e.apertura || 0) * DEG, th = Math.max(0, Math.min(115 * DEG, ap));
    const out = [];
    if (e.modeloTrampilla === 'sotano') { /* murete de 35 cm y dos hojas inclinadas que se abren hacia fuera sobre su bisagra exterior */
      const hc = 0.35, sube = 0.3, L = Math.hypot(a, sube), phi = Math.atan2(sube, a), t = 0.04, hl = L / 2;
      out.push(B(0, hc / 2, -b - k / 2, w + 2 * k, hc, k, marco), B(0, hc / 2, b + k / 2, w + 2 * k, hc, k, marco), B(-a - k / 2, hc / 2, 0, k, hc, l, marco), B(a + k / 2, hc / 2, 0, k, hc, l, marco));
      for (const sg of [1, -1]) { /* sg = 1 la de la derecha (+x) */
        const al = sg > 0 ? Math.PI - phi - th : phi + th, hx = sg * a, cx = hx + hl * Math.cos(al), cy = hc + hl * Math.sin(al), rz = sg > 0 ? al - Math.PI : al;
        out.push(B(cx, cy, 0, L, t, l, hoja, { r: [0, 0, rz] }));
        const mx = hx + (hl * 1.6) * Math.cos(al), my = hc + (hl * 1.6) * Math.sin(al) + t / 2 + 0.02 * Math.cos(rz);
        out.push(B(mx, my, 0, 0.03, 0.03, 0.2, '#2b2b2b', { r: [0, 0, rz] }));
      }
      return out;
    }
    /* marco a ras del piso, hoja con bisagra en el borde −z que se levanta hacia +y */
    out.push(B(0, 0.01, -b - k / 2, w + 2 * k, 0.02, k, marco), B(0, 0.01, b + k / 2, w + 2 * k, 0.02, k, marco), B(-a - k / 2, 0.01, 0, k, 0.02, l, marco), B(a + k / 2, 0.01, 0, k, 0.02, l, marco));
    const t = 0.04, y0 = -t / 2 + 0.015, s = Math.sin(th), c = Math.cos(th);
    out.push(B(0, y0 + b * s, -b + b * c, w - 0.01, t, l - 0.01, hoja, { r: [-th, 0, 0] }));
    for (const u of [-0.3, 0.3]) out.push(B(u * w, y0 + b * s + (t / 2 + 0.006) * c, -b + b * c - (t / 2 + 0.006) * s, 0.06, 0.012, l - 0.08, oscuro(hoja), { r: [-th, 0, 0] })); /* listones */
    const ra = 0.8 * l; out.push(B(0, y0 + ra * s + (t / 2 + 0.012) * c, -b + ra * c - (t / 2 + 0.012) * s, 0.14, 0.02, 0.03, '#2b2b2b', { r: [-th, 0, 0] })); /* tirador */
    if (e.modeloTrampilla !== 'lisa') { /* escalerilla de mano hacia abajo, pegada al borde de la bisagra */
      const fondo = Math.max(0.5, +e.fondo || 2.6), zl = -b + 0.12, sep = Math.min(0.45, w - 0.2) / 2;
      for (const sg of [-1, 1]) out.push(B(sg * sep, -fondo / 2, zl, 0.045, fondo, 0.045, '#8a9096'));
      for (let y = -0.25; y > -fondo + 0.05; y -= 0.28) out.push(B(0, y, zl, sep * 2, 0.03, 0.03, '#8a9096'));
    }
    return out;
  }
  function oscuro(h?) { const c = new T.Color(h); c.multiplyScalar(0.8); return '#' + c.getHexString(); }

  function crearTrampilla(d?) { return A.crearNuevo('trampilla', Object.assign({ giroY: 0, sx: 0.9, sz: 0.9, apertura: 0, fondo: 2.6, color: '#55595e', hoja: '#7a5a3c', modeloTrampilla: '' }, d), { props: { nombre: d && d.modeloTrampilla === 'sotano' ? 'Puerta de sótano' : 'Trampilla' } }, { etiqueta: 'Poner trampilla' }); }

  /* ---------- herramientas ---------- */
  A.ICON.trampilla = '<rect x="4" y="9" width="16" height="10" rx="1"/><path d="M4 9l5-5h11v5"/><path d="M10 13v4M14 13v4"/>';
  A.ICON.sotano = '<path d="M3 8h18"/><path d="M6 8l4 5h4l4 5"/><path d="M3 21h18"/>';
  const PT = { modeloTrampilla: '', sx: 0.9, sz: 0.9 };
  const PS = { alto: 2.8, ancho: 1.0, piso: true };
  A.params.trampilla = PT; A.params.sotano = PS;
  const losaDe = (h?) => { if (!h || !h.key || h.key[0] !== 'n' || h.normal.y < 0.6) return null; const o = E.nuevos().get(h.key.slice(1)); return o && tb(o.tipo) === 'habitacion' ? o : null; };
  E.agregarHerramientaPropia('trampilla', {
    n: 'Trampilla', ic: 'trampilla',
    pista: 'Clic sobre un piso: pone la trampilla y abre su hueco. Fuera de los pisos (en el suelo) también se puede, sin hueco. La «Puerta de sótano» va con dos hojas inclinadas.',
    up: (e?, mov?) => {
      if (mov > 6) return; const h = A.pickEvento(e); if (!h || h.normal.y < 0.6) { A.pista('Haz clic sobre un piso o el suelo.'); return; }
      const p = h.point, cam = A.camP ? A.camP.position : null; /* la bisagra queda del lado de la cámara: se abre hacia quien la pone */
      const giro = cam ? Math.round(Math.atan2(-(p.z - cam.z), p.x - cam.x) / DEG / 90) * 90 + 90 : 0;
      const id = crearTrampilla({ x: r3(p.x), y: r3(p.y), z: r3(p.z), giroY: giro, modeloTrampilla: PT.modeloTrampilla, sx: PT.sx, sz: PT.sz });
      if (id) { A.seleccionar(['n' + id]); A.pista(losaDe(h) ? 'Trampilla puesta; el piso ya tiene su hueco.' : 'Trampilla puesta.'); }
    },
    panel: () => `<div class="campos"><label class="campo ancho"><span>Tipo</span><select data-pa="modeloTrampilla">${(window.OOCartel ? OOCartel.OPCIONES.modeloTrampilla : [['', 'Trampilla']]).map(([v, n]) => `<option value="${v}"${PT.modeloTrampilla === v ? ' selected' : ''}>${A.esc(n)}</option>`).join('')}</select></label>
      <label class="campo"><span>Ancho (m)</span><input type="number" step="0.05" min="0.3" data-pa="sx" value="${PT.sx}"></label><label class="campo"><span>Largo (m)</span><input type="number" step="0.05" min="0.3" data-pa="sz" value="${PT.sz}"></label></div>`
  });
  /* escalera al sótano: primer clic donde llega arriba, segundo hacia donde baja */
  let arriba = null;
  E.agregarHerramientaPropia('sotano', {
    n: 'Escalera al sótano', ic: 'sotano',
    pista: 'Clic donde la escalera llega arriba (en el piso) y otro clic hacia donde baja. Abre el hueco del piso y, si está marcado, pone el piso del sótano.',
    up: (e?, mov?) => {
      if (mov > 6) return; const h = A.pickEvento(e);
      if (!arriba) { if (!h || h.normal.y < 0.6) { A.pista('Haz clic sobre un piso o el suelo, donde la escalera llega arriba.'); return; } arriba = h.point.clone(); A.pista('Ahora clic hacia donde baja.'); return; }
      const p = (h && h.point) || A.puntoPlano(e, arriba.y); const a = arriba; arriba = null; if (!p) return;
      const dir = Math.atan2(-(p.z - a.z), p.x - a.x) / DEG;
      crearSotano([a.x, a.y, a.z], dir, PS);
    },
    fin: () => { arriba = null; },
    panel: () => `<div class="campos"><label class="campo"><span>Profundidad (m)</span><input type="number" step="0.05" min="1" data-pa="alto" value="${PS.alto}"></label><label class="campo"><span>Ancho (m)</span><input type="number" step="0.05" min="0.6" data-pa="ancho" value="${PS.ancho}"></label>
      <label class="chk" style="grid-column:1/-1"><input type="checkbox" data-pa="piso"${PS.piso ? ' checked' : ''}> Poner también el piso del sótano</label></div>`
  });
  /* dir: grados hacia donde BAJA (0 = +X). La escalera sube en sentido contrario y su último escalón queda en «arriba». */
  function crearSotano(ar?, dir?, opts?) {
    const OE = window.OOEscaleras; if (!OE) { A.pista('Las escaleras no están disponibles.'); return null; }
    const alto = Math.max(1, +opts.alto || 2.8), y0 = r3(ar[1] - alto), sube = (dir + 180) % 360;
    const d: any = OE.normalizar(Object.assign({}, OE.params, { forma: 'recta', ancho: Math.max(0.6, +opts.ancho || 1), alto, y: y0, giroY: r3(sube), barandas: 'ninguna' }));
    const g = sube * DEG, L = +d.sx || alto * 1.5, pie = [ar[0] - Math.cos(g) * L, ar[2] + Math.sin(g) * L];
    OE.conPie(d, pie);
    const lista: any[] = [], ids: string[] = [];
    const nuevo = (tipo: string, datos: any, nombre: string) => { const id = A.nuevoId() + 's' + lista.length; ids.push(id); lista.push({ id, data: A.docNuevo(id, tipo, datos, { props: { nombre } }) }); };
    nuevo('escalera', d, 'Escalera al sótano');
    if (opts.piso !== false) { /* piso del sótano: la huella de la escalera y 2 m más delante del pie, 1 m a cada lado */
      const ux = Math.cos(g), uz = -Math.sin(g), vx = -uz, vz = ux, W = d.ancho / 2 + 1;
      const esq = [[-2, -W], [L, -W], [L, W], [-2, W]].map(([u, v]) => [pie[0] + ux * u + vx * v, pie[1] + uz * u + vz * v]);
      const cx = esq.reduce((s, q) => s + q[0], 0) / 4, cz = esq.reduce((s, q) => s + q[1], 0) / 4, pts = esq.map((q) => [r3(q[0] - cx), r3(q[1] - cz)]);
      const xs = esq.map((q) => q[0]), zs = esq.map((q) => q[1]);
      nuevo('habitacion', { x: r3(cx), z: r3(cz), y: y0, giroY: 0, puntos: pts, sx: r3(Math.max(...xs) - Math.min(...xs)), sz: r3(Math.max(...zs) - Math.min(...zs)), area: r3(A.areaPol(pts)), grosor: 0.03, sy: 0.03, alto: alto, color: '#9c968b' }, 'Piso del sótano');
    }
    A.guardar(lista, { etiqueta: 'Escalera al sótano' });
    A.seleccionar(['n' + ids[0]]); A.pista('Escalera al sótano puesta: baja ' + A.fmt(alto) + ' m. El piso de arriba se abre solo.');
    return ids;
  }
  E.agregarHerramienta('construir', { h: 'trampilla', n: 'Trampilla', nota: 'Trampilla en el piso con escalerilla; abre su hueco.' });
  E.agregarHerramienta('construir', { h: 'trampilla', n: 'Puerta de sótano', modeloTrampilla: 'sotano', nota: 'Dos hojas inclinadas sobre un murete, como las de los sótanos por fuera.' });
  E.agregarHerramienta('construir', { h: 'sotano', n: 'Escalera al sótano' });
  document.addEventListener('change', (e?) => {
    const el = e.target; if (!el || !el.dataset || !el.dataset.pa) return; const k = el.dataset.pa;
    const P: any = A.herramienta === 'sotano' ? PS : PT;
    if (el.type === 'checkbox') P[k] = el.checked; else if (el.type === 'number') { const v = parseFloat(el.value); if (isFinite(v)) P[k] = v; } else P[k] = el.value;
  });

  window.OOPuertasAuto = { partesTrampilla, maneja, sola, alternar, abierta, abiertas, paso, crearTrampilla, crearSotano, MOVILES };
})();
