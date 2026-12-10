/* Personajes en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias): arma uno nuevo con el motor, cambia cuerpo, pelo,
   ropa y colores, mira las animaciones, guarda (GLB + miniatura), exporta FBX y .unitypackage, historial, a un mapa, al azar, uno de la
   base y el panel. Contra un servidor de PRUEBA con registro abierto:
     node sitio/pruebas/prueba_personajes_nav.mjs http://127.0.0.1:18200 [carpeta-capturas] */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = (process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, ''), CLAVE = 'clave-segura-1';
const S = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'personajes-')); fs.mkdirSync(S, { recursive: true });
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ff-')); const puerto = 9300 + Math.floor(Math.random() * 500);
fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', '1400', '--height', '1000', '--no-remote'], { stdio: 'ignore', env: { ...process.env, TMPDIR: perfil } });
process.on('exit', () => { try { ff.kill(); } catch { } try { fs.rmSync(perfil, { recursive: true, force: true }); } catch { } }); // Firefox deja tmp-*.xpi en TMPDIR
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
let ws; for (let i = 0; i < 60 && !ws; i++) { await dormir(500); try { const w = new WebSocket(`ws://127.0.0.1:${puerto}/session`); await new Promise((ok, mal) => { w.onopen = ok; w.onerror = mal; }); ws = w; } catch { } }
if (!ws) { console.log('no arrancó Firefox'); process.exit(1); }
let nPet = 0; const esperan = new Map(); const errs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && esperan.has(d.id)) { esperan.get(d.id)(d); esperan.delete(d.id); } else if (d.method === 'log.entryAdded' && d.params.level === 'error') errs.push(d.params.text); };
const cmd = (method, params = {}) => new Promise((ok, mal) => { const id = ++nPet; esperan.set(id, (d) => d.error ? mal(new Error(d.error + ': ' + d.message)) : ok(d.result)); ws.send(JSON.stringify({ id, method, params })); });
await cmd('session.new', { capabilities: {} }); await cmd('session.subscribe', { events: ['log.entryAdded'] });
const ctx = (await cmd('browsingContext.getTree', {})).contexts[0].context;
await cmd('browsingContext.setViewport', { context: ctx, viewport: { width: 1400, height: 1000 } });
const ir = (u) => cmd('browsingContext.navigate', { context: ctx, url: B + u, wait: 'complete' });
async function js(cuerpo) {
  const r = await cmd('script.evaluate', { expression: `(async()=>{ ${cuerpo} })().then(v=>JSON.stringify(v===undefined?null:v))`, target: { context: ctx }, awaitPromise: true });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return JSON.parse(r.result.value);
}
async function hasta(cuerpo, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await js(cuerpo); if (v) return v; } catch { } await dormir(250); } return false; }
async function foto(f) { const r = await cmd('browsingContext.captureScreenshot', { context: ctx, origin: 'viewport' }); fs.writeFileSync(path.join(S, f + '.png'), Buffer.from(r.data, 'base64')); }
let mal = 0; function ok(c, t) { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; }
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
const entrar = async (email) => { await ir('/sitio/css/sitio.css'); await js(J + `await fetch('/api/cuenta/salir',{method:'POST'}); await pe('/api/cuenta/entrar','POST',{email:${JSON.stringify(email)},clave:'${CLAVE}'}); return 1`); };
const clic = (sel) => js(`const b=document.querySelector(${JSON.stringify(sel)}); if(!b) return false; b.click(); return true`);


const suf = Date.now(), CORREO = `pj-${suf}@prueba.test`;
await ir('/sitio/css/sitio.css');
await js(J + `await fetch('/api/cuenta/salir',{method:'POST'}); await pe('/api/cuenta/registro','POST',{nombre:'Ana Pj',email:'${CORREO}',clave:'${CLAVE}'});
  await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true,recorrido_panel:true,recorrido_editor:true}}).catch(()=>0);
  await pe('/api/proyectos','POST',{nombre:'Plaza con gente',plantilla:'vacio'}); return 1`);
const listo = () => hasta(`return document.getElementById('pjInfo').textContent && document.getElementById('pjCargando').hidden && !document.getElementById('pjEstado').textContent.includes('Guardando')`, 60000);
const ms = () => js(`return +(/([0-9]+) ms/.exec(document.getElementById('pjInfo').textContent)||[0,0])[1]`);

/* ── nuevo personaje */
await ir('/personajes');
ok(await listo(), 'la página arma el personaje inicial con el motor (worker)');
const t0 = await ms(); ok(t0 > 0 && t0 < 20000, `tiempo de armado en WebAssembly: ${t0} ms`);
await dormir(800); await foto('01-nuevo');
ok(await js(`return document.querySelectorAll('#pjCuerpo input[type=range]').length === 13 && document.querySelectorAll('#pjAnims button').length === 5`), 'controles de cuerpo (13) y las 5 animaciones');

/* ── cambiar cuerpo, pelo, ropa y colores */
await js(`const r=document.getElementById('pj-sexo'); r.value='1'; r.dispatchEvent(new Event('input',{bubbles:true})); r.dispatchEvent(new Event('change',{bubbles:true}));
  const a=document.getElementById('pj-altura_m'); a.value='1.68'; a.dispatchEvent(new Event('input',{bubbles:true})); a.dispatchEvent(new Event('change',{bubbles:true})); return 1`);
await clic('[data-pestana="pelo"]'); await clic('[data-pelo="largo"]');
await clic('[data-pestana="ropa"]'); await clic('[data-pieza="vestido"]'); await clic('[data-pieza="botas"]'); await clic('[data-pieza="sombrero"]');
await js(`const c=document.querySelector('[data-color="pelo"]'); c.value='#b5502c'; c.dispatchEvent(new Event('input',{bubbles:true})); c.dispatchEvent(new Event('change',{bubbles:true})); return 1`);
await dormir(400); ok(await listo(), 'vuelve a armarlo tras los cambios');
ok(await js(`return document.getElementById('pjResumen').textContent.includes('Mujer') && document.getElementById('pjResumen').textContent.includes('vestido')`), 'el resumen dice lo elegido');
ok(await js(`return document.querySelector('.pj-zona[data-zona="torso"] [data-pieza="vestido"]').classList.contains('activa') && !document.querySelector('[data-pieza="camiseta"]').classList.contains('activa')`), 'una prenda por zona: el vestido quita la camiseta');
await dormir(600); await foto('02-cambiado');

/* ── deshacer y rehacer */
await clic('[data-a="deshacer"]'); await dormir(200);
ok(await js(`return !document.querySelector('[data-pieza="sombrero"]').classList.contains('activa') || document.querySelector('[data-color="pelo"]').value !== '#b5502c'`), 'deshacer quita el último cambio');
await clic('[data-a="rehacer"]'); await dormir(200); await listo();

/* ── animaciones */
for (const a of ['caminar', 'correr', 'sentarse', 'saludar']) { await clic(`[data-anim="${a}"]`); await dormir(700); await foto('03-' + a); }
await clic('[data-anim="quieto"]');
await clic('[data-vista="cara"]'); await dormir(600); await foto('04-cara'); await clic('[data-vista="cuerpo"]');

/* ── guardar */
await js(`document.getElementById('pjNombre').value='Viajera'; return 1`);
await clic('#pjGuardarBtn');
const id = await hasta(`return new URLSearchParams(location.search).get('id')`, 60000);
ok(!!id, 'Guardar lo crea y pone su id en la dirección');
const g = await js(J + `return await pe('/api/personajes/${id}')`);
ok(g && g.con_glb && g.bytes > 100000 && (g.mini || '').startsWith('data:image/webp') && g.parametros.pelo === 'largo', `guardado con su GLB (${Math.round((g && g.bytes || 0) / 1024)} KB) y miniatura`);
ok(await js(`return document.getElementById('pjEstado').textContent.startsWith('Guardado') && !document.getElementById('pjHistorialBtn').hidden`), 'estado «Guardado» y botón de historial');

/* ── exportar con el motor: GLB, FBX y unitypackage */
const exp = await js(`const glb=new Uint8Array(await (await fetch('/api/personajes/${id}/archivo')).arrayBuffer());
  const w=new Worker('/sitio/js/personajes_motor.js'); const pedir=(m)=>new Promise(ok=>{w.onmessage=e=>ok(e.data); w.postMessage(m);});
  const f=await pedir({id:1,tipo:'convertir',formato:'fbx',glb,nombre:'Viajera'}); const u=await pedir({id:2,tipo:'convertir',formato:'unitypackage',glb,nombre:'Viajera'});
  w.terminate(); const txt=(d)=>new TextDecoder().decode(d.slice(0,18));
  return {glb: txt(glb).slice(0,4), fbx: f.datos && txt(f.datos), fbxKB: f.datos && Math.round(f.datos.byteLength/1024), up: u.datos && [u.datos[0],u.datos[1]], err: f.error||u.error}`);
ok(exp.glb === 'glTF' && (exp.fbx || '').startsWith('Kaydara FBX Binary'), `FBX con el motor (${exp.fbxKB} KB)`);
ok(exp.up && exp.up[0] === 0x1f && exp.up[1] === 0x8b, '.unitypackage (gzip) con el motor');
await clic('[data-a="exportar"]'); await dormir(200); await foto('05-exportar'); await clic('[data-a="exportar"]');

/* ── historial: un segundo guardado y volver */
await clic('[data-pestana="pelo"]'); await clic('[data-barba="ninguna"]'); await clic('[data-pelo="coleta"]'); await dormir(300); await listo();
await clic('#pjGuardarBtn'); await hasta(`return document.getElementById('pjEstado').textContent.startsWith('Guardado')`, 60000);
await clic('[data-a="historial"]');
ok(await hasta(`return document.querySelectorAll('#pjHistorial li').length >= 2`), 'el historial muestra las dos versiones');
await dormir(300); await foto('06-historial');
await clic('[data-volver-a="1"]');
ok(await hasta(`return document.querySelector('[data-pelo="largo"].activa')`, 30000), 'volver a la versión 1 trae su peinado');
await listo(); await hasta(`return fetch('/api/personajes/${id}').then(r=>r.json()).then(d=>d.con_glb)`, 30000);

/* ── a un mapa */
await hasta(`return document.querySelectorAll('#pjMapa option').length > 1`);
await js(`const s=document.getElementById('pjMapa'); s.value=s.options[1].value; return 1`);
await clic('[data-a="a-mapa"]');
ok(await hasta(`return (document.querySelector('.aviso')||{}).textContent?.includes('Añadido al mapa')`, 30000), 'lo añade a un mapa');

/* ── al azar y uno de la base */
await clic('[data-a="azar"]'); await dormir(300); ok(await listo(), 'al azar arma otro personaje'); await dormir(500); await foto('07-azar');
const base = await js(J + `return (await pe('/api/personajes?biblioteca=base'))[0]`);
await js(`window.onbeforeunload=null; return 1`);
await ir('/personajes?id=' + base.id);
ok(await listo(), 'abre uno de la base'); await dormir(600);
ok(await js(`return document.getElementById('pjGuardarBtn').textContent.includes('copia') && document.getElementById('pjPublicarBtn').hidden`), 'uno de la base se guarda como copia y no se publica');
await foto('08-base');

/* ── panel */
await ir('/app#personajes');
ok(await hasta(`return document.querySelectorAll('#pjLista .tarjeta').length >= 1`), 'el panel lista tus personajes');
await dormir(500); await foto('09-panel');
await clic('[data-pj="pestana"][data-id="base"]');
ok(await hasta(`return document.querySelectorAll('#pjLista .tarjeta').length >= 6`), 'pestaña «Para empezar» con los de la base');
await dormir(500); await foto('10-panel-base');

ok(!errs.filter(e => !/favicon|ResizeObserver|downloadable font/.test(e)).length, 'sin errores en la consola' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
console.log('\nCapturas en ' + S);
ws.close(); ff.kill();
process.exit(mal ? 1 : 0);
