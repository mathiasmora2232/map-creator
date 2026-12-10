/* Juegos y carpetas en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   Ana crea un juego desde el panel, le añade tres mapas como niveles, cambia el título de un nivel, los reordena, escribe el subtítulo y
   la descripción del juego y enlaza un personaje. Mis mapas marca «Nivel N · juego»; el editor muestra «Juego › Nivel 2» con flechas al
   anterior y al siguiente. Exporta el juego entero para Godot y para Unity (zip con juego.json, los niveles y comun/ sin repetir).
   Crea una carpeta con instrucciones, habla con el asistente dentro (Claude falso) y mueve la conversación. Con «Juegos: ver» (lo
   pone el admin) solo mira.
   Contra un servidor de PRUEBA con el Claude falso y una cuenta admin (por defecto admin-prueba@prueba.test / clave-segura-1):
     node sitio/pruebas/prueba_juegos_panel.mjs http://127.0.0.1:18000 [correo-admin]
   Deja capturas y los zip en una carpeta temporal que imprime al final. */
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), ADMIN = process.argv[3] || 'admin-prueba@prueba.test', CLAVE = 'clave-segura-1';
const S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-juegos-'));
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
/* las descargas se quedan en la página (window.__zip) para mirarlas por dentro */
const CAPTURAR = `if(!window.__cap){window.__cap=1; const o=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){ if(this.download && this.href.startsWith('blob:')){ window.__zip={nombre:this.download, url:this.href}; return; } return o.call(this); };} return 1`;
const NOMBRES_ZIP = `const b=new Uint8Array(await (await fetch(window.__zip.url)).arrayBuffer()); const dv=new DataView(b.buffer); let i=b.length-22; while(i>0&&dv.getUint32(i,true)!==0x06054b50)i--;
  const n=dv.getUint16(i+10,true); let p=dv.getUint32(i+16,true); const out=[]; const td=new TextDecoder();
  for(let k=0;k<n;k++){ const ln=dv.getUint16(p+28,true), le=dv.getUint16(p+30,true), lc=dv.getUint16(p+32,true); out.push(td.decode(b.subarray(p+46,p+46+ln))); p+=46+ln+le+lc; }
  let s=''; for(let k=0;k<b.length;k+=32768) s+=String.fromCharCode.apply(null,b.subarray(k,k+32768)); return {nombre:window.__zip.nombre, archivos:out, b64:btoa(s)}`;

/* ── Ana: cuenta, tres mapas y un personaje */
const suf = Date.now(), ANA = `ana-j-${suf}@prueba.test`;
await ir('/sitio/css/sitio.css');
const ids = await js(J + `await fetch('/api/cuenta/salir',{method:'POST'});
  await pe('/api/cuenta/registro','POST',{nombre:'Ana',email:'${ANA}',clave:'${CLAVE}'});
  await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true,recorrido_panel:true,recorrido_editor:true}}).catch(()=>0);
  const ps=[]; for (const n of ['La granja','El bosque','El castillo']) ps.push((await pe('/api/proyectos','POST',{nombre:n,plantilla:'vacio',ancho:40,largo:30})).id);
  const h=(await pe('/api/biblioteca/modelos','POST',{nombre:'Héroe',piezas:[{forma:'caja',pos:[0,0.9,0],tam:[0.5,1.8,0.3]}]})).asset.id;
  await pe('/api/biblioteca/assets/'+h,'PATCH',{categoria:'personaje'});
  const banca=(await pe('/api/biblioteca/modelos','POST',{nombre:'Banca',piezas:[{forma:'caja',pos:[0,0.25,0],tam:[1.8,0.5,0.5]}]})).asset.id;
  return {ps, h, banca}`);
const [p1, p2, p3] = ids.ps;
ok(ids.ps.length === 3 && ids.h, 'Ana tiene tres mapas, un personaje y una banca');

/* ── crear el juego desde el panel */
await ir('/app#juegos');
ok(await hasta(`return document.querySelector('.principal-cab h1')?.textContent==='Juegos y carpetas' && !!document.querySelector('[data-j="nuevo-juego"]')`), 'Panel → Juegos y carpetas, con «Nuevo juego»');
await foto('1-juegos-vacio');
await js(`window.prompt=()=>'La Última Cosecha'; return 1`);
await clic('[data-j="nuevo-juego"]');
ok(await hasta(`return location.hash.startsWith('#juegos?id=') && !!document.querySelector('#jFicha')`), 'el juego nuevo se abre con su ficha');
const jid = await js(`return new URLSearchParams(location.hash.split('?')[1]).get('id')`);
for (const p of [p1, p2, p3]) {
  await hasta(`return !!document.querySelector('#jMapa option[value="${p}"]')`);
  await js(`const s=document.querySelector('#jMapa'); s.value='${p}'; document.querySelector('[data-j="anadir-mapa"]').click(); return 1`);
  await hasta(`return !!document.querySelector('li.nivel[data-pid="${p}"]')`);
}
ok(await js(`return [...document.querySelectorAll('li.nivel .nv-num')].map(x=>x.textContent).join(',')==='1,2,3'`), 'tres mapas añadidos como niveles 1, 2 y 3');
await js(`const i=document.querySelector('li.nivel[data-pid="${p3}"] input[name="nombre"]'); i.value='El asalto'; i.dispatchEvent(new Event('change',{bubbles:true}));
  const o=document.querySelector('li.nivel[data-pid="${p3}"] input[name="objetivo"]'); o.value='Abrir la puerta del castillo'; o.dispatchEvent(new Event('change',{bubbles:true})); return 1`);
ok(await hasta(J + `const j=await pe('/api/juegos/${jid}'); return j.mapas[2].nombre==='El asalto' && j.mapas[2].objetivo==='Abrir la puerta del castillo'`), 'título y objetivo de un nivel se guardan al salir del campo');
await clic(`li.nivel[data-pid="${p3}"] [data-j="subir"]`);
ok(await hasta(J + `const j=await pe('/api/juegos/${jid}'); return j.mapas.map(m=>m.id).join()==='${[p1, p3, p2].join()}'`), 'reordenar con ↑: el castillo pasa a ser el nivel 2');
await hasta(`return document.querySelectorAll('li.nivel')[1]?.dataset.pid==='${p3}'`);
await js(`const f=document.querySelector('#jFicha'); f.subtitulo.value='Una granja en peligro'; f.descripcion.value='Salva la granja antes del invierno.';
  f.instrucciones.value='Estilo low poly, paleta cálida. Una persona mide 1,75 m.'; f.requestSubmit(); return 1`);
ok(await hasta(J + `const j=await pe('/api/juegos/${jid}'); return j.subtitulo==='Una granja en peligro' && j.descripcion.startsWith('Salva')`), 'subtítulo, descripción e instrucciones del juego');
for (const a of [ids.h, ids.banca]) {
  await hasta(`return !!document.querySelector('#jAsset option[value="${a}"]')`);
  await js(`document.querySelector('#jAsset').value='${a}'; document.querySelector('[data-j="anadir-asset"]').click(); return 1`);
  await hasta(`return !!document.querySelector('.recurso[data-aid="${a}"]')`);
}
ok(await js(`const hs=[...document.querySelectorAll('.caja-blanca h3')].find(h=>h.textContent.startsWith('Personajes')); return !!hs && hs.nextElementSibling.textContent.includes('Héroe')`), 'el personaje queda enlazado en «Personajes» y la banca en «Recursos»');
await foto('2-juego-detalle');

/* ── Mis mapas y el editor */
await ir('/app#mapas');
ok(await hasta(`const m=[...document.querySelectorAll('.marca-juego')].map(x=>x.textContent); return m.includes('Nivel 2 · La Última Cosecha') && m.includes('Nivel 3 · La Última Cosecha')`), 'Mis mapas marca cada mapa con «Nivel N · La Última Cosecha»');
await foto('3-mis-mapas');
await ir(`/editor/?p=${p3}&m=` + await js(J + `return (await pe('/api/proyectos/${p3}')).mapa_inicial`));
ok(await hasta(`const t=document.querySelector('.nube-juego-t'); return t && t.textContent.includes('La Última Cosecha') && t.textContent.includes('Nivel 2') && t.textContent.includes('El asalto')`, 40000),
   'el editor muestra «La Última Cosecha › Nivel 2/3 · El asalto»');
ok(await js(`const a=[...document.querySelectorAll('.nube-nivel-ir')]; return a.length===2 && a[0].href.includes('${p1}') && a[1].href.includes('${p2}')`), 'con flechas al nivel anterior y al siguiente');
await foto('4-editor-nivel');
await clic('.nube-nivel-ir[href*="' + p2 + '"]');
ok(await hasta(`return location.search.includes('${p2}') && document.querySelector('.nube-juego-t')?.textContent.includes('Nivel 3')`, 40000), '› lleva al nivel 3');

/* ── exportar el juego entero */
const exportar = async (formato) => {
  await ir('/app#juegos?id=' + jid);
  await hasta(`return !!document.querySelector('[data-j="exportar"]')`);
  await js(CAPTURAR);
  await js(`window.__zip=null; document.querySelector('#jFormato').value='${formato}'; document.querySelector('[data-j="exportar"]').click(); return 1`);
  if (formato === 'godot') { await hasta(`return document.querySelector('#expEstado')?.textContent.includes('Nivel')`); await dormir(1500); await foto('5-exportando'); }
  const listo = await hasta(`return !!window.__zip`, 240000);
  if (!listo) return null;
  const r = await js(NOMBRES_ZIP);
  await hasta(`return !document.querySelector('.dlg-exportar-juego')`, 8000);
  fs.writeFileSync(path.join(S, r.nombre), Buffer.from(r.b64, 'base64'));
  return r;
};
const g = await exportar('godot');
ok(g && g.nombre === 'La_Ultima_Cosecha_godot.zip', 'exportar para Godot descarga La_Ultima_Cosecha_godot.zip' + (g ? '' : ' (no llegó)'));
if (g) {
  const a = g.archivos;
  ok(['juego.json', 'juego.gd', 'LEEME.txt', 'niveles/01_la_granja/nivel.glb', 'niveles/01_la_granja/nivel.tscn', 'niveles/02_el_asalto/nivel.glb', 'niveles/03_el_bosque/nivel.json'].every(x => a.includes(x)),
     'el zip trae juego.json, juego.gd y cada nivel en orden con su .glb, su .tscn y sus textos');
  ok(a.filter(x => x.startsWith('comun/personajes/')).length === 1 && a.filter(x => x.startsWith('comun/modelos/')).length === 1, 'los recursos van una sola vez en comun/ (modelos y personajes)');
  const juego = JSON.parse(execFileSync('unzip', ['-p', path.join(S, g.nombre), 'juego.json']).toString());
  ok(juego.niveles[1].nombre === 'El asalto' && juego.niveles[1].objetivo.startsWith('Abrir') && juego.subtitulo === 'Una granja en peligro', 'juego.json: niveles en orden con título, objetivo y el subtítulo del juego');
  const glb = execFileSync('unzip', ['-p', path.join(S, g.nombre), 'niveles/01_la_granja/nivel.glb']);
  ok(glb.subarray(0, 4).toString() === 'glTF', 'cada nivel.glb es un glTF binario de verdad');
  const gd = execFileSync('unzip', ['-p', path.join(S, g.nombre), 'juego.gd']).toString();
  ok(gd.includes('func cargar_nivel') && gd.includes('niveles/02_el_asalto/nivel.tscn'), 'juego.gd con cargar_nivel(n) y las escenas en orden');
}
await foto('6-exportado');
const u = await exportar('unity');
ok(u && u.archivos.includes('niveles/02_el_asalto/nivel_escena.json') && u.archivos.includes('niveles/02_el_asalto/nivel.glb') && !u.archivos.includes('juego.gd'),
   'exportar para Unity: .glb y escena .json por nivel');

/* ── carpeta con instrucciones y el asistente dentro */
await ir('/app#juegos');
await hasta(`return !!document.querySelector('[data-j="nueva-carpeta"]')`);
await js(`window.prompt=()=>'Referencias'; return 1`);
await clic('[data-j="nueva-carpeta"]');
await hasta(`return !!document.querySelector('#jFicha [name="icono"]')`);
const cid = await js(`return new URLSearchParams(location.hash.split('?')[1]).get('id')`);
await js(`const f=document.querySelector('#jFicha'); f.icono.value='🎨'; f.instrucciones.value='Usa colores cálidos y madera.'; f.requestSubmit(); return 1`);
ok(await hasta(J + `const c=await pe('/api/carpetas/${cid}'); return c.instrucciones.includes('cálidos') && c.icono==='🎨'`), 'una carpeta suelta con icono e instrucciones');
await ir('/app#asistente?carpeta=' + cid);
ok(await hasta(`return document.querySelector('#chatCarpeta')?.value==='${cid}'`), 'el asistente abre filtrado por la carpeta');
await js(`const t=document.querySelector('#chatTexto'); t.value='hola desde la carpeta'; document.querySelector('#chatForm').requestSubmit(); return 1`);
ok(await hasta(`return !!document.querySelector('#chatCab .insignia.carpeta') && document.querySelectorAll('#chatMsjs .m-ia').length>0`, 30000), 'la conversación nueva queda en la carpeta y el asistente responde');
const sid = await js(`return new URLSearchParams(location.hash.split('?')[1]).get('s')`);
ok(await js(J + `const s=await pe('/api/asistente/sesiones/${sid}'); const t=s.mensajes[0].content.map(b=>b.text||'').join(' '); return t.includes('<carpeta nombre="Referencias">') && t.includes('colores cálidos')`),
   'el primer mensaje lleva las instrucciones de la carpeta (sin que se vean en el chat)');
ok(await js(`return !document.querySelector('#chatMsjs').textContent.includes('<carpeta')`), 'el bloque de contexto no se ve en el chat');
await foto('7-asistente-carpeta');
await clic('[data-chat="mover"]');
await hasta(`return !!document.querySelector('.dlg-asociar select[name="carpeta"]')`);
await js(`const d=document.querySelector('.dlg-asociar'); d.querySelector('select').value='${jid}'; d.querySelector('button[value="si"]').click(); return 1`);
ok(await hasta(J + `return (await pe('/api/asistente/sesiones/${sid}')).carpeta?.id==='${jid}'`), '«Mover a…» la pasa al juego');

/* ── con «Juegos: ver» solo mira (lo decide el admin) */
const anaId = await js(J + `return (await pe('/api/cuenta/yo')).id`);
await entrar(ADMIN);
const hecho = await js(J + `await pe('/api/admin/usuarios/${anaId}','PATCH',{permisos:{juegos:'ver',exportar:'ninguno'}}); return 1`).catch(() => 0);
await entrar(ANA);
await ir('/app#juegos?id=' + jid);
ok(hecho && await hasta(`return !!document.querySelector('#jFicha') && document.querySelector('#jFicha [name="nombre"]').disabled && !document.querySelector('[data-j="exportar"]') && !document.querySelector('[data-j="anadir-mapa"]')`),
   'con «Juegos: ver» y sin «Exportar»: la ficha se ve pero no se cambia ni se exporta');
await foto('8-solo-ver');
await ir('/app#juegos');
ok(await hasta(`return !!document.querySelector('.tarjeta-carpeta') && !document.querySelector('[data-j="nuevo-juego"]')`), '…y no aparece «Nuevo juego»');
await entrar(ADMIN);
await js(J + `await pe('/api/admin/usuarios/${anaId}','PATCH',{permisos:{}}); return 1`).catch(() => 0);

const propios = errs.filter(e => !/favicon|WebGL|webgl|GPU|downloadable font|fedoraproject|NUXT_/i.test(e));  // NUXT_: la página de inicio de Firefox en Fedora
ok(!propios.length, 'sin errores en la consola' + (propios.length ? ': ' + propios.slice(0, 3).join(' | ') : ''));
console.log('capturas: ' + S);
console.log('fallos=' + mal);
try { await cmd('session.end'); } catch { }
ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(mal ? 1 : 0);
