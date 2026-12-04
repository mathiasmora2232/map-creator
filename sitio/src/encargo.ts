/* Encargos del asistente (api/app/rutas/encargos.py): el trabajo de cada mensaje corre en el servidor. La página crea el encargo, mira su
   avance por eventos (EventSource: se reconecta solo y sigue donde se quedó con Last-Event-ID) y lo retoma al volver. Lo usan el chat del
   panel y la burbuja del creador (el editor tiene su propia copia en editor/src/nucleo/asistente.ts, que no se empaqueta con esto). */

export interface Encargo {
  id: string; sesion: string;
  estado: 'en_cola' | 'trabajando' | 'esperando' | 'terminado' | 'detenido' | 'error';
  actividad: string; motivo: string; error: string;
  pasos: number; tope_pasos: number; gasto: number; tope_gasto: number;
  detener: boolean; revisar: boolean; tomado: boolean; creado: string; actualizado: string;
}

export const activo = (e: Encargo | null | undefined): boolean => !!e && ['en_cola', 'trabajando', 'esperando'].includes(e.estado);
export const ENC = '/api/asistente/encargos/';
/** La respuesta de un POST puede llegar después del evento que ya trae un estado más nuevo: gana el más reciente. */
export const masNuevo = (viejo: Encargo | null, nuevo: Encargo): Encargo =>
  (viejo && viejo.id === nuevo.id && viejo.actualizado > nuevo.actualizado ? viejo : nuevo)   // misma forma y en UTC: se comparan como texto;
/** Id de un envío: si el navegador o la red lo repiten, el servidor devuelve el mismo encargo. */
export const nuevaClave = (): string => Math.random().toString(36).slice(2) + Date.now().toString(36);
/** Id de esta pestaña, para tomar las herramientas que esperan al navegador. */
export const PESTANA = nuevaClave();

export class ErrorEncargo extends Error {
  constructor(mensaje: string, public code = '', public datos: any = {}) { super(mensaje); }
}

/** Como api(), pero el error trae el cuerpo entero (p. ej. el encargo en marcha de un 409 «ocupada»). */
export async function pedir<T = any>(ruta: string, json?: unknown): Promise<T> {
  const r = await fetch(ruta, { method: json === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: json === undefined ? {} : { 'Content-Type': 'application/json' }, body: json === undefined ? undefined : JSON.stringify(json) });
  const j = await r.json().catch(() => ({ error: 'Se cortó la conexión. Lo que terminó está guardado.' }));
  if (!r.ok || j.error) throw new ErrorEncargo(j.error || 'Algo salió mal (' + r.status + ').', j.code || '', j);
  return j as T;
}

export interface AlMirar {
  mensaje: (n: number, m: { role: string; content: any }) => void;
  encargo: (e: Encargo | null) => void;
  revisiones?: (r: Record<string, string>) => void;
}
/** Mira una conversación desde el mensaje «desde». Devuelve la función que deja de mirar. */
export function mirar(sid: string, desde: number, al: AlMirar): () => void {
  const f = new EventSource('/api/asistente/sesiones/' + encodeURIComponent(sid) + '/vivo?desde=' + desde);
  f.addEventListener('mensaje', ev => { const d = JSON.parse((ev as MessageEvent).data); al.mensaje(d.n, { role: d.role, content: d.content }); });
  f.addEventListener('encargo', ev => al.encargo(JSON.parse((ev as MessageEvent).data)));
  f.addEventListener('revisiones', ev => al.revisiones?.(JSON.parse((ev as MessageEvent).data) || {}));
  return () => f.close();
}

/** Qué hace ahora el encargo, en palabras. `etiqueta` traduce el nombre de una herramienta; `local` es lo que ejecuta esta pestaña. */
export function actividad(e: Encargo, etiqueta: (nombre: string) => string, dondeEspera = 'la página', local = ''): string {
  const i = e.actividad.indexOf(':'), que = i < 0 ? e.actividad : e.actividad.slice(0, i), mas = i < 0 ? '' : e.actividad.slice(i + 1);
  if (e.estado === 'en_cola') return 'En cola…';
  if (que === 'reintentando') return 'La API de Claude no responde; reintento ' + mas + ' de 3…';
  if (que === 'revisando') return 'Revisando lo que hizo…';
  if (que === 'herramienta') return etiqueta(mas) + '…';
  if (e.estado === 'esperando') {
    if (local) return local + '…';
    const nombres = mas.split(',').filter(Boolean).map(etiqueta).join(', ');
    return e.tomado ? 'Otra pestaña está ejecutando: ' + nombres + '…' : 'Esperando a ' + dondeEspera + ' para: ' + nombres + '.';
  }
  return 'Pensando…';
}

/** Lo que hay que enseñar cuando el encargo ya no trabaja (error, topes, detenido…), o '' si nada. Solo si es reciente. */
export function finalDe(e: Encargo | null): { texto: string; reintentar: boolean; clase: string } | null {
  if (!e || activo(e) || Date.now() - Date.parse(e.actualizado) > 36e5) return null;
  if (e.estado === 'error') return { texto: e.error || 'Falló el asistente.', reintentar: true, clase: 'm-err' };
  if (e.error) return { texto: e.error, reintentar: false, clase: 'm-err' };
  if (e.estado === 'detenido' && e.motivo === 'detenido') return { texto: 'Detenido.', reintentar: false, clase: 'm-her av' };
  return null;
}
