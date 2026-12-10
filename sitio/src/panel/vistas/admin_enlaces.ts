/* Administración → Enlaces de registro: ver y copiar siempre el enlace (va cifrado en el servidor), QR, usos hechos y restantes,
   vencimiento, quién lo usó, y el rol y los permisos con que entra quien se registra (con vista previa). Los enlaces de antes de la
   migración 024 no se pueden volver a mostrar: «Crear uno igual». */
import qrcode from 'qrcode-generator';
import { api, aviso, esc, fechaRel } from '../../comun';
import type { Invitacion, Nivel, OpcionesAdmin, RolCuenta as Rol } from '../../tipos';
import { copiar, nav, yo } from '../estado';
import { chipNivel, chipRol, leerPermisos, repintarComoRol, ROL_AYUDA, ROLES, selectsPermisos, tablaEfectiva } from './admin_comun';

let enlaces: Invitacion[] = [];
let filtro = 'activos';
let opc: OpcionesAdmin | null = null;
let editando: Invitacion | null = null;

const url = (i: Invitacion): string => (i.ruta ? location.origin + i.ruta : '');
const fechaCorta = (iso: string): string => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
const ESTADO: Record<Invitacion['estado'], string> = { activa: 'Activo', caducada: 'Caducado', agotada: 'Agotado', revocada: 'Revocado' };

function vence(i: Invitacion): string {
  if (!i.expira) return 'No caduca';
  const ms = new Date(i.expira).getTime() - Date.now(), d = Math.ceil(ms / 86400000);
  if (ms <= 0) return 'Caducó el ' + fechaCorta(i.expira);
  return (d <= 1 ? 'Vence en menos de un día' : `Vence en ${d} días`) + ` · ${fechaCorta(i.expira)}`;
}

function usos(i: Invitacion): string {
  const hechos = i.usos, tope = i.usos_max;
  const pct = tope ? Math.min(100, Math.round(hechos / tope * 100)) : 0;
  return `<div class="enl-usos"><div class="enl-usos-txt"><b>${hechos}</b> ${hechos === 1 ? 'uso' : 'usos'}${tope ? ` de ${tope} · <b>${Math.max(0, tope - hechos)}</b> ${tope - hechos === 1 ? 'queda' : 'quedan'}` : ' · sin límite'}</div>
    ${tope ? `<div class="barra" role="progressbar" aria-valuemin="0" aria-valuemax="${tope}" aria-valuenow="${hechos}"><span style="width:${pct}%"></span></div>` : ''}</div>`;
}

function permisosResumen(i: Invitacion): string {
  const op = opc!, rol = (i.cuenta_rol || 'editor') as Rol, propios = i.cuenta_permisos || {};
  const distintos = Object.entries(propios).filter(([s, n]) => n && n !== op.por_rol[rol][s]);
  return `<div class="enl-perm"><span class="tenue">Entra como</span> ${chipRol(rol)}${distintos.length
    ? distintos.map(([s, n]) => `<span class="enl-dif">${esc(op.secciones.find(x => x.id === s)?.nombre || s)}: ${chipNivel(n as Nivel, true)}</span>`).join('')
    : ' <span class="tenue">con los permisos del rol</span>'}${i.cuenta_rol ? '' : ' <span class="tenue">(enlace de antes: rol por defecto)</span>'}</div>`;
}

function tarjeta(i: Invitacion): string {
  const activa = i.estado === 'activa', quien = i.usado_por || [];
  const b = (a: string, txt: string, extra = ''): string => `<button class="btn peq${extra}" type="button" data-a="${a}" data-id="${esc(i.id)}">${txt}</button>`;
  return `<article class="enl ${activa ? '' : 'terminado'}" data-id="${esc(i.id)}">
    <header class="enl-cab"><h3>${esc(i.nota) || 'Enlace de registro'}</h3><span class="chip est-${i.estado}">${ESTADO[i.estado]}</span></header>
    ${i.recuperable ? `<div class="enl-url"><input type="text" readonly value="${esc(url(i))}" aria-label="Enlace" data-sel-todo>
        ${b('enl-copiar', 'Copiar', ' prim')}${b('enl-qr', 'QR')}</div>`
      : `<div class="enl-url perdido"><span>Este enlace se creó antes de que se guardaran: no se puede volver a mostrar.</span>${b('enl-rehacer', 'Crear uno igual', ' prim')}</div>`}
    ${permisosResumen(i)}
    <div class="enl-datos">${usos(i)}<div>${vence(i)}</div><div class="tenue">Creado por ${esc(i.creado_por_nombre)} · ${fechaRel(i.creado)}</div></div>
    <details class="enl-quien"${quien.length && quien.length <= 5 ? ' open' : ''}><summary>${quien.length ? `Lo usaron ${quien.length} ${quien.length === 1 ? 'persona' : 'personas'}` : 'Nadie lo ha usado todavía'}</summary>
      ${quien.length ? `<ul>${quien.map(u => `<li><b>${esc(u.nombre)}</b> <span class="mono tenue">${esc(u.email)}</span><time title="${esc(new Date(u.fecha).toLocaleString('es'))}">${fechaRel(u.fecha)}</time></li>`).join('')}</ul>` : ''}</details>
    <footer class="fila-btn">${b('enl-editar', 'Editar…')}${b('enl-mas', '+5 usos')}${b('enl-dias', '+7 días')}
      ${i.estado === 'revocada' ? b('enl-reactivar', 'Reactivar') : activa ? b('enl-revocar', 'Revocar', ' fantasma peligro') : ''}</footer>
  </article>`;
}

export function pintarEnlaces(caja: HTMLElement, lista: Invitacion[], op: OpcionesAdmin): void {
  enlaces = lista; opc = op;
  const act = lista.filter(i => i.estado === 'activa');
  const ver = filtro === 'activos' ? act : filtro === 'terminados' ? lista.filter(i => i.estado !== 'activa') : lista;
  caja.innerHTML = `<section class="bloque">
    <div class="adm-barra">
      <div class="segmentado" role="group" aria-label="Qué enlaces ver">${[['activos', `Activos ${act.length}`], ['terminados', `Terminados ${lista.length - act.length}`], ['todos', 'Todos']].map(([k, t]) =>
        `<button type="button" data-a="enl-filtro" data-f="${k}" aria-pressed="${filtro === k}">${t}</button>`).join('')}</div>
      <button class="btn prim" type="button" data-a="nuevo-registro">Nuevo enlace</button></div>
    <p class="ayuda">Cada enlace permite crear una cuenta aunque el registro esté cerrado, con el rol y los permisos que elijas. Puedes volver a copiarlo cuando quieras.</p>
    ${ver.length ? `<div class="enl-lista">${ver.map(tarjeta).join('')}</div>` : `<div class="vacio peq"><p>${filtro === 'activos' ? 'No hay enlaces activos.' : 'Nada por aquí.'}</p></div>`}</section>`;
}

/* ── diálogo crear / editar ── */
function dialogo(): HTMLDialogElement {
  let d = document.getElementById('dlgEnlace') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog'); d.id = 'dlgEnlace'; d.className = 'ancho'; d.setAttribute('aria-labelledby', 'tEnlace');
    document.body.appendChild(d);
    d.addEventListener('submit', e => { e.preventDefault(); guardar(); });
    d.addEventListener('change', e => {
      const t = e.target as HTMLElement;
      if (t.matches('select[name="cuenta_rol"]')) { repintarComoRol(d!, opc!, (t as HTMLSelectElement).value as Rol); pintarRolAyuda(); }
      if (t.matches('select')) previa();
    });
  }
  return d;
}

function pintarRolAyuda(): void {
  const d = dialogo(), rol = (d.querySelector('select[name="cuenta_rol"]') as HTMLSelectElement).value as Rol;
  (d.querySelector('#enlRolAyuda') as HTMLElement).textContent = ROL_AYUDA[rol];
}

function previa(): void {
  const d = dialogo(), rol = (d.querySelector('select[name="cuenta_rol"]') as HTMLSelectElement).value as Rol;
  (d.querySelector('#enlPrevia') as HTMLElement).innerHTML = `<p>Quien se registre con este enlace entrará como <b>${ROLES[rol]}</b> y podrá:</p>${tablaEfectiva(opc!, rol, leerPermisos(d))}`;
}

export async function abrirEnlace(i: Invitacion | null = null): Promise<void> {
  if (!opc) opc = await api<OpcionesAdmin>('/api/admin/opciones');
  editando = i;
  const d = dialogo(), rol = (i?.cuenta_rol || 'editor') as Rol, nuevo = !i;
  d.innerHTML = `<form method="dialog" novalidate>
    <div class="dlg-cab"><h2 id="tEnlace">${nuevo ? 'Nuevo enlace de registro' : 'Editar enlace'}</h2><button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
    <div class="dlg-cuerpo enl-dlg">
      <div class="enl-dlg-form">
        <label class="campo"><span>Para quién (nota)</span><input type="text" name="nota" maxlength="120" value="${esc(i?.nota || '')}" placeholder="Grupo muertos, equipo de diseño…"></label>
        ${nuevo && yo.correo_activo ? '<label class="campo"><span>Enviar por correo a (opcional)</span><input type="email" name="email" placeholder="persona@ejemplo.com"><small>Si lo pones, sirve para una persona y se le envía.</small></label>' : ''}
        ${nuevo ? `<div class="fila2 dos">
          <label class="campo"><span>Caduca</span><select name="dias"><option value="1">En 1 día</option><option value="7" selected>En 7 días</option><option value="30">En 30 días</option><option value="90">En 90 días</option><option value="">Nunca</option></select></label>
          <label class="campo"><span>Personas</span><select name="usos_max"><option value="1" selected>1</option><option value="5">5</option><option value="10">10</option><option value="25">25</option><option value="">Sin límite</option></select></label></div>`
        : `<p class="tenue peq-t">${i!.usos} usados${i!.usos_max ? ` de ${i!.usos_max}` : ''} · ${vence(i!)}. Para más usos o más días usa los botones de la tarjeta.</p>`}
        <label class="campo"><span>Rol de la cuenta</span><select name="cuenta_rol">${(['editor', 'lector'] as Rol[]).map(r => `<option value="${r}"${r === rol ? ' selected' : ''}>${ROLES[r]}</option>`).join('')}</select>
          <small id="enlRolAyuda">${ROL_AYUDA[rol]}</small><small>Administrador no se da por enlace: se asigna a mano en Usuarios.</small></label>
        <details class="enl-perm-det"${i && Object.keys(i.cuenta_permisos || {}).length ? ' open' : ''}><summary>Ajustar permisos por sección</summary>
          <div class="adm-permisos">${selectsPermisos(opc, rol, i?.cuenta_permisos || {})}</div></details>
        <p class="error-form" id="errEnlace" role="alert"></p>
      </div>
      <aside class="enl-previa" id="enlPrevia" aria-live="polite"></aside>
    </div>
    <div class="dlg-pie"><button type="button" class="btn" data-a="cerrar-dlg">Cancelar</button><button class="btn prim">${nuevo ? 'Crear enlace' : 'Guardar cambios'}</button></div>
  </form>`;
  previa();
  if (!d.open) d.showModal();
}

async function guardar(): Promise<void> {
  const d = dialogo(), f = d.querySelector('form') as HTMLFormElement, err = d.querySelector('#errEnlace') as HTMLElement;
  const v = (n: string): string => ((f.elements.namedItem(n) as HTMLInputElement | null)?.value || '').trim();
  const num = (n: string): number | null => (v(n) === '' ? null : Number(v(n)));
  const permisos = leerPermisos(d), cuerpoPerm: Record<string, Nivel | null> = {};
  opc!.secciones.forEach(s => { cuerpoPerm[s.id] = permisos[s.id] || null; });
  err.textContent = '';
  try {
    let r: Invitacion;
    if (!editando) {
      const email = v('email');
      r = await api<Invitacion>('/api/invitaciones', { method: 'POST', json: { nota: v('nota'), dias: num('dias'), usos_max: num('usos_max'), email: email || null, cuenta_rol: v('cuenta_rol'), cuenta_permisos: permisos } });
      if (email) aviso(r.enviado ? 'Invitación enviada a ' + email + '.' : 'El enlace se creó, pero el correo no salió.', r.enviado ? '' : 'err');
      d.close(); await nav.mostrar(); abrirQR(r, true);
    } else {
      await api<Invitacion>('/api/invitaciones/' + editando.id, { method: 'PATCH', json: { nota: v('nota'), cuenta_rol: v('cuenta_rol'), cuenta_permisos: cuerpoPerm } });
      aviso('Enlace actualizado.'); d.close(); await nav.mostrar();
    }
  } catch (ex: any) { err.textContent = ex.message; }
}

/* ── QR ── */
function qrSvg(texto: string): { svg: string; modulos: boolean[][] } {
  const q = qrcode(0, 'M'); q.addData(texto); q.make();
  const n = q.getModuleCount(), modulos = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x)));
  return { svg: q.createSvgTag({ cellSize: 6, margin: 3, scalable: true }), modulos };
}

function pngDeQR(modulos: boolean[][], tam = 640): string {
  const n = modulos.length, margen = 3, celda = Math.floor(tam / (n + margen * 2)), lado = celda * (n + margen * 2);
  const c = document.createElement('canvas'); c.width = c.height = lado;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, lado, lado); g.fillStyle = '#000';
  modulos.forEach((fila, y) => fila.forEach((on, x) => { if (on) g.fillRect((x + margen) * celda, (y + margen) * celda, celda, celda); }));
  return c.toDataURL('image/png');
}

function abrirQR(i: Invitacion, recien = false): void {
  if (!i.ruta) return;
  let d = document.getElementById('dlgQR') as HTMLDialogElement | null;
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgQR'; d.setAttribute('aria-labelledby', 'tQR'); document.body.appendChild(d); }
  const u = location.origin + i.ruta, { svg, modulos } = qrSvg(u);
  const nombre = 'enlace-' + (i.nota || 'registro').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
  d.innerHTML = `<div class="dlg-cab"><h2 id="tQR">${recien ? 'Enlace creado' : esc(i.nota) || 'Enlace de registro'}</h2><button type="button" class="btn icono fantasma" data-a="cerrar-dlg" aria-label="Cerrar">✕</button></div>
    <div class="dlg-cuerpo enl-qr">
      ${recien ? `<p>${esc(i.nota) || 'Enlace de registro'} · entra como ${chipRol((i.cuenta_rol || 'editor') as Rol)}</p>` : ''}
      <div class="qr" role="img" aria-label="Código QR del enlace">${svg}</div>
      <div class="enl-url"><input type="text" readonly value="${esc(u)}" aria-label="Enlace" data-sel-todo><button class="btn prim peq" type="button" data-a="enl-copiar-url">Copiar</button></div>
      <p class="tenue peq-t">Puedes volver a verlo y copiarlo cuando quieras desde Administración → Enlaces de registro.</p>
    </div>
    <div class="dlg-pie"><a class="btn" download="${esc(nombre)}" href="${pngDeQR(modulos)}">Descargar QR (PNG)</a><button type="button" class="btn prim" data-a="cerrar-dlg">Listo</button></div>`;
  if (!d.open) d.showModal();
}

/* ── clics (los reparte admin.ts) ── */
export function clicEnlaces(a: string, id: string, b: HTMLElement): boolean {
  const i = enlaces.find(x => x.id === id);
  const op = (cuerpo: object, txt: string): void => { api('/api/invitaciones/' + id, { method: 'PATCH', json: cuerpo }).then(() => { aviso(txt); return nav.mostrar(); }).catch(ex => aviso(ex.message, 'err')); };
  switch (a) {
    case 'enl-filtro': filtro = b.dataset.f || 'activos'; nav.mostrar(); return true;
    case 'enl-copiar': if (i) copiar(url(i)); return true;
    case 'enl-copiar-url': copiar((b.previousElementSibling as HTMLInputElement).value); return true;
    case 'enl-qr': if (i) abrirQR(i); return true;
    case 'enl-editar': if (i) abrirEnlace(i); return true;
    case 'enl-mas': op({ mas_usos: 5 }, 'Cinco usos más.'); return true;
    case 'enl-dias': op({ dias: 7 }, 'Siete días más.'); return true;
    case 'enl-reactivar': op({ reactivar: true }, 'Enlace reactivado.'); return true;
    case 'enl-revocar':
      if (!confirm('¿Revocar este enlace? Quien lo tenga ya no podrá usarlo (las cuentas creadas siguen igual).')) return true;
      api('/api/invitaciones/' + id, { method: 'DELETE' }).then(() => { aviso('Enlace revocado.'); return nav.mostrar(); }).catch(ex => aviso(ex.message, 'err'));
      return true;
    case 'enl-rehacer': {
      const revocar = confirm('Se crea un enlace nuevo con la misma nota, rol, permisos y los usos que le quedaban.\n\n¿Revocar también el viejo? (Aceptar = revocarlo; Cancelar = dejarlo funcionando)');
      api<Invitacion>(`/api/invitaciones/${id}/rehacer`, { method: 'POST', json: { revocar_vieja: revocar } })
        .then(async r => { aviso('Enlace nuevo creado.'); await nav.mostrar(); abrirQR(r, true); }).catch(ex => aviso(ex.message, 'err'));
      return true;
    }
  }
  return false;
}

