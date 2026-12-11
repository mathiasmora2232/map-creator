/* Administración → Tokens de desarrollo (MCP de administración): crear un token con scopes, ver el token una sola vez con el comando de
   Claude Code y el enlace de claude.ai, y revocarlo. Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test:
     node sitio/pruebas/prueba_tokens_desarrollo_nav.mjs <url> [carpeta para la captura] */
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), dir = process.argv[3] || null;
const N = await abrir(B, 'mc-tdev-'); const { js, dormir, ok, hasta } = N;
await N.ir('/entrar');
await js(`const r = await fetch('/api/cuenta/registro',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Admin',email:'admin-prueba@prueba.test',clave:'clave-segura-1'})});
  if (!r.ok) await fetch('/api/cuenta/entrar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin-prueba@prueba.test',clave:'clave-segura-1'})}); return 1`);
await js(`localStorage.setItem('mc-admin-tab','tokens'); return 1`);
await N.ir('/app#admin');
ok(await hasta(`return !!document.querySelector('#tdevForm')`), 'la pestaña «Tokens de desarrollo» se abre con el formulario');
ok(await js(`return [...document.querySelectorAll('[data-a="adm-pestana"]')].some(b => /Tokens de desarrollo/.test(b.textContent) && b.classList.contains('on'))`), 'la pestaña está en la barra y marcada');
await js(`const f = document.querySelector('#tdevForm'); f.nombre.value = 'La central (prueba)'; f.querySelectorAll('input[name=scope]').forEach((c, i) => { c.checked = i < 3; }); f.dias.value = '7'; f.ips.value = '';
  document.querySelector('[data-a="tdev-crear"]').click(); return 1`);
ok(await hasta(`return !!document.querySelector('.tdev-nuevo #tdevToken')`), 'al crear sale el aviso con el token');
const r = await js(`return { tok: document.querySelector('#tdevToken').value, cmd: document.querySelector('#tdevCmd').value, enlace: document.querySelector('.tdev-nuevo a').href }`);
ok(r.tok.startsWith('mcadm_'), 'el token es mcadm_…', r.tok.slice(0, 10));
ok(r.cmd === `claude mcp add --transport http map-creator-admin ${B}/mcp/admin --header "Authorization: Bearer ${r.tok}"`, 'el comando de Claude Code va listo para copiar', r.cmd);
const u = new URL(r.enlace);
ok(u.origin + u.pathname === 'https://claude.ai/customize/connectors' && u.searchParams.get('connectorUrl') === B + '/mcp/admin', 'el enlace de claude.ai apunta a /mcp/admin', r.enlace);
const mcp = await js(`const r = await fetch('/mcp/admin/', {method:'POST', credentials:'omit', headers:{'Content-Type':'application/json', Accept:'application/json, text/event-stream', Authorization:'Bearer ${r.tok}'}, body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/list', params:{}})}); return r.status`);
ok(mcp === 200, 'el token recién creado entra en /mcp/admin', mcp);
ok(await js(`return [...document.querySelectorAll('.enl h3')].some(h => h.textContent === 'La central (prueba)')`), 'aparece en la lista');
if (dir) { await js(`document.querySelector('.tdev-nuevo').scrollIntoView({block:'start'}); return 1`); await dormir(400); await N.foto(dir + '/tokens-desarrollo'); }
await js(`document.querySelector('[data-a="tdev-ocultar"]').click(); return 1`); await dormir(300);
ok(await js(`return !document.querySelector('.tdev-nuevo') && !document.body.innerHTML.includes('${r.tok}')`), '«Ya lo copié» lo quita: no se vuelve a ver');
await js(`window.confirm = () => true; const t = [...document.querySelectorAll('.enl')].find(a => a.querySelector('h3').textContent === 'La central (prueba)'); t.querySelector('[data-a="tdev-revocar"]').click(); return 1`);
ok(await hasta(`const t = [...document.querySelectorAll('.enl')].find(a => a.querySelector('h3').textContent === 'La central (prueba)' && /Revocado/.test(a.textContent)); return !!t`), 'revocar lo marca como revocado');
const st = await js(`const r = await fetch('/mcp/admin/', {method:'POST', credentials:'omit', headers:{'Content-Type':'application/json', Accept:'application/json, text/event-stream', Authorization:'Bearer ${r.tok}'}, body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/list', params:{}})}); return r.status`);
ok(st === 401, 'y deja de entrar', st);
await N.fin();
