/* Arnés común de las pruebas en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   import { abrir } from './navegador.mjs'; const N = await abrir(base, 'mc-algo-'); … await N.fin();
   N: { cmd(método, params) y ctx (BiDi directo), alEvento(fn), S (carpeta de capturas), js(cuerpo), hasta(cuerpo, ms), foto(nombre), ok(cond, texto), dormir(ms), cuentaYMapa(nombre), abrirEditor(pid), ir(ruta),
      vista(ancho, alto, zoom), clic(x, y, boton), fin() } */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export async function abrir(B, prefijo = 'mc-prueba-', ancho = 1400, alto = 900) {
  const S = fs.mkdtempSync(path.join(os.tmpdir(), prefijo));
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ff-')); const puerto = 9300 + Math.floor(Math.random() * 500);
  fs.writeFileSync(perfil + '/user.js', 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("webgl.force-enabled", true);\n');
  const ff = spawn('firefox', ['--headless', '--remote-debugging-port', String(puerto), '--profile', perfil, '--width', String(ancho), '--height', String(alto), '--no-remote'], { stdio: 'ignore' });
  const dormir = (ms) => new Promise(r => setTimeout(r, ms));
  let ws; for (let i = 0; i < 60 && !ws; i++) { await dormir(500); try { const w = new WebSocket(`ws://127.0.0.1:${puerto}/session`); await new Promise((ok, mal) => { w.onopen = ok; w.onerror = mal; }); ws = w; } catch { } }
  if (!ws) { console.log('no arrancó Firefox'); process.exit(1); }
  let nPet = 0; const esperan = new Map(); const errs = [];
  const oyentes = [];   /* N.alEvento(fn): otros eventos BiDi (p. ej. network.beforeRequestSent para servir una respuesta falsa) */
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && esperan.has(d.id)) { esperan.get(d.id)(d); esperan.delete(d.id); } else if (d.method === 'log.entryAdded' && d.params.level === 'error') errs.push(d.params.text); else if (d.method) for (const f of oyentes) f(d); };
  /* con tiempo máximo: si Firefox no contesta (una carga que no termina), falla esa orden en vez de colgar la prueba entera */
  const cmd = (method, params = {}) => new Promise((ok, mal) => { const id = ++nPet;
    const t = setTimeout(() => { esperan.delete(id); mal(new Error('sin respuesta en 90 s: ' + method)); }, 90000);
    esperan.set(id, (d) => { clearTimeout(t); d.error ? mal(new Error(d.error + ': ' + d.message)) : ok(d.result); }); ws.send(JSON.stringify({ id, method, params })); });
  await cmd('session.new', { capabilities: {} }); await cmd('session.subscribe', { events: ['log.entryAdded'] });
  const ctx = (await cmd('browsingContext.getTree', {})).contexts[0].context;
  await cmd('browsingContext.setViewport', { context: ctx, viewport: { width: ancho, height: alto } });
  const ir = (u) => cmd('browsingContext.navigate', { context: ctx, url: B + u, wait: 'complete' });
  async function js(cuerpo) {
    const r = await cmd('script.evaluate', { expression: `(async()=>{ ${cuerpo} })().then(v=>JSON.stringify(v===undefined?null:v))`, target: { context: ctx }, awaitPromise: true });
    if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return JSON.parse(r.result.value);
  }
  async function hasta(cuerpo, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await js(cuerpo); if (v) return v; } catch { } await dormir(300); } return false; }
  /* la página entera (no solo lo que se ve) */
  async function fotoCompleta(f) { const r = await cmd('browsingContext.captureScreenshot', { context: ctx, origin: 'document' }); const ruta = path.isAbsolute(f) ? f : path.join(S, f); fs.writeFileSync(ruta + '.png', Buffer.from(r.data, 'base64')); return ruta + '.png'; }
  async function foto(f) { const r = await cmd('browsingContext.captureScreenshot', { context: ctx }); const ruta = path.isAbsolute(f) ? f : path.join(S, f); fs.writeFileSync(ruta + '.png', Buffer.from(r.data, 'base64')); return ruta + '.png'; }
  let mal = 0; function ok(c, t, det) { console.log((c ? "BIEN  " : "FALLA ") + t + (!c && det !== undefined ? "  → " + JSON.stringify(det).slice(0, 700) : "")); if (!c) mal++; return !!c; }
  const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
  async function fin() { if (errs.length) console.log('errores de la página:\n  ' + errs.slice(0, 10).join('\n  ')); console.log('fallos=' + mal); try { await cmd('session.end'); } catch { } ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); /* las capturas sin carpeta de destino eran de usar y tirar: no dejan nada en /tmp */ fs.rmSync(S, { recursive: true, force: true }); process.exit(mal ? 1 : 0); }
  async function cuentaYMapa(nombre = 'Prueba', plantilla = 'vacio') {
    await ir('/entrar');
    return await js(J + `await pe('/api/cuenta/registro','POST',{nombre:${JSON.stringify(nombre)},email:'p'+Date.now()+Math.random().toString(36).slice(2,6)+'@prueba.test',clave:'clave-segura-1'});
      await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true}}).catch(()=>0);
      return (await pe('/api/proyectos','POST',{nombre:'Mapa',plantilla:${JSON.stringify(plantilla)},ancho:60,largo:40})).id`);
  }
  async function abrirEditor(pid, mapa) {
    if (!mapa) mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
    await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
    const okE = await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente)`, 40000); await dormir(2500);
    await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`); return okE;
  }
  /* tamaño de la ventana en px CSS y zoom (devicePixelRatio 1.25 = zoom 125 % de Windows) */
  const vista = (w, h, dpr = 1) => cmd('browsingContext.setViewport', { context: ctx, viewport: { width: w, height: h }, devicePixelRatio: dpr });
  /* clic de verdad (puntero) en x, y de la ventana; boton 2 = derecho */
  async function clic(x, y, boton = 0) {
    await cmd('input.performActions', { context: ctx, actions: [{ type: 'pointer', id: 'raton', parameters: { pointerType: 'mouse' }, actions: [
      { type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: boton }, { type: 'pointerUp', button: boton }] }] });
  }
  /* arrastre de verdad (puntero) de (x0, y0) a (x1, y1) en px de la ventana, en `pasos` movimientos; teclas que se mantienen: 'Alt', 'Shift', 'Control' */
  const TECLA = { Alt: '\uE00A', Shift: '\uE008', Control: '\uE009', Enter: '\uE007', Escape: '\uE00C', Tab: '\uE004', Backspace: '\uE003', Delete: '\uE017' };
  async function arrastrar(x0, y0, x1, y1, { pasos = 8, mantener = [], soltar = true } = {}) {
    const mov = []; for (let i = 1; i <= pasos; i++) mov.push({ type: 'pointerMove', x: Math.round(x0 + (x1 - x0) * i / pasos), y: Math.round(y0 + (y1 - y0) * i / pasos), duration: 30 });
    const ptr = { type: 'pointer', id: 'raton', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(x0), y: Math.round(y0) }, { type: 'pause', duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, ...mov, { type: 'pause', duration: 60 }, ...(soltar ? [{ type: 'pointerUp', button: 0 }] : [])] };
    const acciones = [ptr];
    if (mantener.length) { const n = ptr.actions.length; acciones.push({ type: 'key', id: 'teclas', actions: [...mantener.map(k => ({ type: 'keyDown', value: TECLA[k] || k })), ...Array.from({ length: n - mantener.length * 2 }, () => ({ type: 'pause' })), ...mantener.map(k => ({ type: 'keyUp', value: TECLA[k] || k }))] }); }
    await cmd('input.performActions', { context: ctx, actions: acciones }); if (soltar) await cmd('input.releaseActions', { context: ctx });
  }
  /* suelta el botón tras un arrastre con soltar: false */
  async function soltarRaton() { await cmd('input.performActions', { context: ctx, actions: [{ type: 'pointer', id: 'raton', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerUp', button: 0 }] }] }); await cmd('input.releaseActions', { context: ctx }); }
  /* mover el ratón (sin botón) hasta x, y */
  async function moverRaton(x, y) { await cmd('input.performActions', { context: ctx, actions: [{ type: 'pointer', id: 'raton', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 80 }] }] }); }
  /* teclas de verdad: texto («+20») o nombres de TECLA («Enter») */
  async function teclear(...partes) {
    const acts = []; for (const t of partes) { const v = TECLA[t]; if (v) acts.push({ type: 'keyDown', value: v }, { type: 'keyUp', value: v }); else for (const c of t) acts.push({ type: 'keyDown', value: c }, { type: 'keyUp', value: c }); }
    await cmd('input.performActions', { context: ctx, actions: [{ type: 'key', id: 'teclado', actions: acts }] });
  }
  return { cmd, ctx, alEvento: (f) => oyentes.push(f), S, js, hasta, foto, fotoCompleta, ok, dormir, cuentaYMapa, abrirEditor, fin, ir, vista, clic, arrastrar, soltarRaton, moverRaton, teclear, errs, get mal() { return mal; } };
}
/* Captura solo la escena 3D a pantalla completa (sin paneles), con la cámara mirando a `t` desde `pos`. Devuelve la ruta del .png. */
export async function fotoEscena(N, nombre, t, pos, ancho = 1280, alto = 800) {
  const datos = await N.js(`const A=OOEditor.api, R=A.renderer, el=R.domElement;
    if(!document.getElementById('oo-foto-css')){const s=document.createElement('style');s.id='oo-foto-css';document.head.appendChild(s);}
    __editor.mirar(${JSON.stringify(t)}, ${JSON.stringify(pos)});
    const w0=el.clientWidth, h0=el.clientHeight; R.setSize(${ancho}, ${alto}, false); A.camP.aspect=${ancho}/${alto}; A.camP.updateProjectionMatrix();
    await new Promise(r=>setTimeout(r,250)); R.render(A.scene, A.camP); const url=el.toDataURL('image/png');
    R.setSize(w0, h0, false); A.camP.aspect=w0/h0; A.camP.updateProjectionMatrix(); A.marcar && A.marcar(); return url;`);
  const fs = await import('node:fs'), path = await import('node:path');
  const ruta = path.isAbsolute(nombre) ? nombre : path.join(N.S, nombre); fs.writeFileSync(ruta + '.png', Buffer.from(datos.split(',')[1], 'base64')); return ruta + '.png';
}
