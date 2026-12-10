/* Cuenta → «Conexiones (MCP)»: tokens de acceso personales para conectar Claude Code, Claude Desktop, Cursor u otro cliente MCP
   (o scripts con la API REST). El token completo se ve una sola vez, al crearlo. */
import { api, aviso, esc, fechaRel } from '../../comun';
import { $ } from '../../dom';
import type { Conexiones, TokenApi } from '../../tipos';
import { copiar, puede } from '../estado';

const urlMcp = (): string => location.origin + '/mcp';

export function htmlConexiones(): string {
  if (!puede('mcp', 'editar')) return '<div class="caja"><h2>Conectar un asistente (MCP)</h2><p class="ayuda">Tu cuenta no tiene acceso al MCP ni a los tokens de la API. Pídeselo a quien administra el servidor.</p></div>';
  return `<div class="caja"><h2>Conectar con claude.ai</h2>
      <p class="ayuda">En claude.ai: Ajustes → Conectores → <b>Añadir conector personalizado</b>, con esta dirección. Al conectar te pedirá entrar
      aquí y aceptar; no hace falta token. Podrá lo mismo que tú según tus permisos, nunca publicar.</p>
      <div class="fila-btn"><input type="text" id="urlConector" readonly class="mono" style="flex:1" value="${esc(urlMcp())}"><button class="btn" type="button" data-a="copiar-url-mcp">Copiar</button>
      <a class="btn prim" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Abrir conectores de claude.ai</a></div>
      <h3 class="sub-h">Aplicaciones conectadas</h3><div id="listaApps"><div class="cargando">Cargando…</div></div></div>
    <div class="caja"><h2>Conectar un asistente con token (MCP)</h2>
      <p class="ayuda">Con un token, Claude Code, Claude Desktop, Cursor o cualquier cliente MCP puede crear y editar tus mapas, colocar objetos,
      pedir terreno, guardar versiones, exportar e importar proyectos y usar la biblioteca, con tus mismos permisos.</p>
      <form id="formToken" class="fila-btn"><label class="campo" style="flex:1"><span>Nombre del token</span><input type="text" name="nombre" maxlength="60" required placeholder="Claude Code en mi PC"></label><button class="btn prim" type="submit">Crear token</button></form>
      <div id="tokenNuevo" hidden>
        <p class="ayuda"><b>Copia el token ahora:</b> no se vuelve a mostrar. Trátalo como una contraseña.</p>
        <div class="fila-btn"><input type="text" id="tokenValor" readonly class="mono" style="flex:1"><button class="btn" type="button" data-a="copiar-token">Copiar</button></div>
        <h3 class="sub-h">Claude Code</h3>
        <pre class="codigo" id="cmdClaude"></pre>
        <h3 class="sub-h">Claude Desktop, Cursor y otros (con mcp-remote)</h3>
        <pre class="codigo" id="cmdJson"></pre>
      </div></div>
    <div class="caja"><h2>Tus tokens</h2><div id="listaTokens"><div class="cargando">Cargando…</div></div>
      <p class="ayuda">Dirección del servidor MCP: <code>${esc(urlMcp())}</code> · cabecera <code>Authorization: Bearer &lt;token&gt;</code>. El mismo token vale para la API REST.</p></div>`;
}

async function pintarApps(): Promise<void> {
  const l = $('#listaApps'); if (!l) return;
  try {
    const r = await api<Conexiones>('/api/cuenta/conexiones');
    if (r.url_mcp) ($('#urlConector') as HTMLInputElement).value = r.url_mcp;
    l.innerHTML = r.conexiones.length ? r.conexiones.map(c => `<div class="sesion"><span class="sesion-ic" aria-hidden="true">🔌</span>
      <span class="datos"><b>${esc(c.app)}</b><small>conectada ${fechaRel(c.creado)} · ${c.ultimo_uso ? 'usada ' + fechaRel(c.ultimo_uso) : 'sin usar'}</small></span>
      <button class="btn fantasma peq peligro" data-a="quitar-app" data-id="${esc(c.id)}">Quitar</button></div>`).join('')
      : `<p class="tenue">${r.url_mcp ? 'Ninguna aplicación conectada.' : 'El servidor no tiene configurada su dirección pública (OO_URL_PUBLICA): conectar con OAuth no está disponible; usa un token.'}</p>`;
  } catch (ex: any) { l.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

async function pintarTokens(): Promise<void> {
  const l = $('#listaTokens'); if (!l) return;
  try {
    const ts = await api<TokenApi[]>('/api/cuenta/tokens');
    l.innerHTML = ts.length ? ts.map(t => `<div class="sesion"><span class="sesion-ic" aria-hidden="true">🔑</span>
      <span class="datos"><b>${esc(t.nombre)}</b><small class="mono">${esc(t.prefijo)}… · creado ${fechaRel(t.creado)} · ${t.ultimo_uso ? 'usado ' + fechaRel(t.ultimo_uso) : 'sin usar'}</small></span>
      <button class="btn fantasma peq peligro" data-a="revocar-token" data-id="${esc(t.id)}">Revocar</button></div>`).join('') : '<p class="tenue">Todavía no tienes tokens.</p>';
  } catch (ex: any) { l.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

export function enlazarConexiones(): void {
  if (!puede('mcp', 'editar')) return;
  pintarTokens(); pintarApps();
  const f = $('#formToken'); if (!f) return;
  f.addEventListener('submit', async (e: Event) => {
    e.preventDefault(); const nombre = String(f.nombre.value || '').trim(); if (!nombre) return;
    try {
      const t = await api<TokenApi>('/api/cuenta/tokens', { method: 'POST', json: { nombre } });
      const tok = t.token || '';
      ($('#tokenValor') as HTMLInputElement).value = tok;
      $('#cmdClaude').textContent = `claude mcp add --transport http map-creator ${urlMcp()} --header "Authorization: Bearer ${tok}"`;
      $('#cmdJson').textContent = JSON.stringify({ mcpServers: { 'map-creator': { command: 'npx', args: ['-y', 'mcp-remote', urlMcp(), '--header', 'Authorization: Bearer ' + tok] } } }, null, 2);
      $('#tokenNuevo').hidden = false; f.reset(); pintarTokens();
    } catch (ex: any) { aviso(ex.message, 'err'); }
  });
}

/** Clics de esta pestaña (los reparte index.ts). Devuelve true si era suyo. */
export function clicConexiones(a: string, id: string): boolean {
  if (a === 'copiar-url-mcp') { copiar(($('#urlConector') as HTMLInputElement).value); return true; }
  if (a === 'quitar-app') {
    if (confirm('¿Quitar esta aplicación? Dejará de poder usar tu Map Creator al momento.')) api('/api/cuenta/conexiones/' + id, { method: 'DELETE' }).then(() => { aviso('Aplicación quitada.'); pintarApps(); }).catch(ex => aviso(ex.message, 'err'));
    return true;
  }
  if (a === 'copiar-token') { copiar(($('#tokenValor') as HTMLInputElement).value); return true; }
  if (a === 'revocar-token') {
    if (confirm('¿Revocar este token? Lo que lo use dejará de funcionar al momento.')) api('/api/cuenta/tokens/' + id, { method: 'DELETE' }).then(() => { aviso('Token revocado.'); pintarTokens(); }).catch(ex => aviso(ex.message, 'err'));
    return true;
  }
  return false;
}
