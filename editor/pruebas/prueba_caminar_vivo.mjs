/* Caminar más vivo (caminar_vivo.ts), en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias): pasos por suelo,
   balanceo sin atravesar paredes, dentro/fuera, puertas que suenan, luces con E (sin guardar), zoom, foto y ajustes que se recuerdan.
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_caminar_vivo.mjs http://127.0.0.1:8000 [carpeta de capturas] */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-vivo-'));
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



/* ---------- escena: casa de 6 × 6 con techo, puerta, suelo de madera dentro, tierra fuera y una luz ---------- */
const S2 = process.argv[3] || S; fs.mkdirSync(S2, { recursive: true });
const pid = await cuentaYMapa('Caminar vivo');
ok(await abrirEditor(pid), 'abre el editor');
await js(`localStorage.removeItem('oo-caminar'); localStorage.removeItem('oo-caminar-vivo'); return 1`);
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
await js(H + `await H.construir({ techos:[{x:0,z:0,ancho:6,fondo:6,y:2.6,nombre:'Techo'}],
  paredes:[{x1:-3,z1:-3,x2:3,z2:-3},{x1:3,z1:-3,x2:3,z2:3},{x1:3,z1:3,x2:-3,z2:3},{x1:-3,z1:3,x2:-3,z2:-3}],
  puertas:[{pared:3,u:0,ancho:0.9}] });
  A.crearNuevo('calle',{x:0,y:0,z:0,giroY:0,sx:5.8,sy:0.03,sz:5.8,material:'madera',color:'#9a7650'});
  A.crearNuevo('calle',{x:0,y:0,z:9,giroY:0,sx:6,sy:0.03,sz:6,material:'tierra',color:'#9a7f60'});
  A.crearNuevo('luz',{x:1.5,y:0,z:-1.5,giroY:0,altura:2.2,alcance:8,color:'#ffe2b0',tipoLuz:'puntual',intensidad:1.2,sombras:false,encendida:true});
  return 1`);
await dormir(2000);
ok(await js(`return !!window.OOCaminarVivo`), 'carga OOCaminarVivo');
const est = () => js(`return OOCaminarVivo.estado()`);
await js(`OOCaminar.teletransportar({x:-1,y:0.03,z:0},0); return 1`); await dormir(800);
let e = await est();
ok(e.activo && e.sonido && e.camara, 'en Caminar: sonido y cámara viva encendidos por defecto');
ok(await js(`return OOCaminarVivo.suelo()`) === 'duro', 'dentro pisa el piso de baldosa que creó construir');
await js(`for (const o of OOEditor.nuevos().values()) if (OOEditor.api.tipoBase(o.tipo)==='habitacion') o.datos.material='madera'; return 1`);
ok(await js(`return OOCaminarVivo.suelo()`) === 'madera', 'y si el piso es de madera, madera');
await dormir(600); e = await est(); ok(e.dentro === true, 'sabe que está dentro (techo encima)');
/* andar: pasos con sonido y balanceo; parado, la cámara vuelve a 1,65 m */
const pasos0 = await js(`return OOCaminarVivo.sonidos.paso||0`);
await js(`OOEditor.api.andar.teclas.add('KeyD'); return 1`);
let maxBal = 0; for (let i = 0; i < 10; i++) { await dormir(120); const b = (await est()).balanceo; maxBal = Math.max(maxBal, Math.abs(b[1])); }
await js(`OOEditor.api.andar.teclas.delete('KeyD'); return 1`);
const pasos1 = await js(`return OOCaminarVivo.sonidos.paso||0`);
ok(pasos1 - pasos0 >= 2, 'al andar suenan los pasos (' + (pasos1 - pasos0) + ')');
ok(maxBal > 0.005, 'la cabeza se balancea al andar (' + maxBal.toFixed(3) + ' m)');
const sAhora = await js(`return OOCaminarVivo.suelo()`); ok(await js(`return (OOCaminarVivo.sonidos['${sAhora}']||0) > 0`), 'y suenan como el suelo que pisa (' + sAhora + ')');
await dormir(900);
const ojos = await js(`const s=OOCaminar.estado(); return s.ojos`);
ok(Math.abs(ojos - 1.65) < 0.01, 'parado, los ojos vuelven a 1,65 m (' + ojos.toFixed(3) + ')');
/* el balanceo no mete la cámara en la pared: contra la pared este (x = 3) */
await js(`OOEditor.api.andar.teclas.add('KeyD'); return 1`); await dormir(2500); await js(`OOEditor.api.andar.teclas.delete('KeyD'); return 1`); await dormir(400);
const xs = await js(`return OOCaminar.estado().pos[0]`);
ok(xs < 2.95, 'andando contra la pared no la atraviesa (x = ' + xs.toFixed(2) + ')');
/* fuera: tierra y ambiente de fuera */
await js(`OOCaminar.teletransportar({x:0,y:0.03,z:9},Math.PI); return 1`); await dormir(900);
ok(await js(`return OOCaminarVivo.suelo()`) === 'tierra', 'fuera pisa tierra');
e = await est(); ok(e.dentro === false, 'y sabe que está fuera');
await js(`OOCaminar.teletransportar({x:0,y:0,z:16},Math.PI); return 1`); await dormir(500);
ok(await js(`return OOCaminarVivo.suelo()`) === 'pasto', 'sin nada debajo: pasto');
/* puertas: crujido al abrir, golpe al terminar de cerrar */
const kp = await js(`const o=[...OOEditor.nuevos().values()].find(o=>OOEditor.api.tipoBase(o.tipo)==='puerta'); return o?'n'+o.id:null`);
if (kp) {
  await js(`OOCaminar.teletransportar({x:0,y:0.03,z:4.5},Math.PI); return 1`); await dormir(500);
  await js(`OOCaminar.alternarPuerta('${kp}',true); return 1`); await dormir(700);
  ok(await js(`return OOCaminarVivo.sonidos.abrir||0`) >= 1, 'abrir la puerta suena');
  await js(`OOCaminar.alternarPuerta('${kp}',false); return 1`); await dormir(900);
  ok(await js(`return OOCaminarVivo.sonidos.cerrar||0`) >= 1, 'y cerrarla también');
} else ok(false, 'no se creó la puerta');
/* luces: E sobre la luz la apaga (solo mientras paseas) */
const kl = await js(`const o=[...OOEditor.nuevos().values()].find(o=>OOEditor.api.tipoBase(o.tipo)==='luz'); return 'n'+o.id`);
await js(`OOCaminar.teletransportar({x:-0.5,y:0.03,z:0.5},0); return 1`); await dormir(400);
/* apuntar a la luz */
await js(`const A=OOEditor.api, o=OOEditor.nuevos().get('${kl.slice(1)}'); const b=A.cajaEntidades(['${kl}']); const c=b.getCenter(new A.THREE.Vector3()); const p=A.camP.position;
  const dx=c.x-p.x, dy=c.y-p.y, dz=c.z-p.z; A.andar.yaw=Math.atan2(-dx,-dz); A.andar.pitch=Math.atan2(dy,Math.hypot(dx,dz)); A.andar.cambio=true; return 1`);
await dormir(600);
const mir = await js(`return OOCaminar.mirando()`);
console.log('mirando:', JSON.stringify(mir), 'luz', kl);
e = await est();
ok(e.luz && e.luz.includes(kl), 'mirando la luz, E la ofrece encender o apagar');
const accionTxt = await js(`const el=document.querySelector('.cam-accion'); return el&&!el.hidden?el.textContent:''`);
ok(/Apagar/.test(accionTxt), 'debajo de la mira dice qué hará E (' + accionTxt + ')');
await foto(S2 + '/1-caminar-luz');
await js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyE',key:'e',bubbles:true})); return 1`); await dormir(400);
ok(await js(`return OOLuces.encendida('${kl}')`) === false, 'E apaga la luz');
ok(await js(`return OOLuces.lista().every(l=>l.k!=='${kl}')`), 'y deja de alumbrar');
await js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyE',key:'e',bubbles:true})); return 1`); await dormir(300);
ok(await js(`return OOLuces.encendida('${kl}')`) === true, 'otra E la vuelve a encender');
await js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyE',key:'e',bubbles:true})); return 1`); await dormir(300);
/* zoom y foto */
const fov0 = await js(`return OOEditor.api.camP.fov`);
await js(`OOCaminarVivo.ponerZoom(true); return 1`); await dormir(700);
const fovZ = await js(`return OOEditor.api.camP.fov`);
ok(fovZ < fov0 * 0.5, 'Z acerca la vista (' + Math.round(fov0) + '° → ' + Math.round(fovZ) + '°)');
await foto(S2 + '/2-caminar-zoom');
await js(`OOCaminarVivo.ponerZoom(false); return 1`); await dormir(700);
ok(Math.abs(await js(`return OOEditor.api.camP.fov`) - fov0) < 0.5, 'y al soltarla vuelve');
const url = await js(`return OOCaminarVivo.foto(true)`);
ok(typeof url === 'string' && url.startsWith('data:image/png') && url.length > 20000, 'P saca una foto PNG de lo que ves (' + Math.round((url || '').length / 1024) + ' KB)');
if (url) fs.writeFileSync(S2 + '/3-foto-P.png', Buffer.from(url.split(',')[1], 'base64'));
/* teclas M y B se recuerdan */
await js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyM',key:'m',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyB',key:'b',bubbles:true})); return 1`);
e = await est(); const g = await js(`return JSON.parse(localStorage.getItem('oo-caminar-vivo')||'{}')`);
ok(!e.sonido && !e.camara && g.sonido === false && g.camara === false, 'M y B apagan sonido y cámara viva, y se recuerda');
ok(await js(`const v=document.querySelector('.cam-vineta'); return !!v && v.hidden`), 'sin cámara viva no hay viñeta');
await js(`OOCaminarVivo.ponerSonido(true); OOCaminarVivo.ponerCamara(true); return 1`);
ok(await js(`return !!document.querySelector('#caminarHud [data-camv="sonido"]')`), 'los botones nuevos están en el panel de Caminar');
await foto(S2 + '/4-caminar-panel');
/* al salir, las luces vuelven como estaban guardadas */
await js(`OOLuces.restablecer(); OOLuces.alternar(['${kl}']); return 1`); ok(await js(`return OOLuces.encendida('${kl}')`) === false, 'luz apagada en el paseo');
await js(`OOEditor.api.ponerVista('3d'); return 1`); await dormir(500);
ok(await js(`return OOLuces.encendida('${kl}')`) === true, 'al salir de Caminar vuelve a estar encendida (no se guardó)');
ok(await js(`return OOEditor.nuevos().get('${kl.slice(1)}').datos.encendida`) === true, 'y el dato guardado no cambió');
console.log('capturas en ' + S2);
if (errs.filter(x => !/downloadable font/.test(x)).length) console.log('errores de la consola:\n  ' + errs.filter(x => !/downloadable font/.test(x)).join('\n  '));
await fin();
