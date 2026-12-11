/* #admin (solo administradores): resumen, usuarios (buscador y filtros; rol, permisos por sección, IA, suspender, sesiones, borrar), tabla
   de roles, enlaces de registro (admin_enlaces.ts), solicitudes, fallos reportados (admin_fallos.ts), tokens de desarrollo del MCP admin (admin_tokens.ts) y registro de lo que pasa en la plataforma (filtrable). La ficha de cada
   usuario se abre en un diálogo propio (#dlgUsuario). Chips y tabla de permisos: admin_comun.ts. */
import { api, aviso, esc, fechaRel } from '../../comun';
import { ls } from '../../dom';
import type { ActividadUsuario, EventoAuditoria, Invitacion, OpcionesAdmin, PaginaAuditoria, ResumenAdmin, RolCuenta as Rol, SolicitudAcceso, UsuarioAdmin } from '../../tipos';
import { principal, tamano, yo } from '../estado';
import { cabecera } from '../piezas';
import { chipRol, iniciales, leerPermisos, repintarComoRol, ROL_AYUDA, ROLES, selectsPermisos, tablaEfectiva, tablaRoles } from './admin_comun';
import { abrirEnlace, clicEnlaces, pintarEnlaces } from './admin_enlaces';
import { clicTokens, pintarTokens } from './admin_tokens';
import { clicFallosAdmin, pintarFallos } from './admin_fallos';

const dato = (n: string | number, t: string): string => `<div class="cifra"><b>${n}</b><span>${t}</span></div>`;
const TIPOS: Record<string, string> = { sesion: 'Sesiones', admin: 'Administración', plataforma: 'Plataforma' };
const usd = (n: number): string => 'US$ ' + n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: n && n < 0.1 ? 4 : 2 });
const fecha = (iso: string): string => new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

let pestana = ls('mc-admin-tab') || 'usuarios';
let opciones: OpcionesAdmin | null = null;
let usuarios: UsuarioAdmin[] = [];
let filtroUsuarios = '';
let filtroRol = '';
let filtroEstado = '';
let filtros: Record<string, string> = {};
let eventos: EventoAuditoria[] = [];
let siguiente: number | null = null;
let ficha: UsuarioAdmin | null = null;
let solicitudes: SolicitudAcceso[] = [];
const ESTADO_SOL: Record<SolicitudAcceso['estado'], string> = { pendiente: 'Pendiente', atendida: 'Atendida', descartada: 'Descartada' };

export async function vistaAdmin(): Promise<void> {
  if (!yo.es_admin) { location.hash = '#inicio'; return; }
  const cab = cabecera('Administración', 'Quién entra, qué puede usar cada persona y qué pasa en la plataforma.', '<button class="btn prim" data-a="nuevo-registro">Nuevo enlace de registro</button>');
  principal.innerHTML = cab + '<div class="cargando">Cargando…</div>';
  if (/pestana=solicitudes/.test(location.hash)) pestana = 'solicitudes';   /* enlace del correo de aviso */
  if (/pestana=fallos/.test(location.hash)) pestana = 'fallos';
  const [r, enlaces, us, op, sol] = await Promise.all([api<ResumenAdmin>('/api/admin/resumen'), api<Invitacion[]>('/api/invitaciones'), api<UsuarioAdmin[]>('/api/admin/usuarios'),
    opciones ? Promise.resolve(opciones) : api<OpcionesAdmin>('/api/admin/opciones'), api<{ pendientes: number; solicitudes: SolicitudAcceso[] }>('/api/admin/solicitudes')]);
  usuarios = us; opciones = op; solicitudes = sol.solicitudes;
  const activos = enlaces.filter(i => i.estado === 'activa').length;
  const pest = [['usuarios', `Usuarios <span class="mono tenue">${us.length}</span>`], ['roles', 'Roles y permisos'],
    ['enlaces', `Enlaces de registro <span class="mono tenue">${activos}</span>`], ['solicitudes', `Solicitudes${sol.pendientes ? ` <span class="insignia acc">${sol.pendientes}</span>` : ''}`],
    ['fallos', `Fallos reportados${r.fallos_nuevos ? ` <span class="insignia acc">${r.fallos_nuevos}</span>` : ''}`], ['registro', 'Registro de actividad'], ['tokens', 'Tokens de desarrollo']];
  principal.innerHTML = cab + `
    <div class="cifras">${dato(r.usuarios, 'usuarios')}${dato(r.activos_7d, 'activos esta semana')}${r.suspendidos ? dato(r.suspendidos, 'suspendidos') : ''}${dato(r.proyectos, 'mapas')}${r.ia ? dato(usd(r.gasto_ia_mes), `IA este mes · ${r.llamadas_ia_mes} llamadas`) : ''}${dato(tamano(r.bytes_archivos), 'en archivos')}${dato(tamano(r.bytes_base), 'base de datos')}</div>
    <div class="nota-reg ${r.registro_abierto ? 'abierto' : ''}">${r.registro_abierto
      ? '<b>El registro está abierto:</b> cualquiera puede crearse una cuenta. Para que sea solo por invitación, pon <code>OO_REGISTRO_ABIERTO=false</code> en el <code>.env</code> del servidor y reinicia.'
      : '<b>El registro es solo por invitación.</b> Para dar de alta a alguien, crea un enlace de registro: eliges con qué rol y permisos entra.'}</div>
    ${r.correo ? '' : '<div class="nota-reg abierto"><b>Correo desactivado:</b> falta configurar <code>SMTP_HOST</code> en el servidor. Sin correo no se verifican las cuentas ni se puede recuperar la contraseña.</div>'}
    <p class="tenue peq-t">Sesiones: el acceso dura ${op.sesion.acceso_horas} h y se renueva solo; se cierra tras ${op.sesion.inactividad_horas} h sin uso (${op.sesion.mantener_dias} días para quien activa «Mantener sesión»).</p>
    <nav class="pestanas-cuenta" role="tablist">${pest.map(([k, n]) => `<button role="tab" data-a="adm-pestana" data-t="${k}" aria-selected="${k === pestana}" class="${k === pestana ? 'on' : ''}">${n}</button>`).join('')}</nav>
    <div id="admCuerpo"></div>`;
  if (pestana === 'enlaces') {
    pintarEnlaces($c(), enlaces, op);
  } else if (pestana === 'roles') {
    pintarRoles();
  } else if (pestana === 'solicitudes') {
    pintarSolicitudes();
  } else if (pestana === 'tokens') {
    await pintarTokens($c());
  } else if (pestana === 'fallos') {
    await pintarFallos($c(), insigniaFallos);
  } else if (pestana === 'registro') {
    pintarFiltros(); await cargarRegistro(false);
  } else pintarUsuarios();
}

const $c = (): HTMLElement => document.getElementById('admCuerpo') as HTMLElement;

/* la insignia de la pestaña «Fallos reportados» sigue a los nuevos sin repintar todo */
function insigniaFallos(): void {
  api<ResumenAdmin>('/api/admin/resumen').then(r => {
    const t = document.querySelector('[data-a="adm-pestana"][data-t="fallos"]'); if (!t) return;
    t.innerHTML = 'Fallos reportados' + (r.fallos_nuevos ? ` <span class="insignia acc">${r.fallos_nuevos}</span>` : '');
  }).catch(() => { /* sin insignia */ });
}

/* ── roles ── */
function pintarRoles(): void {
  const op = opciones!;
  $c().innerHTML = `<section class="bloque">
    <div class="roles-tarjetas">${op.roles.map(r => `<article class="rol-tarjeta rol-${r}">${chipRol(r)}<p>${ROL_AYUDA[r]}</p>
      <small class="tenue">${usuarios.filter(u => u.rol === r).length} ${usuarios.filter(u => u.rol === r).length === 1 ? 'persona' : 'personas'}</small></article>`).join('')}</div>
    <p class="ayuda">Lo que da cada rol por sección. A cada persona se le puede subir o bajar una sección en su ficha («a medida»), y a los enlaces de registro también.</p>
    ${tablaRoles(op)}</section>`;
}

/* ── solicitudes de acceso (portada → «Pedir acceso») ── */
function pintarSolicitudes(): void {
  const btn = (s: SolicitudAcceso, estado: SolicitudAcceso['estado'], txt: string): string => s.estado === estado ? '' : `<button class="btn peq" data-a="adm-solicitud" data-id="${esc(s.id)}" data-e="${estado}">${txt}</button>`;
  $c().innerHTML = `<section class="bloque"><p class="ayuda">Quien pide acceso desde la portada aparece aquí. Para darle de alta, crea un enlace de registro («Invitar») y envíaselo; luego márcala como atendida.</p>
    ${solicitudes.length ? `<div class="adm-solicitudes">${solicitudes.map(s => `<article class="adm-sol ${s.estado}">
      <div class="adm-sol-cab"><b>${esc(s.nombre)}</b> <a class="mono" href="mailto:${esc(s.email)}">${esc(s.email)}</a>
        <span class="insignia${s.estado === 'pendiente' ? ' acc' : ''}">${ESTADO_SOL[s.estado]}</span><time title="${esc(fecha(s.creado))}">${fechaRel(s.creado)}</time></div>
      ${s.mensaje ? `<p>${esc(s.mensaje)}</p>` : ''}
      <div class="fila-btn">${s.estado === 'pendiente' ? '<button class="btn peq prim" data-a="nuevo-registro">Invitar</button>' : ''}${btn(s, 'atendida', 'Marcar atendida')}${btn(s, 'descartada', 'Descartar')}${btn(s, 'pendiente', 'Volver a pendiente')}
        ${s.atendida_por ? `<span class="tenue peq-t">${ESTADO_SOL[s.estado]} por ${esc(s.atendida_por)}</span>` : ''}</div></article>`).join('')}</div>`
      : '<div class="vacio peq"><p>Todavía nadie ha pedido acceso.</p></div>'}</section>`;
}

/* ── usuarios ── */
function estadoIA(u: UsuarioAdmin): string {
  if (u.permisos.asistente === 'ninguno') return '<span class="tenue">sin IA</span>';
  return `${usd(u.gasto_mes)} <small class="tenue">· ${u.llamadas_mes} llam.</small>`;
}
const ESTADOS_U: Record<string, [string, (u: UsuarioAdmin) => boolean]> = {
  activos: ['Activos', u => !u.suspendido], suspendidos: ['Suspendidos', u => !!u.suspendido],
  medida: ['A medida', u => Object.keys(u.permisos_propios).length > 0], nunca: ['Nunca entraron', u => !u.ultimo_login],
};
function pintarUsuarios(): void {
  const q = filtroUsuarios.trim().toLowerCase();
  const lista = usuarios.filter(u => (!q || u.nombre.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    && (!filtroRol || u.rol === filtroRol) && (!filtroEstado || ESTADOS_U[filtroEstado][1](u)));
  const cuenta = (r: string): number => usuarios.filter(u => u.rol === r).length;
  $c().innerHTML = `<section class="bloque">
    <div class="adm-barra">
      <input type="search" id="admBuscarUsuario" class="buscador" placeholder="Buscar por nombre o correo" value="${esc(filtroUsuarios)}" aria-label="Buscar usuarios">
      <div class="segmentado" role="group" aria-label="Filtrar por rol"><button type="button" data-a="adm-frol" data-f="" aria-pressed="${!filtroRol}">Todos ${usuarios.length}</button>${(Object.keys(ROLES) as Rol[]).map(r =>
        `<button type="button" data-a="adm-frol" data-f="${r}" aria-pressed="${filtroRol === r}">${ROLES[r]} ${cuenta(r)}</button>`).join('')}</div>
      <select id="admFiltroEstado" aria-label="Filtrar por estado"><option value="">Cualquier estado</option>${Object.entries(ESTADOS_U).map(([k, [n]]) => `<option value="${k}"${filtroEstado === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
    </div>
    <div class="tabla tabla-usuarios"><table><thead><tr><th>Usuario</th><th>Rol</th><th>Último login</th><th>Sesiones</th><th>Mapas</th><th>IA este mes</th><th></th></tr></thead><tbody>
      ${lista.map(u => `<tr class="${u.suspendido ? 'apagado' : ''}"><td><div class="persona"><span class="avatar-ini rol-${u.rol}" aria-hidden="true">${esc(iniciales(u.nombre))}</span><span><b>${esc(u.nombre)}</b>${u.id === yo.id ? ' <span class="tenue">(tú)</span>' : ''}<br><small class="tenue mono">${esc(u.email)}</small></span></div></td>
        <td>${chipRol(u.rol)}${u.suspendido ? ' <span class="chip est-revocada">Suspendido</span>' : ''}${Object.keys(u.permisos_propios).length ? ' <span class="chip medida" title="Tiene permisos propios distintos de su rol">a medida</span>' : ''}</td>
        <td>${u.ultimo_login ? `<span title="${esc(fecha(u.ultimo_login))}">${fechaRel(u.ultimo_login)}</span>` : '<span class="tenue">nunca</span>'}</td>
        <td>${u.sesiones_activas || '<span class="tenue">0</span>'}</td><td>${u.proyectos}</td><td>${estadoIA(u)}</td>
        <td><button class="btn peq" data-a="adm-usuario" data-id="${esc(u.id)}">Gestionar</button></td></tr>`).join('') || '<tr><td colspan="7" class="tenue">Nadie coincide.</td></tr>'}
    </tbody></table></div></section>`;
  (document.getElementById('admFiltroEstado') as HTMLSelectElement).addEventListener('change', e => { filtroEstado = (e.target as HTMLSelectElement).value; pintarUsuarios(); });
  const b = document.getElementById('admBuscarUsuario') as HTMLInputElement;
  b.addEventListener('input', () => { filtroUsuarios = b.value; const pos = b.selectionStart; pintarUsuarios(); const n = document.getElementById('admBuscarUsuario') as HTMLInputElement; n.focus(); n.setSelectionRange(pos, pos); });
}

function dialogo(): HTMLDialogElement {
  let d = document.getElementById('dlgUsuario') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog'); d.id = 'dlgUsuario'; d.className = 'ancho'; d.setAttribute('aria-labelledby', 'tUsuario');
    document.body.appendChild(d);
    d.addEventListener('submit', e => { e.preventDefault(); guardarFicha(); });
    d.addEventListener('change', e => { const t = e.target as HTMLElement; if (t.matches('select[name="rol"]')) repintarNivelesRol(); if (t.matches('select')) previaFicha(); });
  }
  return d;
}

const limite = (v: number | null, servidor: number, unidad: string): string => v !== null ? '' : (servidor ? `Servidor: ${servidor}${unidad}` : 'Servidor: sin límite');

async function abrirUsuario(id: string): Promise<void> {
  const d = dialogo(), op = opciones!;
  d.innerHTML = '<div class="dlg-cuerpo"><div class="cargando">Cargando…</div></div>'; if (!d.open) d.showModal();
  let act: ActividadUsuario;
  try { act = await api<ActividadUsuario>(`/api/admin/usuarios/${id}/actividad`); } catch (ex: any) { d.close(); aviso(ex.message, 'err'); return; }
  const u = act.usuario; ficha = u;
  const yoMismo = u.id === yo.id, L = op.limites_servidor;
  const num = (n: string, v: number | null, ph: string, paso = '1'): string => `<input type="number" name="${n}" min="0" step="${paso}" value="${v ?? ''}" placeholder="${esc(ph)}">`;
  const mini = (n: string | number, t: string): string => `<div><b>${n}</b><span>${t}</span></div>`;
  d.innerHTML = `<form method="dialog" novalidate>
    <div class="dlg-cab ficha-cab"><div class="persona"><span class="avatar-ini grande rol-${u.rol}" aria-hidden="true">${esc(iniciales(u.nombre))}</span>
      <span><h2 id="tUsuario">${esc(u.nombre)}</h2><small class="tenue mono">${esc(u.email)}</small>
      <span class="chips">${chipRol(u.rol)}${u.suspendido ? `<span class="chip est-revocada">Suspendido ${fechaRel(u.suspendido)}</span>` : '<span class="chip est-activa">Activa</span>'}${Object.keys(u.permisos_propios).length ? '<span class="chip medida">a medida</span>' : ''}${u.fijo_admin ? '<span class="chip">OO_ADMINS</span>' : ''}</span></span></div>
      <button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
    <div class="dlg-cuerpo adm-ficha">
      <div class="cifras-mini ficha-cifras">${mini(fechaRel(u.creado), 'alta')}${mini(u.ultimo_login ? fechaRel(u.ultimo_login) : 'nunca', 'último login')}${mini(u.proyectos, 'mapas')}${mini(act.sesiones.length, 'sesiones abiertas')}${mini(usd(u.gasto_mes), `IA este mes · ${u.llamadas_mes} llam.`)}</div>

      <section class="ficha-bloque"><h3>Rol y permisos</h3>
        <div class="ficha-permisos">
          <div>
            <label class="campo"><span>Rol</span><select name="rol" ${u.fijo_admin ? 'disabled title="Fijado en el servidor (OO_ADMINS)"' : ''}>${op.roles.map(r => `<option value="${r}"${r === u.rol ? ' selected' : ''}>${ROLES[r]}</option>`).join('')}</select>
              <small id="fichaRolAyuda">${u.fijo_admin ? 'Fijado en el servidor (<code>OO_ADMINS</code>): no se cambia desde aquí.' : ROL_AYUDA[u.rol]}</small></label>
            <details class="enl-perm-det"${Object.keys(u.permisos_propios).length ? ' open' : ''}><summary>Ajustar permisos por sección</summary>
              <div class="adm-permisos">${selectsPermisos(op, u.rol, u.permisos_propios)}</div></details>
          </div>
          <aside class="enl-previa" id="fichaPrevia" aria-live="polite"></aside>
        </div>
      </section>

      <section class="ficha-bloque"><h3>Asistente IA</h3>
        <p class="tenue peq-t">Vacío = el límite del servidor; 0 = no puede usarlo. Este mes: <b>${u.llamadas_mes}</b> llamadas, <b>${u.tokens_mes.toLocaleString('es')}</b> tokens, <b>${usd(u.gasto_mes)}</b>.</p>
        <div class="adm-limites">
          <label class="campo"><span>Llamadas por hora</span>${num('ia_llamadas_hora', u.ia_llamadas_hora, limite(null, L.llamadas_hora, ''))}</label>
          <label class="campo"><span>Llamadas por día</span>${num('ia_llamadas_dia', u.ia_llamadas_dia, limite(null, L.llamadas_dia, ''))}</label>
          <label class="campo"><span>Tope de gasto al mes (US$)</span>${num('ia_tope_mes', u.ia_tope_mes, limite(null, L.tope_mes, ' US$'), '0.01')}</label>
          <label class="campo"><span>Tokens al mes</span>${num('ia_tokens_mes', u.ia_tokens_mes, limite(null, L.tokens_mes, ''))}</label>
        </div>
        ${act.uso.length > 1 ? `<p class="tenue peq-t">Meses anteriores: ${act.uso.slice(1, 6).map(m => `${m.mes}: ${usd(m.gasto)} (${m.llamadas})`).join(' · ')}</p>` : ''}
      </section>
      <p class="error-form" id="errUsuario" role="alert"></p>
      <div class="fila-btn ficha-guardar"><button class="btn prim" type="submit">Guardar cambios</button></div>

      <section class="ficha-bloque"><h3>Sesiones abiertas <span class="mono tenue">${act.sesiones.length}</span></h3>
        <div class="sesiones">${act.sesiones.map(s => `<div class="sesion"><span class="datos"><b>${esc(s.dispositivo)}</b><small>${s.ip ? esc(s.ip) + ' · ' : ''}abierta ${fechaRel(s.creado)} · usada ${fechaRel(s.ultimo_uso)}</small></span></div>`).join('') || '<p class="tenue">Ninguna.</p>'}</div>
        <div class="fila-btn"><button class="btn" type="button" data-a="adm-cerrar-sesiones" data-id="${esc(u.id)}"${act.sesiones.length ? '' : ' disabled'}>Cerrar todas sus sesiones</button></div>
      </section>

      ${yoMismo ? '' : `<section class="ficha-bloque zona-peligro"><h3>Cuenta</h3><div class="fila-btn">
        <button class="btn" type="button" data-a="adm-suspender" data-id="${esc(u.id)}">${u.suspendido ? 'Reactivar la cuenta' : 'Suspender la cuenta'}</button>
        ${u.fijo_admin ? '' : `<button class="btn peligro" type="button" data-a="adm-borrar" data-id="${esc(u.id)}">Borrar la cuenta…</button>`}</div></section>`}

      <section class="ficha-bloque"><h3>Últimos eventos</h3>
        <div class="adm-eventos">${act.eventos.slice(0, 25).map(filaEvento).join('') || '<p class="tenue">Sin eventos.</p>'}</div></section>
    </div></form>`;
  previaFicha();
}

function previaFicha(): void {
  const d = dialogo(), rol = (d.querySelector('select[name="rol"]') as HTMLSelectElement).value as Rol;
  const caja = d.querySelector('#fichaPrevia') as HTMLElement | null; if (!caja) return;
  caja.innerHTML = `<p>Con esto, <b>${esc(ficha?.nombre || '')}</b> puede:</p>${tablaEfectiva(opciones!, rol, leerPermisos(d))}`;
}

function repintarNivelesRol(): void {
  const d = dialogo(), rol = (d.querySelector('select[name="rol"]') as HTMLSelectElement).value as Rol;
  repintarComoRol(d, opciones!, rol);
  const ay = d.querySelector('#fichaRolAyuda') as HTMLElement | null; if (ay && !ficha?.fijo_admin) ay.textContent = ROL_AYUDA[rol];
}

async function guardarFicha(): Promise<void> {
  const d = dialogo(), u = ficha; if (!u) return;
  const f = d.querySelector('form') as HTMLFormElement, err = d.querySelector('#errUsuario') as HTMLElement; err.textContent = '';
  const cuerpo: Record<string, unknown> = {}, perm: Record<string, string | null> = {};
  const rol = (f.elements.namedItem('rol') as HTMLSelectElement).value;
  if (rol !== u.rol) cuerpo.rol = rol;
  d.querySelectorAll<HTMLSelectElement>('select[data-seccion]').forEach(s => {
    const v = s.value || null, antes = u.permisos_propios[s.dataset.seccion!] || null;
    if (v !== antes) perm[s.dataset.seccion!] = v;
  });
  if (Object.keys(perm).length) cuerpo.permisos = perm;
  for (const k of ['ia_llamadas_hora', 'ia_llamadas_dia', 'ia_tope_mes', 'ia_tokens_mes'] as const) {
    const t = (f.elements.namedItem(k) as HTMLInputElement).value.trim(), v = t === '' ? null : Number(t);
    if (v !== null && (!isFinite(v) || v < 0)) { err.textContent = 'Los límites son números de 0 en adelante (o vacíos).'; return; }
    if (v !== u[k]) cuerpo[k] = v;
  }
  if (!Object.keys(cuerpo).length) { aviso('No hay cambios.'); return; }
  try {
    await api(`/api/admin/usuarios/${u.id}`, { method: 'PATCH', json: cuerpo });
    aviso('Cambios guardados.'); await refrescarUsuarios(u.id);
  } catch (ex: any) { err.textContent = ex.message; }
}

async function refrescarUsuarios(abrir?: string): Promise<void> {
  usuarios = await api<UsuarioAdmin[]>('/api/admin/usuarios');
  if (pestana === 'usuarios' && document.getElementById('admCuerpo')) pintarUsuarios();
  if (abrir && dialogo().open) await abrirUsuario(abrir);
}

/* ── registro ── */
function filaEvento(e: EventoAuditoria): string {
  const nombre = opciones?.eventos[e.evento] || e.evento;
  const quien = e.usuario_nombre ? `${esc(e.usuario_nombre)}` : (e.usuario_email ? `<span class="mono">${esc(e.usuario_email)}</span>` : '');
  const actor = e.actor_id && e.actor_id !== e.usuario_id ? `<span class="tenue">por ${esc(e.actor_nombre || '¿?')}</span> ` : '';
  return `<div class="adm-ev ${e.tipo}"><time title="${esc(new Date(e.creado).toLocaleString('es'))}">${fecha(e.creado)}</time>
    <span class="insignia">${TIPOS[e.tipo] || e.tipo}</span><span><b>${esc(nombre)}</b> ${quien ? '· ' + quien : ''} ${actor}${detalleCorto(e)}</span>
    <small class="tenue">${e.ip ? esc(e.ip) : ''}${e.dispositivo ? ' · ' + esc(e.dispositivo) : ''}</small></div>`;
}
function detalleCorto(e: EventoAuditoria): string {
  const d = e.detalle; if (!d) return '';
  const partes: string[] = [];
  if (d.ruta) partes.push(esc(d.ruta));
  if (d.herramienta) partes.push(esc(d.herramienta) + (d.via === 'asistente' ? ' (asistente del panel)' : ' (MCP)') + (d.proyecto ? ' · mapa ' + esc(String(d.proyecto).slice(0, 8)) : ''));
  if (d.motivo) partes.push('motivo: ' + esc(d.motivo));
  if (d.sesiones !== undefined) partes.push(esc(d.sesiones) + ' sesiones');
  if (d.email && e.evento === 'usuario_borrar') partes.push(esc(d.email));
  for (const [k, v] of Object.entries(d)) {
    if (v && typeof v === 'object' && 'antes' in v) partes.push(`${esc(k)}: ${esc(JSON.stringify(v.antes))} → ${esc(JSON.stringify(v.despues))}`);
  }
  return partes.length ? `<small class="tenue">(${partes.join(' · ')})</small>` : '';
}

function pintarFiltros(): void {
  const op = opciones!, f = filtros;
  const evs = Object.entries(op.eventos).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  $c().innerHTML = `<section class="bloque">
    <form id="admFiltros" class="adm-filtros">
      <label class="campo"><span>Tipo</span><select name="tipo"><option value="">Todo</option>${Object.entries(TIPOS).map(([k, n]) => `<option value="${k}"${f.tipo === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="campo"><span>Qué</span><select name="evento"><option value="">Cualquier cosa</option>${evs.map(([k, n]) => `<option value="${k}"${f.evento === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label class="campo"><span>Quién</span><select name="usuario"><option value="">Cualquiera</option>${usuarios.map(u => `<option value="${u.id}"${f.usuario === u.id ? ' selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select></label>
      <label class="campo"><span>Buscar</span><input type="search" name="q" value="${esc(f.q || '')}" placeholder="Nombre, correo o IP"></label>
      <label class="campo"><span>Desde</span><input type="date" name="desde" value="${esc(f.desde || '')}"></label>
      <label class="campo"><span>Hasta</span><input type="date" name="hasta" value="${esc(f.hasta || '')}"></label>
      <div class="fila-btn"><button class="btn prim" type="submit">Filtrar</button><button class="btn fantasma" type="button" data-a="adm-limpiar">Limpiar</button></div>
    </form>
    <div class="adm-eventos" id="admEventos"><div class="cargando">Cargando…</div></div>
    <div class="fila-btn"><button class="btn" type="button" data-a="adm-mas" id="admMas" hidden>Cargar más</button></div></section>`;
  const form = document.getElementById('admFiltros') as HTMLFormElement;
  form.addEventListener('submit', e => {
    e.preventDefault(); filtros = {};
    new FormData(form).forEach((v, k) => { if (typeof v === 'string' && v.trim()) filtros[k] = v.trim(); });
    cargarRegistro(false);
  });
  form.addEventListener('change', e => { if ((e.target as HTMLElement).tagName === 'SELECT') form.requestSubmit(); });
}

async function cargarRegistro(mas: boolean): Promise<void> {
  const p = new URLSearchParams({ ...filtros, limite: '100' });
  if (mas && siguiente) p.set('antes_de', String(siguiente));
  const caja = document.getElementById('admEventos'); if (!caja) return;
  try {
    const r = await api<PaginaAuditoria>('/api/admin/auditoria?' + p.toString());
    eventos = mas ? eventos.concat(r.eventos) : r.eventos; siguiente = r.siguiente;
    caja.innerHTML = eventos.map(filaEvento).join('') || '<div class="vacio peq"><p>Nada con esos filtros.</p></div>';
    (document.getElementById('admMas') as HTMLElement).hidden = !r.mas;
  } catch (ex: any) { caja.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

/* ── clics (los reparte index.ts) ── */
export function clicAdmin(a: string, id: string, b: HTMLElement): boolean {
  switch (a) {
    case 'adm-pestana': pestana = b.dataset.t || 'usuarios'; ls('mc-admin-tab', pestana); vistaAdmin(); return true;
    case 'adm-usuario': abrirUsuario(id); return true;
    case 'adm-frol': filtroRol = b.dataset.f || ''; pintarUsuarios(); return true;
    case 'nuevo-registro': abrirEnlace(); return true;
    case 'adm-mas': cargarRegistro(true); return true;
    case 'adm-solicitud':
      api(`/api/admin/solicitudes/${id}`, { method: 'PATCH', json: { estado: b.dataset.e } }).then(() => vistaAdmin()).catch(ex => aviso(ex.message, 'err'));
      return true;
    case 'adm-limpiar': filtros = {}; pintarFiltros(); cargarRegistro(false); return true;
    case 'adm-cerrar-sesiones': {
      if (!confirm('¿Cerrar todas sus sesiones? Tendrá que volver a entrar en todos sus dispositivos.')) return true;
      api<{ cerradas: number }>(`/api/admin/usuarios/${id}/cerrar-sesiones`, { method: 'POST' })
        .then(r => { aviso(`Cerradas ${r.cerradas} sesiones.`); return refrescarUsuarios(id); }).catch(ex => aviso(ex.message, 'err'));
      return true;
    }
    case 'adm-suspender': {
      const u = usuarios.find(x => x.id === id); if (!u) return true;
      const suspender = !u.suspendido;
      if (suspender && !confirm(`¿Suspender a ${u.nombre}? Se cierran sus sesiones y no podrá entrar ni usar sus tokens hasta que la reactives. No se borra nada.`)) return true;
      api(`/api/admin/usuarios/${id}`, { method: 'PATCH', json: { suspendido: suspender } })
        .then(() => { aviso(suspender ? 'Cuenta suspendida.' : 'Cuenta reactivada.'); return refrescarUsuarios(id); }).catch(ex => aviso(ex.message, 'err'));
      return true;
    }
    case 'adm-borrar': {
      const u = usuarios.find(x => x.id === id); if (!u) return true;
      const escrito = prompt(`Esto borra la cuenta de ${u.nombre}, sus ${u.proyectos} mapas y sus archivos. No se puede deshacer.\n\nPara confirmar, escribe su correo:\n${u.email}`);
      if (escrito === null) return true;
      api(`/api/admin/usuarios/${id}`, { method: 'DELETE', json: { confirmar: escrito.trim() } })
        .then(() => { aviso('Cuenta borrada.'); dialogo().close(); return refrescarUsuarios(); }).catch(ex => aviso(ex.message, 'err'));
      return true;
    }
  }
  return clicTokens(a, id) || clicFallosAdmin(a, id) || clicEnlaces(a, id, b);
}
