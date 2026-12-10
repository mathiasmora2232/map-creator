/* Calidad visual (castillo de prueba), en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias).
   Arma una torre del homenaje de dos plantas con cuatro habitaciones, un patio amurallado, puertas y ventanas de cada estilo,
   suelos de tierra, adoquín, madera, piedra y pasto, y terreno pintado. Comprueba:
   - etiquetas de m²: no se montan entre sí, no se ven a través de los muros; en Caminar solo la del cuarto donde estás;
   - ventanas del asistente: solo en muros exteriores, con la cara de fuera hacia fuera;
   - puertas y ventanas nuevas: se dibujan con sus piezas (marco, hojas, herrajes…);
   - texturas de suelo: alta resolución, normal y rugosidad.
   Contra un servidor de PRUEBA:  node editor/pruebas/prueba_visual.mjs http://127.0.0.1:8000 [carpeta de capturas]
   Deja las capturas en la carpeta (o en una temporal que imprime al final). */
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const B = process.argv[2] || process.env.BASE || 'http://127.0.0.1:8000';
const S = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'mc-visual-')); fs.mkdirSync(S, { recursive: true });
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
async function foto(f) { const r = await cmd('browsingContext.captureScreenshot', { context: ctx }); fs.writeFileSync(path.join(S, f + '.png'), Buffer.from(r.data, 'base64')); }
let mal = 0; function ok(c, t) { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; }
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
async function fin() { console.log('fallos=' + mal); if (errs.length) console.log('errores de la consola:\n  ' + [...new Set(errs)].slice(0, 8).join('\n  ')); try { await cmd('session.end'); } catch { } ff.kill(); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(0); }

await ir('/entrar');
const pid = await js(J + `await pe('/api/cuenta/registro','POST',{nombre:'Visual',email:'v'+Date.now()+'@prueba.test',clave:'clave-segura-1'});
  await pe('/api/cuenta/preferencias','PATCH',{sin_recorridos:true}).catch(()=>0);
  return (await pe('/api/proyectos','POST',{nombre:'Castillo',plantilla:'vacio',ancho:90,largo:70})).id`);
const mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
await ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
ok(await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente)`, 40000), 'abre el editor'); await dormir(2500);
await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`);
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;

/* ---------- la escena ---------- */
/* torre: 20 × 16 m, planta baja (dos salas) y planta alta (dos salas) a 3 m; patio amurallado de 60 × 46 m alrededor */
const muros = await js(H + `return await H.construir({paredes:[
  {x1:-10,z1:-8,x2:10,z2:-8,alto:3,grosor:0.4},{x1:10,z1:-8,x2:10,z2:8,alto:3,grosor:0.4},{x1:10,z1:8,x2:-10,z2:8,alto:3,grosor:0.4},{x1:-10,z1:8,x2:-10,z2:-8,alto:3,grosor:0.4},
  {x1:0,z1:-8,x2:0,z2:8,alto:3,grosor:0.2},
  {x1:-10,z1:-8,x2:10,z2:-8,alto:3,grosor:0.4,y:3.2},{x1:10,z1:-8,x2:10,z2:8,alto:3,grosor:0.4,y:3.2},{x1:10,z1:8,x2:-10,z2:8,alto:3,grosor:0.4,y:3.2},{x1:-10,z1:8,x2:-10,z2:-8,alto:3,grosor:0.4,y:3.2},
  {x1:-3,z1:-8,x2:-3,z2:8,alto:3,grosor:0.2,y:3.2},
  {x1:-30,z1:-23,x2:30,z2:-23,alto:5,grosor:1,color:'#8c8576'},{x1:30,z1:-23,x2:30,z2:23,alto:5,grosor:1,color:'#8c8576'},{x1:30,z1:23,x2:-30,z2:23,alto:5,grosor:1,color:'#8c8576'},{x1:-30,z1:23,x2:-30,z2:-23,alto:5,grosor:1,color:'#8c8576'}],
  pisos:[{x:-5,z:0,ancho:10,fondo:16,y:0,grosor:0.05,nombre:'Sala'},{x:5,z:0,ancho:10,fondo:16,y:0,grosor:0.05,nombre:'Cocina'},
         {x:-6.5,z:0,ancho:7,fondo:16,y:3.2,grosor:0.2,nombre:'Alcoba'},{x:3.5,z:0,ancho:13,fondo:16,y:3.2,grosor:0.2,nombre:'Salón alto'},
         {x:0,z:0,ancho:60,fondo:46,y:0,grosor:0.02,nombre:'Patio'}],
  techos:[{x:0,z:0,ancho:20.4,fondo:16.4,y:6.2,forma:'cuatro_aguas',nombre:'Tejado'}]})`);
ok(muros && muros.creados >= 14, 'construye la torre y la muralla (' + (muros && muros.creados) + ' piezas, ' + (muros && muros.habitaciones_detectadas) + ' habitaciones)');
const idMuro = (i) => muros.ids[i];
/* puertas: una de cada estilo nuevo si existe (si no, cae en metal_oficina) */
const puertas = await js(H + `return await H.construir({puertas:[
  {pared:${JSON.stringify(idMuro(2))},u:0,ancho:1.8,alto:2.6,estilo:'porton_castillo',nombre:'Portón'},
  {pared:${JSON.stringify(idMuro(4))},u:-3,ancho:0.95,alto:2.1,estilo:'medieval',nombre:'Puerta medieval'},
  {pared:${JSON.stringify(idMuro(4))},u:3,ancho:1.6,alto:2.2,estilo:'medieval',hojas:2,nombre:'Medieval doble'},
  {pared:${JSON.stringify(idMuro(12))},u:0,ancho:4,alto:4,estilo:'porton_castillo',hojas:2,nombre:'Portón de la muralla'},
  {pared:${JSON.stringify(idMuro(1))},u:-4,ancho:1,alto:2.2,estilo:'moderna',nombre:'Moderna'},
  {pared:${JSON.stringify(idMuro(1))},u:3,ancho:2.6,alto:2.3,estilo:'seccional',nombre:'Garaje'}]})`);
ok(puertas && puertas.creados === 6, 'pone 6 puertas (' + JSON.stringify(puertas && puertas.errores) + ')');
/* ventanas: en muros exteriores (bien) y en el muro interior (tiene que negarse) */
/* las paredes se parten en las T: se buscan por dónde están (x, z, base) y se pone u relativo a ese punto */
const muroEn = (x, z, y) => js(`const A=OOEditor.api; for (const o of OOEditor.nuevos().values()) { if (A.tipoBase(o.tipo)!=='muro') continue; const d=o.datos; if (Math.abs((+d.y||0)-${y})>0.3) continue; const g=(+d.giroY||0)*Math.PI/180, ux=Math.cos(g), uz=-Math.sin(g); const u=(${x}-d.x)*ux+(${z}-d.z)*uz, v=-(${x}-d.x)*uz+(${z}-d.z)*ux; if (Math.abs(u)<=d.sx/2-0.3&&Math.abs(v)<0.6) return {id:'n'+o.id,u:Math.round(u*100)/100}; } return null`);
const V = [[-7.5, -8, 0, 'arco', 1, 1.4, 0.9], [-2.5, -8, 0, 'contraventanas', 1.2, 1.4, 0.9], [-6.5, -8, 3.2, 'aspillera', 0.5, 1.6, 0.8], [3, -8, 3.2, 'medieval', 1.4, 1.5, 0.9], [7.5, -8, 0, 'arco', 1, 1.6, 0.8], [2.5, 8, 0, 'cuadricula', 1.2, 1.3, 0.9], [0, -5, 0, 'arco', 1, 1.2, 1]];
const pedidas = [];
for (const [x, z, y, modelo, ancho, alto, alfeizar] of V) { const m = await muroEn(x, z, y); pedidas.push(m ? { pared: m.id, u: m.u, ancho, alto, alfeizar, modelo, hoja: '#3f6b4a' } : { pared: 'no-hay' }); }
const ventanas = await js(H + `try { return await H.construir({ventanas:${JSON.stringify(pedidas)}}); } catch (e) { return {error: String(e)}; }`);
console.log('ventanas:', JSON.stringify(ventanas).slice(0, 400));
if (ventanas && ventanas.creados != null) {
  ok(ventanas.creados === 6, 'pone las 6 ventanas de los muros exteriores (' + ventanas.creados + ')');
  ok((ventanas.errores || []).some((e) => /interior/i.test(e)), 'se niega a poner la del muro interior');
  /* la cara de fuera (+Z local) mira hacia fuera de la torre */
  const fuera = await js(`const A=OOEditor.api; const r=[]; for (const o of OOEditor.nuevos().values()) { if (A.tipoBase(o.tipo)!=='ventana') continue; const g=(+o.datos.giroY||0)*Math.PI/180; const nx=Math.sin(g), nz=Math.cos(g); r.push(nx*o.datos.x+nz*o.datos.z>0); } return r`);
  ok(fuera.length && fuera.every(Boolean), 'todas las ventanas miran hacia fuera (' + fuera + ')');
} else ok(false, 'construir no admite ventanas todavía');
/* suelos: patio de tierra, camino de adoquín, madera en la sala, piedra en la otra y pasto */
await js(H + `const f=(x,z,sx,sz,m,c,n)=>A.crearNuevo('calle',{x,y:0,z,giroY:0,sx,sy:0.05,sz,material:m,color:c},null,{etiqueta:n});
  f(-20,0,18,44,'tierra','#9a7f60','tierra'); f(20,0,18,44,'cesped','#6f9a4f','pasto'); f(0,15.5,8,15,'adoquin','#a87561','adoquín');
  f(-5,0,9.6,15.6,'madera','#9a7650','madera'); f(5,0,9.6,15.6,'piedra','#8f8a80','piedra'); f(0,-15.5,20,14,'concreto','#b9b6ae','concreto'); return 1`);
/* terreno pintado a parches */
await js(`const T=OOTerreno; T.asegurar(); const D=T.datos(); const zs=['tierra','cesped','roca','arena','grava']; const idx=zs.map(z=>T.indicePaleta(z));
  for (let j=0;j<D.nz;j++) for (let i=0;i<D.nx;i++) { const x=D.x0+i*D.paso, z=D.z0+j*D.paso; if (Math.abs(x)<31&&Math.abs(z)<24) continue; const k=j*D.nx+i;
    const q=Math.floor((x+200)/14)+Math.floor((z+200)/11)*3; D.pin[k]=idx[((q%5)+5)%5]; D.alt[k]=0.25+0.4*Math.sin(x*0.15)*Math.cos(z*0.12); }
  T.refrescar(); return 1`);
await dormir(2500);

/* ---------- cámara ---------- */
const cam = (px, py, pz, tx, ty, tz) => js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar'&&b.offsetParent)?.click(); const A=OOEditor.api; if (A.vista!=='3d') A.ponerVista('3d'); A.camP.position.set(${px},${py},${pz}); A.ctl3.target.set(${tx},${ty},${tz}); A.ctl3.update(); A.marcar(); await new Promise(r=>setTimeout(r,900)); A.marcar(); await new Promise(r=>setTimeout(r,400)); const p=A.camP.position; return [p.x,p.y,p.z].map(v=>Math.round(v*10)/10)`).then((r)=>{ if (Math.hypot(r[0]-px,r[1]-py,r[2]-pz)>0.5) console.log('  (la cámara quedó en '+r+')'); return r; });
const etiquetas = () => js(`const els=[...document.querySelectorAll('#etiquetas .etq3d.hab')].filter(e=>e.style.display!=='none'&&getComputedStyle(e).display!=='none'&&+getComputedStyle(e).opacity>0.05);
  const r=els.map(e=>e.getBoundingClientRect()); let solapes=0; for (let i=0;i<r.length;i++) for (let k=i+1;k<r.length;k++) { const a=r[i], b=r[k]; if (a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1) solapes++; }
  return {n:els.length, solapes, textos:els.map(e=>e.textContent)}`);
await js(`OOEditor.api.ponerVista('3d'); return 1`);

/* 1. vista general (como castillo-2): las etiquetas no se montan */
await cam(38, 34, 46, 0, 2, 0); await foto('1-general');
const e1 = await etiquetas(); console.log('general:', JSON.stringify(e1));
ok(e1.solapes === 0, 'vista general: ninguna etiqueta encima de otra (' + e1.solapes + ' solapes)');
/* 1b. sin techos (barra de capas): se ven las salas de arriba, sin montarse; con corte de planta a 3 m, las de abajo */
await js(`OOCapasVista.ponerTechos(false); return 1`); await cam(30, 40, 38, 0, 2, 0); await foto('1b-sin-techos');
const e1b = await etiquetas(); console.log('sin techos:', JSON.stringify(e1b));
ok(e1b.n >= 2 && e1b.solapes === 0, 'sin techos se ven las salas de arriba y no se montan (' + e1b.textos.join(' | ') + ')');
await js(`OOEditor.api.ponerCorte(3.1); return 1`); await cam(30, 40, 38, 0, 2, 0); await foto('1c-corte-planta-baja');
const e1c = await etiquetas(); console.log('corte:', JSON.stringify(e1c));
ok(e1c.textos.some((t) => /Sala/.test(t)) && e1c.textos.some((t) => /Cocina/.test(t)) && !e1c.textos.some((t) => /Alcoba|Salón alto/.test(t)) && e1c.solapes === 0, 'con el corte a 3 m se ven Sala y Cocina, no las de arriba');
await js(`OOEditor.api.ponerCorte(null); OOCapasVista.ponerTechos(true); return 1`);
/* 2. a ras de suelo frente a la torre, desde fuera (como castillo-1): no se ve ninguna etiqueta a través del muro */
await cam(0, 1.7, 17, 0, 2.5, 0); await foto('2-fachada');
const e2 = await etiquetas(); console.log('fachada:', JSON.stringify(e2));
ok(e2.textos.every((t) => !/^Habitaci|m²/.test(t) || /3[0-9]{2}|2[0-9]{3}/.test(t)), 'frente a la fachada no se ven las etiquetas de las salas de dentro (' + e2.textos.join(' | ') + ')');
/* 3. puertas y ventanas de cerca: la cámara frente a su cara (de fuera o de dentro), a su altura */
const mirar = async (tipo, clave, valor, dist, dentro, n = 0) => {
  const r = await js(`const A=OOEditor.api; const l=[...OOEditor.nuevos().values()].filter(o=>A.tipoBase(o.tipo)==='${tipo}'&&(o.datos.${clave}||'')===${JSON.stringify(valor)}); const o=l[${n}]; if (!o) return null;
    const d=o.datos, g=(+d.giroY||0)*Math.PI/180, s=${dentro ? -1 : 1}; const y=(+d.y||0)+(+d.alfeizar||0)+(+d.sy||2)/2; return [d.x+Math.sin(g)*s*${dist}, y, d.z+Math.cos(g)*s*${dist}, d.x, y, d.z]`);
  if (!r) { console.log('  (no hay ' + tipo + ' ' + valor + ')'); return false; }
  await cam(...r); return true;
};
for (const [estilo, f, dist, dentro, n] of [['porton_castillo', '3-porton-torre', 4.5, false, 0], ['porton_castillo', '5-porton-muralla', 7, false, 1], ['medieval', '4-puerta-medieval', 2.6, false, 0], ['medieval', '4b-puerta-medieval-dentro', 2.6, true, 0], ['medieval', '4c-medieval-dos-hojas', 3.2, false, 1], ['moderna', '6-puerta-moderna', 2.8, false, 0], ['seccional', '6b-garaje', 4.5, false, 0]])
  if (await mirar('puerta', 'estilo', estilo, dist, dentro, n)) await foto(f);
for (const [modelo, f, dist, dentro] of [['arco', '7-ventana-arco', 2.4, false], ['arco', '7b-ventana-arco-dentro', 2.4, true], ['contraventanas', '7c-ventana-contraventanas', 2.6, false], ['medieval', '8-ventana-medieval', 2.6, false], ['aspillera', '8b-aspillera', 2.2, false], ['aspillera', '8c-aspillera-dentro', 2.2, true], ['cuadricula', '8d-ventana-cuadricula', 2.6, false]])
  if (await mirar('ventana', 'modeloVentana', modelo, dist, dentro)) await foto(f);
await cam(0, 2.2, -19, 0, 2.6, -8); await foto('7d-fachada-sur');
/* 5. suelos de cerca */
await cam(-16, 1.7, 6, -20, 0, 0); await foto('9-suelo-tierra');
await cam(2, 1.5, 21, 0, 0, 16); await foto('10-suelo-adoquin');
await cam(24, 1.6, 6, 20, 0, 0); await foto('11-suelo-pasto');
await cam(-45, 25, 30, -40, 0, 10); await foto('12-terreno');
const tex = await js(`const r=[]; OOEditor.api.scene.traverse(o=>{ const m=o.material; if (!o.isMesh||!m||!m.map||!/oo_/.test(m.map.name||'')) return; r.push({n:m.map.name, w:m.map.image&&m.map.image.width, normal:!!m.normalMap, rug:!!m.roughnessMap||!!(m.defines&&'OO_RUG_ALFA' in m.defines)}); }); const u={}; for (const x of r) u[x.n]=x; return Object.values(u)`);
console.log('texturas:', JSON.stringify(tex));
for (const p of ['tierra', 'cesped', 'adoquin', 'madera', 'piedra']) ok(tex.some((t) => t.n === 'oo_' + p && t.w >= 1024 && t.normal && t.rug), 'el suelo de ' + p + ' lleva textura de 1024 px con relieve y rugosidad');
const ms = await js(`const r={}; for (const p of ['tierra','cesped','adoquin','madera','losas']) { const t0=performance.now(); OOMotor.texturaMaterial(1024,7,p,'#8a6e50'); r[p]=Math.round(performance.now()-t0); } return r`);
console.log('ms por textura de 1024 px en el motor:', JSON.stringify(ms));
ok(Object.values(ms).every((v) => v < 900), 'cada textura de 1024 px tarda menos de 0,9 s');
/* 6. Caminar: solo la etiqueta del cuarto donde estás */
await js(`OOEditor.api.ponerVista('caminar'); await new Promise(r=>setTimeout(r,500)); OOCaminar.teletransportar({x:-5,y:0,z:0},Math.PI/2); OOEditor.api.marcar(); await new Promise(r=>setTimeout(r,900)); return 1`);
await foto('13-caminar-sala');
const e3 = await js(`const v=[...document.querySelectorAll('#etiquetas .etq3d, #cuartoActual')].filter(e=>e.style.display!=='none'&&!e.hidden&&getComputedStyle(e).display!=='none'&&(e.id==='cuartoActual'||/hab/.test(e.className))); return v.map(e=>e.textContent)`);
console.log('caminar:', JSON.stringify(e3));
ok(e3.length <= 1, 'en Caminar se ve como mucho una etiqueta de habitación (' + e3.join(' | ') + ')');
ok(e3.length === 1 && /Sala/.test(e3[0]) && /160/.test(e3[0]), 'y es la de la sala donde estás (Sala · 160 m²)');
await js(`OOCaminar.teletransportar({x:-25,y:0,z:-15},0); OOEditor.api.marcar(); await new Promise(r=>setTimeout(r,700)); return 1`);
await foto('14-caminar-patio');
await js(`OOEditor.api.ponerVista('3d'); return 1`);
console.log('capturas en ' + S);
await fin();
