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
if (dir) { await dormir(400); await N.foto(dir + '/conexiones-claude'); }
await N.fin();
