/* Exportar a FBX, OBJ y .unitypackage desde el menú del editor (motor de Rust: nucleo/ dentro de motor.wasm), en el navegador
   (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   - Un mapa real (plantilla «parqueadero») con objetos nuevos encima: cada formato se descarga, se abre y tiene lo que debe.
   - El menú explica en una línea qué formato conviene según el destino.
   - Sin el motor avisa claro y no descarga nada roto.
   Contra un servidor de PRUEBA (no llama a la API real de Claude):
       node editor/pruebas/prueba_exportar.mjs http://127.0.0.1:8000 [carpeta_salida]
   Deja los archivos en la carpeta (o en una temporal que imprime al final) para abrirlos con Blender, assimp o Unity. */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000';
const S = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'mc-exp-')); fs.mkdirSync(S, { recursive: true });
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ff-')); const puerto = 9300 + Math.floor(Math.random() * 500);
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
let mal = 0; function ok(c, t) { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; }
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
async function fin() { console.log('archivos en ' + S); console.log('fallos=' + mal); try { await cmd('session.end'); } catch { } ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(0); }

await ir('/entrar');
const pid = await js(J + `await pe('/api/cuenta/registro','POST',{nombre:'Exporta',email:'e'+Date.now()+'@prueba.test',clave:'clave-segura-1'});
  await pe('/api/cuenta/preferencias','PATCH',{sin_recorridos:true}).catch(()=>0);
  return (await pe('/api/proyectos','POST',{nombre:'Parqueo',plantilla:'parqueadero'})).id`);
const mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
ok(await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente&&window.OOExportar)`, 60000), 'abre el editor con el parqueadero');
await dormir(2500);
await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`);
ok(await hasta(`return window.OOMotor && await OOMotor.listo && OOMotor.activo() && OOMotor.version >= 6`, 20000), 'el motor (versión 6 o más) cargó');

/* objetos nuevos encima, con comportamientos (van a «extras» → MapCreatorDatos en Unity) */
await js(`const r=await OOAsistente.herramientas.colocar_objetos({objetos:[{tipo:'banca',x:3,z:2},{tipo:'arbol',x:-4,z:5},{tipo:'banca',x:0,z:-3}]}); return r.ids`);

/* menú: la guía de una línea y los botones nuevos */
const menu = await js(`const m=document.getElementById('menuExportar'); return {guia:(m.querySelector('.guia-formatos')||{}).textContent||'', botones:[...m.querySelectorAll('[data-a]')].map(b=>b.dataset.a)}`);
ok(/Unity.*unitypackage/.test(menu.guia) && /Unreal o Blender.*FBX/.test(menu.guia) && /web o Godot.*GLB/.test(menu.guia) && /simple.*OBJ/.test(menu.guia), 'el menú dice qué formato conviene según el destino');
ok(['exp-up-todo', 'exp-fbx-todo', 'exp-glb-todo', 'exp-obj-todo', 'exp-up-zona', 'exp-fbx-sel'].every(a => menu.botones.includes(a)), 'el menú tiene .unitypackage, FBX, GLB y OBJ');

/* las descargas se capturan: el <a download> se intercepta y el blob se lee antes de que se revoque */
await js(`window.__desc=[]; HTMLAnchorElement.prototype.click=function(){ const a=this; fetch(a.href).then(r=>r.arrayBuffer()).then(b=>{ let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768)); window.__desc.push({nombre:a.download,b64:btoa(s)}); }); }; return 1`);
async function exportar(accion, ext) {
  await js(`window.__desc=[]; document.querySelector('#menuExportar [data-a="${accion}"]').click(); return 1`);
  const d = await hasta(`return window.__desc.length ? window.__desc[0] : null`, 120000);
  if (!d) return null;
  const f = path.join(S, d.nombre); fs.writeFileSync(f, Buffer.from(d.b64, 'base64'));
  const pista = await js(`return (document.getElementById('pista')||{}).textContent||''`);
  return { nombre: d.nombre, ruta: f, b: fs.readFileSync(f), pista, ext };
}
const leerTar = (b) => { const out = []; let p = 0; while (p + 512 <= b.length && b[p]) { const n = b.subarray(p, p + 100).toString().replace(/\0.*$/s, ''); const t = parseInt(b.subarray(p + 124, p + 136).toString().replace(/\0/g, '').trim(), 8); out.push({ n, d: b.subarray(p + 512, p + 512 + t) }); p += 512 + Math.ceil(t / 512) * 512; } return out; };

const glb = await exportar('exp-glb-todo');
ok(glb && glb.b.subarray(0, 4).toString() === 'glTF', 'el .glb sigue igual (' + (glb && glb.nombre) + ')');

const fbx = await exportar('exp-fbx-todo');
ok(fbx && fbx.nombre.endsWith('.fbx') && fbx.b.subarray(0, 18).toString() === 'Kaydara FBX Binary' && fbx.b.readUInt32LE(23) === 7400, 'FBX binario 7.4 (' + (fbx && fbx.nombre) + ', ' + (fbx && Math.round(fbx.b.length / 1024)) + ' KB)');
ok(fbx && /Exportado .*\.fbx/.test(fbx.pista) && /Unreal/.test(fbx.pista), 'la pista dice qué se exportó y dónde abrirlo');

const obj = await exportar('exp-obj-todo');
const zipN = obj ? obj.b.readUInt16LE(obj.b.length - 12) : 0;
ok(obj && obj.nombre.endsWith('_obj.zip') && obj.b.subarray(0, 2).toString() === 'PK' && zipN >= 2, 'OBJ + MTL en un .zip (' + zipN + ' archivos)');

const up = await exportar('exp-up-todo');
let tar = []; try { tar = leerTar(zlib.gunzipSync(up.b)); } catch (e) { console.log('gunzip:', e.message); }
const rutas = tar.filter(e => e.n.endsWith('/pathname')).map(e => e.d.toString());
ok(up && up.nombre.endsWith('.unitypackage') && rutas.some(r => /^Assets\/MapCreator\/[^/]+\/[^/]+\.fbx$/.test(r)), '.unitypackage con el FBX (' + rutas.length + ' assets)');
ok(rutas.includes('Assets/MapCreator/Editor/MapCreatorImportador.cs') && rutas.includes('Assets/MapCreator/MapCreatorDatos.cs') && rutas.some(r => r.endsWith('/mapcreator.json')), 'lleva el importador, el componente de datos y el manifiesto');
const man = tar.find(e => e.n.endsWith('/asset') && e.d.subarray(0, 11).toString() === '{"version":');
let mj = null; try { mj = JSON.parse(man.d.toString()); } catch { }
const nPre = mj ? mj.objetos.filter(o => o.prefab).length : 0;
ok(mj && mj.objetos.length > 3 && mj.materiales.length > 0 && mj.colisiones === true, 'manifiesto: ' + (mj ? mj.objetos.length + ' objetos, ' + mj.materiales.length + ' materiales' : 'no se lee'));
const nuevosM = mj ? mj.objetos.filter(o => /Objetos_nuevos/.test(o.ruta)) : [];
ok(nuevosM.length >= 2 && nuevosM.every(o => o.prefab) && nPre <= 500 && nPre < mj.objetos.length / 10, 'prefab propio para cada objeto nuevo (' + nuevosM.length + '); ' + nPre + ' prefabs en total, no uno por muro');
ok(mj && mj.objetos.some(o => /comportamientos|oo_/.test(o.datos)) || (mj && mj.objetos.some(o => o.datos)), 'los datos del editor de los objetos van en el manifiesto');
const metas = tar.filter(e => e.n.endsWith('/asset.meta'));
ok(metas.length === rutas.length && metas.every(e => e.d.toString().includes('guid: ' + e.n.split('/')[0])), 'cada asset tiene su .meta con su GUID');
/* GUID estables: exportar otra vez da los mismos GUID (Unity actualiza en vez de duplicar) */
const up2 = await exportar('exp-up-todo');
const guids = (b) => leerTar(zlib.gunzipSync(b)).map(e => e.n.split('/')[0]).filter((v, i, a) => a.indexOf(v) === i).sort().join();
ok(up2 && guids(up.b) === guids(up2.b), 'exportar otra vez da los mismos GUID');

/* selección */
await js(`const A=OOEditor.api; const k=[...OOEditor.nuevos().keys()].slice(0,1).map(x=>'n'+x); A.sel.length=0; A.sel.push(...k); return k`);
const sel = await exportar('exp-fbx-sel');
ok(sel && sel.nombre.includes('seleccion') && sel.b.length < fbx.b.length, 'FBX de la selección, más pequeño que el del mapa');

/* sin motor: aviso claro, sin descarga */
const sin = await js(`const a=OOMotor.activo; OOMotor.activo=()=>false; window.__desc=[]; await OOExportar.exportarFormato('fbx', null, ''); OOMotor.activo=a; await new Promise(r=>setTimeout(r,300)); return {n:window.__desc.length, pista:(document.getElementById('pista')||{}).textContent||''}`);
ok(sin.n === 0 && /motor/.test(sin.pista) && /\.glb/.test(sin.pista), 'sin el motor avisa y ofrece el .glb: «' + sin.pista.slice(0, 90) + '»');

ok(!errs.some(e => /convertir|motor\.wasm/.test(e)), 'sin errores del motor en la consola' + (errs.length ? ' (' + errs.slice(0, 2).join(' | ') + ')' : ''));
await fin();
