/* Piezas de la vista de administración que comparten usuarios, roles y enlaces: nombres, chips de rol y nivel, y la tabla de permisos
   efectivos (rol + permisos propios), igual que `permisos.nivel` del servidor. */
import { esc } from '../../comun';
import type { Nivel, OpcionesAdmin, RolCuenta as Rol } from '../../tipos';

export const ROLES: Record<Rol, string> = { admin: 'Administrador', editor: 'Editor', lector: 'Solo lectura' };
export const ROL_AYUDA: Record<Rol, string> = {
  admin: 'Todo, incluido este panel: usuarios, enlaces y registro.',
  editor: 'Crea y edita mapas, assets y lo demás. Puede publicar.',
  lector: 'Mira sus mapas, lo compartido y el catálogo. No crea ni cambia nada.',
};
export const NIVELES: Record<Nivel, string> = { ninguno: 'Sin acceso', ver: 'Solo ver', editar: 'Crear y editar', publicar: 'Editar y publicar' };
const ORDEN: Nivel[] = ['ninguno', 'ver', 'editar', 'publicar'];
/* Qué significa cada nivel en cada sección, en una frase (para la tabla de roles y la vista previa). */
const QUE: Record<string, Partial<Record<Nivel, string>>> = {
  mapas: { ver: 'abre los mapas que le comparten', editar: 'crea y edita sus mapas' },
  exportar: { ninguno: 'no exporta ni importa', editar: 'exporta e importa archivos' },
  mcp: { ninguno: 'sin tokens ni conector', editar: 'crea tokens y usa el MCP' },
  asistente: { ninguno: 'no usa la IA', editar: 'usa el asistente (gasta)' },
};
const QUE_GENERAL: Record<Nivel, string> = { ninguno: 'no lo ve', ver: 'lo ve y lo usa', editar: 'crea y cambia lo suyo', publicar: 'además publica para todos' };
export const queHace = (seccion: string, n: Nivel): string => QUE[seccion]?.[n] || QUE_GENERAL[n];

export const chipRol = (r: Rol): string => `<span class="chip rol-${r}">${ROLES[r]}</span>`;
export const chipNivel = (n: Nivel, propio = false): string =>
  `<span class="chip niv-${n}${propio ? ' propio' : ''}"${propio ? ' title="Distinto de su rol"' : ''}>${NIVELES[n]}</span>`;

/* Nivel efectivo, igual que permisos.nivel del servidor. */
export function nivelEfectivo(op: OpcionesAdmin, rol: Rol, propios: Record<string, Nivel | null | undefined>, seccion: string): Nivel {
  const s = op.secciones.find(x => x.id === seccion);
  if (!s) return 'ninguno';
  if (rol === 'admin') return s.niveles[s.niveles.length - 1];
  let n = (propios[seccion] || op.por_rol[rol][seccion] || 'ninguno') as Nivel;
  if (!s.niveles.includes(n)) n = s.niveles.filter(x => ORDEN.indexOf(x) <= ORDEN.indexOf(n)).pop() || s.niveles[0];
  return n;
}

/* Tabla «qué podrá hacer»: una fila por sección con el nivel efectivo y lo que significa. */
export function tablaEfectiva(op: OpcionesAdmin, rol: Rol, propios: Record<string, Nivel | null | undefined>): string {
  return `<table class="permisos-efectivos"><tbody>${op.secciones.map(s => {
    const n = nivelEfectivo(op, rol, propios, s.id), propio = rol !== 'admin' && !!propios[s.id] && propios[s.id] !== op.por_rol[rol][s.id];
    return `<tr class="${n === 'ninguno' ? 'sin' : ''}"><th>${esc(s.nombre)}</th><td>${chipNivel(n, propio)}</td><td class="tenue">${esc(queHace(s.id, n))}</td></tr>`;
  }).join('')}</tbody></table>`;
}

/* Tabla de roles: secciones × roles, con lo que da cada rol. */
export function tablaRoles(op: OpcionesAdmin): string {
  return `<div class="tabla tabla-roles"><table><thead><tr><th>Sección</th>${op.roles.map(r => `<th>${chipRol(r)}</th>`).join('')}</tr></thead><tbody>
    ${op.secciones.map(s => `<tr><th scope="row">${esc(s.nombre)}</th>${op.roles.map(r => {
      const n = nivelEfectivo(op, r, {}, s.id);
      return `<td>${chipNivel(n)}<small class="tenue">${esc(queHace(s.id, n))}</small></td>`;
    }).join('')}</tr>`).join('')}
    <tr><th scope="row">Este panel</th>${op.roles.map(r => `<td>${r === 'admin' ? '<span class="chip niv-publicar">Sí</span><small class="tenue">usuarios, enlaces, registro</small>' : '<span class="chip niv-ninguno">No</span>'}</td>`).join('')}</tr>
  </tbody></table></div>`;
}

/* Selects «Como el rol / nivel» por sección (ficha de usuario y enlaces). name="p_<seccion>", data-seccion. */
export function selectsPermisos(op: OpcionesAdmin, rol: Rol, propios: Record<string, Nivel | null | undefined>): string {
  return op.secciones.map(s => `<label class="campo"><span>${esc(s.nombre)}</span><select name="p_${s.id}" data-seccion="${s.id}"${rol === 'admin' ? ' disabled' : ''}>
    <option value="">Como el rol (${NIVELES[op.por_rol[rol][s.id] || 'ninguno']})</option>
    ${s.niveles.map(n => `<option value="${n}"${propios[s.id] === n ? ' selected' : ''}>${NIVELES[n]}</option>`).join('')}</select></label>`).join('');
}

/* Lee los selects de arriba: {seccion: nivel} solo con los que no son «como el rol». */
export function leerPermisos(raiz: ParentNode): Record<string, Nivel> {
  const p: Record<string, Nivel> = {};
  raiz.querySelectorAll<HTMLSelectElement>('select[data-seccion]').forEach(s => { if (s.value) p[s.dataset.seccion!] = s.value as Nivel; });
  return p;
}

export function repintarComoRol(raiz: ParentNode, op: OpcionesAdmin, rol: Rol): void {
  raiz.querySelectorAll<HTMLSelectElement>('select[data-seccion]').forEach(s => {
    s.options[0].textContent = `Como el rol (${NIVELES[op.por_rol[rol][s.dataset.seccion!] || 'ninguno']})`;
    s.disabled = rol === 'admin';
  });
}

export const iniciales = (nombre: string): string => nombre.trim().split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase() || '?';
