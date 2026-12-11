/* Marcos y bisagras de las puertas (pedido del 2026-12-11, docs/PUERTAS_MARCOS.md), en el navegador (Firefox sin ventana, WebDriver BiDi):
   para cada estilo que gira (simple, madera, paneles, metal, baño, vidrio, doble, medieval de 1 y 2 hojas, moderna, portón de castillo)
   en paredes de 12 y 20 cm:
   - nada del marco (jambas, dintel, tapajuntas, sillares, arco) entra en el vano, y lo que está dentro de la pared cabe en su hueco;
   - la hoja, cerrada y abierta 90° sobre su bisagra, no corta ninguna pieza del marco (cajas orientadas; el umbral del suelo no cuenta);
   - en primera persona, al abrir, el marco no se mueve y la hoja sí (antes giraban tapajuntas y sillares y cruzaban el vano);
   - al exportar para Unity cada hoja lleva sus piezas y su bisagra, y el marco queda aparte.
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_puertas_marco_nav.mjs http://127.0.0.1:8000 [carpeta de capturas] */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000', S = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-pm-'));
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
    await pe('/api/cuenta/preferencias','PATCH',{sin_recorridos:true}).catch(()=>0);
    return (await pe('/api/proyectos','POST',{nombre:'Mapa',plantilla:${JSON.stringify(plantilla)},ancho:60,largo:40})).id`);
}
async function abrirEditor(pid, mapa) {
  if (!mapa) mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
  await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
  const okE = await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente)`, 40000); await dormir(2500);
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`); return okE;
}



const S2 = process.argv[3] || S; fs.mkdirSync(S2, { recursive: true });
const pid = await cuentaYMapa('Puertas y marcos');
ok(await abrirEditor(pid), 'abre el editor');
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
/* dos paredes largas (20 cm y 12 cm de grueso) y una alta para el portón */
const CASOS = [['madera'], ['paneles'], ['metal_oficina'], ['bano_gris'], ['simple'], ['vidrio_aluminio'], ['vidrio'], ['doble', 1.6], ['medieval'], ['medieval', 1.6, 2], ['moderna'], ['moderna', 1.6, 2], ['reja']];
const r = await js(H + `const cs=${JSON.stringify(CASOS)}; const P=[];
  cs.forEach((c,i)=>{ P.push({pared:0,u:-24+i*4,estilo:c[0],ancho:c[1]||0.9,hojas:c[2]||undefined,auto:'no'}); P.push({pared:1,u:-24+i*4,estilo:c[0],ancho:c[1]||0.9,hojas:c[2]||undefined,auto:'no'}); });
  P.push({pared:2,u:-4,estilo:'porton_castillo',ancho:2.6,alto:3.4,auto:'no'},{pared:2,u:4,estilo:'porton_castillo',ancho:1.4,alto:2.6,hojas:1,auto:'no'});
  return await H.construir({ paredes:[{x1:-28,z1:0,x2:28,z2:0,grosor:0.2},{x1:-28,z1:6,x2:28,z2:6,grosor:0.12},{x1:-10,z1:14,x2:10,z2:14,grosor:0.6,alto:5}], puertas:P })`);
await dormir(1500);
const ids = await js(`return [...OOEditor.nuevos().values()].filter(o=>OOEditor.api.tipoBase(o.tipo)==='puerta').map(o=>o.id)`);
ok(ids.length === CASOS.length * 2 + 2, 'se pusieron ' + ids.length + ' puertas (' + (CASOS.length * 2 + 2) + ' pedidas)');

/* ---------- geometría: cajas orientadas en coordenadas de la puerta ---------- */
const GEO = `const T=THREE, A=OOEditor.api, OO_=window.OO;
  const caja=(m)=>{ const e=m.elements; const ax=[new T.Vector3(e[0],e[1],e[2]),new T.Vector3(e[4],e[5],e[6]),new T.Vector3(e[8],e[9],e[10])]; const hs=ax.map(v=>v.length()/2); ax.forEach(v=>v.normalize()); return {c:new T.Vector3(e[12],e[13],e[14]),ax,hs}; };
  const proy=(b,n)=>b.hs[0]*Math.abs(b.ax[0].dot(n))+b.hs[1]*Math.abs(b.ax[1].dot(n))+b.hs[2]*Math.abs(b.ax[2].dot(n));
  const corta=(a,b,tol)=>{ const ejes=[...a.ax,...b.ax]; for(const u of a.ax) for(const v of b.ax){ const n=new T.Vector3().crossVectors(u,v); if(n.lengthSq()>1e-8) ejes.push(n.normalize()); }
    const d=new T.Vector3().subVectors(b.c,a.c); for(const n of ejes){ if(Math.abs(d.dot(n)) > proy(a,n)+proy(b,n)-tol) return false; } return true; };
  const local=(o)=>{ const Mi=A.matrizObjeto(o.datos,new T.Matrix4()).invert(); return A.partesMundo(o).filter(p=>p.f!=='t'&&p.f!=='poly'&&p.f!=='l'&&p.m).map(p=>({p, m:p.m.clone().premultiply(Mi)})); };
  const aabb=(b)=>{ const r=[0,1,2].map(i=>b.hs[0]*Math.abs(b.ax[0].getComponent(i))+b.hs[1]*Math.abs(b.ax[1].getComponent(i))+b.hs[2]*Math.abs(b.ax[2].getComponent(i))); return {min:[b.c.x-r[0],b.c.y-r[1],b.c.z-r[2]],max:[b.c.x+r[0],b.c.y+r[1],b.c.z+r[2]]}; };
  const abrir=(m,gz,ang)=>m.clone().premultiply(new T.Matrix4().makeTranslation(gz[0],0,gz[1]).multiply(new T.Matrix4().makeRotationY(ang*gz[2])).multiply(new T.Matrix4().makeTranslation(-gz[0],0,-gz[1])));`;
const res = await js(GEO + `const ids=${JSON.stringify(ids)}, MARCO=OO_.MARCO, out=[];
  for (const id of ids) {
    const o=OOEditor.nuevos().get(id), d=o.datos, w=+d.sx, h=+d.sy, gm=+d.sz, est=d.estilo+(d.hojas?'×'+d.hojas:'')+' ('+Math.round(gm*100)+' cm)';
    const L=local(o), hoja=L.filter(x=>x.p.gz), marco=L.filter(x=>!x.p.gz && aabb(caja(x.m)).max[1] > 0.035);   /* el umbral (suelo) no cuenta */
    const r={id, est, nhT:A.partesMundo(o).filter(p=>p.gz).length, hojas:new Set(hoja.map(x=>x.p.gz)).size, nh:hoja.length, nm:marco.length, enVano:[], fuera:[], cerrada:[], abierta:[], entreHojas:0, auto:!!(window.OOPuertasAuto&&OOPuertasAuto.maneja(o))};
    const vano={c:new T.Vector3(0,(0.035+h)/2,0),ax:[new T.Vector3(1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,0,1)],hs:[w/2,(h-0.035)/2,gm/2]};
    for (const x of marco) { const b=caja(x.m), a=aabb(b);
      if (corta(b,vano,0.004)) r.enVano.push(x.p.c+' '+a.min.map(v=>v.toFixed(3))+' / '+a.max.map(v=>v.toFixed(3)));
      if (a.min[2] < gm/2-0.002 && a.max[2] > -gm/2+0.002 && (a.min[0] < -w/2-MARCO-0.002 || a.max[0] > w/2+MARCO+0.002 || a.max[1] > h+MARCO+0.002)) r.fuera.push(a.min.map(v=>v.toFixed(2))+' / '+a.max.map(v=>v.toFixed(2))); }
    for (const [lista, ang] of [[r.cerrada,0],[r.abierta,-Math.PI/2]]) for (const x of hoja) { const b=caja(abrir(x.m,x.p.gz,ang)); for (const y of marco) if (corta(b,caja(y.m),0.003)) { lista.push(aabb(b).min.map(v=>v.toFixed(3))+' vs '+aabb(caja(y.m)).min.map(v=>v.toFixed(3))); break; } }
    const gs=[...new Set(hoja.map(x=>x.p.gz))]; if (gs.length===2) { const [a,b]=gs.map(g=>hoja.filter(x=>x.p.gz===g).map(x=>caja(abrir(x.m,g,-Math.PI/2)))); for (const p of a) for (const q of b) if (corta(p,q,0.003)) r.entreHojas++; }
    r.enVano=r.enVano.slice(0,3); r.fuera=r.fuera.slice(0,3); r.ncerr=r.cerrada.length; r.nab=r.abierta.length; r.cerrada=r.cerrada.slice(0,2); r.abierta=r.abierta.slice(0,2); out.push(r);
  } return out;`);
for (const r of res) {
  if (r.auto) { ok(r.nh === 0, r.est + ': automática (sube o corre), sin bisagra'); continue; }
  const dos = /doble|reja|×2|porton_castillo \((60)/.test(r.est) && !/×1/.test(r.est);
  ok(r.hojas === (dos ? 2 : 1), r.est + ': ' + r.hojas + ' hoja(s) con su bisagra (' + r.nh + ' piezas de hoja, ' + r.nm + ' de marco)');
  ok(!r.enVano.length, r.est + ': nada del marco dentro del vano' + (r.enVano.length ? ' → ' + r.enVano.join(' | ') : ''));
  ok(!r.fuera.length, r.est + ': lo del marco que está en la pared cabe en su hueco' + (r.fuera.length ? ' → ' + r.fuera.join(' | ') : ''));
  ok(!r.ncerr, r.est + ': la hoja cerrada no corta el marco' + (r.ncerr ? ' (' + r.ncerr + ') → ' + r.cerrada.join(' | ') : ''));
  ok(!r.nab, r.est + ': la hoja abierta 90° no corta el marco' + (r.nab ? ' (' + r.nab + ') → ' + r.abierta.join(' | ') : ''));
  if (r.hojas === 2) ok(!r.entreHojas, r.est + ': las dos hojas abiertas no se cortan');
}

/* ---------- en primera persona: el marco no se mueve, la hoja sí ---------- */
const MAT = `const A=OOEditor.api, M=A.M; const mats=(o)=>{ const inst=o.partes.filter(p=>p.f!=='t'&&p.f!=='poly'&&p.f!=='def'); return o.slots.map((sl,k)=>{ const m=new THREE.Matrix4(); M[sl[0]].mesh.getMatrixAt(sl[1],m); return {gz:!!(inst[k]&&inst[k].gz), e:m.elements.slice()}; }); };`;
for (const [nom, cual] of [['madera (casa)', ids[0]], ['portón de castillo', ids[ids.length - 2]]]) {
  const o0 = await js(`const o=OOEditor.nuevos().get('${cual}'); return {x:+o.datos.x,z:+o.datos.z,g:+o.datos.giroY||0}`);
  await js(`const o=OOEditor.nuevos().get('${cual}'); OOCaminar.teletransportar({x:o.datos.x+Math.sin((+o.datos.giroY||0)*Math.PI/180)*Math.max(2.5,o.datos.sx*2.6),y:0.03,z:o.datos.z+Math.cos((+o.datos.giroY||0)*Math.PI/180)*Math.max(2.5,o.datos.sx*2.6)},0); return 1`);
  await dormir(900);
  const antes = await js(MAT + `return mats(OOEditor.nuevos().get('${cual}'))`);
  ok(await js(`return OOCaminar.alternarPuerta('n${cual}', true)`), nom + ': se abre en primera persona');
  const dif = (a, b) => a.e.some((v, i) => Math.abs(v - b.e[i]) > 1e-5);
  /* hasta que la hoja termine de girar (la primera vez en primera persona los fotogramas van lentos) */
  ok(await hasta(`const x=OOCaminar.estado().puertas.find(p=>p.id==='n${cual}'); return x && x.ang===x.obj && x.obj!==0`, 10000), nom + ': la hoja termina de girar (' + JSON.stringify(await js(`return OOCaminar.estado().puertas`)) + ')');
  let desp = null; for (let t = 0; t < 30; t++) { await dormir(300); const d2 = await js(MAT + `return mats(OOEditor.nuevos().get('${cual}'))`); const n = antes.filter((x, k) => x.gz && dif(x, d2[k])).length; if (desp && n === antes.filter(x => x.gz).length && !d2.some((x, k) => dif(x, desp[k]))) { desp = d2; break; } desp = d2; }
  const marcoMov = antes.filter((a, k) => !a.gz && dif(a, desp[k])).length, hojaMov = antes.filter((a, k) => a.gz && dif(a, desp[k])).length, nh = antes.filter(a => a.gz).length;
  ok(marcoMov === 0, nom + ': al abrir, el marco no se mueve (' + marcoMov + ' de ' + antes.filter(a => !a.gz).length + ' piezas movidas)');
  ok(hojaMov === nh && nh > 0, nom + ': la hoja gira entera (' + hojaMov + '/' + nh + ')');
  await foto(S2 + '/caminar-' + (nom.startsWith('madera') ? 'casa' : 'castillo'));
  await js(`OOCaminar.alternarPuerta('n${cual}', false); return 1`); await dormir(1200);
}
await js(`OOEditor.api.ponerVista('3d'); return 1`);

/* ---------- exportar para Unity: hojas con su bisagra y marco aparte ---------- */
const un = await js(`const j=OOJuegoUnity.cambiosUnity(); const ids=${JSON.stringify(ids)}; return ids.map(id=>{ const o=j.objetos.find(x=>x.id===id); return o?{id, hojas:(o.hojas||[]).length, hp:(o.hojas||[]).map(h=>h.partes.length), marco:(o.partes||[]).length}:null; })`);
const porId = new Map(res.map(r => [r.id, r]));
const malos = un.filter((u, i) => { const r = porId.get(ids[i]); if (!u || r.auto) return false; return u.hojas !== r.hojas || u.hp.reduce((a, b) => a + b, 0) !== r.nhT; });   /* nhT: con los carteles de texto de la hoja */
const estDe = (id) => (porId.get(id) || {}).est; malos.forEach(m => { m.est = estDe(m.id); m.nh = (porId.get(m.id) || {}).nh; });
ok(malos.length === 0, 'Unity: cada puerta sale con ' + 'sus hojas (bisagra propia) y todas las piezas de la hoja' + (malos.length ? ' → ' + JSON.stringify(malos.slice(0, 3)) : ''));

console.log('capturas en ' + S2);
const errores = errs.filter(x => !/downloadable font|WebGL|GPU|fedoraproject|NUXT_/i.test(x));   // NUXT_: la página de inicio de Firefox en Fedora
if (errores.length) { console.log('errores de la consola:\n  ' + errores.join('\n  ')); ok(false, 'sin errores en la consola'); }
await fin();
