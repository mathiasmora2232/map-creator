/* «Proponer mejoras» en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   - Editor: «mejora este mapa» → la tarjeta con la lista (prioridad alta marcada), «Ver» resalta la zona, «Aplicar» manda la elección, el
     asistente aplica solo eso, la lista queda de solo lectura, se deshace con «↶ Deshacer» y al final sugiere ideas (pulsarlas las envía).
   - Panel: la misma lista; antes de aplicar se guarda la versión «Antes de las mejoras».
   Contra un servidor de PRUEBA con el Claude falso (no llama a la API real):
       node editor/pruebas/prueba_mejoras.mjs http://127.0.0.1:8000
   Deja las capturas en una carpeta temporal que imprime al final. */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-mejoras-')), V = S + '/mejoras';
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "mc-ff-")); const puerto = 9300 + Math.floor(Math.random() * 500);
fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("webgl.force-enabled", true);\nuser_pref("browser.startup.page", 0);\nuser_pref("browser.startup.homepage_override.mstone", "ignore");\nuser_pref("startup.homepage_welcome_url", "");\nuser_pref("startup.homepage_welcome_url.additional", "");\nuser_pref("browser.startup.homepage", "about:blank");\n');
const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', '1400', '--height', '900', '--no-remote'], { stdio: 'ignore', env: { ...process.env, TMPDIR: perfil } });
process.on('exit', () => { try { ff.kill(); } catch { } try { fs.rmSync(perfil, { recursive: true, force: true }); } catch { } }); // Firefox deja tmp-*.xpi en TMPDIR
process.on('exit', () => { try { ff.kill(); } catch { } }); process.on('uncaughtException', (e) => { console.log('FALLA ' + e.message); process.exit(1); });
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
let ws; for (let i = 0; i < 60 && !ws; i++) { await dormir(500); try { const w = new WebSocket(`ws://127.0.0.1:${puerto}/session`); await new Promise((ok, mal) => { w.onopen = ok; w.onerror = mal; }); ws = w; } catch { } }
if (!ws) { console.log('no arrancó Firefox'); process.exit(1); }
let nPet = 0; const esperan = new Map(); const errs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && esperan.has(d.id)) { esperan.get(d.id)(d); esperan.delete(d.id); } else if (d.method === 'log.entryAdded' && d.params.level === 'error') errs.push(d.params.text); };
const cmd = (method, params = {}) => new Promise((ok, mal) => { const id = ++nPet; esperan.set(id, (d) => d.error ? mal(new Error(d.error + ': ' + d.message)) : ok(d.result)); ws.send(JSON.stringify({ id, method, params })); });
await cmd('session.new', { capabilities: {} }); await cmd('session.subscribe', { events: ['log.entryAdded'] });
await dormir(1500); const ctx = (await cmd('browsingContext.create', { type: 'tab' })).context;   // la primera pestaña la tapa la bienvenida de la distribución
await cmd('browsingContext.setViewport', { context: ctx, viewport: { width: 1400, height: 900 } });
const ir = (u) => cmd('browsingContext.navigate', { context: ctx, url: B + u, wait: 'complete' });
async function js(cuerpo) {
  const r = await cmd('script.evaluate', { expression: `(async()=>{ ${cuerpo} })().then(v=>JSON.stringify(v===undefined?null:v))`, target: { context: ctx }, awaitPromise: true });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return JSON.parse(r.result.value);
}
async function hasta(cuerpo, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await js(cuerpo); if (v) return v; } catch { } await dormir(300); } return false; }
async function foto(f) { const r = await cmd('browsingContext.captureScreenshot', { context: ctx }); fs.writeFileSync(f + '.png', Buffer.from(r.data, 'base64')); }
let mal = 0; function ok(c, t) { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; }
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
async function fin() { console.log('fallos=' + mal); try { await cmd('session.end'); } catch { } ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(0); }
async function cuentaYMapa(nombre = 'Prueba', plantilla = 'vacio') {
  await ir('/entrar');
  return await js(J + `await pe('/api/cuenta/registro','POST',{nombre:${JSON.stringify(nombre)},email:'p'+Date.now()+'@prueba.test',clave:'clave-segura-1'});
    await pe('/api/cuenta/preferencias','PATCH',{sin_recorridos:true}).catch(()=>0);
    return (await pe('/api/proyectos','POST',{nombre:'Mapa',plantilla:${JSON.stringify(plantilla)},ancho:60,largo:40})).id`);
}
async function abrirEditor(pid, mapa) {
  if (!mapa) mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
  await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
  const okE = await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente)`, 40000); await dormir(2500);
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`); return okE;
}


/* ── editor ── */
const pid = await cuentaYMapa('Mejoras');
ok(await abrirEditor(pid), 'abre el editor');
await js(`document.getElementById('asisBurbuja').click(); return 1`);
await hasta(`const b=document.querySelector('#asis form button[type=submit]'); return b && !b.disabled && document.querySelector('#asis .asis-vacio')`, 20000); await dormir(800);
await js(`const t=document.querySelector('#asis form textarea'); t.value='mejora este mapa'; t.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#asis form button[type=submit]').click(); return 1`);
const tarjeta = await hasta(`const t=document.querySelector('#asis .mj:not(.mj-siguientes)'); return t && !t.classList.contains('cerrada') && t.querySelectorAll('input[data-mj-i]').length`, 30000);
ok(tarjeta === 3, 'editor: «mejora este mapa» analiza y muestra la lista con 3 mejoras (' + tarjeta + ')');
const estado = await js(`const t=document.querySelector('#asis .mj'); return {marcadas:[...t.querySelectorAll('input:checked')].map(i=>+i.dataset.mjI), primera:t.querySelector('.mj-fila b').textContent, boton:t.querySelector('[data-mj-aplicar]').textContent, nuevos:OOEditor.nuevos().size}`);
ok(estado.marcadas.join() === '0' && estado.primera.startsWith('Poner una banca') && /Aplicar la elegida/.test(estado.boton), 'editor: ordenada por prioridad, la alta ya marcada (' + JSON.stringify(estado) + ')');
ok(estado.nuevos === 0, 'editor: proponer no cambia nada en el mapa');
await foto(V + '-editor-lista');
const ver = await js(`const z0=OOEditor.api.camara?.position?.clone?.(); document.querySelector('#asis [data-mj-ver="0"]').click(); await new Promise(r=>setTimeout(r,600)); return {cam:!!z0}`);
await foto(V + '-editor-ver');
ok(!errs.length, 'editor: «Ver» resalta la zona sin errores ' + JSON.stringify(errs.slice(0, 2)));
await js(`const t=document.querySelector('#asis .mj'); t.querySelector('input[data-mj-i="1"]').click(); t.querySelector('input[data-mj-i="1"]').click(); t.querySelector('[data-mj-aplicar]').click(); return 1`);
const banca = await hasta(`return [...OOEditor.nuevos().values()].some(o=>o.nombre==='Banca mejora' || (o.datos&&o.datos.nombre==='Banca mejora') || JSON.stringify(o).includes('Banca mejora'))`, 30000);
ok(!!banca, 'editor: «Aplicar» manda la elección y el asistente aplica lo elegido (pone la banca)');
const sig = await hasta(`const s=document.querySelector('#asis .mj-siguientes'); return s && s.querySelectorAll('button:not([disabled])').length`, 30000);
ok(sig >= 2, 'editor: al terminar sugiere ideas para seguir, sin hacerlas (' + sig + ')');
const cerrada = await js(`const t=document.querySelector('#asis .mj:not(.mj-siguientes)'); return {cerrada:t.classList.contains('cerrada'), texto:t.querySelector('.mj-hecho').textContent, marcadas:[...t.querySelectorAll('input:checked')].map(i=>+i.dataset.mjI)}`);
ok(cerrada.cerrada && /Elegiste 1 mejora/.test(cerrada.texto) && cerrada.marcadas.join() === '0', 'editor: la lista queda de solo lectura con lo elegido (' + JSON.stringify(cerrada) + ')');
await foto(V + '-editor-aplicada');
const deshecho = await js(`const b=[...document.querySelectorAll('#asis .m-paso button')].pop(); if(!b) return 'sin botón'; b.click(); await new Promise(r=>setTimeout(r,800)); return ![...OOEditor.nuevos().values()].some(o=>JSON.stringify(o).includes('Banca mejora') && !o.borrado)`);
ok(deshecho === true, 'editor: lo aplicado se deshace con «↶ Deshacer» (' + deshecho + ')');
/* pulsar una idea la manda como mensaje */
const nAntes = await js(`return document.querySelectorAll('#asis .m-yo').length`);
await js(`document.querySelector('#asis .mj-siguientes button').click(); return 1`);
ok(await hasta(`return [...document.querySelectorAll('#asis .m-yo')].some(m=>m.textContent.includes('Añadir árboles'))`, 10000), 'editor: pulsar una idea la envía como mensaje');
await hasta(`return !document.querySelector('#asis button.detener')`, 20000);

/* ── panel ── */
await ir('/app#asistente');
await hasta(`return !!document.getElementById('chatTexto')`, 20000);
await dormir(800); await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`);
await js(`const t=document.getElementById('chatTexto'); t.value='mejora este mapa ${pid}'; document.querySelector('#chatForm button[type=submit]').click(); return 1`);
const tp = await hasta(`const t=document.querySelector('.chat-msjs .mj:not(.mj-siguientes):not(.cerrada)'); return t && t.querySelectorAll('input[data-mj-i]').length`, 30000);
ok(tp === 3, 'panel: muestra la misma lista (' + tp + ')');
await foto(V + '-panel-lista');
await js(`document.querySelector('.chat-msjs .mj [data-mj-aplicar]').click(); return 1`);
ok(await hasta(`return document.querySelector('.chat-msjs .mj-siguientes button:not([disabled])')`, 30000), 'panel: aplica lo elegido y sugiere ideas para seguir');
const ver2 = await js(`const r=await fetch('/api/db/versiones',{headers:{'X-OO-Proyecto':'${pid}'}}); const j=await r.json(); return j.docs.some(d=>d.data&&d.data.nombre==='Antes de las mejoras')`);
ok(ver2, 'panel: guardó la versión «Antes de las mejoras»');
await foto(V + '-panel-aplicada');
const e2 = errs.filter(e => !/downloadable font|fedoraproject|favicon/.test(e)); ok(!e2.length, 'sin errores en la consola ' + JSON.stringify(e2.slice(0, 3)));
console.log('capturas en ' + S);
await fin();
