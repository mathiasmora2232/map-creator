/* Panel de administración y seguridad de la cuenta, en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   Un admin entra, abre la ficha de una persona, le cambia el rol y los permisos con los controles de la ficha, mira el registro filtrado,
   la suspende, la reactiva y borra otra cuenta. Esa persona ve el panel sin lo que no le dieron, su sesión, «Mantener sesión 7 días»
   y sus inicios de sesión; en el editor, sin «Exportar» y con el aviso de solo lectura.
   Contra un servidor de PRUEBA con registro abierto y una cuenta admin (por defecto admin-prueba@prueba.test / clave-segura-1):
     node sitio/pruebas/prueba_admin_panel.mjs http://127.0.0.1:18000 [correo-admin]
   Deja capturas en una carpeta temporal que imprime al final. */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), ADMIN = process.argv[3] || 'admin-prueba@prueba.test', CLAVE = 'clave-segura-1';
const S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-admin-'));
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

/* ── la persona: cuenta y un mapa, siendo editora */
const suf = Date.now(), LOLA = `lola-${suf}@prueba.test`, PEPE = `pepe-${suf}@prueba.test`;
await ir('/sitio/css/sitio.css');
const pid = await js(J + `await fetch('/api/cuenta/salir',{method:'POST'});
  for (const [n,e] of [['Pepe','${PEPE}'],['Lola','${LOLA}']]) await pe('/api/cuenta/registro','POST',{nombre:n,email:e,clave:'${CLAVE}'});
  await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true,recorrido_panel:true,recorrido_editor:true}}).catch(()=>0);
  return (await pe('/api/proyectos','POST',{nombre:'Casa de Lola',plantilla:'vacio',ancho:40,largo:30})).id`);
ok(!!pid, 'Lola tiene una cuenta y un mapa');

/* ── el admin: panel, ficha, rol y permisos */
await entrar(ADMIN);
await js(J + `await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true,recorrido_panel:true,recorrido_editor:true}}).catch(()=>0); localStorage.setItem('mc-admin-tab','usuarios'); return 1`);
await ir('/app#admin');
ok(await hasta(`return [...document.querySelectorAll('.tabla td')].some(td=>td.textContent.includes('${LOLA}'))`), 'el admin ve a Lola en la tabla de usuarios (último login, sesiones, IA)');
await foto('1-usuarios');
const lolaId = await js(J + `return (await pe('/api/admin/usuarios')).find(u=>u.email==='${LOLA}').id`);
await clic(`[data-a="adm-usuario"][data-id="${lolaId}"]`);
ok(await hasta(`return !!document.querySelector('#dlgUsuario[open] select[name="p_asistente"]')`), 'se abre la ficha de Lola con rol, permisos por sección y límites de IA');
await js(`const d=document.querySelector('#dlgUsuario'); const s=d.querySelector('select[name="rol"]'); s.value='lector'; s.dispatchEvent(new Event('change',{bubbles:true}));
  d.querySelector('select[name="p_asistente"]').value='ninguno'; d.querySelector('select[name="p_exportar"]').value='ninguno';
  d.querySelector('input[name="ia_tope_mes"]').value='2.5'; return 1`);
ok(await js(`return document.querySelector('#dlgUsuario select[name="p_mapas"]').options[0].textContent.includes('Solo ver')`), 'al elegir «Solo lectura», cada sección muestra lo que da ese rol');
await foto('2-ficha');
await js(`document.querySelector('#dlgUsuario button[type="submit"]').click(); return 1`);
const f = await hasta(J + `const u=(await pe('/api/admin/usuarios')).find(u=>u.id==='${lolaId}'); return u.rol==='lector' && u.ia_tope_mes===2.5 ? u : false`);
ok(f && f.permisos.asistente === 'ninguno' && f.permisos.exportar === 'ninguno' && f.permisos.mapas === 'ver', 'guardar: rol solo lectura, sin IA, sin exportar y tope de US$ 2,50');
await js(`document.querySelector('#dlgUsuario').close(); return 1`);

/* ── registro filtrable */
await clic('[data-a="adm-pestana"][data-t="registro"]');
await hasta(`return !!document.querySelector('#admFiltros')`);
await js(`const f=document.querySelector('#admFiltros'); f.tipo.value='admin'; f.q.value='lola-${suf}'; f.requestSubmit(); return 1`);
ok(await hasta(`const t=document.querySelector('#admEventos').textContent; return t.includes('Cambió el usuario') && t.includes('Lola')`), 'registro: filtrado por tipo y nombre, aparece el cambio con quién lo hizo');
await foto('3-registro');
await js(`const f=document.querySelector('#admFiltros'); f.tipo.value='sesion'; f.q.value=''; f.requestSubmit(); return 1`);
ok(await hasta(`return document.querySelector('#admEventos').textContent.includes('Inicio de sesión')`), 'registro de sesiones: inicios con IP y navegador');

/* ── Lola: el panel sin lo que no le dieron */
await entrar(LOLA);
await ir('/app#cuenta');
await hasta(`return document.body.classList.contains('sin-editar')`);
await foto('4a-panel-lectora');
ok(await js(`const a=document.querySelector('.menu a[data-vista="asistente"]'); return a.hidden && getComputedStyle(a).display==='none' && getComputedStyle(document.querySelector('[data-a="nuevo"]')).display==='none'`),
   'Lola no ve el Asistente ni «Nuevo mapa»');
await clic('[data-a="pestana-cuenta"][data-t="seguridad"]');
ok(await hasta(`return document.querySelectorAll('#listaSesiones .sesion').length>=1 && document.querySelector('#listaInicios .adm-ev')`), 'Cuenta → Seguridad: sus sesiones y sus inicios de sesión');
await js(`document.querySelector('[data-a="mantener-sesion"]').click(); return 1`);
ok(await hasta(J + `return (await pe('/api/cuenta/yo')).mantener_sesion===true`), '«Mantener sesión 7 días» se activa desde la casilla');
await foto('4-cuenta-seguridad');
await ir('/editor/?p=' + pid);
ok(await hasta(`return !!document.querySelector('.nube-aviso')`, 40000), 'en el editor, el aviso de solo lectura');
ok(await js(`return document.querySelector('.nube-aviso').textContent.includes('Tu cuenta es de solo lectura') && getComputedStyle(document.getElementById('bExportar')).display==='none' && !document.getElementById('bAsistente')`),
   'el editor no ofrece Exportar ni el Asistente, y explica por qué no se guarda');
ok(await js(`let n=0; const o=URL.createObjectURL; URL.createObjectURL=(b)=>{ n++; return o(b); };
  try { OOExportar.exportarJSON(OOExportar.todasLasClaves(), 'x'); await OOExportar.exportarGLB(OOExportar.todasLasClaves(), 'x'); } catch (e) { }
  URL.createObjectURL=o; let nivel=''; try { await OOExportar.archivosNivel('glb'); } catch (e) { nivel=e.message; }
  return n===0 && OOPuedeExportar()===false && /permiso/.test(nivel)`), 'sin el permiso tampoco descarga por otro camino (menú de zonas, exportar el juego)');
await foto('5-editor-lectora');

/* ── el admin: suspender, reactivar y borrar con confirmación */
await entrar(ADMIN);
await ir('/app#admin');
await hasta(`return !!document.querySelector('[data-a="adm-pestana"]')`);
await clic('[data-a="adm-pestana"][data-t="usuarios"]');
await hasta(`return !!document.querySelector('[data-a="adm-usuario"][data-id="${lolaId}"]')`);
await js(`window.confirm=()=>true; return 1`);
await clic(`[data-a="adm-usuario"][data-id="${lolaId}"]`);
await hasta(`return !!document.querySelector('#dlgUsuario [data-a="adm-suspender"]')`);
await clic('#dlgUsuario [data-a="adm-suspender"]');
ok(await hasta(`return document.querySelector('#dlgUsuario [data-a="adm-suspender"]')?.textContent.includes('Reactivar')`), 'suspender desde la ficha (pide confirmación)');
ok(await hasta(`return [...document.querySelectorAll('.tabla tr.apagado')].some(tr=>tr.textContent.includes('${LOLA}'))`), 'en la tabla aparece como suspendida');
await foto('6-suspendida');
await clic('#dlgUsuario [data-a="adm-suspender"]');
ok(await hasta(J + `return !(await pe('/api/admin/usuarios')).find(u=>u.id==='${lolaId}').suspendido`), 'y se reactiva');
const pepeId = await js(J + `return (await pe('/api/admin/usuarios')).find(u=>u.email==='${PEPE}').id`);
await js(`document.querySelector('#dlgUsuario').close(); window.prompt=()=>'otro@correo.test'; return 1`);
await clic(`[data-a="adm-usuario"][data-id="${pepeId}"]`);
await hasta(`return !!document.querySelector('#dlgUsuario [data-a="adm-borrar"]')`);
await clic('#dlgUsuario [data-a="adm-borrar"]');
await dormir(800);
ok(await js(J + `return !!(await pe('/api/admin/usuarios')).find(u=>u.id==='${pepeId}')`), 'borrar con el correo mal escrito no borra');
await js(`window.prompt=()=>'${PEPE}'; return 1`);
await clic('#dlgUsuario [data-a="adm-borrar"]');
ok(await hasta(J + `return !(await pe('/api/admin/usuarios')).find(u=>u.id==='${pepeId}')`), 'con el correo bien escrito, la cuenta se borra');

const propios = errs.filter(e => !/favicon|WebGL|webgl|GPU|downloadable font|fedoraproject/i.test(e));
ok(!propios.length, 'sin errores en la consola' + (propios.length ? ': ' + propios.slice(0, 3).join(' | ') : ''));
console.log('capturas: ' + S);
console.log('fallos=' + mal);
try { await cmd('session.end'); } catch { }
ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(mal ? 1 : 0);
