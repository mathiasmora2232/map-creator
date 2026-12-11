/* Editor del mapa (catálogo mejorado): acabados PBR de las piezas sin salir de las mallas instanciadas.
   Una pieza con `a` (acabado: 'madera', 'metal', 'tela'…) va a la malla instanciada «<base>@<acabado>» (editor.ts, mallaDe/crearMalla):
   un MeshStandardMaterial compartido con la textura del motor (motor/src/textura.rs, 1024 px en gris, teñida por el color de cada
   instancia), relieve, rugosidad, metal y reflejos del cielo. Cien sillas de colores distintos siguen siendo una sola llamada de dibujo
   por acabado. Los acabados de mueble llevan además un bisel suave dibujado en el sombreado (las aristas de las cajas brillan como
   cantos redondeados sin añadir triángulos); los de obra (ladrillo, tejas…) no, para que no se marquen las uniones entre tramos.
   Paredes, suelos de obra y cubiertas reciben su acabado según su material del catálogo (`deObra`). Solo cambia la vista: lo guardado
   no lleva nada nuevo salvo `a` en las piezas de los modelos, y la exportación sigue saliendo con el color de siempre.
   Calidad «baja» en Ajustes: sin acabados (todo con el material plano de antes). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api, T = A.THREE;

  /* patron: textura del motor (materiales_pro.texturaSuelo); escala en metros por repetición; bisel: canto suave */
  const ACABADOS: Record<string, { patron?: string; escala?: number; rug: number; metal?: number; relieve?: number; bisel?: boolean; brillo?: number }> = {
    madera: { patron: 'veta', escala: 0.9, rug: 0.62, relieve: 0.5, bisel: true },
    metal: { patron: 'metal', escala: 0.6, rug: 0.38, metal: 0.85, relieve: 0.25, bisel: true },
    cromo: { rug: 0.12, metal: 1, bisel: true },
    pintura: { rug: 0.55, bisel: true },
    plastico: { rug: 0.42, bisel: true, brillo: 0.04 },
    goma: { rug: 0.9, bisel: true },
    tela: { patron: 'tela', escala: 0.35, rug: 0.95, relieve: 0.6, bisel: true },
    cuero: { patron: 'tela', escala: 1.4, rug: 0.5, relieve: 0.25, bisel: true },
    ceramica: { rug: 0.18, bisel: true, brillo: 0.06 },
    marmol: { patron: 'marmol', escala: 1.2, rug: 0.2, bisel: true },
    piedra: { patron: 'piedra', escala: 1.6, rug: 0.88, relieve: 1.1, bisel: true },
    hormigon: { patron: 'hormigon', escala: 2, rug: 0.9, relieve: 0.7 },
    enlucido: { patron: 'enlucido', escala: 2, rug: 0.9, relieve: 0.6 },
    ladrillo: { patron: 'ladrillo', escala: 1, rug: 0.9, relieve: 1.2 },
    bloque: { patron: 'bloque', escala: 1.2, rug: 0.92, relieve: 1 },
    tejas: { patron: 'tejas', escala: 1.1, rug: 0.75, relieve: 1.4 },
    chapa: { patron: 'chapa', escala: 0.9, rug: 0.45, metal: 0.55, relieve: 1.1 },
    madera_obra: { patron: 'madera', escala: 1.4, rug: 0.7, relieve: 0.7 },
    corteza: { patron: 'madera', escala: 0.5, rug: 0.95, relieve: 1.6 },
    hojas: { patron: 'cesped', escala: 0.7, rug: 0.85, relieve: 1.2 }
  };
  /* material del catálogo (paredes, suelos de obra, cubiertas) → acabado */
  const OBRA: Record<string, string> = { ladrillo: 'ladrillo', bloque: 'bloque', concreto: 'hormigon', pintura: 'enlucido', chapa: 'chapa', madera: 'madera_obra', metal: 'metal', piedra: 'piedra', tejas: 'tejas' };
  const CUBIERTA: Record<string, string> = { tejas: 'tejas', chapa: 'chapa', madera: 'madera_obra', losa: 'hormigon', lona: 'tela' };
  const activo = (a?: string): boolean => !!(a && ACABADOS[a] && A.AJ.calidad !== 'baja' && !OO.catalogoClasico);

  /* reflejos: el cielo del editor en un PMREM pequeño (los metales sin entorno salen negros) */
  let entorno: any = null, entornoListo = false;
  function envMap(): any {
    if (entornoListo) return entorno; entornoListo = true;
    try {
      const pm = new T.PMREMGenerator(A.renderer), esc = new T.Scene();
      const cielo = new T.Mesh(new T.SphereGeometry(50, 32, 16), A.cieloMat); esc.add(cielo);
      const suelo = new T.Mesh(new T.CircleGeometry(48, 24), new T.MeshBasicMaterial({ color: '#77736a' })); suelo.rotation.x = -Math.PI / 2; suelo.position.y = -2; esc.add(suelo);
      entorno = pm.fromScene(esc, 0.03).texture; pm.dispose(); cielo.geometry.dispose(); suelo.geometry.dispose(); (suelo.material as any).dispose();
    } catch (e) { entorno = null; }
    return entorno;
  }

  /* bisel en el sombreado: en las cajas instanciadas (geometría de −0,5 a 0,5) cada fragmento sabe a cuántos metros está de las aristas
     de su cara; cerca de una arista la normal se inclina hacia fuera como en un canto redondeado de `radio` metros */
  function bisel(mt: any): void {
    const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey;
    mt.onBeforeCompile = (sh: any, r: any) => {
      if (prev) prev.call(mt, sh, r);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBvL;\nvarying vec3 vBvS;\nvarying vec3 vBvX;\nvarying vec3 vBvY;\nvarying vec3 vBvZ;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vBvL = position;
  mat3 bvM = mat3(1.0);
  #ifdef USE_INSTANCING
    bvM = mat3(instanceMatrix);
  #endif
  vBvS = vec3(length(bvM[0]), length(bvM[1]), length(bvM[2]));
  mat3 bvV = mat3(modelViewMatrix);
  vBvX = normalize(bvV * (bvM[0] / max(vBvS.x, 1e-6))); vBvY = normalize(bvV * (bvM[1] / max(vBvS.y, 1e-6))); vBvZ = normalize(bvV * (bvM[2] / max(vBvS.z, 1e-6)));`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBvL;\nvarying vec3 vBvS;\nvarying vec3 vBvX;\nvarying vec3 vBvY;\nvarying vec3 vBvZ;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 a = abs(vBvL); vec3 m = vBvL * vBvS; vec3 h = 0.5 * vBvS; vec3 e = h - abs(m);
    float rad = clamp(0.2 * min(min(vBvS.x, vBvS.y), vBvS.z), 0.002, 0.018);
    vec3 w = vec3(1.0) - clamp(e / rad, 0.0, 1.0); w = w * w;
    vec3 sg = sign(vBvL);
    if (a.x >= a.y && a.x >= a.z) w.x = 0.0; else if (a.y >= a.z) w.y = 0.0; else w.z = 0.0;
    vec3 inc = (vBvX * sg.x * w.x + vBvY * sg.y * w.y + vBvZ * sg.z * w.z) * 0.9;
    normal = normalize(normal + inc * faceDirection);
  }`);
    };
    mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|oo-bisel';
  }

  /* un material nuevo por malla instanciada (editor.ts los libera al limpiar la escena); las texturas se comparten */
  /* texturas de 1024 px sin trabar la carga: la primera vez que un acabado pide su patrón se dibuja con un material liso provisional y el
     patrón se genera después, uno por turno libre; al tenerlo, las mallas provisionales cambian al material de verdad */
  const listos = new Set<string>(), cola: string[] = [];
  let enMarcha = false;
  const patronListo = (p: string): boolean => listos.has(p) || !window.OOMotor || !OOMotor.activo();
  function generarSiguiente(): void {
    const p = cola.shift(); if (!p) { enMarcha = false; return; }
    try { if (OOMatPro.texturaSuelo) OOMatPro.texturaSuelo(p, 1024, 1); } catch (e) { /* sin motor: se queda liso */ }
    listos.add(p);
    const cambiar: any[] = []; A.scene.traverse((m: any) => { const u = m.material && m.material.userData; if (u && u.provisional && (ACABADOS[u.provisional] || {}).patron === p) cambiar.push(m); });
    for (const m of cambiar) { const u = m.material.userData, viejo = m.material; m.material = material(u.provisional, u.conBisel); viejo.dispose(); }
    if (cambiar.length && A.marcar) A.marcar();
    const sig = () => generarSiguiente();
    if ((window as any).requestIdleCallback) (window as any).requestIdleCallback(sig, { timeout: 400 }); else setTimeout(sig, 30);
  }
  function pedir(p: string): void { if (cola.includes(p)) return; cola.push(p); if (!enMarcha) { enMarcha = true; setTimeout(generarSiguiente, 50); } }

  function material(a: string, conBisel: boolean): any {
    const d = ACABADOS[a] || ACABADOS.pintura;
    if (d.patron && !patronListo(d.patron)) { pedir(d.patron); const p = materialLiso(); p.userData.provisional = a; p.userData.conBisel = conBisel; return p; }
    let mt: any = null;
    if (d.patron && window.OOMatPro && OOMatPro.construirMaterial) {
      try { mt = OOMatPro.construirMaterial({ patron: d.patron, color: '#ffffff', escala: d.escala || 1, rugosidad: d.rug, metal: d.metal || 0, mapeo: 'mundo', relieve: d.relieve == null ? 1 : d.relieve }); } catch (e) { mt = null; }
      /* construirMaterial tiñe con el color del material: aquí el tono viene de cada instancia, así que solo queda la compensación k */
      if (mt && mt.map && mt.map.userData == null) mt.map.userData = {};
    }
    if (!mt) mt = new T.MeshStandardMaterial({ color: '#ffffff', roughness: d.rug, metalness: d.metal || 0 });
    if (d.patron && mt.defines && mt.defines.OO_RUG_ALFA !== undefined) { const k = mt.color.r; mt.color.setScalar(k > 0 ? k : 1); mt.roughness = Math.min(1, d.rug / 0.75); }
    else if (!d.patron) { mt.color.set('#ffffff'); mt.roughness = d.rug; }
    mt.metalness = d.metal || 0;
    const env = envMap(); if (env) { mt.envMap = env; mt.envMapIntensity = d.metal ? 1 : 0.35 + (d.brillo || 0) * 4; }
    mt.clippingPlanes = [A.clip];
    if (conBisel && d.bisel) bisel(mt);
    mt.name = 'oo_acabado_' + a; mt.userData.acabado = a; mt.needsUpdate = true;
    return mt;
  }
  /* bisel también para las cajas planas de los modelos del catálogo nuevo (mallas «boxB»: color liso con canto suave) */
  function materialLiso(): any { const mt = new T.MeshLambertMaterial({ color: 0xffffff, clippingPlanes: [A.clip] }); bisel(mt); mt.name = 'oo_liso_bisel'; return mt; }

  /* acabado de obra de una pieza de pared, suelo o cubierta: solo las piezas del color del objeto (las franjas, zócalos y remates de
     otro color siguen siendo pintura) */
  function deObra(o: any, pt: any): string | null {
    if (!o || !o.datos || pt.a || pt.t || A.AJ.calidad === 'baja') return null;
    const b = A.tipoBase(o.tipo);
    if (b === 'techo') {   /* cubiertas con forma: la textura de su cubierta en los faldones (las piezas de su color) */
      const e = o.datos, T2 = window.OOTechos; if (!e.forma || !T2 || !T2.DEF[e.forma]) return null;
      const cub = e.cubierta || T2.DEF[e.forma].cubierta, ac = CUBIERTA[cub]; if (!ac) return null;
      const c = String(e.color || (T2.CUBIERTAS.find((x: any) => x[0] === cub) || [])[2] || (cub === 'madera' ? '#8f6d4b' : '')).toLowerCase();
      return String(pt.c || '').toLowerCase() === c ? ac : null;
    }
    if (b !== 'muro' && b !== 'fundacion' && b !== 'baranda') return null;
    const ac = OBRA[o.datos.material]; if (!ac) return null;
    return String(pt.c || '').toLowerCase() === String(o.datos.color || '').toLowerCase() ? ac : null;
  }

  window.OOAcabados = { ACABADOS, OBRA, activo, material, materialLiso, deObra, lista: () => Object.keys(ACABADOS), pendientes: () => cola.length + (enMarcha ? 1 : 0) };
  /* las mallas «@acabado» se crean al dibujar: si cambian los ajustes (calidad) se vuelve a armar todo */
  E.on('ajustes', () => { if (A.renderTodo) A.renderTodo(); });
})();
