/* Primera persona sin Ctrl, panel compacto y teclas configurables (nucleo/teclas.ts, escena/caminar_pro.ts; pedido del 2026-12-11),
   en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias):
   - Ctrl no agacha (Ctrl+W cierra la pestaña); C sí. La barra es una fila, la ayuda y los ajustes vienen cerrados, los íconos llevan
     la tecla en el tooltip.
   - Ventana «Teclas y primera persona»: cambiar una tecla, rechazar Ctrl, avisar de choques, restaurar; atajos del editor que el navegador
     no deja (Ctrl+W) o que ya son fijos (Ctrl+Z) se rechazan.
   - Sensibilidad e invertir Y; se guardan en la cuenta y vuelven al abrir en un navegador sin nada guardado.
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_primera_persona_nav.mjs http://127.0.0.1:8000 [carpeta de capturas] */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-pp-'));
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
  /* la página de inicio de Firefox (Fedora) a veces llega después y se queda: hasta estar de verdad en /entrar */
  for (let i = 0; i < 4; i++) { await ir('/entrar'); if (await hasta(`return location.pathname === '/entrar' && location.origin === ${JSON.stringify(new URL(B).origin)}`, 5000)) break; }
  return await js(J + `await pe('/api/cuenta/registro','POST',{nombre:${JSON.stringify(nombre)},email:'p'+Date.now()+'@prueba.test',clave:'clave-segura-1'});
    await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true}}).catch(()=>0);
    return (await pe('/api/proyectos','POST',{nombre:'Mapa',plantilla:${JSON.stringify(plantilla)},ancho:60,largo:40})).id`);
}
async function abrirEditor(pid, mapa) {
  if (!mapa) mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
  await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
  const okE = await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente)`, 40000); await dormir(2500);
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`); return okE;
}



const S2 = process.argv[3] || S; fs.mkdirSync(S2, { recursive: true });
const pid = await cuentaYMapa('Primera persona');
ok(await abrirEditor(pid), 'abre el editor');
await js(`localStorage.removeItem('oo-caminar'); return 1`);
ok(await js(`return !!window.OOTeclas && OOTeclas.codigos('agacharse').join()==='KeyC'`), 'OOTeclas carga; agacharse = C');
ok(await js(`return !OOTeclas.CAMINAR.some(a=>OOTeclas.codigos(a.id).some(c=>/Control|Meta|Alt/.test(c)))`), 'ninguna tecla de fábrica de primera persona usa Ctrl, Alt ni Cmd');
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
await js(H + `await H.construir({ paredes:[{x1:-4,z1:-4,x2:4,z2:-4},{x1:4,z1:-4,x2:4,z2:4},{x1:4,z1:4,x2:-4,z2:4},{x1:-4,z1:4,x2:-4,z2:-4}] }); return 1`);
await dormir(1200);
await js(`OOCaminar.teletransportar({x:0,y:0.03,z:0},0); return 1`); await dormir(900);
ok(await js(`return OOEditor.api.vista==='caminar'`), 'entra en primera persona');
const tecla = (code, key, tipo = 'keydown', extra = {}) => js(`document.dispatchEvent(new KeyboardEvent('${tipo}',Object.assign({code:'${code}',key:${JSON.stringify(key)},bubbles:true,cancelable:true},${JSON.stringify(extra)}))); return 1`);
const ojos = () => js(`return OOCaminar.estado().ojos`);

/* ---------- 1. Ctrl no agacha; C sí ---------- */
await tecla('ControlLeft', 'Control', 'keydown', { ctrlKey: true }); await dormir(700);
ok(await ojos() > 1.5, 'Ctrl mantenido NO agacha (ojos ' + (await ojos()).toFixed(2) + ' m)');
await tecla('ControlLeft', 'Control', 'keyup'); 
await tecla('KeyC', 'c'); await dormir(700);
const ojC = await ojos(); ok(ojC < 1.3, 'C agacha (ojos ' + ojC.toFixed(2) + ' m)');
ok(await js(`return document.getElementById('camModo').textContent==='Agachado'`), 'la barra dice «Agachado»');
await tecla('KeyC', 'c', 'keyup'); await dormir(700);
ok(await ojos() > 1.5, 'al soltar C se levanta');

/* ---------- 2. barra compacta ---------- */
const hud = await js(`const d=document.getElementById('caminarHud'), r=d.getBoundingClientRect(), q=s=>d.querySelector(s);
  return { alto:r.height, ancho:r.width, ayuda:q('.cam-ayuda').hidden, aj:q('.cam-aj').hidden, tAtr:q('[data-cam="atravesar"]').title, tFoto:q('[data-camv="foto"]').title,
    texto:[...d.querySelectorAll('.cam-ics button')].map(b=>b.textContent.trim()).join(''), n:d.querySelectorAll('.cam-ics button').length }`);
ok(hud.alto <= 48, 'la barra es una sola fila (' + Math.round(hud.alto) + ' px de alto; antes ~390)');
ok(hud.ayuda && hud.aj, 'la lista de teclas y los ajustes vienen cerrados');
ok(hud.n === 6 && hud.texto === '', 'seis botones de solo ícono (atravesar, linterna, techos, sonido, cámara viva, foto)');
ok(/\(G\)/.test(hud.tAtr) && /\(P\)/.test(hud.tFoto), 'el tooltip dice la tecla: ' + hud.tAtr);
await foto(S2 + '/1-barra');
await js(`document.querySelector('#caminarHud [data-cam="ayuda"]').click(); return 1`); await dormir(200);
const ay = await js(`const u=document.querySelector('#caminarHud .cam-ayuda'); return { vis:!u.hidden, t:u.textContent }`);
ok(ay.vis && /agacharse/.test(ay.t) && !/Ctrl/.test(ay.t), '«?» abre la lista de teclas (sin Ctrl)');
await foto(S2 + '/2-ayuda');
await js(`document.querySelector('#caminarHud [data-cam="ajustes"]').click(); return 1`); await dormir(200);
ok(await js(`return document.querySelector('#caminarHud .cam-ayuda').hidden && !document.querySelector('#caminarHud .cam-aj').hidden`), 'la tuerca abre los ajustes rápidos y cierra la ayuda');
await js(`document.querySelector('#caminarHud [data-cam="ajustes"]').click(); return 1`);

/* ---------- 3. sensibilidad e invertir Y ---------- */
const giro = await js(`const A=OOEditor.api, n=A.andar; A.AJ.sensCaminar=1; A.AJ.invertirY=false;
  let y0=n.yaw,p0=n.pitch; A.mirarAndar(10,10); const d1={y:n.yaw-y0,p:n.pitch-p0};
  A.AJ.sensCaminar=2; y0=n.yaw; p0=n.pitch; A.mirarAndar(10,10); const d2={y:n.yaw-y0,p:n.pitch-p0};
  A.AJ.invertirY=true; y0=n.yaw; p0=n.pitch; A.mirarAndar(10,10); const d3={y:n.yaw-y0,p:n.pitch-p0};
  A.AJ.sensCaminar=null; A.AJ.invertirY=false; n.pitch=0; return {d1,d2,d3}`);
ok(Math.abs(giro.d2.y / giro.d1.y - 2) < 1e-6, 'sensibilidad ×2 gira el doble');
ok(giro.d3.p * giro.d2.p < 0 && Math.abs(giro.d3.y - giro.d2.y) < 1e-9, 'invertir Y cambia solo el eje vertical');

/* ---------- 4. ventana de teclas: cambiar, rechazar Ctrl, choques, restaurar ---------- */
await js(`document.querySelector('#caminarHud [data-cam="ajustes"]').click(); document.querySelector('#caminarHud [data-cam="teclas"]').click(); return 1`); await dormir(300);
ok(await js(`return !document.getElementById('modal').hidden && !!document.querySelector('#modalCaja [data-tk-tab="caminar"].on')`), '«Cambiar teclas…» abre la ventana en Primera persona');
const clicK = (id, i = 0) => js(`document.querySelector('#modalCaja [data-tk-k="${id}"][data-tk-i="${i}"]').click(); return 1`);
await clicK('agacharse'); await tecla('ControlLeft', 'Control', 'keydown', { ctrlKey: true }); await dormir(100);
ok(await js(`return /Ctrl/.test(document.querySelector('#modalCaja .tk-msg').textContent) && OOTeclas.codigos('agacharse').join()==='KeyC'`), 'Ctrl se rechaza con el motivo (Ctrl+W)');
await tecla('KeyX', 'x'); await dormir(100);
ok(await js(`return OOTeclas.codigos('agacharse').join()==='KeyX' && document.querySelector('#modalCaja [data-tk-k="agacharse"]').textContent.includes('X')`), 'agacharse pasa a X');
await clicK('linterna'); await tecla('KeyW', 'w'); await dormir(100);
const ch = await js(`return { n:document.querySelectorAll('#modalCaja button.choque').length, aviso:(document.querySelector('#modalCaja .tk-choque')||{}).textContent||'', msg:document.querySelector('#modalCaja .tk-msg').textContent }`);
ok(ch.n >= 2 && /W/.test(ch.aviso) && /Avanzar/.test(ch.msg), 'W en Linterna y Avanzar: choque marcado (' + ch.msg + ')');
await clicK('linterna'); await tecla('KeyF', 'f'); await dormir(100);
ok(await js(`return OOTeclas.choques().length===0 && !document.querySelector('#modalCaja .tk-choque')`), 'deshecho el choque, sin aviso');
await foto(S2 + '/3-teclas');
await js(`document.querySelector('#modalCaja [data-a="m-no"]').click(); return 1`); await dormir(200);
await tecla('KeyC', 'c'); await dormir(700); ok(await ojos() > 1.5, 'con la tecla cambiada, C ya no agacha'); await tecla('KeyC', 'c', 'keyup');
await tecla('KeyX', 'x'); await dormir(700); ok(await ojos() < 1.3, 'y X sí'); await tecla('KeyX', 'x', 'keyup'); await dormir(600);
ok(await js(`return document.querySelector('#caminarHud [data-cam="atravesar"]').title.includes('(G)')`), 'la barra se pone al día');

/* ---------- 5. en la cuenta ---------- */
await dormir(1200);
const pr = await js(J + `return (await pe('/api/cuenta/yo')).preferencias.teclas_editor||null`);
ok(pr && JSON.stringify(pr.caminar.agacharse) === '["KeyX"]', 'se guarda en la cuenta (preferencias.teclas_editor)');

/* ---------- 6. atajos del editor ---------- */
await js(`OOTeclas.abrir('editor'); return 1`); await dormir(300);
const clicE = (id) => js(`document.querySelector('#modalCaja [data-tk-e="${id}"]').click(); return 1`);
await clicE('aislar'); await tecla('KeyW', 'w', 'keydown', { ctrlKey: true }); await dormir(100);
ok(await js(`return /navegador/.test(document.querySelector('#modalCaja .tk-msg').textContent) && OOProductividad.atajo('aislar')==='Shift+I'`), 'Ctrl+W se rechaza en los atajos del editor');
await clicE('aislar'); await tecla('KeyZ', 'z', 'keydown', { ctrlKey: true }); await dormir(100);
ok(await js(`return /Deshacer/.test(document.querySelector('#modalCaja .tk-msg').textContent) && OOProductividad.atajo('aislar')==='Shift+I'`), 'Ctrl+Z se rechaza (ya es Deshacer)');
await clicE('aislar'); await tecla('KeyJ', 'J', 'keydown', { shiftKey: true }); await dormir(100);
ok(await js(`return OOProductividad.atajo('aislar')==='Shift+J'`), 'Mayús+J sí');
ok(await js(`return OOProductividad.atajo('guardar-pieza')==='Shift+P' && OOProductividad.atajo('guardar-version')==='Alt+S'`), 'guardar pieza (Mayús+P) y versión (Alt+S) ya no usan Ctrl+Mayús+P/S del navegador');
ok(await js(`const a=OOEditor.api.AJ; a.atajos.buscar='Ctrl+T'; const v=OOProductividad.atajo('buscar'); delete a.atajos.buscar; return v==='Shift+B'`), 'un atajo viejo en Ctrl+T vale el de fábrica');
await js(`document.querySelector('#modalCaja [data-tk-reset]').click(); return 1`); await dormir(100);
ok(await js(`return OOProductividad.atajo('aislar')==='Shift+I'`), 'Restaurar por defecto (Editor)');
await js(`document.querySelector('#modalCaja [data-a="m-no"]').click(); return 1`);
await js(`OOEditor.api.ponerVista('3d'); return 1`); await dormir(300);
const hoja = await js(`document.getElementById('bAtajos').click(); await new Promise(r=>setTimeout(r,200)); const t=document.getElementById('modalCaja').textContent; document.querySelector('#modalCaja [data-a="m-no"]').click(); return t`);
ok(/Primera persona/.test(hoja) && /Agacharse/.test(hoja), 'la hoja de atajos (?) trae las de primera persona');

/* ---------- 7. otro navegador (sin nada guardado): vuelven de la cuenta ---------- */
await dormir(900);
await js(`localStorage.removeItem('oo-editor-ajustes'); return 1`);
ok(await abrirEditor(pid), 'vuelve a abrir el editor sin ajustes locales');
ok(await hasta(`return OOTeclas.codigos('agacharse').join()==='KeyX'`, 8000), 'agacharse = X, traído de la cuenta');
await js(`OOTeclas.restaurar('caminar'); return 1`); await dormir(1200);
const pr2 = await js(J + `return (await pe('/api/cuenta/yo')).preferencias.teclas_editor`);
ok(pr2 && Object.keys(pr2.caminar).length === 0 && pr2.fov === 75, 'Restaurar por defecto (Primera persona) también en la cuenta');

console.log('capturas en ' + S2);
const errores = errs.filter(x => !/downloadable font|WebGL|GPU|fedoraproject|NUXT_/i.test(x));   // NUXT_: la página de inicio de Firefox en Fedora
if (errores.length) { console.log('errores de la consola:\n  ' + errores.join('\n  ')); ok(false, 'sin errores en la consola'); }
await fin();
