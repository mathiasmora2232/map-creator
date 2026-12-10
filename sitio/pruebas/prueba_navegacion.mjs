// Prueba de navegación de los assets: a dónde lleva cada enlace y cada «salir». Abre Firefox sin ventana (WebDriver BiDi).
//   node sitio/pruebas/prueba_navegacion.mjs http://127.0.0.1:8000
// Necesita un servidor con registro abierto y `firefox` en el PATH. Crea una cuenta y un mapa de prueba.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const B = (process.argv[2] || 'http://127.0.0.1:8000').replace(/\/$/, '');
const PUERTO = 9300 + Math.floor(Math.random() * 500);
const perfil = mkdtempSync(join(tmpdir(), 'nav-ff-'));
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', perfil, '--remote-debugging-port', String(PUERTO)], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, TMPDIR: perfil } });
process.on('exit', () => { try { ff.kill(); } catch { } try { rmSync(perfil, { recursive: true, force: true }); } catch { } }); // Firefox deja tmp-*.xpi en TMPDIR
let log = ''; ff.stderr.on('data', d => { log += d; });
const dormir = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 60 && !log.includes('WebDriver BiDi listening'); i++) await dormir(500);

const ws = new WebSocket(`ws://127.0.0.1:${PUERTO}/session`);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let n = 0; const espera = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const p = espera.get(m.id); espera.delete(m.id); m.type === 'error' ? p[1](new Error(m.message)) : p[0](m.result); } };
const cmd = (method, params) => new Promise((r, j) => { espera.set(++n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })); });
await cmd('session.new', { capabilities: {} });
const ctx = (await cmd('browsingContext.getTree', {})).contexts[0].context;
const ir = u => cmd('browsingContext.navigate', { context: ctx, url: u.startsWith('http') ? u : B + u, wait: 'complete' });
const js = async x => {
  const r = await cmd('script.evaluate', { expression: `(async()=>JSON.stringify(await (async()=>{${x}})()))()`, target: { context: ctx }, awaitPromise: true });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
  return r.result.value === undefined ? undefined : JSON.parse(r.result.value);
};
const hasta = async (x, t = 10000) => { const f = Date.now() + t; for (;;) { try { const v = await js(x); if (v) return v; } catch (e) { if (Date.now() > f) throw e; } if (Date.now() > f) return false; await dormir(200); } };
const aqui = () => js('return location.pathname + location.search + location.hash');
// el creador pone el destino de su botón de salir al terminar de cargar
const salir = async () => { await hasta(`return document.readyState === 'complete' && !!document.querySelector('#crSalir')`); await dormir(2500); return js(`return document.querySelector('#crSalir').getAttribute('href')`); };
const PE = `const pe = (r, m, b) => fetch(r, { method: m || 'GET', headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then(r => r.json());`;

let fallos = 0;
const ok = (c, t, extra = '') => { console.log((c ? 'BIEN   ' : 'FALLA  ') + t + (c ? '' : '  → ' + extra)); if (!c) fallos++; };

try {
  await ir('/entrar');
  const d = await js(PE + `
    await pe('/api/cuenta/registro', 'POST', { nombre: 'Nav', email: 'nav' + Date.now() + '@prueba.test', clave: 'clave-segura-1' });
    await pe('/api/cuenta/preferencias', 'PATCH', { sin_recorridos: true }).catch(() => 0);
    const p = await pe('/api/proyectos', 'POST', { nombre: 'Mapa nav', plantilla: 'vacio', ancho: 40, largo: 30 });
    const m = await pe('/api/biblioteca/modelos', 'POST', { nombre: 'Buzón nav', piezas: [{ forma: 'caja', centro: [0, 0.5, 0], tamano: [1, 1, 1], color: '#c0392b' }] });
    return { pid: p.id, aid: m.asset.id }`);
  const { pid, aid } = d;
  ok(pid && aid, 'preparación: cuenta, mapa y asset', JSON.stringify(d));

  // Mis assets → Editar → creador → salir: vuelve a Mis assets con ese asset marcado
  await ir('/app#assets');
  const editar = await hasta(`const a = [...document.querySelectorAll('#maLista a')].find(x => x.textContent.trim() === 'Editar'); return a && a.getAttribute('href')`);
  ok(editar && editar.startsWith('/creador?id=' + aid) && editar.includes('volver='), 'Mis assets → Editar abre el creador y recuerda volver', editar);
  await ir(editar);
  const s1 = await salir();
  ok(s1 === '/app#assets?a=' + aid, 'creador abierto desde Mis assets → salir vuelve a Mis assets con el asset', s1);
  await ir(s1);
  const marcado = await hasta(`const t = document.querySelector('#maLista .tarjeta.marcado'); return t && t.dataset.id`);
  ok(marcado === aid, 'Mis assets marca el asset al volver', marcado);

  // Mis assets → Crear asset → salir: Mis assets
  const crear = await js(`return [...document.querySelectorAll('a')].find(x => x.textContent.trim() === 'Crear asset')?.getAttribute('href')`);
  await ir(crear);
  const s2 = await salir();
  ok(s2 === '/app#assets', 'Mis assets → Crear asset → salir vuelve a Mis assets', s2);
  // «Nuevo» en el creador no pierde a dónde volver
  await js(`window.confirm = () => true; document.querySelector('[data-a=nuevo]').click(); return 1`);
  ok((await aqui()).includes('volver='), 'creador → Nuevo conserva a dónde volver', await aqui());

  // Biblioteca → Crear asset → salir: la Biblioteca
  await ir('/app#biblioteca');
  const crearB = await hasta(`return [...document.querySelectorAll('a')].find(x => x.textContent.trim() === 'Crear asset')?.getAttribute('href')`);
  await ir(crearB);
  const sB = await salir();
  ok(sB === '/app#biblioteca', 'Biblioteca → Crear asset → salir vuelve a la Biblioteca', sB);

  // Desde un mapa (editor → «Crear objeto nuevo» abre /creador?proyecto=…) → salir: el mapa
  await ir('/creador?proyecto=' + pid);
  const s3 = await salir();
  ok(s3 === '/editor/?p=' + pid, 'creador abierto desde un mapa → salir vuelve al mapa', s3);

  // Sin origen (enlace suelto al asset) → Mis assets con el asset
  await ir('/creador?id=' + aid);
  const s4 = await salir();
  ok(s4 === '/app#assets?a=' + aid, 'creador sin origen → salir va a Mis assets con el asset', s4);

  // Un «volver» a otro sitio no se acepta
  await ir('/creador?volver=' + encodeURIComponent('//malo.example/x'));
  const s5 = await salir();
  ok(typeof s5 === 'string' && s5.startsWith('/app#assets') && !s5.includes('malo'), 'un volver a otro sitio se ignora (queda Mis assets)', s5);

  // Chat del panel que sigue en el creador: al salir vuelve al chat
  const sid = await js(PE + `return (await pe('/api/asistente/sesiones', 'POST', { origen: 'creador', asset: '${aid}' })).id`);
  if (sid) {
    await ir('/creador?id=' + aid + '&volver=' + encodeURIComponent('/app#asistente?s=' + sid) + '&chat=' + sid);
    const s6 = await salir();
    ok(s6 === '/app#asistente?s=' + sid, 'creador abierto desde el chat → salir vuelve al chat', s6);
  }
} catch (e) { console.log('ERROR', e); fallos++; }
finally {
  ws.close(); ff.kill(); await dormir(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch { /* nada */ }
}
console.log('fallos=' + fallos);
process.exit(fallos ? 1 : 0);
