/* Modelos reales del juego en el editor (juego/modelos_juego.ts) con muchas copias: draw calls, tiempo de un cuadro y que el instanciado
   no rompa nada (color de cada copia, resaltado de la selección, mover, quitar, elegir con el rayo y la vista).
   En la nube /_modelos da 404 (solo el modo local tiene las mallas del juego): la prueba lo sirve ella misma con mallas sintéticas en el
   formato OOM1 (interceptando la petición en Firefox), así que vale contra cualquier servidor de PRUEBA y también contra `main`.
     node editor/pruebas/prueba_modelos_juego.mjs <url> [carpeta-capturas] [salida.json] */
import fs from 'node:fs';
import path from 'node:path';
import { abrir } from './navegador.mjs';

const B = (process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, '');
const N = await abrir(B, 'mc-modelos-', 1440, 900);
const salida = process.argv[3] || N.S, archivoJson = process.argv[4] || path.join(salida, 'modelos_juego.json');
fs.mkdirSync(salida, { recursive: true });

/* ---------- /_modelos sintético: prismas de 16 lados (como cilindros de baja resolución) ---------- */
function prisma(lados, rx, alto, rz) {
  const pos = [], idx = [];
  for (let y of [0, alto]) for (let i = 0; i < lados; i++) { const a = i / lados * Math.PI * 2; pos.push(Math.cos(a) * rx, y - alto / 2, Math.sin(a) * rz); }
  for (let i = 0; i < lados; i++) { const j = (i + 1) % lados; idx.push(i, j, lados + i, j, lados + j, lados + i); }
  for (let i = 1; i < lados - 1; i++) { idx.push(0, i + 1, i, lados, lados + i, lados + i + 1); }
  const nv = pos.length / 3, ni = idx.length, b = Buffer.alloc(16 + nv * 12 + ni * 4);
  b.write('OOM1', 0, 'latin1'); b.writeInt32LE(nv, 4); b.writeInt32LE(ni, 8); b.writeInt32LE(0, 12);
  pos.forEach((v, k) => b.writeFloatLE(v, 16 + k * 4)); idx.forEach((v, k) => b.writeInt32LE(v, 16 + nv * 12 + k * 4));
  return b;
}
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const geos = [], pieza = (geo, c, m, extra = {}) => ({ g: geos.push(geo) - 1, c, m, ...extra });
const MODELOS = {
  barril: { piezas: [pieza(prisma(16, 0.3, 0.9, 0.3), '#6a727b', T(0, 0.45, 0)), pieza(prisma(16, 0.31, 0.03, 0.31), '#4a5058', T(0, 0.3, 0)), pieza(prisma(16, 0.31, 0.03, 0.31), '#4a5058', T(0, 0.6, 0)), pieza(prisma(16, 0.29, 0.01, 0.29), '#555b62', T(0, 0.9, 0))] },
  silla: { piezas: [pieza(prisma(4, 0.3, 0.06, 0.3), '#202225', T(0, 0.48, 0)), pieza(prisma(4, 0.3, 0.5, 0.04), '#202225', T(0, 0.8, -0.26)), pieza(prisma(12, 0.03, 0.4, 0.03), '#888888', T(0, 0.25, 0)),
    pieza(prisma(5, 0.3, 0.03, 0.3), '#333333', T(0, 0.05, 0)), pieza(prisma(4, 0.04, 0.2, 0.2), '#202225', T(-0.3, 0.62, 0)), pieza(prisma(4, 0.04, 0.2, 0.2), '#202225', T(0.3, 0.62, 0))] },
  monitor: { piezas: [pieza(prisma(4, 0.27, 0.34, 0.02), '#14161a', T(0, 0.27, 0)), pieza(prisma(8, 0.03, 0.1, 0.03), '#2a2c30', T(0, 0.05, 0)), pieza(prisma(4, 0.1, 0.01, 0.08), '#2a2c30', T(0, 0.005, 0))] },
  sedan: { pintura: '#1d1f23', piezas: [pieza(prisma(4, 2.2, 0.6, 0.9), '#ffffff', T(0, 0.55, 0), { p: '#ffffff' }), pieza(prisma(4, 1.2, 0.45, 0.8), '#ffffff', T(-0.2, 1.05, 0), { p: '#dddddd' }),
    pieza(prisma(4, 1.15, 0.4, 0.78), '#9ec3d6', T(-0.2, 1.06, 0), { v: 1 }), ...[[-1.4, 0.8], [1.4, 0.8], [-1.4, -0.8], [1.4, -0.8]].map(([x, z]) => pieza(prisma(16, 0.33, 0.22, 0.33), '#111111', T(x, 0.33, z))),
    pieza(prisma(4, 0.1, 0.12, 0.7), '#d9d9d9', T(2.2, 0.6, 0))] },
};
function cargaUtil() {
  const json = Buffer.from(JSON.stringify({ modelos: MODELOS }));
  const cab = Buffer.alloc(8); cab.write('OOMJ', 0, 'latin1'); cab.writeUInt32LE(json.length, 4);
  const n = Buffer.alloc(4 + geos.length * 4); n.writeUInt32LE(geos.length, 0); geos.forEach((g, i) => n.writeUInt32LE(g.length, 4 + i * 4));
  return Buffer.concat([cab, json, n, ...geos]);
}
const util = cargaUtil().toString('base64');
let servidas = 0;
await N.cmd('session.subscribe', { events: ['network.beforeRequestSent'] });
await N.cmd('network.addIntercept', { phases: ['beforeRequestSent'], urlPatterns: [{ type: 'string', pattern: B + '/_modelos' }] });
N.alEvento((d) => {
  if (d.method !== 'network.beforeRequestSent' || !d.params.isBlocked) return;
  servidas++;
  N.cmd('network.provideResponse', { request: d.params.request.request, statusCode: 200, reasonPhrase: 'OK',
    headers: [{ name: 'Content-Type', value: { type: 'string', value: 'application/octet-stream' } }], body: { type: 'base64', value: util } }).catch(e => console.log('no se pudo servir /_modelos', e.message));
});

const pid = await N.cuentaYMapa('Modelos del juego', 'vacio');
N.ok(await N.abrirEditor(pid), 'abre el editor');
N.ok(await N.hasta(`return window.OOModelos && OOModelos.cargado()`, 30000), 'carga los modelos sintéticos de /_modelos (' + servidas + ' peticiones servidas)');

/* ---------- la escena: 25 barriles, 60 sillas, 30 monitores y 20 sedanes ---------- */
const COPIAS = { barril: 25, silla: 60, monitor: 30, sedan: 20 };
const objetos = await N.js(`const A=OOEditor.api; const docs=[]; const nuevo=(tipo,datos)=>{ const id=A.nuevoId(); docs.push({id,data:A.docNuevo(id,tipo,datos)}); };
  for (let i=0;i<25;i++) nuevo('objeto:barril',{x:-12+(i%5)*1.2,y:0,z:-12+Math.floor(i/5)*1.2,giroY:0});
  for (let i=0;i<60;i++) nuevo('objeto:silla',{x:(i%10)*1.1,y:0,z:-12+Math.floor(i/10)*1.3,giroY:(i*37)%360});
  for (let i=0;i<30;i++) nuevo('objeto:monitor',{x:-12+(i%6)*0.8,y:0.75,z:2+Math.floor(i/6)*0.9,giroY:0});
  for (let i=0;i<20;i++) nuevo('coche',{subtipo:'sedan',x:2+(i%5)*5.2,y:0,z:4+Math.floor(i/5)*2.6,giroY:90,color:['#1d1f23','#a2a7ac','#8d1f20','#2f5f8f'][i%4]});
  A.guardar(docs,{sinAnclajes:true}); return docs.length`);
await N.hasta(`return OOEditor.nuevos().size >= ${objetos}`, 30000);
await N.js(`const A=OOEditor.api; A.ponerVista('3d'); A.camP.position.set(-6, 14, 22); A.ctl3.target.set(0, 0, -2); A.ctl3.update(); A.marcar(); return 1`);
await N.dormir(2500);

/* ---------- medir ---------- */
const orbita = `(n)=>{ const a=0.6+n*0.01; A.camP.position.set(Math.cos(a)*24, 14, Math.sin(a)*24); A.camP.lookAt(0,0,-2); }`;
const medida = await N.js(`const A=OOEditor.api, R=A.renderer, gl=R.getContext(), px=new Uint8Array(4), mover=${orbita};
  mover(0); R.render(A.scene, A.cam); const calls=R.info.render.calls, tris=R.info.render.triangles;
  const ais=[]; for (let i=0;i<30;i++){ mover(i); const a=performance.now(); R.render(A.scene, A.cam); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); ais.push(performance.now()-a); } ais.sort((a,b)=>a-b);
  const cpu=[]; for (let i=0;i<60;i++){ mover(i); const a=performance.now(); R.render(A.scene, A.cam); cpu.push(performance.now()-a); } gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
  const g=A.scene.getObjectByName('modelosCatalogo'); let mallas=0, materiales=new Set(); g&&g.traverse(o=>{ if (o.isMesh) { mallas++; materiales.add(o.material); } });
  /* lo que cuesta el bucle de modelos_juego por cuadro sin cambios y al mover un objeto */
  const orig=window.requestAnimationFrame; let t=0, n=0; window.requestAnimationFrame=(cb)=>orig((ts)=>{ const s=String(cb); const a=performance.now(); try { cb(ts); } finally { if (cb.name==='sincronizar' && s.includes('MODELOS')) { t+=performance.now()-a; n++; } } });
  await new Promise(r=>setTimeout(r,1500)); window.requestAnimationFrame=orig;
  return { draw_calls: calls, triangulos: tris, cuadro_ms: +ais[15].toFixed(1), cpu_render_ms: +(cpu.reduce((a,b)=>a+b,0)/60).toFixed(2), mallas, materiales: materiales.size, programas:(R.info.programs||[]).length,
           sincronizar_ms: n ? +(t/n).toFixed(3) : null }`);
console.log('medida', JSON.stringify(medida));
await N.foto(path.join(salida, 'modelos-3d'));

/* ---------- que el instanciado no rompa nada (solo con la versión nueva: OOModelos.lotes) ---------- */
const nuevo = await N.js(`return !!(window.OOModelos && OOModelos.lotes)`);
if (nuevo) {
  const piezas = Object.values(MODELOS).reduce((a, m) => a + m.piezas.length, 0);
  const cuentas = await N.js(`const g=OOEditor.api.scene.getObjectByName('modelosCatalogo'); const r={}; g.children.forEach(o=>{ r[o.name]=Math.max(r[o.name]||0,o.count); }); return {n:g.children.length, r}`);
  N.ok(cuentas.n === piezas && cuentas.r['modelo:silla'] === COPIAS.silla && cuentas.r['modelo:sedan'] === COPIAS.sedan, `un InstancedMesh por pieza de cada modelo (${cuentas.n} para ${objetos} copias)`, cuentas);
  const color = await N.js(`const A=OOEditor.api; const im=A.scene.getObjectByName('modelosCatalogo').children.find(o=>o.name==='modelo:sedan'); const c=new A.THREE.Color();
    const cs=[]; for (let k=0;k<4;k++){ im.getColorAt(k,c); cs.push(c.getHexString()); } return cs`);
  N.ok(new Set(color).size === 4, 'cada sedán lleva su pintura en la instancia', color);
  const sel = await N.js(`const A=OOEditor.api, T=A.THREE; const o=[...OOEditor.nuevos().values()].find(o=>o.tipo==='objeto:silla'); const g=A.scene.getObjectByName('modelosCatalogo');
    const im=g.children.find(x=>x.name==='modelo:silla'), c=new T.Color(), m=new T.Matrix4();
    const idx=()=>{ for (let k=0;k<im.count;k++){ im.getMatrixAt(k,m); if (Math.abs(m.elements[12]-o.datos.x)<0.3 && Math.abs(m.elements[14]-o.datos.z)<0.3) return k; } return -1; };
    const k=idx(); im.getColorAt(k,c); const antes=c.getHexString();
    A.seleccionar(['n'+o.id]); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); im.getColorAt(idx(),c); const con=c.getHexString();
    A.seleccionar([]); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); im.getColorAt(idx(),c); const despues=c.getHexString();
    return {k, antes, con, despues}`);
  N.ok(sel.k >= 0 && sel.con !== sel.antes && sel.despues === sel.antes, 'seleccionar resalta esa copia y al soltarla vuelve su color', sel);
  const pick = await N.js(`const A=OOEditor.api, T=A.THREE; const o=[...OOEditor.nuevos().values()].find(o=>o.tipo==='objeto:barril'); const d=o.datos;
    const rc=new T.Raycaster(new T.Vector3(d.x, 30, d.z), new T.Vector3(0,-1,0)); const h=A.pickRayo(rc); return {quiere:'n'+o.id, sale:h&&h.key}`);
  N.ok(pick.sale === pick.quiere, 'se elige una copia con el rayo', pick);
  const mueve = await N.js(`const A=OOEditor.api; const o=[...OOEditor.nuevos().values()].find(o=>o.tipo==='objeto:monitor'); o.datos.x+=30; A.renderNuevo(o);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const im=A.scene.getObjectByName('modelosCatalogo').children.find(x=>x.name==='modelo:monitor'), m=new A.THREE.Matrix4(); let hay=false;
    for (let k=0;k<im.count;k++){ im.getMatrixAt(k,m); if (Math.abs(m.elements[12]-o.datos.x)<0.6) hay=true; }
    o.datos.x-=30; A.renderNuevo(o); return hay`);
  N.ok(mueve, 'mover una copia mueve su instancia');
  const quita = await N.js(`const A=OOEditor.api; const ids=[...OOEditor.nuevos().values()].filter(o=>o.tipo==='objeto:barril').map(o=>o.docId||o.id);
    A.guardar(ids.map(id=>({id,data:null})),{sinAnclajes:true}); await new Promise(r=>setTimeout(r,600));
    return !A.scene.getObjectByName('modelosCatalogo').children.some(x=>x.name==='modelo:barril')`);
  N.ok(quita, 'quitar todas las copias de un modelo libera sus instancias');
  await N.foto(path.join(salida, 'modelos-3d-sin-barriles'));
}
fs.writeFileSync(archivoJson, JSON.stringify({ objetos, copias: COPIAS, ...medida }, null, 1));
console.log('resultado en', archivoJson);
await N.fin();
