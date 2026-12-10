/* Techos en primera persona (modo Caminar), en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   - Techo plano, a dos aguas, techo falso y piso de arriba: mirando hacia arriba se ven (no el cielo), aunque haya un corte de planta.
   - «Ocultar techos» (T) viene apagado, corta bajo el techo si se enciende y se recuerda; al salir vuelve el corte de planta.
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_caminar_techos.mjs http://127.0.0.1:8000
   Deja las capturas en una carpeta temporal que imprime al final. */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-techos-'));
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


/* Techos en primera persona (caminar_pro.ts): se ven SIEMPRE por defecto, también con un corte de planta puesto; el corte es opcional
   (T) y se recuerda. Se mira hacia arriba bajo cada techo y se compara el píxel del centro con el cielo. */
const pid = await cuentaYMapa('Techos');
ok(await abrirEditor(pid), 'abre el editor');
await js(`localStorage.removeItem('oo-caminar'); return 1`);
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
const r = await js(H + `return await H.construir({
  techos:[{x:0,z:0,ancho:6,fondo:6,y:2.6,nombre:'Techo plano'},
          {x:14,z:0,ancho:6,fondo:6,y:2.6,forma:'dos_aguas',nombre:'Dos aguas'},
          {x:28,z:0,ancho:6,fondo:6,y:2.4,grosor:0.02,nombre:'Techo falso'}],
  pisos:[{x:42,z:0,ancho:6,fondo:6,y:3,grosor:0.2,nombre:'Piso de arriba'}],
  paredes:[{x1:-3,z1:-3,x2:3,z2:-3},{x1:3,z1:-3,x2:3,z2:3},{x1:3,z1:3,x2:-3,z2:3},{x1:-3,z1:3,x2:-3,z2:-3}]})`);
console.log(JSON.stringify(r).slice(0, 200));
await dormir(1500);
/* un corte de planta puesto (como el de las plantas o «paredes a media altura»): en primera persona no debe cortar los techos */
await js(`OOEditor.api.ponerCorte(1.2); OOCapasVista.ponerTechos(false); return 1`); /* y los techos ocultos en la barra de capas */
const mirar = async (x, z, nombre) => js(`const A=OOEditor.api; OOCaminar.teletransportar({x:${x},y:0,z:${z}},0); A.andar.pitch=1.45; A.andar.cambio=true;
  await new Promise(r=>setTimeout(r,700));
  const R=A.renderer, gl=R.getContext(); R.render(A.scene, A.camP);
  const w=gl.drawingBufferWidth, h=gl.drawingBufferHeight, px=new Uint8Array(4*9); let s=[0,0,0];
  for (let i=-1;i<=1;i++) for (let k=-1;k<=1;k++) { const u=new Uint8Array(4); gl.readPixels((w>>1)+i*20,(h>>1)+k*20,1,1,gl.RGBA,gl.UNSIGNED_BYTE,u); s[0]+=u[0]; s[1]+=u[1]; s[2]+=u[2]; }
  return {c:s.map(v=>Math.round(v/9)), corte:A.corte, estado:OOCaminar.estado().techos, nombre:${JSON.stringify(nombre)}}`);
await js(`OOEditor.api.ponerVista('caminar'); return 1`); await dormir(800);
const cielo = await mirar(-20, 20, 'cielo abierto');
console.log('cielo', JSON.stringify(cielo));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
for (const [x, z, n] of [[0, 0, 'techo plano'], [14, 0, 'techo a dos aguas'], [28, 0, 'techo falso'], [42, 0, 'piso de arriba']]) {
  const v = await mirar(x, z, n);
  await foto(S + '/' + n.replace(/ /g, '_'));
  ok(v.corte === null && dist(v.c, cielo.c) > 40, 'bajo el ' + n + ' se ve el techo, no el cielo (' + v.c + ' vs cielo ' + cielo.c + ', corte ' + v.corte + ')');
}
ok(cielo.estado === false, '«Ocultar techos» viene apagado por defecto');
/* el corte opcional: T lo enciende, corta bajo el techo y se recuerda */
const t1 = await js(`OOCaminar.ponerTechos(true); return 1`);
const v2 = await mirar(0, 0, 'con T');
ok(v2.corte !== null && v2.corte < 2.6 && dist(v2.c, cielo.c) < 40, 'con «Ocultar techos» se corta bajo el techo (corte ' + v2.corte + ')');
ok(await js(`return JSON.parse(localStorage.getItem('oo-caminar')).cortaTechos === true`), 'la opción se recuerda');
await js(`OOCaminar.ponerTechos(false); return 1`);
/* al salir de la primera persona vuelve el corte de planta que había */
const sal = await js(`OOEditor.api.ponerVista('3d'); await new Promise(r=>setTimeout(r,300)); return OOEditor.api.corte`);
ok(sal === 1.2, 'al salir vuelve el corte de planta (' + sal + ')');
await js(`OOCapasVista.ponerTechos(true); return 1`);
console.log('capturas en ' + S);
await fin();
