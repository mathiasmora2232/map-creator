/* Cuenta → «Conexiones (MCP)»: tokens de acceso personales para conectar Claude Code, Claude Desktop, Cursor u otro cliente MCP
   (o scripts con la API REST). El token completo se ve una sola vez, al crearlo. */
import { api, aviso, esc, fechaRel } from '../../comun';
import { $ } from '../../dom';
import type { Conexiones, TokenApi } from '../../tipos';
import { copiar, puede } from '../estado';

const urlMcp = (): string => location.origin + '/mcp';
/** claude.ai abre «Añadir conector personalizado» con el nombre y la URL ya puestos (enlace de Anthropic; el mismo que usa Saldo Vivo). */
const enlaceClaude = (url: string): string => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('Map Creator')}&connectorUrl=${encodeURIComponent(url)}`;
const cmdClaudeCode = (url: string): string => `claude mcp add --transport http map-creator ${url}`;
/* Los demás clientes (docs/MCP.md → «Otros clientes»): ChatGPT no deja precargar el conector (se copia la dirección y se abre su página);
   Codex y Gemini CLI entran con OAuth desde la terminal o con un token personal. */
const CHATGPT_APPS = 'https://chatgpt.com/plugins';
const cfgOtros = (url: string): Record<string, string> => ({
  cmdCodex: `codex mcp add map-creator --url ${url}\ncodex mcp login map-creator`,
  cmdGemini: `gemini mcp add --transport http map-creator ${url}\n# luego, dentro de Gemini CLI:\n/mcp auth map-creator`,
});
const cfgConToken = (url: string, tok: string): Record<string, string> => ({
  cmdCodexToken: `# ~/.codex/config.toml (lo comparten el CLI y la extensión)\n[mcp_servers.map-creator]\nurl = "${url}"\nbearer_token_env_var = "MAP_CREATOR_TOKEN"\n\n# y en tu terminal (o en tu perfil del shell):\nexport MAP_CREATOR_TOKEN="${tok}"`,
  cmdGeminiToken: JSON.stringify({ mcpServers: { 'map-creator': { httpUrl: url, headers: { Authorization: 'Bearer ' + tok } } } }, null, 2),
});
const bloque = (id: string, titulo: string, nota = ''): string => `<h3 class="sub-h">${titulo}</h3>
  <div class="cfg-copiar"><pre class="codigo" id="${id}"></pre><button class="btn peq" type="button" data-a="copiar-de" data-id="${id}">Copiar</button></div>${nota ? `<p class="ayuda">${nota}</p>` : ''}`;

export function htmlConexiones(): string {
  if (!puede('mcp', 'editar')) return '<div class="caja"><h2>Conectar un asistente (MCP)</h2><p class="ayuda">Tu cuenta no tiene acceso al MCP ni a los tokens de la API. Pídeselo a quien administra el servidor.</p></div>';
  return `<div class="caja"><h2>Conectar con Claude</h2>
      <p class="ayuda">Podrá lo mismo que tú según tus permisos, nunca publicar. No hace falta token: al conectar te pide entrar aquí y aceptar.</p>
      <div class="fila-btn"><a class="btn prim" id="btnClaude" href="${esc(enlaceClaude(urlMcp()))}" target="_blank" rel="noopener">Conectar con Claude</a></div>
      <ol class="ayuda pasos-conectar"><li>Se abre claude.ai con <b>Map Creator</b> y la dirección ya puestos: pulsa <b>Añadir</b> y luego <b>Conectar</b>.</li>
        <li>Entra aquí con tu cuenta y pulsa <b>Aceptar</b>. Listo: ya sale en claude.ai, Claude Desktop y el móvil.</li></ol>
      <h3 class="sub-h">Claude Code (terminal)</h3>
      <div class="fila-btn"><input type="text" id="cmdClaudeCode" readonly class="mono" style="flex:1" value="${esc(cmdClaudeCode(urlMcp()))}"><button class="btn" type="button" data-a="copiar-cmd-claude">Copiar</button></div>
      <p class="ayuda">Pégalo en la terminal y dentro de Claude Code escribe <code>/mcp</code> para entrar (sin token).</p>
      <h3 class="sub-h">Dirección del servidor</h3>
      <div class="fila-btn"><input type="text" id="urlConector" readonly class="mono" style="flex:1" value="${esc(urlMcp())}"><button class="btn" type="button" data-a="copiar-url-mcp">Copiar</button></div>
      <h3 class="sub-h">Aplicaciones conectadas</h3><div id="listaApps"><div class="cargando">Cargando…</div></div></div>
    <div class="caja"><h2>ChatGPT, Codex y Gemini</h2>
      <p class="ayuda">Los tres hablan MCP con la misma dirección. Entran con tu cuenta (OAuth, sin token) y pueden lo mismo que tú, nunca publicar.</p>
      <h3 class="sub-h">ChatGPT</h3>
      <div class="fila-btn"><a class="btn prim" id="btnChatgpt" href="${CHATGPT_APPS}" target="_blank" rel="noopener" data-a="conectar-chatgpt">Conectar con ChatGPT</a></div>
      <ol class="ayuda pasos-conectar"><li>Al pulsar se copia la dirección y se abre ChatGPT. Pulsa <b>+</b> → <b>Add custom MCP server</b> y pégala; autenticación <b>OAuth</b>.</li>
        <li>Entra aquí con tu cuenta y pulsa <b>Aceptar</b>. ChatGPT te pedirá confirmar lo que cambie algo.</li></ol>
      <p class="ayuda tenue">Según OpenAI, los servidores MCP propios están en ChatGPT Business, Enterprise y Edu (web). ChatGPT no deja rellenar la dirección desde un enlace.</p>
      ${bloque('cmdCodex', 'Codex (CLI y extensión del editor)', 'El segundo comando abre el navegador para entrar aquí y aceptar.')}
      ${bloque('cmdGemini', 'Gemini CLI', 'Al pedir <code>/mcp auth</code> se abre el navegador para entrar aquí y aceptar.')}
      <h3 class="sub-h">Gemini (web)</h3>
      <p class="ayuda">gemini.google.com → Settings → Connected Apps → Custom apps → <b>Add a custom app</b>, con la dirección de arriba. Google solo lo ofrece por ahora a cuentas personales en EE. UU. y en inglés.</p></div>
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
        ${bloque('cmdCodexToken', 'Codex con el token')}
        ${bloque('cmdGeminiToken', 'Gemini CLI con el token', 'En <code>~/.gemini/settings.json</code> (o <code>.gemini/settings.json</code> del proyecto). El token va escrito tal cual: Gemini CLI oculta las variables con «TOKEN» en el nombre.')}
      </div></div>
    <div class="caja"><h2>Tus tokens</h2><div id="listaTokens"><div class="cargando">Cargando…</div></div>
      <p class="ayuda">Dirección del servidor MCP: <code>${esc(urlMcp())}</code> · cabecera <code>Authorization: Bearer &lt;token&gt;</code>. El mismo token vale para la API REST.</p></div>`;
}

/** Permiso «Publicar» de un token o una app (publicar_assets del MCP): apagado por defecto. */
function interruptor(de: 'token' | 'app', id: string, on: boolean): string {
  return `<label class="permiso-publicar" title="Deja que este ${de === 'app' ? 'asistente' : 'token'} publique tus modelos, piezas y personajes (publicar_assets). Sin esto, solo puede dejarlos privados.">
    <input type="checkbox" data-pub="${de}" data-id="${esc(id)}" ${on ? 'checked' : ''}> Puede publicar</label>`;
}

async function cambiarPublicar(e: Event): Promise<void> {
  const c = e.target as HTMLInputElement; if (!c.matches || !c.matches('input[data-pub]')) return;
  const on = c.checked, de = c.dataset.pub, id = c.dataset.id || '';
  if (on && !confirm('¿Dejar que publique? Podrá compartir tus modelos, piezas y personajes con todas las personas con cuenta (solo lo tuyo y si pasa las comprobaciones). Lo puedes apagar cuando quieras.')) { c.checked = false; return; }
  try {
    await api((de === 'app' ? '/api/cuenta/conexiones/' : '/api/cuenta/tokens/') + id, { method: 'PATCH', json: { publicar: on } });
    aviso(on ? 'Ahora puede publicar.' : 'Ya no puede publicar.');
  } catch (ex: any) { c.checked = !on; aviso(ex.message, 'err'); }
}

async function pintarApps(): Promise<void> {
  const l = $('#listaApps'); if (!l) return;
  try {
    const r = await api<Conexiones>('/api/cuenta/conexiones');
    if (r.url_mcp) {   // la dirección pública (OO_URL_PUBLICA), no la de esta pestaña
      ($('#urlConector') as HTMLInputElement).value = r.url_mcp;
      ($('#cmdClaudeCode') as HTMLInputElement).value = cmdClaudeCode(r.url_mcp);
      ($('#btnClaude') as HTMLAnchorElement).href = enlaceClaude(r.url_mcp);
    }
    pintarOtros(r.url_mcp || urlMcp());
    l.innerHTML = r.conexiones.length ? r.conexiones.map(c => `<div class="sesion"><span class="sesion-ic" aria-hidden="true">🔌</span>
      <span class="datos"><b>${esc(c.app)}</b><small>conectada ${fechaRel(c.creado)} · ${c.ultimo_uso ? 'usada ' + fechaRel(c.ultimo_uso) : 'sin usar'}</small></span>
      ${interruptor('app', c.id, c.publicar)}
      <button class="btn fantasma peq peligro" data-a="quitar-app" data-id="${esc(c.id)}">Quitar</button></div>`).join('')
      : `<p class="tenue">${r.url_mcp ? 'Ninguna aplicación conectada.' : 'El servidor no tiene configurada su dirección pública (OO_URL_PUBLICA): conectar con OAuth no está disponible; usa un token.'}</p>`;
  } catch (ex: any) { l.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

let urlActual = '';
function pintarOtros(url: string): void {
  urlActual = url;
  for (const [id, txt] of Object.entries(cfgOtros(url))) { const el = $('#' + id); if (el) el.textContent = txt; }
}

async function pintarTokens(): Promise<void> {
  const l = $('#listaTokens'); if (!l) return;
  try {
    const ts = await api<TokenApi[]>('/api/cuenta/tokens');
    l.innerHTML = ts.length ? ts.map(t => `<div class="sesion"><span class="sesion-ic" aria-hidden="true">🔑</span>
      <span class="datos"><b>${esc(t.nombre)}</b><small class="mono">${esc(t.prefijo)}… · creado ${fechaRel(t.creado)} · ${t.ultimo_uso ? 'usado ' + fechaRel(t.ultimo_uso) : 'sin usar'}</small></span>
      ${interruptor('token', t.id, t.publicar)}
      <button class="btn fantasma peq peligro" data-a="revocar-token" data-id="${esc(t.id)}">Revocar</button></div>`).join('') : '<p class="tenue">Todavía no tienes tokens.</p>';
  } catch (ex: any) { l.innerHTML = `<p class="error-form">${esc(ex.message)}</p>`; }
}

export function enlazarConexiones(): void {
  if (!puede('mcp', 'editar')) return;
  pintarOtros(urlMcp()); pintarTokens(); pintarApps();
  for (const l of [$('#listaTokens'), $('#listaApps')]) l?.addEventListener('change', cambiarPublicar);
  const f = $('#formToken'); if (!f) return;
  f.addEventListener('submit', async (e: Event) => {
    e.preventDefault(); const nombre = String(f.nombre.value || '').trim(); if (!nombre) return;
    try {
      const t = await api<TokenApi>('/api/cuenta/tokens', { method: 'POST', json: { nombre } });
      const tok = t.token || '';
      ($('#tokenValor') as HTMLInputElement).value = tok;
      $('#cmdClaude').textContent = `claude mcp add --transport http map-creator ${urlMcp()} --header "Authorization: Bearer ${tok}"`;
      for (const [id, txt] of Object.entries(cfgConToken(urlActual || urlMcp(), tok))) { const el = $('#' + id); if (el) el.textContent = txt; }
      $('#cmdJson').textContent = JSON.stringify({ mcpServers: { 'map-creator': { command: 'npx', args: ['-y', 'mcp-remote', urlMcp(), '--header', 'Authorization: Bearer ' + tok] } } }, null, 2);
      $('#tokenNuevo').hidden = false; f.reset(); pintarTokens();
    } catch (ex: any) { aviso(ex.message, 'err'); }
  });
}

/** Clics de esta pestaña (los reparte index.ts). Devuelve true si era suyo. */
export function clicConexiones(a: string, id: string): boolean {
  if (a === 'copiar-url-mcp') { copiar(($('#urlConector') as HTMLInputElement).value); return true; }
  if (a === 'copiar-de') { const el = $('#' + id); if (el) copiar(el.textContent || ''); return true; }
  if (a === 'conectar-chatgpt') { copiar(($('#urlConector') as HTMLInputElement).value); aviso('Dirección copiada: en ChatGPT pulsa + → Add custom MCP server y pégala.'); return true; }   // el enlace se abre igual (no hay preventDefault)
  if (a === 'copiar-cmd-claude') { copiar(($('#cmdClaudeCode') as HTMLInputElement).value); return true; }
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
