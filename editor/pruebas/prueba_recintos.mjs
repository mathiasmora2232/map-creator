/* Recintos y m² de las habitaciones que arma la IA, en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   - Paredes de la IA con huecos de centímetros y una T que no llega: se juntan al crearse (OOUnionParedes) y sale la habitación con su área.
   - Un piso con «area» 0 muestra su área de verdad (areaHab).  Contra un servidor de PRUEBA:
       node editor/pruebas/prueba_recintos.mjs http://127.0.0.1:8000 */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-recintos-'));
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "mc-ff-")); const puerto = 9300 + Math.floor(Math.random() * 500);
fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("webgl.force-enabled", true);\n');
const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', '1400', '--height', '900', '--no-remote'], { stdio: 'ignore', env: { ...process.env, TMPDIR: perfil } });
process.on('exit', () => { try { ff.kill(); } catch { } try { fs.rmSync(perfil, { recursive: true, force: true }); } catch { } }); // Firefox deja tmp-*.xpi en TMPDIR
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


/* La IA arma un cuarto con paredes que no se tocan: se juntan al crearse y sale la habitación con su área (no 0 m²). */
const pid = await cuentaYMapa('Recintos');
ok(await abrirEditor(pid), 'abre el editor');
const H = `const H=OOAsistente.herramientas, A=OOEditor.api, nv=OOEditor.nuevos();`;
const r = await js(H + `const r = await H.construir({ paredes:[{x1:0,z1:0,x2:4,z2:0},{x1:4.08,z1:0.06,x2:4,z2:3},{x1:4,z1:3,x2:0.2,z2:3},{x1:0,z1:2.9,x2:0.02,z2:0.03},{x1:2,z1:0.18,x2:2,z2:3}] });
  const habs=[...nv.values()].filter(o=>A.tipoBase(o.tipo)==='habitacion');
  const muros=[...nv.values()].filter(o=>A.tipoBase(o.tipo)==='muro').map(o=>[+o.datos.x,+o.datos.z,+o.datos.sx]);
  return {r:{creados:r.creados, habs:r.habitaciones_detectadas, revision:r.revision}, areas:habs.map(o=>[+o.datos.area, A.areaHab(o.datos)]), muros}`);
console.log(JSON.stringify(r).slice(0, 600));
ok(r.areas.length === 2 && r.areas.every(([a, b]) => a > 5 && Math.abs(a - 6) < 0.6 && Math.abs(a - b) < 0.01), 'salen las dos habitaciones del cuarto partido por el tabique, con ~6 m² cada una', r.areas);
ok(!JSON.stringify(r.r.revision).includes('recinto_abierto'), 'la revisión no ve recintos abiertos', r.r.revision);
/* un piso con «area» a 0 (como los que guardaba el servidor antes) muestra su área de verdad */
const a0 = await js(H + `const id=A.crearNuevo('habitacion',{x:20,y:0,z:0,giroY:0,puntos:[[-2,-1.5],[2,-1.5],[2,1.5],[-2,1.5]],area:0,sx:4,sz:3,sy:0.03,alto:2.6}); await new Promise(r=>setTimeout(r,300));
  A.seleccionar(['n'+id]); await new Promise(r=>setTimeout(r,300)); return {area:A.areaHab(nv.get(String(id)).datos), panel:(document.body.innerText.match(/Área: ([\\d.,]+) m²/)||[])[1]||''}`);
ok(Math.abs(a0.area - 12) < 0.01 && /^12/.test(a0.panel), 'un piso guardado con área 0 muestra 12 m² (' + a0.panel + ')', a0);
/* la IA deja un hueco grande a propósito (paso de 1 m): no se inventa una habitación */
const r2 = await js(H + `const r = await H.construir({ paredes:[{x1:30,z1:0,x2:34,z2:0},{x1:34,z1:0,x2:34,z2:3},{x1:34,z1:3,x2:31,z2:3}] }); return r.habitaciones_detectadas||0`);
ok(r2 === 0, 'con un paso de 1 m abierto no inventa una habitación');
await fin();
