/* Personajes en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias): arma uno nuevo con el motor, cambia cuerpo, pelo,
   ropa y colores, mira las animaciones, guarda (GLB + miniatura), exporta FBX y .unitypackage, historial, a un mapa, al azar, uno de la
   base y el panel. Contra un servidor de PRUEBA con registro abierto:
     node sitio/pruebas/prueba_personajes_nav.mjs http://127.0.0.1:18200 [carpeta-capturas] */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = (process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, ''), CLAVE = 'clave-segura-1';
const S = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'personajes-')); fs.mkdirSync(S, { recursive: true });
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ff-')); const puerto = 9300 + Math.floor(Math.random() * 500);
fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', '1400', '--height', '1000', '--no-remote'], { stdio: 'ignore' });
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
ok(await js(`return document.querySelectorAll('#pjCuerpo input[type=range]').length === 13 && document.querySelectorAll('#pjAnims button').length === 9`), 'controles de cuerpo (13) y las 9 animaciones');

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

/* ── para juegos (Unity): el Mago reducido con LODs, textura, Humanoid, bucles, datos de juego y su importador versionado */
const MAGO = { cuerpo: { altura_m: 1.82, edad: 0.95 }, pelo: 'largo', barba: 'larga', colores: { pelo: '#d8d8d8', barba: '#d0d0d0' },
  ropa: [{ pieza: 'abrigo', color: '#5a4636' }, { pieza: 'camisa' }, { pieza: 'pantalon' }, { pieza: 'botas' }, { pieza: 'guantes' }, { pieza: 'cinturon' }, { pieza: 'sombrero', color: '#3a3550' }],
  juego: { rol: 'enemigo', clase: 'Hechicero', vida: 150 } };
const juego = await js(`const w=new Worker('/sitio/js/personajes_motor.js'); const pedir=(m)=>new Promise(ok=>{w.onmessage=e=>ok(e.data); w.postMessage(m);});
  const t0=performance.now(); const u=await pedir({id:1,tipo:'exportar',formato:'unitypackage',parametros:${JSON.stringify(MAGO)},nombre:'Mago anciano',triangulos:20000,lods:true});
  const ms=Math.round(performance.now()-t0); const f=await pedir({id:2,tipo:'exportar',formato:'fbx',parametros:${JSON.stringify(MAGO)},nombre:'Mago',triangulos:10000,lods:false});
  const g=await pedir({id:3,tipo:'exportar',formato:'glb',parametros:${JSON.stringify(MAGO)},nombre:'Mago',triangulos:0,lods:false}); w.terminate();
  if (u.error) return {err:u.error};
  // leer el tar.gz: rutas, personaje.json y el .meta del FBX
  const tar=new Uint8Array(await new Response(new Blob([u.datos]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const ent={}; for (let o=0;o+512<=tar.length;) { const nom=new TextDecoder().decode(tar.slice(o,o+100)).replace(/\0.*$/s,''); if(!nom) break;
    const tam=parseInt(new TextDecoder().decode(tar.slice(o+124,o+136)).replace(/\0.*$/s,'').trim()||'0',8); ent[nom]=tar.slice(o+512,o+512+tam); o+=512+Math.ceil(tam/512)*512; }
  const txt=(b)=>new TextDecoder().decode(b); const rutas={}; for (const k in ent) if (k.endsWith('/pathname')) rutas[txt(ent[k])]=k.replace('pathname','');
  const de=(r,q)=>rutas[r]&&ent[rutas[r]+q]; const c='Assets/MapCreator/Personajes/Mago_anciano';
  const man=JSON.parse(txt(de(c+'/personaje.json','asset')||new Uint8Array()));
  return {ms, kb:Math.round(u.datos.byteLength/1024), man, meta: txt(de(c+'/Mago_anciano.fbx','asset.meta')||new Uint8Array()),
    imp: !!de('Assets/MapCreator/Editor/MapCreatorPersonajes_v1.cs','asset'), mapas: !!rutas['Assets/MapCreator/Editor/MapCreatorImportador.cs'],
    tex: man.textura && (de(man.textura,'asset')||[]).length, fbx: f.datos && txt(f.datos.slice(0,18)), glb: g.datos && txt(g.datos.slice(0,4))}`);
ok(!juego.err && juego.man.tipo === 'personaje' && juego.man.importador === 1, `paquete de Unity para juegos (${juego.kb} KB en ${juego.ms} ms)` + (juego.err ? ': ' + juego.err : ''));
ok(juego.man && juego.man.triangulos[0] <= 21500 && juego.man.triangulos.length === 3 && juego.man.mallas[2] === 'Mago_anciano_LOD2', 'reducido a ~20 000 triángulos con LOD0, LOD1 y LOD2: ' + (juego.man && juego.man.triangulos.join(' / ')));
ok(/animationType: 3/.test(juego.meta) && /avatarSetup: 1/.test(juego.meta), 'el FBX se importa como Humanoid (.meta)');
const bucle = juego.man ? Object.fromEntries(juego.man.animaciones.map(a => [a.nombre, a.bucle])) : {};
ok(bucle.quieto && bucle.caminar && bucle.correr && bucle.morir === false && 'golpeado' in bucle && 'atacar' in bucle, 'bucle en quieto, caminar y correr; atacar, golpeado y morir de una vez');
ok(juego.man && juego.man.juego.rol === 'enemigo' && juego.man.juego.vida === 150 && juego.man.juego.animaciones.atacar === 'lanzar_hechizo', 'datos de juego y mapa de animaciones (el hechicero ataca con un hechizo)');
ok(juego.tex > 1000 && juego.man.materiales.every(m => m.textura === juego.man.textura && m.colorDeVertices), 'textura de color horneada para todos los materiales');
ok(juego.imp && !juego.mapas, 'trae su importador versionado (MapCreatorPersonajes_v1.cs) y no el de mapas');
ok((juego.fbx || '').startsWith('Kaydara FBX Binary') && juego.glb === 'glTF', 'también FBX (textura dentro) y GLB para juegos');
// en la página: calidad al exportar y pestaña Juego (se guarda con el personaje)
await clic('[data-a="exportar"]'); await dormir(200);
ok(await js(`return document.querySelectorAll('#pjCalidad option').length === 4 && document.getElementById('pjCalidad').value === '20000' && !!document.getElementById('pjLods')`), 'el menú Exportar deja elegir la calidad y los LODs');
await foto('05b-exportar-calidad'); await clic('[data-a="exportar"]');
await clic('[data-pestana="juego"]'); await dormir(200);
await js(`const r=document.getElementById('pjRol'); r.value='enemigo'; r.dispatchEvent(new Event('input',{bubbles:true}));
  const c=document.getElementById('pjClase'); c.value='Hechicero'; c.dispatchEvent(new Event('input',{bubbles:true}));
  const v=document.getElementById('pjVida'); v.value='150'; v.dispatchEvent(new Event('input',{bubbles:true})); return 1`);
await foto('05c-juego');
await clic('#pjGuardarBtn'); await hasta(`return document.getElementById('pjEstado').textContent.startsWith('Guardado')`, 60000);
const gj = await js(J + `return (await pe('/api/personajes/${id}')).parametros.juego`);
ok(gj && gj.rol === 'enemigo' && gj.clase === 'Hechicero' && gj.vida === 150, 'rol, clase y vida se guardan con el personaje');
await js(`document.querySelector('[data-anim="morir"]')?.click(); return 1`); await dormir(1500); await foto('05d-morir');
await clic('[data-pestana="cuerpo"]');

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
