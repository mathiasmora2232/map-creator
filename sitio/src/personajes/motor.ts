/* Cliente del worker de Personajes (trabajador.ts): promesas para armar un personaje y convertirlo a FBX o .unitypackage.
   Un pedido nuevo de armar deja sin efecto el anterior que aún esperaba (al mover un deslizador solo cuenta el último). */
export interface Hecho { datos: Uint8Array; ms: number }
type Espera = { ok: (h: Hecho) => void; mal: (e: Error) => void };

const yo = document.querySelector<HTMLScriptElement>('script[src*="/sitio/js/personajes.js"]');
const ver = yo && /[?&]v=(\w+)/.exec(yo.src);
let trabajador: Worker | null = null;
const esperas = new Map<number, Espera>();
let sig = 1;

function w(): Worker {
  if (trabajador) return trabajador;
  trabajador = new Worker('/sitio/js/personajes_motor.js' + (ver ? '?v=' + ver[1] : ''));
  trabajador.onmessage = (e: MessageEvent) => {
    const m = e.data, es = esperas.get(m.id);
    if (!es) return;
    esperas.delete(m.id);
    if (m.error) es.mal(new Error(m.error)); else es.ok({ datos: m.datos, ms: m.ms });
  };
  trabajador.onerror = () => { for (const es of esperas.values()) es.mal(new Error('El motor se detuvo.')); esperas.clear(); trabajador = null; };
  return trabajador;
}

function pedir(msg: Record<string, unknown>, transferir: Transferable[] = []): Promise<Hecho> {
  const id = sig++;
  return new Promise((ok, mal) => { esperas.set(id, { ok, mal }); w().postMessage({ ...msg, id }, transferir); });
}

export const armar = (parametros: unknown, nombre: string, paso: number): Promise<Hecho> => pedir({ tipo: 'personaje', parametros, nombre, paso });
export const convertir = (formato: 'fbx' | 'unitypackage', glb: Uint8Array, nombre: string): Promise<Hecho> =>
  pedir({ tipo: 'convertir', formato, glb: glb.slice(), nombre });
