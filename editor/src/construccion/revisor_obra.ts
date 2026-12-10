/* Revisor de la construcción (window.OORevisorObra): avisos deterministas de lo que se nota al caminar.
   - Huecos entre piezas que deberían tocarse, bordes con caída sin baranda, cosas flotando y cosas atravesadas: las cuentas van en Rust
     (nucleo/src/revisor.rs, por el motor WASM). Aquí se arman las piezas tal como se dibujan (prismas: planta + alturas) y se clasifican.
     Si el motor no cargó, esa parte avisa que no está y sigue con la otra.
   - Pasos bloqueados: en cada puerta, vano y arco se lanzan rayos de un lado al otro con la MISMA colisión de Caminar (A.pickRayo con
     todo: true); si algo corta el paso (una pared que no se abrió, una caja invisible, un objeto metido en el vano) se dice qué es.
   Construir → «Revisar construcción» los muestra en una lista (clic: ir y seleccionar) y con etiquetas en la vista. El asistente los
   recibe en revisar_mapa y al construir (`obra`).
   API: revisar({ ids? }) → { avisos: [{ clase, texto, ids, p }], motor: bool, piezas: n, ms }; piezas() (para pruebas). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, DEG = A.DEG, tb = A.tipoBase, nv = () => E.nuevos();

  const SALTA = new Set(['puerta', 'ventana', 'hueco', 'trampilla', 'nota', 'luz', 'cartel', 'calle', 'suelo', 'guia', 'texto', 'medida', 'zona']);
  /* cosas que van en alto o colgadas a propósito: no «flotan» */
  const EN_ALTO = /\b(?:l[aá]mpara|luminaria|aplique|candelabro|ara[ñn]a|cuadro|espejo|bandera|estandarte|antorcha|cartel|letrero|se[ñn]al|reloj|ventilador|colgante|estante de pared|repisa|c[aá]mara|altavoz|parlante|foco|reflector|farol|pájaro|ave|nube|dron|globo)\b/i;
  const nombreDe = (o: any) => (o.props && o.props.nombre) || o.datos.nombre || A.nombreTipo(o.tipo);
  const nombreKey = (k: string) => { if (k[0] === 'n') { const o = nv().get(k.slice(1)); return o ? nombreDe(o) : 'una pieza'; } return 'una pieza del mapa'; };

  /* clase de cada objeto (ver Tipo en revisor.rs): 0 sólido, 1 muro, 2 piso, 3 baranda, 4 escalera, 6 cubierta, 7 estructura; null = no cuenta */
  function claseObjeto(o: any, caja?: any): number | null {
    const b = tb(o.tipo);
    if (SALTA.has(b)) return null;
    if (b === 'muro') return 1;
    if (b === 'habitacion' || b === 'fundacion') return 2;
    if (b === 'techo') return 6;
    if (b === 'balcon') return 3;
    if (b === 'escalera' || b === 'rampa') return 4;
    if (b === 'baranda') return 3;
    if (b === 'edificio' || b === 'kit') return 7;
    if (EN_ALTO.test(nombreDe(o) + ' ' + (o.datos.subtipo || '') + ' ' + o.tipo)) return null;
    if (caja) { const s = caja.getSize(new V3()); if (s.x * s.z > 16 || s.y > 7) return 7; } /* torres, edificios: se meten en las murallas a propósito */
    return 0;
  }
  function claseOriginal(s: any) { /* piezas del mapa base: por la forma */
    if (s.y < 0.45 && s.x * s.z > 2) return 2;
    if (s.y > 1.5 && Math.min(s.x, s.z) < 0.6 && Math.max(s.x, s.z) > 1) return 1;
    if (s.x * s.z > 16 || s.y > 7) return 7;
    return 0;
  }

  /* ---------- piezas ---------- */
  const _m = new T.Matrix4(), _p = new V3(), _q = new T.Quaternion(), _s = new V3(), _b = new T.Box3();
  function piezas(soloIds?: Set<string> | null) {
    const plano: number[] = [], objetos: string[] = [], idx = new Map<string, number>(), cajas = new Map<string, any>();
    const objIdx = (k: string) => { let i = idx.get(k); if (i == null) { i = objetos.length; objetos.push(k); idx.set(k, i); } return i; };
    const pon = (clase: number, k: string, y0: number, y1: number, pts: number[][]) => {
      if (!(pts.length >= 3) || !Number.isFinite(y0) || !Number.isFinite(y1) || pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return;
      plano.push(clase, objIdx(k), y0, y1, pts.length); for (const p of pts) plano.push(p[0], p[1]);
    };
    /* pisos de verdad: el polígono exacto (no la caja) */
    const conPiso = new Map<string, number>(); /* objeto → cara de arriba de su losa */
    for (const o of nv().values()) {
      const b = tb(o.tipo), d = o.datos, k = 'n' + o.id;
      if (b === 'habitacion' || b === 'fundacion' || (b === 'techo' && (!d.forma || d.forma === 'plano'))) {
        const hu = window.OOAnclajes && OOAnclajes.huella(o.tipo, d), top = window.OOAnclajes ? OOAnclajes.tope(o.tipo, d) : +d.y || 0;
        if (!hu || hu.length < 3) continue; const g = b === 'fundacion' ? Math.max(0.1, top - (+d.y || 0)) : Math.max(0.02, +d.grosor || 0.15);
        pon(b === 'techo' ? 6 : 2, k, b === 'techo' ? top : top - g, b === 'techo' ? top + g : top, hu); if (b !== 'fundacion') conPiso.set(k, b === 'techo' ? top + g : top);
      } else if (b === 'balcon' && d.variante !== 'almena' && !d.sinLosa && Array.isArray(d.puntos) && window.OOBalcones) {
        const g = +d.grosor || 0.2, gy = (+d.giroY || 0) * DEG, c = Math.cos(gy), s = Math.sin(gy);
        if (!(Math.abs(+d.dy || 0) > 0.02)) { pon(2, k, +d.y || 0, (+d.y || 0) + g, d.puntos.map(([x, z]: number[]) => [d.x + x * c + z * s, d.z - x * s + z * c])); conPiso.set(k, (+d.y || 0) + g); }
      }
    }
    const clases = new Map<string, number | null>();
    const claseDe = (k: string, s: any) => {
      if (k[0] !== 'n') return claseOriginal(s);
      if (!clases.has(k)) { const o = nv().get(k.slice(1)); clases.set(k, o ? claseObjeto(o, A.cajaEntidad ? A.cajaEntidad(k) : null) : null); }
      return clases.get(k);
    };
    /* cajas y cilindros (instanciados) */
    for (const mk in A.M) {
      const m = A.M[mk], n = m.mesh.count, bb = m.bb, own = m.owner;
      for (let i = 0; i < n; i++) {
        const k = own[i]; if (!k) continue; const of = i * 6; if (bb[of] > bb[of + 3]) continue;
        if (soloIds && !soloIds.has(k)) continue;
        let cl = claseDe(k, { x: bb[of + 3] - bb[of], y: bb[of + 4] - bb[of + 1], z: bb[of + 5] - bb[of + 2] }); if (cl == null) continue;
        if (conPiso.has(k)) { if (bb[of + 1] < (conPiso.get(k) as number) - 0.05) continue; cl = 3; } /* lo que va encima de la losa: baranda */
        m.mesh.getMatrixAt(i, _m); _m.decompose(_p, _q, _s);
        const up = new V3(0, 1, 0).applyQuaternion(_q);
        let pts: number[][];
        if (Math.abs(up.y) > 0.98) { /* de pie: su planta girada (exacta) */
          const ax = new V3(_s.x / 2, 0, 0).applyQuaternion(_q), az = new V3(0, 0, _s.z / 2).applyQuaternion(_q);
          pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [_p.x + ax.x * a + az.x * c, _p.z + ax.z * a + az.z * c]);
        } else pts = [[bb[of], bb[of + 2]], [bb[of + 3], bb[of + 2]], [bb[of + 3], bb[of + 5]], [bb[of], bb[of + 5]]];
        pon(cl, k, bb[of + 1], bb[of + 4], pts);
      }
    }
    /* formas (perfiles extruidos): su caja en el mundo */
    for (const c of A.grupoFormas.children) {
      const k = c.userData && c.userData.key; if (!k || !c.visible) continue; if (soloIds && !soloIds.has(k)) continue;
      _b.setFromObject(c); if (_b.isEmpty()) continue; const s = _b.getSize(new V3());
      let cl = claseDe(k, s); if (cl == null) continue;
      if (conPiso.has(k)) { if (_b.min.y < (conPiso.get(k) as number) - 0.05) continue; cl = 3; } /* la losa ya va exacta; lo de encima es baranda */
      pon(cl, k, _b.min.y, _b.max.y, [[_b.min.x, _b.min.z], [_b.max.x, _b.min.z], [_b.max.x, _b.max.z], [_b.min.x, _b.max.z]]);
      if (!cajas.has(k)) cajas.set(k, _b.clone()); else cajas.get(k).union(_b);
    }
    return { plano: new Float64Array(plano), objetos };
  }
  /* terreno en rejilla de 1 m alrededor de lo que hay (máx. 300 × 300) */
  function suelo(plano: Float64Array) {
    if (!window.OOTerreno || !OOTerreno.alturaEn) return new Float64Array(0);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < plano.length;) { const n = plano[i + 4]; for (let k = 0; k < n; k++) { const x = plano[i + 5 + 2 * k], z = plano[i + 6 + 2 * k]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } i += 5 + 2 * n; }
    if (!Number.isFinite(x0)) return new Float64Array(0);
    const paso = Math.max(1, Math.ceil(Math.max(x1 - x0, z1 - z0) / 300)), nx = Math.min(301, Math.ceil((x1 - x0) / paso) + 3), nz = Math.min(301, Math.ceil((z1 - z0) / paso) + 3);
    const out = new Float64Array(5 + nx * nz); out.set([x0 - paso, z0 - paso, paso, nx, nz]);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) out[5 + k * nx + i] = +OOTerreno.alturaEn(x0 - paso + i * paso, z0 - paso + k * paso) || 0;
    return out;
  }

  /* ---------- pasos bloqueados (colisión de Caminar) ---------- */
  function aberturas() {
    const out: any[] = [];
    for (const o of nv().values()) {
      const b = tb(o.tipo), d = o.datos, g = (+d.giroY || 0) * DEG, n = [Math.sin(g), Math.cos(g)], u = [Math.cos(g), -Math.sin(g)];
      if ((b === 'puerta' || b === 'hueco') && d.muro != null) {
        const w = Math.max(0.3, +d.sx || 0.9), base = (+d.y || 0) + (b === 'hueco' ? +d.alfeizar || 0 : 0), h = +d.sy || 2.1;
        if (h < 1.6) continue; /* un vano bajo (ventana sin marco) no es un paso */
        out.push({ k: 'n' + o.id, nombre: nombreDe(o), x: +d.x, z: +d.z, base, h, w, n, u, grosor: Math.max(0.1, +d.sz || 0.2) });
      } else if (d.prefab_proc === 'arco' || (b === 'objeto' && /arco/.test(String(d.subtipo || '')))) {
        const W = +d.ancho || +d.sx || 2, gr = +d.grosor || 0.3, H = +d.alto || +d.sy || 2.6;
        out.push({ k: 'n' + o.id, nombre: nombreDe(o), x: +d.x, z: +d.z, base: +d.y || 0, h: H - gr, w: Math.max(0.3, W - 2 * gr), n, u, grosor: +d.fondo || +d.sz || 0.3, propio: false });
      }
    }
    return out;
  }
  const rc = new T.Raycaster();
  function bloqueados(soloIds?: Set<string> | null) {
    const out: any[] = [];
    const sinPuertas = new Set<string>(); for (const o of nv().values()) { const b = tb(o.tipo); if (b === 'puerta' || b === 'nota' || b === 'luz') sinPuertas.add('n' + o.id); } /* las puertas se abren al empujar */
    for (const a of aberturas()) {
      if (soloIds && !soloIds.has(a.k)) continue;
      const L = a.grosor / 2 + 0.6, us = a.w > 1.1 ? [0, -(a.w / 2 - 0.3), a.w / 2 - 0.3] : [0], ys = [0.35, 1.0, Math.min(a.h - 0.15, 1.7)];
      const excl = new Set<string>(sinPuertas); if (a.propio === false) excl.add(a.k); /* el arco no se choca a sí mismo por dentro del vano (su forma es exacta) */
      let cortes = 0, quien: any = null;
      for (const du of us) for (const dy of ys) {
        const o = new V3(a.x + a.u[0] * du - a.n[0] * L, a.base + dy, a.z + a.u[1] * du - a.n[1] * L), dir = new V3(a.n[0], 0, a.n[1]);
        rc.set(o, dir); rc.near = 0; rc.far = 2 * L; const h = A.pickRayo(rc, { todo: true, excluir: excl });
        if (h && h.t <= 2 * L) { cortes++; if (!quien || du === 0) quien = h; }
      }
      /* no se pasa si el centro está cortado a la altura del cuerpo, o si casi todo lo está */
      if (quien && (cortes >= Math.ceil(us.length * ys.length * 0.5))) {
        const k = quien.key, propia = k === a.k;
        out.push({ clase: 'bloqueado', ids: [a.k].concat(propia ? [] : [k]), p: [a.x, a.base + 1, a.z],
          texto: `«${a.nombre}» no deja pasar: ${propia ? 'su propia colisión tapa el vano (caja entera en vez de la forma)' : 'lo bloquea «' + nombreKey(k) + '»' + (A.P && k[0] === 'p' && A.P[+k.slice(1)] && A.P[+k.slice(1)].t ? ' (no se ve)' : '')}` });
      }
    }
    return out;
  }

  /* ---------- pasos estrechos delante de las puertas (informe de Unity del 2026-12-10: candelabro delante de la Puerta 7, paso de 45 cm) ----------
     A cada lado de cada puerta, vano o arco se lanzan rayos hacia fuera (la misma colisión de Caminar) cada 5 cm a lo ancho, hasta 1,2 m
     o hasta la pared de enfrente. La franja libre que pasa por la puerta es el paso; si un objeto (no una pared) lo deja en menos de
     80 cm (y en menos que la propia puerta), se avisa con su nombre. */
  const PASO_MIN = 0.8;
  const ARQUITECTURA = new Set(['muro', 'edificio', 'kit', 'habitacion', 'fundacion', 'techo', 'escalera', 'rampa', 'balcon', 'baranda', 'puerta', 'hueco', 'ventana']);
  const esPared = (k: string) => { if (!k || k[0] !== 'n') return true; const o = nv().get(k.slice(1)); return !o || ARQUITECTURA.has(tb(o.tipo)); };
  function estrechos(soloIds?: Set<string> | null) {
    const out: any[] = [];
    const sinPuertas = new Set<string>(); for (const o of nv().values()) { const b = tb(o.tipo); if (b === 'puerta' || b === 'nota' || b === 'luz' || b === 'efecto') sinPuertas.add('n' + o.id); }
    const rayo = (o: any, dir: any, far: number, excl: Set<string>) => { rc.set(o, dir); rc.near = 0; rc.far = far; const h = A.pickRayo(rc, { todo: true, excluir: excl }); return h && h.t <= far ? h : null; };
    for (const a of aberturas()) {
      const excl = new Set<string>(sinPuertas); excl.add(a.k);
      const objetos = soloIds ? [...soloIds] : null;
      let peor: any = null;
      for (const lado of [-1, 1]) {
        const off = a.grosor / 2 + 0.03, dir = new V3(a.n[0] * lado, 0, a.n[1] * lado);
        const en = (du: number, dy: number) => new V3(a.x + a.u[0] * du + a.n[0] * lado * off, a.base + dy, a.z + a.u[1] * du + a.n[1] * lado * off);
        /* hasta la pared de enfrente (un pasillo que cruza delante de la puerta no es un paso estrecho) */
        let L = 1.2; const fr = rayo(en(0, 1.0), dir, 1.2, excl); if (fr && esPared(fr.key)) L = Math.min(L, fr.t - 0.05);
        if (L < 0.3) continue;
        const paso = 0.05, ext = a.w / 2 + 0.6, n = Math.round(2 * ext / paso), libre: boolean[] = [], quien: (string | null)[] = [];
        for (let i = 0; i <= n; i++) {
          const du = -ext + i * paso; let h: any = null;
          for (const dy of [0.4, 1.1]) { const r = rayo(en(du, dy), dir, L, excl); if (r && (!h || r.t < h.t)) h = r; }
          libre.push(!h); quien.push(h ? h.key : null);
        }
        /* el paso: por cada franja libre, lo más estrecho entre su ancho y el trozo de puerta por el que entra (los rayos van paralelos al
           muro, así que la pared junto al marco se ve libre: el marco es el límite) */
        const i0 = Math.round((ext - a.w / 2) / paso), i1 = Math.round((ext + a.w / 2) / paso);
        let mejor = { ancho: 0, a: -1, b: -1 };
        for (let i = 0; i <= n;) {
          if (!libre[i]) { i++; continue; }
          let j = i; while (j + 1 <= n && libre[j + 1]) j++;
          const ancho = Math.min(j - i + 1, Math.min(j, i1) - Math.max(i, i0)) * paso;
          if (ancho > mejor.ancho) mejor = { ancho, a: i, b: j };
          i = j + 1;
        }
        if (mejor.ancho < 0.1) mejor = { ancho: 0, a: -1, b: -1 };
        /* quién lo estrecha: lo que hay en los bordes de la franja (o delante de la puerta si no queda ninguna) */
        const bordes = mejor.a < 0 ? quien.slice(i0, i1 + 1) : [quien[mejor.a - 1], quien[mejor.b + 1]];
        const culpables = [...new Set(bordes.filter((k): k is string => !!k && !esPared(k)))];
        if (!culpables.length || mejor.ancho >= Math.min(PASO_MIN, a.w - 0.05)) continue;
        if (objetos && !objetos.includes(a.k) && !culpables.some((k) => objetos.includes(k))) continue;
        if (!peor || mejor.ancho < peor.ancho) peor = { ancho: mejor.ancho, culpables, lado };
      }
      if (!peor) continue;
      const nombres = peor.culpables.map((k: string) => '«' + nombreKey(k) + '»').join(' y ');
      out.push({ clase: 'estrecho', ids: [a.k].concat(peor.culpables), p: [a.x + a.n[0] * peor.lado * 0.6, a.base + 1, a.z + a.n[1] * peor.lado * 0.6], ancho: Math.round(peor.ancho * 100) / 100,
        texto: peor.ancho < 0.3 ? `${nombres} tapa «${a.nombre}»: no se puede pasar.` : `Delante de «${a.nombre}» queda un paso de ${Math.round(peor.ancho * 100)} cm (mínimo ${PASO_MIN * 100}): lo estrecha ${nombres}. Muévelo a un lado.` });
    }
    return out;
  }

  /* ---------- escaleras que no llegan al piso de arriba (hueco o desnivel en la última huella) ---------- */
  function llegadas(soloIds?: Set<string> | null) {
    const out: any[] = [];
    if (!window.OOEscaleraPlan || !window.OOEscaleraNueva || !OOEscaleraNueva.pisosLlegada) return out;
    for (const o of nv().values()) {
      if (tb(o.tipo) !== 'escalera' || +o.datos.v !== 2) continue;
      const k = 'n' + o.id; if (soloIds && !soloIds.has(k)) continue;
      const pisos = OOEscaleraNueva.pisosLlegada(o.id), r = OOEscaleraPlan.llegada(o.datos, pisos); if (!r) continue;
      const piso = pisos.find((p: any) => p.id === r.id), np = piso ? piso.nombre : 'el piso de arriba';
      const partes = [];
      if (r.hueco) partes.push(`queda un hueco de ${cm(r.hueco)} hasta el borde de «${np}»`);
      if (Math.abs(r.desnivel) > 0.02) partes.push(`el último peldaño queda ${cm(Math.abs(r.desnivel))} ${r.desnivel > 0 ? 'por debajo' : 'por encima'} de «${np}»`);
      out.push({ clase: 'llegada', ids: [k, 'n' + r.id], p: [+o.datos.x, (+o.datos.y || 0) + (+o.datos.alto || 0), +o.datos.z], arreglo: r.datos, hueco: r.hueco, desnivel: r.desnivel,
        texto: `«${nombreDe(o)}» no llega: ${partes.join(' y ')}. «Arreglar» la recoloca para que termine en el borde.` });
    }
    return out;
  }
  function arreglar(a: any) {
    if (!a || !a.arreglo) return false;
    const o = nv().get(a.ids[0].slice(1)); if (!o) return false;
    const antes = o.datos; o.datos = Object.assign({}, antes, a.arreglo); const doc = A.docActualizado(o); o.datos = antes;
    if (doc) A.guardar([doc], { etiqueta: 'Escalera hasta el borde del piso' });
    return !!doc;
  }

  /* ---------- todo junto ---------- */
  const fmt = (v: number) => A.fmt ? A.fmt(v) : (Math.round(v * 100) / 100).toString();
  const cm = (v: number) => Math.round(v * 100) + ' cm';
  function revisar(opts?: any) {
    const t0 = performance.now(), op = opts || {}, solo = Array.isArray(op.ids) && op.ids.length ? new Set<string>(op.ids.map((k: string) => (k[0] === 'n' || k[0] === 'p' ? k : 'n' + k))) : null;
    const pz = piezas(null), avisos: any[] = [];
    let motor = false;
    const r = window.OOMotor && OOMotor.revisar ? OOMotor.revisar(pz.plano, suelo(pz.plano)) : null;
    if (r && !(r as any).error) {
      motor = true; const v = r as Float64Array;
      for (let i = 0; i < v.length; i += 9) {
        const clase = v[i], a = pz.objetos[v[i + 1]], b = v[i + 2] >= 0 ? pz.objetos[v[i + 2]] : null, p = [v[i + 3], v[i + 4], v[i + 5]], q = [v[i + 6], v[i + 7]], val = v[i + 8];
        const ids = [a].concat(b ? [b] : []); if (solo && !ids.some((k) => solo.has(k))) continue;
        const na = nombreKey(a), nb = b ? nombreKey(b) : '', largo = Math.hypot(q[0] - p[0], q[1] - p[2]);
        if (clase === 1) avisos.push({ clase: 'hueco', ids, p: [(p[0] + q[0]) / 2, p[1], (p[2] + q[1]) / 2], texto: `Hueco de ${cm(val)} entre «${na}» y «${nb}»${largo > 0.3 ? ' a lo largo de ' + fmt(largo) + ' m' : ''}: se cae por ahí. Alarga una de las dos o ponle baranda.` });
        else if (clase === 2) avisos.push({ clase: 'caida', ids, p: [(p[0] + q[0]) / 2, p[1], (p[2] + q[1]) / 2], q, texto: `«${na}» tiene ${fmt(largo)} m de borde sin baranda con ${fmt(val)} m de caída.` });
        else if (clase === 3) avisos.push({ clase: 'flota', ids, p, texto: `«${na}» flota ${fmt(val)} m: no apoya en nada.` });
        else if (clase === 4) avisos.push({ clase: 'atraviesa', ids, p, texto: `«${na}» se mete ${cm(val)} en «${nb}».` });
      }
    }
    avisos.push(...bloqueados(solo));
    avisos.push(...llegadas(solo));
    avisos.push(...estrechos(solo));
    return { avisos, motor, sinMotor: motor ? undefined : 'Los huecos, bordes, flotantes y cruces los revisa el motor (Rust), que no cargó; solo se revisaron los pasos.', piezas: pz.objetos.length, ms: Math.round(performance.now() - t0) };
  }

  /* ---------- panel ---------- */
  let panel: HTMLElement | null = null, ultimos: any[] = [];
  const ETQ: Record<string, string> = { hueco: 'Hueco', caida: 'Sin baranda', flota: 'Flota', atraviesa: 'Atraviesa', bloqueado: 'Paso bloqueado', llegada: 'Escalera sin llegar', estrecho: 'Paso estrecho' };
  function mostrar() {
    const r = revisar(); ultimos = r.avisos;
    A.etqVivas = r.avisos.slice(0, 60).map((a: any) => ({ p: new V3(a.p[0], a.p[1] + 0.4, a.p[2]), t: ETQ[a.clase] || a.clase }));
    if (!panel) {
      panel = document.createElement('div'); panel.id = 'revisorObra';
      panel.style.cssText = 'position:fixed;right:16px;top:96px;z-index:40;width:340px;max-height:60vh;overflow:auto;background:var(--panel,#1f2227);color:var(--texto,#e8e8e8);border:1px solid #3a3f46;border-radius:10px;padding:10px 12px;font:13px system-ui;box-shadow:0 8px 24px #0006';
      panel.addEventListener('click', (e: any) => {
        if (e.target.closest('[data-ro-cerrar]')) { cerrar(); return; }
        const ar = e.target.closest('[data-ro-arreglar]'); if (ar) { e.stopPropagation(); if (arreglar(ultimos[+ar.dataset.roArreglar])) setTimeout(mostrar, 50); return; }
        const li = e.target.closest('[data-ro]'); if (!li) return; const a = ultimos[+li.dataset.ro]; if (!a) return;
        const keys = a.ids.filter((k: string) => k[0] === 'n' && nv().get(k.slice(1))); if (keys.length) A.seleccionar(keys, { sinTab: true });
        if (window.__editor && __editor.mirar) __editor.mirar(a.p, [a.p[0] + 6, a.p[1] + 5, a.p[2] + 8]);
      });
      document.body.appendChild(panel);
    }
    panel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b>Revisión de la construcción</b><button data-ro-cerrar class="btn" title="Cerrar">✕</button></div>
      ${r.sinMotor ? `<p style="color:#ffb74d">${A.esc(r.sinMotor)}</p>` : ''}
      ${r.avisos.length ? '<ol style="margin:0;padding-left:18px">' + r.avisos.map((a: any, i: number) => `<li data-ro="${i}" style="cursor:pointer;margin:4px 0"><b>${A.esc(ETQ[a.clase] || a.clase)}</b>: ${A.esc(a.texto)}${a.arreglo ? ` <button class="btn" data-ro-arreglar="${i}">Arreglar</button>` : ''}</li>`).join('') + '</ol>' : '<p>Todo bien: sin huecos, bordes sin baranda, pasos bloqueados o estrechos, escaleras sin llegar ni cosas flotando o atravesadas.</p>'}
      <p style="opacity:.6;margin:6px 0 0">${r.piezas} objetos · ${r.ms} ms · clic en un aviso para ir</p>`;
    panel.hidden = false; A.marcar && A.marcar();
    return r;
  }
  function cerrar() { if (panel) panel.hidden = true; A.etqVivas = []; A.marcar && A.marcar(); }
  E.agregarHerramienta('construir', { fn: mostrar, n: 'Revisar construcción', ic: 'construir' });

  window.OORevisorObra = { revisar, piezas, aberturas, estrechos, llegadas, arreglar, mostrar, cerrar };
})();
