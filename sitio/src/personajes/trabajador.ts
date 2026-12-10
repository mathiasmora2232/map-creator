/* Worker de Personajes: carga motor.wasm (Rust, nucleo/src/personaje) y arma los personajes fuera del hilo de la página, que así no se
   congela mientras se calcula la malla. Mensajes: {id, tipo: 'personaje', parametros, nombre, paso} → {id, datos} | {id, error};
   {id, tipo: 'convertir', formato, glb, nombre} → igual. Misma interfaz que editor/src/nucleo/motor.ts (VERSION 8). */
const VERSION_INTERFAZ = 8;
const FORMATOS: Record<string, number> = { fbx: 1, obj: 2, unitypackage: 3 };
const ERRORES: Record<number, string> = { 1: 'formato desconocido', 2: 'no es un GLB', 3: 'el GLB está cortado', 4: 'el GLB tiene el JSON roto', 5: 'el GLB tiene un índice fuera de rango', 6: 'el modelo es demasiado grande' };
const yo = self as unknown as Worker;
const v = /[?&]v=(\w+)/.exec(location.search);
let ex: any = null;

const listo: Promise<string | null> = (async () => {
  try {
    const r = await fetch('/editor/wasm/motor.wasm' + (v ? '?v=' + v[1] : ''), { cache: 'no-cache' });
    if (!r.ok) return 'No se pudo descargar el motor (' + r.status + ').';
    const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
    const e: any = instance.exports;
    if (typeof e.version !== 'function' || e.version() !== VERSION_INTERFAZ || !e.personaje) return 'El motor es de otra versión: recarga la página.';
    ex = e; return null;
  } catch (err: any) { return 'Este navegador no pudo cargar el motor: ' + (err && err.message); }
})();

function escribir(u8: Uint8Array): [number, number] {
  const n = u8.byteLength || 1, p = ex.reservar(n);
  new Uint8Array(ex.memory.buffer, p, u8.byteLength).set(u8);
  return [p, n];
}
function leerConvertido(): Uint8Array {
  const d = new Uint8Array(ex.memory.buffer, ex.convertido_ptr(), ex.convertido_len()).slice();
  ex.convertido_soltar();
  return d;
}

function personaje(parametros: unknown, nombre: string, paso: number): Uint8Array {
  const [pj, nj] = escribir(new TextEncoder().encode(JSON.stringify(parametros || {})));
  const [pn, nn] = escribir(new TextEncoder().encode(nombre || 'Personaje'));
  try {
    const um = Math.round(Math.min(0.03, Math.max(0.004, paso)) * 1e6);
    const r = ex.personaje(pj, nj, pn, nn, um);
    if (r !== 0) throw new Error('los parámetros del personaje no valen');
    return leerConvertido();
  } finally { ex.liberar(pj, nj); ex.liberar(pn, nn); }
}

function convertir(formato: string, glb: Uint8Array, nombre: string): Uint8Array {
  const [pg, ng] = escribir(glb);
  const [pn, nn] = escribir(new TextEncoder().encode(nombre || 'Personaje'));
  try {
    const r = ex.convertir(FORMATOS[formato] || 0, pg, glb.byteLength, pn, nn, 0);
    if (r !== 0) throw new Error(ERRORES[r] || 'código ' + r);
    return leerConvertido();
  } finally { ex.liberar(pg, ng); ex.liberar(pn, nn); }
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data || {};
  const fallo = await listo;
  if (fallo) { yo.postMessage({ id: m.id, error: fallo }); return; }
  try {
    const t0 = performance.now();
    const datos = m.tipo === 'convertir' ? convertir(m.formato, m.glb, m.nombre) : personaje(m.parametros, m.nombre, m.paso);
    yo.postMessage({ id: m.id, datos, ms: Math.round(performance.now() - t0) }, [datos.buffer]);
  } catch (err: any) { yo.postMessage({ id: m.id, error: (err && err.message) || 'el motor falló' }); }
};
