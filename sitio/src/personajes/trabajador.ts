/* Worker de Personajes: carga motor.wasm (Rust, nucleo/src/personaje) y arma los personajes fuera del hilo de la página, que así no se
   congela mientras se calcula la malla. Mensajes: {id, tipo: 'personaje', parametros, nombre, paso} → {id, datos} | {id, error};
   {id, tipo: 'convertir', formato, glb, nombre} → igual;
   {id, tipo: 'exportar', formato, parametros, nombre, triangulos, lods} → el archivo para juegos. La versión de la interfaz es __VERSION_MOTOR__ (sale de motor/src/lib.rs al compilar, igual que en el editor). */
const VERSION_INTERFAZ = __VERSION_MOTOR__;
const FORMATOS: Record<string, number> = { fbx: 1, obj: 2, unitypackage: 3 };
const ERRORES: Record<number, string> = { 1: 'formato desconocido', 2: 'no es un GLB', 3: 'el GLB está cortado', 4: 'el GLB tiene el JSON roto', 5: 'el GLB tiene un índice fuera de rango', 6: 'el modelo es demasiado grande' };
/* Si el motor es más nuevo que esta página, la página está vieja en la caché: recargar lo arregla. Si es más viejo (o no tiene versión),
   el servidor sirve un motor de otra entrega y recargar no sirve: se dice así. */
function mensajeVersion(motor: number, pagina: number): string {
  if (motor > pagina) return 'Esta página es de una versión anterior del motor (' + pagina + ' y el servidor tiene ' + motor + '): recarga la página (Ctrl+Mayús+R).';
  return 'El motor del servidor (versión ' + (motor || '?') + ') no corresponde a esta página (versión ' + pagina + '). Recargar no lo arregla: avisa a quien administra Map Creator.';
}
const yo = self as unknown as Worker;
const v = /[?&]v=(\w+)/.exec(location.search);
let ex: any = null;

const listo: Promise<string | null> = (async () => {
  try {
    const r = await fetch('/editor/wasm/motor.wasm' + (v ? '?v=' + v[1] : ''), { cache: 'no-cache' });
    if (!r.ok) return 'No se pudo descargar el motor (' + r.status + ').';
    const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
    const e: any = instance.exports;
    const vm = typeof e.version === 'function' ? e.version() : 0;
    if (vm !== VERSION_INTERFAZ || !e.personaje) return mensajeVersion(vm, VERSION_INTERFAZ);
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

/* Personaje para juegos: reducido, una malla con submallas, LODs, textura horneada y paquete de Unity (nucleo::personaje::unity). */
const FORMATOS_JUEGO: Record<string, number> = { glb: 0, fbx: 1, unitypackage: 3 };
function exportarPj(formato: string, parametros: unknown, nombre: string, triangulos: number, lods: boolean): Uint8Array {
  if (!ex.personaje_exportar) throw new Error('El motor no sabe exportar personajes para juegos: recarga la página.');
  const [pj, nj] = escribir(new TextEncoder().encode(JSON.stringify(parametros || {})));
  const [pn, nn] = escribir(new TextEncoder().encode(nombre || 'Personaje'));
  try {
    const r = ex.personaje_exportar(pj, nj, pn, nn, FORMATOS_JUEGO[formato] ?? 9, Math.max(0, Math.round(triangulos || 0)), lods ? 1 : 0);
    if (r !== 0) throw new Error(r === 1 ? 'formato desconocido' : 'los parámetros del personaje no valen');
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
    const datos = m.tipo === 'convertir' ? convertir(m.formato, m.glb, m.nombre)
      : m.tipo === 'exportar' ? exportarPj(m.formato, m.parametros, m.nombre, m.triangulos, m.lods)
      : personaje(m.parametros, m.nombre, m.paso);
    yo.postMessage({ id: m.id, datos, ms: Math.round(performance.now() - t0) }, [datos.buffer]);
  } catch (err: any) { yo.postMessage({ id: m.id, error: (err && err.message) || 'el motor falló' }); }
};
