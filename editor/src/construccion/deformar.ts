/* «Deformar caja» en el editor (auditoría 2 / mejoras del MCP, punto 1): `datos.deformar` = 8 desplazamientos [dx, dy, dz] de las esquinas
   de la caja del objeto, en metros y en sus ejes propios, índice = x + 2·y + 4·z (0 = lado menor). Cualquier objeto (muro, torre, modelo)
   se dibuja entonces como malla propia que conserva sus vértices, también en altura.
   - Las cuentas para MOVER una esquina son del motor (op `deformar`, nucleo/src/operaciones/mas.rs), las mismas que usa el MCP.
   - Aquí solo lo que hace falta para DIBUJAR: interpolar el desplazamiento dentro de la caja (trilineal: en las esquinas es exacto) y
     las 8 esquinas en el mundo. Gemelas: `geo::deformacion`/`esquinas` (motor) y `espacio.deformacion`/`esquinas` (Python).
   API: OODeformar.deformacion(datos), esquinas(o), partes(o, partes, Mo), modelo(g, o, Mo), clave(datos). */
(function () {
  'use strict';
  const T = THREE, DEG = Math.PI / 180;

  /** los 8 desplazamientos, o null si no hay deformación (o está mal guardada) */
  function deformacion(d: any): number[][] | null {
    const v = d && d.deformar;
    if (!Array.isArray(v) || v.length !== 8) return null;
    const q: number[][] = [];
    for (const e of v) {
      if (!Array.isArray(e) || e.length !== 3) return null;
      const w = e.map(Number); if (!w.every(Number.isFinite)) return null; q.push(w);
    }
    return q.some((e) => e.some((c) => Math.abs(c) > 1e-6)) ? q : null;
  }

  /** caja propia del objeto: medidas y dónde empieza en Y (base o centro), como `medidas` de espacio.py */
  function caja(d: any) {
    const s = [+d.sx, +d.sy, +d.sz].map((x) => (Number.isFinite(x) && x > 0.01 ? x : 1));
    return { sx: s[0], sy: s[1], sz: s[2], y0: d.origen === 'centro' ? -s[1] / 2 : 0 };
  }

  const qDatos = (d: any) => new T.Quaternion().setFromEuler(new T.Euler((+d.incX || 0) * DEG, (+d.giroY || 0) * DEG, (+d.incZ || 0) * DEG, 'YXZ'));
  function matrizObjeto(d: any) { return new T.Matrix4().compose(new T.Vector3(+d.x || 0, +d.y || 0, +d.z || 0), qDatos(d), new T.Vector3(1, 1, 1)); }

  /** desplaza un punto en ejes propios (dentro o fuera de la caja: fuera se extrapola, que es lo que espera quien tira de una esquina) */
  function desplazar(v: any, D: number[][], c: any) {
    const u = (v.x + c.sx / 2) / c.sx, w = (v.y - c.y0) / c.sy, t = (v.z + c.sz / 2) / c.sz;
    let dx = 0, dy = 0, dz = 0;
    for (let k = 0; k < 8; k++) {
      const p = (k & 1 ? u : 1 - u) * (k & 2 ? w : 1 - w) * (k & 4 ? t : 1 - t);
      dx += p * D[k][0]; dy += p * D[k][1]; dz += p * D[k][2];
    }
    v.x += dx; v.y += dy; v.z += dz;
  }

  /** las 8 esquinas en el mundo (con su deformación), en el orden del motor */
  function esquinas(o: any): any[] {
    const d = o.datos || {}, c = caja(d), D = deformacion(d), Mo = matrizObjeto(d), out: any[] = [];
    for (let k = 0; k < 8; k++) {
      const v = new T.Vector3((k & 1 ? 0.5 : -0.5) * c.sx, c.y0 + (k & 2 ? c.sy : 0), (k & 4 ? 0.5 : -0.5) * c.sz);
      if (D) { v.x += D[k][0]; v.y += D[k][1]; v.z += D[k][2]; }
      out.push(v.applyMatrix4(Mo));
    }
    return out;
  }

  const geoBox = new T.BoxGeometry(1, 1, 1, 2, 2, 2), geoSph = new T.SphereGeometry(0.5, 14, 10), geoCyl = new T.CylinderGeometry(0.5, 0.5, 1, 14, 2);
  /** geometría de una parte en el mundo (lo mismo que dibujan las instancias y crearExtras), o null si no se deforma */
  function geoDe(pt: any): any {
    if (pt.f === 'poly') {
      if (!pt.pts || pt.pts.length < 3) return null;
      const sh = new T.Shape(pt.pts.map(([x, z]: number[]) => new T.Vector2(x, -z)));
      if (Array.isArray(pt.agujeros)) for (const ag of pt.agujeros) if (Array.isArray(ag) && ag.length >= 3) sh.holes.push(new T.Path(ag.map(([x, z]: number[]) => new T.Vector2(x, -z))));
      const g = new T.ExtrudeGeometry(sh, { depth: pt.grosor || 0.03, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, pt.y || 0, 0);
      return g.applyMatrix4(pt.m);
    }
    const base = pt.f === 'c' ? geoCyl : pt.f === 's' ? geoSph : pt.f === 'b' || pt.f == null ? geoBox : null;
    return base ? base.clone().applyMatrix4(pt.m) : null;
  }

  /** partes del objeto en el mundo → las que se deforman pasan a `f: 'def'` (malla propia: `geo` en ejes del objeto y `mg` = su
      matriz; `m` = caja que ocupa, para la selección, el minimapa y lo que mide por cajas). Textos, luces, cajas ocultas y modelos no. */
  function partes(o: any, parts: any[], Mo: any): any[] {
    const D = deformacion(o.datos); if (!D) return parts;
    const c = caja(o.datos), Mi = Mo.clone().invert(), v = new T.Vector3(), out: any[] = [];
    for (const pt of parts) {
      if (!pt.m || pt.f === 't' || pt.f === 'l' || pt.oculta || pt.asset || pt.ayuda) { out.push(pt); continue; }
      const g = geoDe(pt); if (!g) { out.push(pt); continue; }
      g.applyMatrix4(Mi);
      const pos = g.attributes.position, bb = new T.Box3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i); desplazar(v, D, c); pos.setXYZ(i, v.x, v.y, v.z);
        bb.expandByPoint(v.clone().applyMatrix4(Mo));
      }
      pos.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
      const size = bb.getSize(new T.Vector3()).max(new T.Vector3(1e-3, 1e-3, 1e-3));
      out.push({ f: 'def', geo: g, mg: Mo.clone(), m: new T.Matrix4().compose(bb.getCenter(new T.Vector3()), new T.Quaternion(), size), c: pt.c, t: pt.t, mat: pt.mat });
    }
    return out;
  }

  /** lo que cambia la malla de un modelo deformado (para saber cuándo rehacerla) */
  const clave = (d: any) => { const D = deformacion(d); if (!D) return ''; const c = caja(d); return JSON.stringify([D, c.sx, c.sy, c.sz, c.y0]); };

  /** un modelo importado (clon de su escena, con g.matrix ya puesta) deformado: se rehacen sus geometrías en ejes del objeto. Lo que
      sale no depende de dónde esté el objeto (moverlo o girarlo no obliga a rehacerla) */
  function modelo(g: any, o: any) {
    const D = deformacion(o.datos); if (!D) return;
    const c = caja(o.datos), Mo = matrizObjeto(o.datos), Mi = Mo.clone().invert(), v = new T.Vector3();
    g.updateMatrixWorld(true);
    g.traverse((x: any) => {
      if (!x.isMesh || x.isSkinnedMesh || !x.geometry) return;
      const geo = x.geometry.clone(), pos = geo.attributes.position, aMundo = x.matrixWorld.clone(), deMundo = aMundo.clone().invert();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(aMundo).applyMatrix4(Mi); desplazar(v, D, c); v.applyMatrix4(Mo).applyMatrix4(deMundo);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingBox(); geo.computeBoundingSphere(); x.geometry = geo;
    });
  }

  window.OODeformar = { deformacion, esquinas, partes, modelo, clave, matrizObjeto };
})();
