/* Puente con el motor de Rust (motor/ → editor/wasm/motor.wasm). Carga el .wasm en segundo plano; mientras no esté (o si falla,
   o en un navegador sin WebAssembly) cada función devuelve null y quien la llama usa su versión en TypeScript.
   window.OOMotor = { listo: Promise<boolean>, activo(), crc32(Uint8Array) → number | null, glb(paquete) → Uint8Array | null,
   terreno(params Float64Array(18), mascara Uint8Array) → { alturas, zonas, plantas } | null,
   convertir(formato 'fbx' | 'obj' | 'unitypackage', glb Uint8Array, nombre, colisiones) → { datos } | { error } | null,
   personaje(parametros objeto | JSON, nombre, paso_m) → { datos: GLB } | { error } | null,
   calcular(pedido) → { ok, … } | null (cuentas de la edición: nucleo/src/operaciones/calc.rs), operar(entrada) → { ok, … } | null
   (motor de operaciones del mapa, el mismo del MCP), registro() → [{ nombre, familia, descripcion, esquema }] | null, version } */
(function () {
  'use strict';
  const VERSION_INTERFAZ = __VERSION_MOTOR__;   /* sale de motor/src/lib.rs al compilar (scripts/build.mjs) */
  let ex: any = null;
  const yo = document.querySelector('script[src*="nucleo/motor.js"]') as HTMLScriptElement | null;
  const v = yo && /[?&]v=(\w+)/.exec(yo.src);
  const url = new URL('../../wasm/motor.wasm' + (v ? '?v=' + v[1] : ''), yo ? yo.src : location.href).href;

  const listo: Promise<boolean> = (async () => {
    try {
      if (typeof WebAssembly !== 'object') return false;
      const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) return false;
      const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
      const e: any = instance.exports;
      const vm = typeof e.version === 'function' ? e.version() : 0;
      if (vm !== VERSION_INTERFAZ) { console.warn('motor.wasm: versión ' + vm + ' y la página espera ' + VERSION_INTERFAZ + (vm > VERSION_INTERFAZ ? ' (página vieja en la caché: recarga)' : ' (el servidor sirve otro motor)') + '; se usa TypeScript'); return false; }
      ex = e; return true;
    } catch (err) { console.warn('motor.wasm no disponible, se usa TypeScript:', err && err.message); return false; }
  })();

  /* Copia los bytes a la memoria del módulo, llama a f(puntero, n) y libera. La vista se crea después de reservar porque
     reservar puede hacer crecer la memoria (y eso invalida las vistas anteriores). */
  function conBytes<R>(u8: Uint8Array, f: (p: number, n: number) => R): R {
    const n = u8.byteLength, p = ex.reservar(n);
    try { new Uint8Array(ex.memory.buffer, p, n).set(u8); return f(p, n); }
    finally { ex.liberar(p, n); }
  }

  function crc32(u8: Uint8Array): number | null {
    if (!ex) return null;
    try { return conBytes(u8, (p, n) => ex.crc32_bytes(p, n) >>> 0); } catch (err) { console.warn('motor.wasm crc32:', err); return null; }
  }

  /* Paquete «OOGB» (archivos/glb_motor.ts) → bytes del .glb (copiados fuera de la memoria del módulo). */
  function glb(paquete: Uint8Array): Uint8Array | null {
    if (!ex) return null;
    try {
      const r = conBytes(paquete, (p, n) => ex.glb_crear(p, n));
      if (r !== 0) { console.warn('motor.wasm glb: paquete rechazado (código ' + r + ')'); return null; }
      const out = new Uint8Array(ex.memory.buffer, ex.glb_ptr(), ex.glb_len()).slice(); ex.glb_soltar(); return out;
    } catch (err) { console.warn('motor.wasm glb:', err); return null; }
  }

  /* Terreno procedural (motor/src/procedural.rs): parámetros en el orden de procedural::parametros_de y máscara de celdas protegidas. */
  function terreno(params: Float64Array, mascara: Uint8Array): { alturas: Float32Array; zonas: Uint8Array; plantas: Float32Array } | null {
    if (!ex) return null;
    const np = params.length, pp = ex.reservar(np * 8), nm = mascara.length, pm = ex.reservar(nm);
    try {
      new Float64Array(ex.memory.buffer, pp, np).set(params); new Uint8Array(ex.memory.buffer, pm, nm).set(mascara);
      const r = ex.terreno_generar(pp, np, pm, nm);
      if (r !== 0) { console.warn('motor.wasm terreno: parámetros rechazados (código ' + r + ')'); return null; }
      const n = nm, b = ex.memory.buffer, npl = ex.terreno_n_plantas();
      const out = { alturas: new Float32Array(b, ex.terreno_alturas(), n).slice(), zonas: new Uint8Array(b, ex.terreno_zonas(), n).slice(), plantas: new Float32Array(b, ex.terreno_plantas(), npl * 3).slice() };
      ex.terreno_soltar(); return out;
    } catch (err) { console.warn('motor.wasm terreno:', err); return null; }
    finally { ex.liberar(pp, np * 8); ex.liberar(pm, nm); }
  }

  /* Textura que se repite sin costura (motor/src/textura.rs): tipo 'suelo' (grano en gris + normales) o 'agua' (normales). */
  function textura(tam: number, semilla: number, tipo: 'suelo' | 'agua'): { lado: number; color: Uint8ClampedArray; normal: Uint8ClampedArray } | null {
    if (!ex || !ex.textura_generar) return null;
    try {
      const lado = ex.textura_generar(tam, semilla >>> 0, tipo === 'agua' ? 1 : 0), n = lado * lado * 4, b = ex.memory.buffer;
      const out = { lado, color: new Uint8ClampedArray(b, ex.textura_color(), n).slice(), normal: new Uint8ClampedArray(b, ex.textura_normal(), n).slice() };
      ex.textura_soltar(); return out;
    } catch (err) { console.warn('motor.wasm textura:', err); return null; }
  }

  /* Material de suelo (motor/src/textura.rs, `generar_material`): color con el tono `colorHex`, rugosidad en el alfa y normales.
     Solo existe en el motor: sin él, null (materiales_pro y terreno usan entonces texturas_proc.ts, a menos resolución). */
  const MATERIALES_MOTOR: Record<string, number> = { tierra: 2, cesped: 3, roca: 4, adoquin: 5, madera: 6, arena: 7, grava: 8, nieve: 9, losas: 10, ladrillo: 11, bloque: 12, enlucido: 13, hormigon: 14, tejas: 15, chapa: 16, metal: 17, tela: 18, veta: 19 };
  function texturaMaterial(tam: number, semilla: number, material: string, colorHex: string): { lado: number; color: Uint8ClampedArray; normal: Uint8ClampedArray } | null {
    const tipo = MATERIALES_MOTOR[material]; if (!ex || !ex.textura_material || !tipo) return null;
    try {
      const rgb = parseInt(String(colorHex || '#808080').replace('#', '').slice(0, 6), 16) || 0x808080;
      const lado = ex.textura_material(tam, semilla >>> 0, tipo, rgb); if (!lado) return null;
      const n = lado * lado * 4, b = ex.memory.buffer;
      const out = { lado, color: new Uint8ClampedArray(b, ex.textura_color(), n).slice(), normal: new Uint8ClampedArray(b, ex.textura_normal(), n).slice() };
      ex.textura_soltar(); return out;
    } catch (err) { console.warn('motor.wasm textura_material:', err); return null; }
  }

  /* GLB → FBX binario 7.4, OBJ + MTL en un ZIP o .unitypackage (nucleo/, en Rust). Solo existe en el motor: sin él, null. */
  const FORMATOS = { fbx: 1, obj: 2, unitypackage: 3 } as const;
  const ERRORES: Record<number, string> = { 1: 'formato desconocido', 2: 'no es un GLB', 3: 'el GLB está cortado', 4: 'el GLB tiene el JSON roto', 5: 'el GLB tiene un índice fuera de rango', 6: 'el mapa es demasiado grande' };
  function convertir(formato: keyof typeof FORMATOS, glbBytes: Uint8Array, nombre: string, colisiones: boolean): { datos: Uint8Array } | { error: string } | null {
    if (!ex || !ex.convertir) return null;
    const nom = new TextEncoder().encode(nombre || 'Mapa'), nn = nom.length, pn = ex.reservar(nn);
    try {
      new Uint8Array(ex.memory.buffer, pn, nn).set(nom);
      const r = conBytes(glbBytes, (p, n) => ex.convertir(FORMATOS[formato], p, n, pn, nn, colisiones ? 1 : 0));
      if (r !== 0) return { error: ERRORES[r] || 'código ' + r };
      const datos = new Uint8Array(ex.memory.buffer, ex.convertido_ptr(), ex.convertido_len()).slice(); ex.convertido_soltar(); return { datos };
    } catch (err) { console.warn('motor.wasm convertir:', err); return { error: (err && (err as Error).message) || 'el motor falló' }; }
    finally { ex.liberar(pn, nn); }
  }

  /* Revisor de la construcción (nucleo/src/revisor.rs): piezas planas [clase, objeto, y0, y1, n, x, z, …] y suelo [x0, z0, paso, nx, nz, h…]
     → avisos de 9 números [clase, a, b, x, y, z, x2, z2, valor]. Solo existe en el motor: sin él, null. */
  function revisar(piezas: Float64Array, suelo: Float64Array): Float64Array | { error: string } | null {
    if (!ex || !ex.revisar) return null;
    const np = piezas.length, ns = suelo.length, pp = ex.reservar(np * 8 || 8), ps = ex.reservar(ns * 8 || 8);
    try {
      new Float64Array(ex.memory.buffer, pp, np).set(piezas); new Float64Array(ex.memory.buffer, ps, ns).set(suelo);
      const n = ex.revisar(pp, np, ps, ns); if (n < 0) return { error: n === -1 ? 'piezas mal formadas' : 'suelo mal formado' };
      const out = new Float64Array(ex.memory.buffer, ex.revision_ptr(), n * 9).slice(); ex.revision_soltar(); return out;
    } catch (err) { console.warn('motor.wasm revisar:', err); return { error: (err && (err as Error).message) || 'el motor falló' }; }
    finally { ex.liberar(pp, np * 8 || 8); ex.liberar(ps, ns * 8 || 8); }
  }

  /* Personaje (nucleo/src/personaje): parámetros → GLB con piel, esqueleto humanoide y 5 animaciones. Solo existe en el motor: sin él, null
     (la página de personajes avisa). paso_m: tamaño de la celda (0,006 fino; 0,01 para mapas y juegos). */
  function personaje(parametros: unknown, nombre: string, paso_m = 0.006): { datos: Uint8Array } | { error: string } | null {
    if (!ex || !ex.personaje) return null;
    const json = new TextEncoder().encode(typeof parametros === 'string' ? parametros : JSON.stringify(parametros || {}));
    const nom = new TextEncoder().encode(nombre || 'Personaje'), nn = nom.length, pn = ex.reservar(nn);
    try {
      new Uint8Array(ex.memory.buffer, pn, nn).set(nom);
      const um = Math.round(Math.min(0.03, Math.max(0.004, paso_m)) * 1e6);
      const r = conBytes(json, (p, n) => ex.personaje(p, n, pn, nn, um));
      if (r !== 0) return { error: 'los parámetros del personaje no son un JSON válido' };
      const datos = new Uint8Array(ex.memory.buffer, ex.convertido_ptr(), ex.convertido_len()).slice(); ex.convertido_soltar(); return { datos };
    } catch (err) { console.warn('motor.wasm personaje:', err); return { error: (err && (err as Error).message) || 'el motor falló' }; }
    finally { ex.liberar(pn, nn); }
  }

  /* Texto JSON de entrada → función del motor que deja su respuesta en texto (texto_ptr + la longitud que devuelve) → objeto. */
  function conTexto(f: (p: number, n: number) => number, entrada: unknown): any {
    const u8 = new TextEncoder().encode(typeof entrada === 'string' ? entrada : JSON.stringify(entrada));
    const n = conBytes(u8, f);
    try { return JSON.parse(new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.texto_ptr(), n))); }
    finally { ex.texto_soltar(); }
  }
  /* Cuentas de la edición directa y de las piezas (caja de escalado, puntos, formas, firma y colocación de copias). Solo existen en el
     motor (decisión del dueño: una sola copia): sin él, null y quien llama avisa sin romper. */
  function calcular(pedido: any): any {
    if (!ex || !ex.calcular) return null;
    try { return conTexto((p, n) => ex.calcular(p, n), pedido); } catch (err) { console.warn('motor.wasm calcular:', err); return null; }
  }
  /* Motor de operaciones del mapa (el mismo que usa el MCP en el servidor): {mapa, objetos, grupos, capas, piezas, ids, operaciones}. */
  function operar(entrada: any): any {
    if (!ex || !ex.operar) return null;
    try { return conTexto((p, n) => ex.operar(p, n), entrada); } catch (err) { console.warn('motor.wasm operar:', err); return null; }
  }
  function registro(): any[] | null {
    if (!ex || !ex.operaciones_registro) return null;
    try { const n = ex.operaciones_registro(); try { return JSON.parse(new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.texto_ptr(), n))); } finally { ex.texto_soltar(); } }
    catch (err) { console.warn('motor.wasm registro:', err); return null; }
  }

  window.OOMotor = { listo, activo: () => !!ex, crc32, glb, terreno, textura, texturaMaterial, MATERIALES_MOTOR, convertir, revisar, personaje, calcular, operar, registro, version: VERSION_INTERFAZ };
})();
