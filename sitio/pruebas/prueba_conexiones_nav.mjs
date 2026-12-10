/* Cuenta → Conexiones: «Conectar con Claude» abre claude.ai con el conector ya rellenado (nombre y URL) y el comando de Claude Code va sin token.
     node sitio/pruebas/prueba_conexiones_nav.mjs <url> [carpeta para la captura] */
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18100', dir = process.argv[3] || null; const N = await abrir(B, 'mc-conex-'); const { js, dormir, ok } = N;
await N.cuentaYMapa('Conexiones');
await N.ir('/app#cuenta'); await dormir(2500);
await js(`[...document.querySelectorAll('button,a')].find(b=>/Conexiones/.test(b.textContent))?.click(); return 1`); await dormir(1500);
const r = await js(`const b=document.querySelector('#btnClaude'); b && b.scrollIntoView({block:'center'}); return b && {href:b.href, target:b.target, cmd:document.querySelector('#cmdClaudeCode').value, url:document.querySelector('#urlConector').value}`);

const u = r && new URL(r.href);
ok(u && u.origin + u.pathname === 'https://claude.ai/customize/connectors' && u.searchParams.get('modal') === 'add-custom-connector' && u.searchParams.get('connectorName') === 'Map Creator' && u.searchParams.get('connectorUrl') === r.url, 'el botón abre «Añadir conector personalizado» de claude.ai con nombre y URL');
ok(r && r.cmd === 'claude mcp add --transport http map-creator ' + r.url && !/Bearer/.test(r.cmd), 'el comando de Claude Code va sin token (OAuth con /mcp)');
const o = await js(`const t=id=>document.querySelector('#'+id)?.textContent||''; return {chat: document.querySelector('#btnChatgpt')?.href, codex: t('cmdCodex'), gemini: t('cmdGemini')}`);
ok(o.chat && o.chat.startsWith('https://chatgpt.com/'), 'botón de ChatGPT (copia la dirección y abre su página)', o.chat);
ok(o.codex === 'codex mcp add map-creator --url ' + r.url + '\ncodex mcp login map-creator', 'Codex: añadir y entrar con OAuth', o.codex);
ok(o.gemini.startsWith('gemini mcp add --transport http map-creator ' + r.url) && o.gemini.includes('/mcp auth map-creator'), 'Gemini CLI: añadir y /mcp auth', o.gemini);
await js(`const f=document.querySelector('#formToken'); f.nombre.value='CLI'; f.requestSubmit(); return 1`); await dormir(1500);
const tk = await js(`const t=id=>document.querySelector('#'+id)?.textContent||''; return {tok: document.querySelector('#tokenValor').value, codex: t('cmdCodexToken'), gemini: t('cmdGeminiToken')}`);
let gj = null; try { gj = JSON.parse(tk.gemini); } catch { }
ok(tk.tok.startsWith('mc_') && tk.codex.includes('[mcp_servers.map-creator]') && tk.codex.includes('url = "' + r.url + '"') && tk.codex.includes('bearer_token_env_var = "MAP_CREATOR_TOKEN"') && tk.codex.includes('export MAP_CREATOR_TOKEN="' + tk.tok + '"'), 'Codex con token: config.toml con bearer_token_env_var', tk.codex);
ok(gj && gj.mcpServers['map-creator'].httpUrl === r.url && gj.mcpServers['map-creator'].headers.Authorization === 'Bearer ' + tk.tok, 'Gemini CLI con token: settings.json con httpUrl y la cabecera', tk.gemini);
/* permiso «Publicar» del token: apagado; encenderlo pide confirmar y se guarda (PATCH) */
await dormir(800);
const pub = () => js(`const c=document.querySelector('#listaTokens input[data-pub="token"]'); return c && c.checked`);
ok(await pub() === false, 'el token nuevo sale con «Puede publicar» apagado');
await js(`window.confirm=()=>true; const c=document.querySelector('#listaTokens input[data-pub="token"]'); c.scrollIntoView({block:'center'}); c.click(); return 1`); await dormir(1200);
const srv = await js(`const r=await fetch('/api/cuenta/tokens'); return (await r.json())[0].publicar`);
ok(srv === true, 'encender «Puede publicar» lo guarda en el servidor', srv);
if (dir) await N.foto(dir + '/conexiones-publicar');
await js(`const c=document.querySelector('#listaTokens input[data-pub="token"]'); c.click(); return 1`); await dormir(1200);
ok(await js(`const r=await fetch('/api/cuenta/tokens'); return (await r.json())[0].publicar`) === false, 'y apagarlo también');
if (dir) { await js(`document.querySelector('#btnChatgpt').scrollIntoView({block:'start'}); return 1`); await dormir(300); await N.foto(dir + '/conexiones-otros'); }
if (dir) { await dormir(400); await N.foto(dir + '/conexiones-claude'); }
await N.fin();
