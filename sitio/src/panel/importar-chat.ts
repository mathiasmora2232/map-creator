/* Sube una vez a la base las conversaciones que el navegador guardaba por su cuenta (antes vivían en sessionStorage). La copia local se
   borra solo cuando el servidor confirma que guardó los mismos mensajes; si algo falla, se queda y se prueba otra vez al volver a entrar. */
import { api } from '../comun';

const PREFIJO = 'mc-asistente-', UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function importarDe(almacen: Storage): Promise<number> {
  let n = 0;
  for (const clave of Object.keys(almacen)) {
    if (!clave.startsWith(PREFIJO)) continue;
    const resto = clave.slice(PREFIJO.length), crudo = almacen.getItem(clave) || '';
    if (resto !== 'panel' && !UUID.test(resto)) continue;
    let mensajes: unknown;
    try { mensajes = JSON.parse(crudo); } catch { continue; }
    if (!Array.isArray(mensajes) || !mensajes.length) continue;
    try {
      const r = await api<{ id: string; guardados: number }>('/api/asistente/sesiones/importar', {
        method: 'POST', sinRedirigir: true,
        json: resto === 'panel' ? { origen: 'panel', mensajes } : { origen: 'editor', proyecto: resto, mensajes },
      });
      // ≥: si ya estaba importada y se siguió usando, en la base hay más mensajes que aquí
      if (r.id && r.guardados >= mensajes.length && almacen.getItem(clave) === crudo) { almacen.removeItem(clave); n++; }
    } catch { /* se queda en el navegador */ }
  }
  return n;
}

export async function importarChats(): Promise<number> {
  let n = 0;
  try { n += await importarDe(localStorage); } catch { /* sin almacenamiento */ }
  try { n += await importarDe(sessionStorage); } catch { /* sin almacenamiento */ }
  return n;
}
