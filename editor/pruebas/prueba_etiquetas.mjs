/* Etiquetas de m² de las habitaciones, en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_etiquetas.mjs http://127.0.0.1:8000 */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-etiquetas-'));
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "mc-ff-")); const puerto = 9300 + Math.floor(Math.random() * 500);
fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("webgl.force-enabled", true);\n');
const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', '1400', '--height', '900', '--no-remote'], { stdio: 'ignore' });
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
let ws; for (let i = 0; i < 60 && !ws; i++) { await dormir(500); try { const w = new WebSocket(`ws://127.0.0.1:${puerto}/session`); await new Promise((ok, mal) => { w.onopen = ok; w.onerror = mal; }); ws = w; } catch { } }
if (!ws) { console.log('no arrancó Firefox'); process.exit(1); }
let nPet = 0; const esperan = new Map(); const errs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && esperan.has(d.id)) { esperan.get(d.id)(d); esperan.delete(d.id); } else if (d.method === 'log.entryAdded' && d.params.level === 'error') errs.push(d.params.text); };
const cmd = (method, params = {}) => new Promise((ok, mal) => { const id = ++nPet; esperan.set(id, (d) => d.error ? mal(new Error(d.error + ': ' + d.message)) : ok(d.result)); ws.send(JSON.stringify({ id, method, params })); });
await cmd('session.new', { capabilities: {} }); await cmd('session.subscribe', { events: ['log.entryAdded'] });
const ctx = (await cmd('browsingContext.getTree', {})).contexts[0].context;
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


/* Etiquetas de m²: en 3D no se ven a través de paredes ni techos y nunca se amontonan (caso del castillo: 504, 480, 90 y 120 encima
   de la puerta). */
const pid = await cuentaYMapa('Etiquetas');
ok(await abrirEditor(pid), 'abre el editor');
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
await js(H + `await H.construir({
  paredes:[{x1:-5,z1:-5,x2:5,z2:-5,alto:9},{x1:5,z1:-5,x2:5,z2:5,alto:9},{x1:5,z1:5,x2:-5,z2:5,alto:9},{x1:-5,z1:5,x2:-5,z2:-5,alto:9}],
  pisos:[{x:0,z:0,ancho:10,fondo:10,y:3,grosor:0.2},{x:0,z:0,ancho:10,fondo:10,y:6,grosor:0.2},{x:20,z:0,ancho:6,fondo:6}],
  techos:[{x:0,z:0,ancho:10,fondo:10,y:9}] }); return 1`);
await dormir(2000);
const ver = `return [...document.querySelectorAll('#etiquetas .etq3d.hab')].filter(e=>e.style.display!=='none').map(e=>{const r=e.getBoundingClientRect();return {t:e.textContent,x:r.x,y:r.y,w:r.width,h:r.height}})`;
const cam = (p, t) => js(`const A=OOEditor.api; A.ponerVista&&A.ponerVista('3d'); A.camP.position.set(${p}); A.ctl3.target.set(${t}); A.ctl3.update(); A.sucio=true; return 1`);
const encima = (l) => l.some((a, i) => l.some((b, j) => j > i && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y));
/* a la altura de los ojos, fuera de la casa y mirando a su pared: no se ve ninguna de la casa; sí la del patio */
await cam('0,1.7,14', '0,1.7,0'); await dormir(900); await js('OOEditor.api.camP.position.x+=0.001; return 1'); await dormir(900);
let l = await js(ver); console.log(JSON.stringify(l.map(e => e.t)));
ok(!l.some(e => /^100/.test(e.t)), 'fuera de la casa, las de los pisos de dentro no se ven a través de la pared', l);
await foto(S + '/ojos');
/* de lejos y desde arriba: se ven, pero sin pisarse (tres pisos de 100 m² en el mismo sitio → una) */
await cam('25,40,30', '5,0,0'); await dormir(900); await js('OOEditor.api.camP.position.x+=0.001; return 1'); await dormir(900);
l = await js(ver); console.log(JSON.stringify(l.map(e => e.t)));
ok(!encima(l), 'desde arriba no hay dos etiquetas encima una de otra', l);
await foto(S + '/arriba');
/* planta: tampoco se amontonan */
await js(`OOEditor.api.ponerVista ? OOEditor.api.ponerVista('planta') : document.querySelector('[data-vista="planta"]')?.click(); return 1`); await dormir(1200);
l = await js(ver); console.log(JSON.stringify(l.map(e => e.t)));
ok(l.length >= 1 && !encima(l), 'en planta se ven sin pisarse', l);
console.log('capturas en ' + S);
await fin();
