/* Administración → Tokens de desarrollo: los tokens `mcadm_…` del MCP de administración (/mcp/admin, docs/mcp/ADMIN.md).
   Crear (nombre, scopes, días ≤ 30, IPs opcionales), ver y revocar. El token completo se enseña una sola vez, con el comando de
   Claude Code y el enlace de claude.ai listos para copiar. */
import { api, aviso, esc, fechaRel } from '../../comun';
import type { ListaTokensDesarrollo, TokenDesarrollo, TokenDesarrolloNuevo } from '../../tipos';
import { copiar } from '../estado';

let datos: ListaTokensDesarrollo | null = null;
let recien: TokenDesarrolloNuevo | null = null;
let caja: HTMLElement | null = null;

const ESTADO: Record<TokenDesarrollo['estado'], [string, string]> = { activo: ['Activo', 'activa'], vencido: ['Vencido', 'caducada'], revocado: ['Revocado', 'revocada'] };
const fechaCorta = (iso: string): string => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

function copiable(id: string, valor: string, etiqueta: string): string {
  return `<label class="campo"><span>${etiqueta}</span><div class="enl-url"><input type="text" readonly id="${id}" value="${esc(valor)}" data-sel-todo>
    <button class="btn peq prim" type="button" data-a="tdev-copiar" data-id="${id}">Copiar</button></div></label>`;
}

function tarjeta(t: TokenDesarrollo): string {
  const [txt, cls] = ESTADO[t.estado];
  const nombres = datos?.scopes || [];
  return `<article class="enl ${t.estado === 'activo' ? '' : 'terminado'}">
    <header class="enl-cab"><h3>${esc(t.nombre)}</h3><span class="chip est-${cls}">${txt}</span></header>
    <div class="enl-perm">${t.scopes.map(s => `<span class="chip" title="${esc(nombres.find(x => x.id === s)?.que || '')}">${esc(s)}</span>`).join('')}</div>
    <div class="enl-datos">
      <div><span class="mono">${esc(t.prefijo)}…</span> · ${t.estado === 'activo' ? 'Vence el ' + fechaCorta(t.vence) : t.estado === 'vencido' ? 'Venció el ' + fechaCorta(t.vence) : 'Revocado ' + fechaRel(t.revocado || t.vence)}</div>
      <div class="tenue">${t.ips.length ? 'Solo desde ' + t.ips.map(esc).join(', ') : 'Desde cualquier IP'} · ${t.ultimo_uso ? 'usado ' + fechaRel(t.ultimo_uso) : 'sin usar todavía'}</div>
      <div class="tenue">De ${esc(t.dueno)} · creado ${fechaRel(t.creado)}</div></div>
    ${t.estado === 'activo' ? `<footer class="fila-btn"><button class="btn peq fantasma peligro" type="button" data-a="tdev-revocar" data-id="${esc(t.id)}">Revocar</button></footer>` : ''}
  </article>`;
}

function pintar(): void {
  if (!caja || !datos) return;
  const d = datos;
  caja.innerHTML = `<section class="bloque">
    <p class="ayuda">Para conectar a Claude (u otro agente) con el <b>MCP de administración</b> (<span class="mono">${esc(d.url_mcp)}</span>): todo lo del MCP normal más
      usuarios, enlaces, tokens, configuración, registros, novedades y mantenimiento. Cada token vence (${d.dias_max} días como mucho), lleva solo los permisos que marques
      y deja de servir si su dueño deja de ser administrador. Todo lo que hace queda en el registro con su nombre.</p>
    ${recien ? `<div class="tdev-nuevo" role="status">
      <h3>Token «${esc(recien.nombre)}» creado</h3><p class="tenue">Cópialo ahora: no se vuelve a mostrar.</p>
      ${copiable('tdevToken', recien.token, 'Token')}
      ${copiable('tdevCmd', recien.comando, 'Claude Code')}
      <p class="ayuda">En claude.ai: <a href="${esc(recien.enlace_claude)}" target="_blank" rel="noopener">Añadir el conector de administración</a> (entra con OAuth y tu cuenta de administrador; no usa este token).</p>
      <div class="fila-btn"><button class="btn peq" type="button" data-a="tdev-ocultar">Ya lo copié</button></div></div>` : ''}
    <form class="tdev-form" id="tdevForm" novalidate>
      <h3>Nuevo token de desarrollo</h3>
      <div class="fila2 dos">
        <label class="campo"><span>Nombre</span><input type="text" name="nombre" maxlength="60" required placeholder="La central, script de copias…"></label>
        <label class="campo"><span>Vence</span><select name="dias"><option value="1">En 1 día</option><option value="7">En 7 días</option><option value="14">En 14 días</option>
          <option value="${d.dias_max}" selected>En ${d.dias_max} días</option></select></label></div>
      <fieldset class="tdev-scopes"><legend>Qué puede hacer</legend>
        ${d.scopes.map(s => `<label class="check"><input type="checkbox" name="scope" value="${esc(s.id)}"> <span><b>${esc(s.id)}</b> <small>${esc(s.que)}</small></span></label>`).join('')}</fieldset>
      <label class="campo"><span>Solo desde estas IP (opcional)</span><input type="text" name="ips" placeholder="203.0.113.7, 10.0.0.0/24"><small>Separadas por comas. Vacío: desde cualquier IP.</small></label>
      <div class="fila-btn"><button class="btn prim" type="button" data-a="tdev-crear">Crear token</button></div>
    </form>
    <h3 class="tdev-tit">Tokens</h3>
    ${d.tokens.length ? `<div class="enl-lista">${d.tokens.map(tarjeta).join('')}</div>` : '<div class="vacio peq"><p>Todavía no hay tokens de desarrollo.</p></div>'}
    ${copiable('tdevPlantilla', d.comando, 'Comando (pon tu token en lugar de &lt;token&gt;)')}
  </section>`;
}

export async function pintarTokens(c: HTMLElement): Promise<void> {
  caja = c;
  c.innerHTML = '<div class="cargando">Cargando…</div>';
  try {
    datos = await api<ListaTokensDesarrollo>('/api/admin/tokens-desarrollo');
    pintar();
  } catch (ex: any) { c.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

async function crear(): Promise<void> {
  const f = document.getElementById('tdevForm') as HTMLFormElement | null; if (!f) return;
  const nombre = (f.elements.namedItem('nombre') as HTMLInputElement).value.trim();
  const scopes = [...f.querySelectorAll<HTMLInputElement>('input[name="scope"]:checked')].map(x => x.value);
  const ips = (f.elements.namedItem('ips') as HTMLInputElement).value.split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
  if (!nombre) { aviso('Ponle un nombre al token.', 'err'); return; }
  if (!scopes.length) { aviso('Marca al menos un permiso.', 'err'); return; }
  try {
    recien = await api<TokenDesarrolloNuevo>('/api/admin/tokens-desarrollo', { method: 'POST', json: { nombre, scopes, ips, dias: Number((f.elements.namedItem('dias') as HTMLSelectElement).value) } });
    if (caja) await pintarTokens(caja);
  } catch (ex: any) { aviso(ex.message, 'err'); }
}

export function clicTokens(a: string, id: string): boolean {
  switch (a) {
    case 'tdev-crear': crear(); return true;
    case 'tdev-copiar': { const el = document.getElementById(id) as HTMLInputElement | null; if (el) copiar(el.value); return true; }
    case 'tdev-ocultar': recien = null; pintar(); return true;
    case 'tdev-revocar': {
      const t = datos?.tokens.find(x => x.id === id); if (!t) return true;
      if (!confirm(`¿Revocar el token «${t.nombre}»? Deja de funcionar al momento.`)) return true;
      api(`/api/admin/tokens-desarrollo/${id}`, { method: 'DELETE' })
        .then(() => { aviso('Token revocado.'); return caja ? pintarTokens(caja) : undefined; }).catch(ex => aviso(ex.message, 'err'));
      return true;
    }
  }
  return false;
}
