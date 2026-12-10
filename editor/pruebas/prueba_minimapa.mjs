/* Minimapa y colocación sobre relieve, en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   - Colocar desde el editor con y=0 en una loma no entierra; sin y va al terreno; al moverlo sube o baja con el terreno.
   - El minimapa es una vista cenital de verdad: norte (-Z) arriba, x a la derecha, sin espejo; lo texturizado y los modelos GLB que crea
     la IA salen con su color (no blancos) y se actualiza al colocar. El de Caminar recorta el mismo fondo.
   Contra un servidor de PRUEBA con el Claude falso (no llama a la API real):
       node editor/pruebas/prueba_minimapa.mjs http://127.0.0.1:8000
   Deja las capturas (planta, minimapa y Caminar) en una carpeta temporal que imprime al final. */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-mini-')), V = S + '/minimapa';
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

const pid = await cuentaYMapa('Mini');
/* terreno con una loma de 3 m en (10, 0) */
const mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
const lado = 60, n = 61, a = [];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -30 + i, z = -30 + j, d = Math.hypot(x - 10, z); a.push(Math.round(Math.max(0, 3 * (1 - d / 8)) * 100)); }
const b64 = Buffer.from(new Int16Array(a).buffer).toString('base64');
await js(J + `await fetch('/api/db/terreno/hm-${mapa}',{method:'PUT',headers:{'Content-Type':'application/json','X-OO-Proyecto':'${pid}'},body:JSON.stringify({mapa:'${mapa}',x0:-30,z0:-30,paso:1,nx:${n},nz:${n},alturas:'${b64}',agua:-1})}); return 1`);
ok(await abrirEditor(pid, mapa), 'abre el editor');
await hasta(`return window.OOTerreno && OOTerreno.alturaEn(10,0) > 2.5`, 15000);
const H = `const H=OOAsistente.herramientas, A=OOEditor.api, obj=id=>OOEditor.nuevos().get(String(id).replace(/^n/,''));`;
/* 1) relieve: colocar con y=0 en la cima, sin y en la ladera, y mover */
const r1 = await js(H + `const r=await H.colocar_objetos({objetos:[{tipo:'banca',x:10,z:0,y:0},{tipo:'banca',x:-10,z:0,y:0},{tipo:'banca',x:12,z:0}]});
  const ys=r.ids.map(i=>+obj(i).datos.y); await H.editar_objetos({cambios:[{id:r.ids[1],x:10,z:0.5},{id:r.ids[0],x:-12}]});
  return {ys, movidos:[+obj(r.ids[1]).datos.y, +obj(r.ids[0]).datos.y], suelo:OOTerreno.alturaEn(10,0)}`);
console.log(JSON.stringify(r1));
ok(Math.abs(r1.ys[0] - r1.suelo) < 0.05, 'editor: y=0 en la cima de la loma queda apoyado en el terreno, no debajo (' + r1.ys[0] + ')');
ok(Math.abs(r1.ys[1]) < 0.01 && Math.abs(r1.ys[2] - 2.25) < 0.1, 'editor: en el llano sigue en 0 y sin y va a la ladera (' + r1.ys.slice(1) + ')');
ok(Math.abs(r1.movidos[0] - 2.8) < 0.25 && Math.abs(r1.movidos[1]) < 0.05, 'editor: al moverlo sube o baja con el terreno (' + r1.movidos + ')');
/* 2) minimapa: un objeto rojo al noreste (x>0, z<0), una pared de ladrillo y un modelo GLB que crea la IA */
const antes = await js(`return OOEditor.api.mmFondo ? OOEditor.api.mmFondo.cv.toDataURL().length : 0`);
const r2 = await js(H + `const lad='banca';
  const azul=await H.crear_modelo({nombre:'Caja azul',piezas:[{forma:'caja',centro:[0,1,0],tamano:[6,2,6],color:'#1f4fd8'}]});
  const roja=await H.crear_modelo({nombre:'Caja roja',piezas:[{forma:'caja',centro:[0,0.5,0],tamano:[8,1,8],color:'#e11d1d'}]});
  const r=await H.colocar_objetos({objetos:[{tipo:roja.tipo_para_colocar,x:-14,z:-12,nombre:'Roja noroeste'},{tipo:lad,x:-14,z:12,escala:4,nombre:'Ladrillo'},{tipo:azul.tipo_para_colocar,x:-24,z:12,nombre:'Modelo IA'}]});
  const n=OOMatPro.asignar([r.ids[1]], 'preset:ladrillo'); await H.editar_objetos({cambios:[{id:r.ids[1],datos:{color:'#ffffff'}}]}); return {r, n}`);
console.log(JSON.stringify(r2).slice(0, 400));
await dormir(4000);
const px = await js(`const f=OOEditor.api.mmFondo, L=OOEditor.api.limitesMapa, g=f.cv.getContext('2d');
  const en=(x,z)=>{const d=g.getImageData(Math.round(f.ox+(x-L.min.x)*f.esc),Math.round(f.oz+(z-L.min.z)*f.esc),1,1).data; return [d[0],d[1],d[2]]};
  return {roja:en(-14,-12), ladrillo:en(-14,12), modelo:en(-24,12), loma:en(10,0), vacio:en(-25,-25), ox:f.ox, esc:f.esc, largo:f.cv.toDataURL().length}`);
console.log(JSON.stringify(px));
const blanco = c => c[0] > 225 && c[1] > 225 && c[2] > 225;
ok(px.roja[0] > px.roja[1] + 60 && px.roja[0] > px.roja[2] + 60, 'minimapa: lo rojo sale rojo y donde está (noroeste: x<0 a la izquierda, z<0 arriba) (' + px.roja + ')');
ok(!blanco(px.ladrillo) && px.ladrillo[0] > px.ladrillo[2], 'minimapa: la pared con textura de ladrillo no sale blanca (' + px.ladrillo + ')');
ok(px.modelo[2] > px.modelo[0] + 40, 'minimapa: el modelo GLB que creó la IA aparece con su color (' + px.modelo + ')');
ok(px.largo !== antes, 'minimapa: se actualizó tras colocar la IA');
/* orientación: la misma posición vista en Planta (norte arriba, sin espejo) */
await js(`OOEditor.api.ponerVista && OOEditor.api.ponerVista('planta'); return 1`); await dormir(1500);
await foto(V + '-planta');
await js(`const c=document.getElementById('minimapa'); c.scrollIntoView(); return 1`);
const mm = await js(`return OOEditor.api.mmFondo.cv.toDataURL('image/png')`);
(await import('node:fs')).writeFileSync(V + '-minimapa.png', Buffer.from(mm.split(',')[1], 'base64'));
/* Caminar: su minimapa recorta el mismo fondo, sin la marca naranja del editor */
await js(`OOEditor.api.ponerVista && OOEditor.api.ponerVista('caminar'); return 1`); await dormir(2500);
const cam = await js(`const c=document.getElementById('caminarMapa'); return c && !c.hidden ? c.toDataURL().length : 0`);
ok(cam > 3000, 'Caminar: el minimapa se dibuja (' + cam + ')');
await foto(V + '-caminar');
const e2 = errs.filter(e => !/downloadable font|fedoraproject|favicon/.test(e)); ok(!e2.length, 'sin errores en la consola ' + JSON.stringify(e2.slice(0, 3)));
console.log('capturas en ' + S);
await fin();
