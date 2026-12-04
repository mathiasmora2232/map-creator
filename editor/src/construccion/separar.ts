/* Editor del mapa: «Separar en piezas» un modelo del asistente (una casa hecha como un solo asset).
   Lo que parece pared, piso o techo pasa a ser pared, piso y techo de verdad, cada uno por separado; lo demás queda junto en un modelo
   «Resto de…». Se hace en un paso de deshacer y el asset original no cambia. Solo modelos que guardan sus piezas.
   API: OOSeparar.clasificar(pieza) → 'muro' | 'habitacion' | 'techo' | null, OOSeparar.separar(idObjeto). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, r3 = A.r3, DEG = A.DEG;
  const num = (v?, d = 0) => (isFinite(+v) ? +v : d);
  function clasificar(p?) {
    if (p.forma !== 'caja' || (p.giro && (Math.abs(num(p.giro[0])) > 0.5 || Math.abs(num(p.giro[2])) > 0.5)) || num(p.opacidad, 1) < 0.95) return null;
    const [w, h, d] = p.tamano, fino = Math.min(w, d), largo = Math.max(w, d), n = String(p.nombre || '').toLowerCase();
    if (/puerta|ventana|marco|vidrio/.test(n)) return null;
    if (h >= 1.8 && fino <= 0.5 && largo >= 0.8 && largo / fino >= 3) return 'muro';
    if (h <= 0.5 && w >= 1.5 && d >= 1.5) return /techo|tejado|cubierta/.test(n) || (p.centro[1] - h / 2 > 1.8 && !/piso|losa|suelo/.test(n)) ? 'techo' : 'habitacion';
    return null;
  }
  const docAsset = (o?) => { const c = A.efectivos('assets'); return String(o.tipo).startsWith('modelo:') && c ? c.get(String(o.tipo).slice(7)) : null; };
  /* caja del modelo (m): la misma con la que se centró el GLB */
  function cajaDe(ps?) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], T = A.THREE, v = new T.Vector3();
    for (const p of ps) { const g = p.giro || [0, 0, 0], e = new T.Euler(num(g[0]) * DEG, num(g[1]) * DEG, num(g[2]) * DEG);
      for (let i = 0; i < 8; i++) { v.set((i & 1 ? 1 : -1) * p.tamano[0] / 2, (i & 2 ? 1 : -1) * p.tamano[1] / 2, (i & 4 ? 1 : -1) * p.tamano[2] / 2).applyEuler(e); [v.x, v.y, v.z].forEach((c, k) => { lo[k] = Math.min(lo[k], p.centro[k] + c); hi[k] = Math.max(hi[k], p.centro[k] + c); }); } }
    return { lo, hi };
  }
  async function api(ruta: string, body?: any) {
    const r = await fetch(ruta, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Error ' + r.status); return j;
  }
  async function separar(id?) {
    const o = E.nuevos().get(id); if (!o) return null; const doc = docAsset(o); if (!doc || !doc.biblioteca) throw new Error('Este modelo no guarda sus piezas.');
    const r = await api('/api/biblioteca/assets/' + doc.biblioteca + '/piezas'), ps: any[] = r.piezas || [];
    const con = ps.map((p) => [p, clasificar(p)]), buenas = con.filter((x) => x[1]), resto = con.filter((x) => !x[1]).map((x) => x[0]);
    if (!buenas.length) throw new Error('No hay paredes, pisos ni techos que separar en este modelo.');
    const B = cajaDe(ps), d = o.datos, d0 = [0, 1, 2].map((k) => B.hi[k] - B.lo[k] || 1), f = [num(d.sx, d0[0]) / d0[0], num(d.sy, d0[1]) / d0[1], num(d.sz, d0[2]) / d0[2]];
    if (Math.abs(f[0] / f[2] - 1) > 0.02) throw new Error('El modelo está estirado: ponle la misma escala en X y Z antes de separarlo.');
    const g = num(d.giroY) * DEG, cg = Math.cos(g), sg = Math.sin(g), yBase = num(d.y) - (d.origen === 'centro' ? num(d.sy) / 2 : 0);
    const centro = (p?) => { const x = (p.centro[0] - (B.lo[0] + B.hi[0]) / 2) * f[0], z = (p.centro[2] - (B.lo[2] + B.hi[2]) / 2) * f[2]; return [r3(num(d.x) + x * cg + z * sg), r3(yBase + (p.centro[1] - B.lo[1]) * f[1]), r3(num(d.z) - x * sg + z * cg)]; };
    const lista: any[] = [], ids: string[] = []; let k = 0; const props = (n?) => ({ props: Object.assign({}, o.props && o.props.ia ? { ia: true } : {}, { nombre: String(n).slice(0, 80) }), capa: o.capa });
    const nuevo = (tipo?, datos?, n?) => { const nid = A.nuevoId() + 's' + (k++); ids.push('n' + nid); lista.push({ id: nid, data: A.docNuevo(nid, tipo, datos, props(n)) }); };
    for (const [p, tipo] of buenas) {
      const c = centro(p), w = p.tamano[0] * f[0], h = p.tamano[1] * f[1], dd = p.tamano[2] * f[2], gy = num(d.giroY) + num(p.giro && p.giro[1]), color = typeof p.color === 'string' ? p.color : '#d8d4cc';
      if (tipo === 'muro') { const gira = dd > w; nuevo('muro', { x: c[0], y: r3(c[1] - h / 2), z: c[2], sx: r3(Math.max(w, dd)), sy: r3(h), sz: r3(Math.min(w, dd)), giroY: r3(gy + (gira ? 90 : 0)), material: 'pintura', color }, p.nombre || 'Pared'); }
      else { const y = tipo === 'habitacion' ? c[1] - h / 2 - 0.012 : c[1] - h / 2; nuevo(tipo, Object.assign({ x: c[0], y: r3(y), z: c[2], giroY: r3(gy), puntos: [[-w / 2, -dd / 2], [w / 2, -dd / 2], [w / 2, dd / 2], [-w / 2, dd / 2]].map((q) => q.map(r3)), grosor: r3(h), sx: r3(w), sy: r3(h), sz: r3(dd), color }, tipo === 'habitacion' ? { alto: 2.6, suelo: true } : {}), p.nombre || (tipo === 'techo' ? 'Techo' : 'Piso')); }
    }
    if (resto.length) {
      const nombre = ('Resto de ' + (doc.nombre || 'modelo')).slice(0, 80), j = await api('/api/biblioteca/modelos', { nombre, piezas: resto, proyecto: new URLSearchParams(location.search).get('p'), categoria: 'general', etiquetas: ['separado'] });
      const R = cajaDe(resto), c = centro({ centro: [0, 1, 2].map((i) => (R.lo[i] + R.hi[i]) / 2) }), t = [0, 1, 2].map((i) => r3((R.hi[i] - R.lo[i]) * f[i]));
      nuevo(j.proyecto.tipo_para_colocar, { x: c[0], y: r3(c[1] - t[1] / 2), z: c[2], giroY: num(d.giroY), origen: 'base', sx: t[0], sy: t[1], sz: t[2] }, nombre);
    }
    if (!E.nuevos().get(id)) return null; /* lo borraron mientras tanto */
    A.seleccionar([]); A.guardar(lista.concat([{ id: o.docId, data: null }]), { etiqueta: 'Separar en piezas' });
    return { piezas: buenas.length, resto: resto.length, ids };
  }
  E.on('panel', () => {
    if (A.sel.length !== 1 || A.sel[0][0] !== 'n') return; const o = E.nuevos().get(A.sel[0].slice(1)); if (!o) return; const doc = docAsset(o); if (!doc || !doc.biblioteca) return;
    const c = document.querySelector('#objCuerpo [data-scope="sel"]'); if (!c) return;
    const s = document.createElement('div'); s.className = 'fila'; s.innerHTML = '<button data-separar="1" title="Paredes, pisos y techos pasan a editarse por separado">Separar en piezas</button>'; c.appendChild(s);
  });
  document.addEventListener('click', async (e?) => {
    const b = e.target.closest && e.target.closest('[data-separar]'); if (!b || A.sel.length !== 1) return; b.disabled = true;
    try { const r = await separar(A.sel[0].slice(1)); if (r) A.pista(r.piezas + ' piezas separadas' + (r.resto ? '; lo demás (' + r.resto + ') quedó en un modelo aparte.' : '.')); }
    catch (err) { A.pista(err.message); } b.disabled = false;
  });
  window.OOSeparar = { clasificar, separar };
})();
