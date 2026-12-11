/* Rendimiento del editor 3D con una escena grande, parecida al castillo FPS: ~550 objetos, ~10 000 piezas, terreno con relieve y 30 luces.
   Mide en 3D, Planta y Caminar: cuadros por segundo con la cámara moviéndose (bucle real del editor), tiempo de un cuadro aislado
   (CPU + GPU, sincronizado con readPixels), draw calls, triángulos, memoria de la GPU (búferes y texturas), tiempo de carga y
   tiempo de cálculo en CPU (rehacer la escena entera y un cambio pequeño).
   Uso: node editor/pruebas/prueba_rendimiento.mjs <url> [carpeta] [salida.json]
   Contra un servidor de PRUEBA (crea una cuenta nueva). Las cifras dependen de la máquina: compara antes y después en la misma.
   Catálogo mejorado: CATALOGO=1 añade 60 objetos del catálogo con el modelo v2 (barriles, mesas, sofás, estanterías, árboles y coches);
   CATALOGO_V1=1 los dibuja con los modelos y materiales de antes (localStorage['oo-catalogo-v1']) para comparar en la misma escena. */
import { abrir } from './navegador.mjs';
import fs from 'node:fs';
import path from 'node:path';

const B = (process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, '');
const N = await abrir(B, 'mc-rend-', 1440, 900);
const salida = process.argv[3] || N.S, archivoJson = process.argv[4] || path.join(salida, 'rendimiento.json');
fs.mkdirSync(salida, { recursive: true });

const pid = await N.cuentaYMapa('Rendimiento', 'vacio');
N.ok(await N.abrirEditor(pid), 'abre el editor');

/* ---------- la escena (determinista: mismas piezas en cada pasada) ---------- */
const escena = await N.js(`const A=OOEditor.api, H=OOAsistente.herramientas;
  let sem=7; const rnd=()=>{ sem=(sem*16807)%2147483647; return (sem-1)/2147483646; };
  /* muralla de 120 × 100 m, 6 m de alto */
  await H.construir({paredes:[{x1:-60,z1:-50,x2:60,z2:-50,alto:6,grosor:2,color:'#8c8576'},{x1:60,z1:-50,x2:60,z2:50,alto:6,grosor:2,color:'#8c8576'},
    {x1:60,z1:50,x2:-60,z2:50,alto:6,grosor:2,color:'#8c8576'},{x1:-60,z1:50,x2:-60,z2:-50,alto:6,grosor:2,color:'#8c8576'}]});
  const docs=[]; const nuevo=(tipo,datos)=>{ const id=A.nuevoId(); docs.push({id,data:A.docNuevo(id,tipo,datos)}); };
  const caja=(x,y,z,sx,sy,sz,c)=>({f:'b',p:[x,y,z],s:[sx,sy,sz],c});
  /* 200 almenas sobre la muralla (4 piezas cada una) */
  const almena=[caja(0,0.5,0,1.2,1,1.6,'#8c8576'),caja(0,1.05,0,1.3,0.1,1.7,'#7a7466'),caja(-0.45,1.2,0,0.3,0.3,1.6,'#8c8576'),caja(0.45,1.2,0,0.3,0.3,1.6,'#8c8576')];
  for (let i=0;i<200;i++){ const lado=i%4, t=(Math.floor(i/4)+0.5)/50; let x,z,g=0;
    if (lado===0){x=-60+120*t;z=-50;} else if(lado===1){x=60;z=-50+100*t;g=90;} else if(lado===2){x=60-120*t;z=50;} else {x=-60;z=50-100*t;g=90;}
    nuevo('copia',{x,y:6,z,giroY:g,sx:1.3,sy:1.35,sz:1.7,d0:[1.3,1.35,1.7],partes:almena,etiqueta:'Almena'}); }
  /* 8 torres */
  for (const [x,z] of [[-60,-50],[60,-50],[60,50],[-60,50],[0,-50],[0,50],[-60,0],[60,0]]) nuevo('edificio',{x,y:0,z,sx:8,sy:12,sz:8,pisos:4,color:'#7d776a'});
  /* 50 tumbas de piezas en el cementerio (8 piezas: base, lápida, cruz, flores) */
  const tumba=[caja(0,0.1,0,1,0.2,2.2,'#77736b'),caja(0,0.25,0.1,0.8,0.1,1.8,'#8a867d'),caja(0,0.8,-0.95,0.8,1,0.15,'#9b978d'),caja(0,1.45,-0.95,0.12,0.5,0.12,'#9b978d'),
    caja(0,1.5,-0.95,0.4,0.1,0.12,'#9b978d'),caja(-0.2,0.35,0.6,0.15,0.15,0.15,'#b0425a'),caja(0.2,0.35,0.6,0.15,0.15,0.15,'#d9b84a'),caja(0,0.32,0.3,0.6,0.04,0.3,'#5b6b3a')];
  /* modelos GLB repetidos (como los assets de un castillo real): se generan aquí, se suben y se colocan 100 tumbas y 60 árboles */
  const T3=A.THREE, ex=await OOCargar.exportador();
  const glb=async(nombre, piezas)=>{ const g=new T3.Group(); for (const [geo,col,x,y,z] of piezas){ const m=new T3.Mesh(geo,new T3.MeshStandardMaterial({color:col})); m.position.set(x,y,z); g.add(m); }
    const buf=await new Promise((ok,mal)=>ex.parse(g,ok,mal,{binary:true})); const f=new File([buf],nombre+'.glb',{type:'model/gltf-binary'}); const r=await OOImportados.subir(f);
    const id='as-rend-'+nombre; g.updateMatrixWorld(true); const sz=new T3.Box3().setFromObject(g).getSize(new T3.Vector3());
    A.guardarCol('assets', id, {tipo:'modelo', nombre, archivo:r.id, url:r.url, d0:[sz.x,sz.y,sz.z], mini:'', mallas:piezas.length, creado:A.ahora()}); return {id, sz}; };
  const tg=await glb('tumba_glb',[[new T3.BoxGeometry(1,0.3,2.2),'#77736b',0,0.15,0],[new T3.BoxGeometry(0.8,1,0.15),'#9b978d',0,0.8,-0.95],[new T3.CylinderGeometry(0.05,0.05,0.5,8),'#9b978d',0,1.5,-0.95],[new T3.SphereGeometry(0.12,8,6),'#b0425a',0,0.4,0.6]]);
  const ag=await glb('arbol_glb',[[new T3.CylinderGeometry(0.2,0.3,3,10),'#6b4f35',0,1.5,0],[new T3.IcosahedronGeometry(1.6,1),'#4f7a3a',0,3.6,0],[new T3.IcosahedronGeometry(1.1,1),'#5d8a44',0.5,4.6,0.3]]);
  for (let i=0;i<100;i++) nuevo('modelo:'+tg.id,{x:20+(i%10)*3.4,y:0,z:-5+Math.floor(i/10)*3.6,giroY:0,sx:tg.sz.x,sy:tg.sz.y,sz:tg.sz.z});
  for (let i=0;i<60;i++){ const a=rnd()*Math.PI*2, r=66+rnd()*25; nuevo('modelo:'+ag.id,{x:Math.cos(a)*r,y:0,z:Math.sin(a)*r*0.8,giroY:rnd()*360,sx:ag.sz.x,sy:ag.sz.y,sz:ag.sz.z}); }
  for (let i=0;i<50;i++) nuevo('copia',{x:20+(i%15)*2.4,y:0,z:-40+Math.floor(i/15)*3.4,giroY:0,sx:1,sy:1.7,sz:2.2,d0:[1,1.7,2.2],partes:tumba,etiqueta:'Tumba'});
  /* 40 árboles del catálogo */
  for (let i=0;i<40;i++){ const a=rnd()*Math.PI*2, r=i<20?68+rnd()*30:5+rnd()*20; nuevo('arbol',{x:Math.cos(a)*r+(i<20?0:-30),y:0,z:Math.sin(a)*r,giroY:rnd()*360,color:'#4f7a3a'}); }
  /* 40 casas con interiores (≈170 piezas cada una: paredes, vigas, muebles, estantes y objetos) */
  const casa=[]; for (let k=0;k<4;k++) casa.push(caja(k<2?0:(k===2?-3.9:3.9),1.5,k<2?(k?-2.9:2.9):0,k<2?8:0.2,3,k<2?0.2:6,'#a89f8c'));
  casa.push(caja(0,3.2,0,8.6,0.3,6.6,'#6b4f35'));
  for (let v=0;v<9;v++) casa.push(caja(-3.6+v*0.9,2.9,0,0.15,0.2,5.8,'#5a412b'));
  for (let m=0;m<6;m++){ const mx=-2.8+m*1.1; casa.push(caja(mx,0.75,1.8,0.9,0.05,0.6,'#8f6d4b')); for (const [px,pz] of [[-0.4,-0.25],[0.4,-0.25],[-0.4,0.25],[0.4,0.25]]) casa.push(caja(mx+px,0.37,1.8+pz,0.05,0.74,0.05,'#6b4f35')); }
  for (let e=0;e<5;e++){ casa.push(caja(-3.6,0.4+e*0.5,-1.5,0.4,0.04,2,'#7a5a3c')); for (let o=0;o<24;o++) casa.push(caja(-3.6,0.52+e*0.5,-2.3+o*0.07,0.2,0.2,0.05,['#7b2f2f','#2f4f7b','#4f7b2f','#7b6a2f'][o%4])); }
  for (let b=0;b<12;b++) casa.push({f:'c',p:[2.5+(b%3)*0.5,0.4,-2+Math.floor(b/3)*0.5],s:[0.45,0.8,0.45],c:'#6b4a2c'});
  for (let i=0;i<40;i++) nuevo('copia',{x:-50+(i%8)*9.5,y:0,z:-10+Math.floor(i/8)*11,giroY:0,sx:8.6,sy:3.35,sz:6.6,d0:[8.6,3.35,6.6],partes:casa,etiqueta:'Casa'});
  /* 30 luces (antorchas y faroles) */
  /* 25 barriles del catálogo */
  for (let i=0;i<25;i++) nuevo('objeto:barril',{x:-55+(i%5)*1.2,y:0,z:-45+Math.floor(i/5)*1.2,giroY:0,${process.env.CATALOGO ? 'mv:2' : ''}});
  ${process.env.CATALOGO ? `for (let i=0;i<60;i++){ const k=['objeto:mesa','objeto:sofa','objeto:estanteria','arbol','coche','objeto:escritorio'][i%6]; const it=A.ITEMS.find(x=>x.tipo===k||x.tipo===k+':'||x.id===k.split(':').pop()); nuevo(k,Object.assign({},it?it.datos:{},{x:-40+(i%10)*8,y:0,z:30+Math.floor(i/10)*3,giroY:0,mv:2})); }` : ''}
  for (let i=0;i<30;i++){ const a=i/30*Math.PI*2; nuevo('luz',{x:Math.cos(a)*45,y:0,z:Math.sin(a)*38,altura:3,color:'#ffb060',intensidad:1.4,alcance:12,sombras:i<4}); }
  A.guardar(docs, {sinAnclajes:true});
  /* terreno con relieve fuera de la muralla y colinas suaves dentro */
  const T=OOTerreno; T.asegurar(); const D=T.datos(); const zs=['tierra','cesped','roca','grava'].map(z=>T.indicePaleta(z));
  for (let j=0;j<D.nz;j++) for (let i=0;i<D.nx;i++){ const x=D.x0+i*D.paso, z=D.z0+j*D.paso, k=j*D.nx+i, fuera=Math.abs(x)>62||Math.abs(z)>52;
    D.alt[k]=fuera? 1+6*Math.abs(Math.sin(x*0.03)*Math.cos(z*0.025))+2*Math.sin(x*0.11+z*0.07) : 0.3*Math.sin(x*0.2)*Math.cos(z*0.17)+0.3;
    D.pin[k]=zs[(Math.floor((x+400)/17)+Math.floor((z+400)/13))%4]; }
  T.refrescar(); T.guardar();
  await new Promise(r=>setTimeout(r,2500));
  let piezas=0, nglb=0; for (const o of OOEditor.nuevos().values()) { piezas+=(o.partes||[]).length; if (o.tipo.startsWith('modelo:')) nglb++; }
  return {objetos:OOEditor.nuevos().size, piezas, copias_glb:nglb, terreno:[D.nx,D.nz,D.paso]}`);
console.log('escena', JSON.stringify(escena));
N.ok(escena.objetos >= 540 && escena.piezas >= 7000, `escena grande: ${escena.objetos} objetos, ${escena.piezas} piezas`);
await N.dormir(4000);   /* que se guarde todo antes de volver a cargar */
await N.hasta(`return !(OOEditor.api.pendientes>0)`, 60000);

/* ---------- tiempo de carga: volver a abrir el mapa ---------- */
const t0 = Date.now();
if (process.env.CATALOGO_V1) await N.js(`localStorage.setItem('oo-catalogo-v1','1'); return 1`);
else await N.js(`localStorage.removeItem('oo-catalogo-v1'); return 1`);
await N.abrirEditor(pid);
const carga = await N.js(`const A=OOEditor.api; const t=performance.now(); while(OOEditor.nuevos().size<${escena.objetos - 5} && performance.now()-t<60000) await new Promise(r=>setTimeout(r,50));
  const nav=performance.getEntriesByType('navigation')[0]; return {listo_ms: Math.round(performance.now()), dom_ms: Math.round(nav.domContentLoadedEventEnd)}`);
carga.render_todo_veces = await N.js(`return OOEditor.api.perf ? OOEditor.api.perf.renderTodo||0 : null`); carga.render_todo_ms = await N.js(`return OOEditor.api.perf ? Math.round(OOEditor.api.perf.renderTodoMs||0) : null`);
console.log('carga', JSON.stringify(carga), 'total desde la orden', Date.now() - t0, 'ms');
carga.texturas_fondo_ms = await N.js(`const t=performance.now(); while(window.OOAcabados && OOAcabados.pendientes() && performance.now()-t<60000) await new Promise(r=>setTimeout(r,100)); return Math.round(performance.now()-t)`);   /* texturas de los acabados (en segundo plano) */
await N.dormir(3000);

/* ---------- medir una vista ---------- */
const MEDIR = `const A=OOEditor.api, R=A.renderer, gl=R.getContext(), px=new Uint8Array(4);
  const info=()=>({calls:R.info.render.calls, tris:R.info.render.triangles});
  async function cuadros(mover, ms){ let n=0, t0=performance.now(), peor=0, prev=t0; await new Promise(fin=>{ const paso=(t)=>{ mover(n); A.marcar(); n++; peor=Math.max(peor,t-prev); prev=t; if (t-t0<ms) requestAnimationFrame(paso); else fin(); }; requestAnimationFrame(paso); });
    return {fps: +(n*1000/(performance.now()-t0)).toFixed(1), peor_ms: Math.round(peor)}; }
  function aislado(mover, n){ const t=[]; for (let i=0;i<n;i++){ mover(i); const a=performance.now(); R.render(A.scene, A.cam); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); t.push(performance.now()-a); } t.sort((a,b)=>a-b); return {mediana_ms:+t[n>>1].toFixed(1)}; }
  function cpu(mover, n){ const t=[]; for (let i=0;i<n;i++){ mover(i); const a=performance.now(); R.render(A.scene, A.cam); t.push(performance.now()-a); } gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); return +(t.reduce((x,y)=>x+y,0)/n).toFixed(2); }
  function memoria(){ const vistos=new Set(); let bytes=0; A.scene.traverse(o=>{ const g=o.geometry; if (g && !vistos.has(g)) { vistos.add(g); for (const k in g.attributes) bytes+=g.attributes[k].array.byteLength; if (g.index) bytes+=g.index.array.byteLength; }
      if (o.isInstancedMesh) { bytes+=o.instanceMatrix.array.byteLength; if (o.instanceColor) bytes+=o.instanceColor.array.byteLength; } });
    const tex=new Set(); A.scene.traverse(o=>{ const ms=o.material?(Array.isArray(o.material)?o.material:[o.material]):[]; for (const m of ms) for (const k of ['map','normalMap','roughnessMap','aoMap','alphaMap','bumpMap']) if (m[k]) tex.add(m[k]); });
    let tb=0; for (const t of tex) { const im=t.image; if (im && im.width) tb+=im.width*im.height*4*(t.generateMipmaps!==false?1.33:1); }
    return {buffers_mb:+(bytes/1048576).toFixed(1), texturas_mb:+(tb/1048576).toFixed(1), geometrias:R.info.memory.geometries, texturas:R.info.memory.textures, programas:(R.info.programs||[]).length}; }`;
async function medirVista(nombre, preparar, mover) {
  await N.js(preparar); await N.dormir(1500);
  const r = await N.js(MEDIR + `const mover=${mover};
    mover(0); R.render(A.scene, A.cam); const i0=info();
    const ais=aislado(mover, 30), c=cpu(mover, 60); if (A.perf) A.perf.reiniciar(); const f=await cuadros(mover, 4000); const fases={}; if (A.perf) { for (const k in A.perf.fases) fases[k]=+(A.perf.fases[k]/Math.max(1,A.perf.cuadros)).toFixed(2); fases.peor_bucle=A.perf.peor; }
    return {vista:'${nombre}', ...f, cuadro_ms:ais.mediana_ms, cpu_render_ms:c, draw_calls:i0.calls, triangulos:i0.tris, ...memoria(), fases}`);
  /* qué callbacks de requestAnimationFrame gastan más (bucles de otros módulos fuera del bucle principal) */
  r.raf = await N.js(`const A=OOEditor.api, mover=${mover}; const orig=window.requestAnimationFrame, tiempos={}; let n=0;
    window.requestAnimationFrame=(cb)=>orig((t)=>{ const a=performance.now(); try { cb(t); } finally { const k=(cb.name||'anónima')+':'+String(cb).slice(0,60).replace(/\\s+/g,' '); tiempos[k]=(tiempos[k]||0)+performance.now()-a; } });
    const t0=performance.now(); await new Promise(f=>{ const p=(t)=>{ mover(n++); A.marcar(); if (t-t0<3000) orig(p); else f(); }; orig(p); });
    window.requestAnimationFrame=orig; return Object.entries(tiempos).map(([k,v])=>[k,+(v/n).toFixed(2)]).sort((a,b)=>b[1]-a[1]).slice(0,5)`);
  await N.foto(path.join(salida, 'rend-' + nombre));
  console.log(nombre, JSON.stringify(r)); return r;
}
const orbita = `(n)=>{ const a=n*0.02; A.camP.position.set(Math.cos(a)*140, 80, Math.sin(a)*140); A.ctl3.target.set(0,0,0); A.ctl3.update(); }`;
const vistas = [];
vistas.push(await medirVista('3d', `const A=OOEditor.api; if (A.vista!=='3d') A.ponerVista('3d'); return 1`, orbita));
vistas.push(await medirVista('planta', `const A=OOEditor.api; A.ponerVista('planta'); return 1`,
  `(n)=>{ A.ctlP.target.set(Math.sin(n*0.03)*20,0,0); A.camO.position.set(Math.sin(n*0.03)*20,1000,0); A.camO.zoom=4; A.camO.updateProjectionMatrix(); A.ctlP.update(); }`));
vistas.push(await medirVista('caminar', `const A=OOEditor.api; A.ponerVista('3d'); A.ponerVista('caminar'); return A.vista`,
  `(n)=>{ const a=n*0.015; A.camP.position.set(-40, 1.7, -35); A.camP.lookAt(-40+Math.cos(a)*10, 1.7, -35+Math.sin(a)*10); }`));
await N.js(`OOEditor.api.ponerVista('3d'); return 1`);

/* ---------- que lo optimizado no rompa nada (solo con la versión nueva: api.perf) ---------- */
const nuevo = await N.js(`return !!OOEditor.api.perf`);
if (nuevo) {
  const inst = await N.js(`const g=OOEditor.api.scene.getObjectByName('modelosImportados'); const ims=[]; g&&g.traverse(o=>{ if (o.isInstancedMesh) ims.push(o.count); }); return ims`);
  N.ok(inst.length === 7 && inst.reduce((a, b) => a + b, 0) === 100 * 4 + 60 * 3, 'las copias GLB van instanciadas: 7 mallas para 160 copias (' + inst + ')');
  const pick = await N.js(`const A=OOEditor.api, T=A.THREE; const o=[...OOEditor.nuevos().values()].find(o=>o.tipo.includes('tumba_glb')); const d=o.datos;
    const rc=new T.Raycaster(new T.Vector3(d.x, 30, d.z), new T.Vector3(0,-1,0)); const h=A.pickRayo(rc); return {quiere:'n'+o.id, sale:h&&h.key}`);
  N.ok(pick.sale === pick.quiere, 'se elige una copia GLB con el rayo (' + JSON.stringify(pick) + ')');
  const mueve = await N.js(`const A=OOEditor.api; const o=[...OOEditor.nuevos().values()].find(o=>o.tipo.includes('tumba_glb')); o.datos.x+=5; A.renderNuevo(o);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const g=A.scene.getObjectByName('modelosImportados'), m=new A.THREE.Matrix4(); let xs=[]; g.traverse(x=>{ if (x.isInstancedMesh) for (let i=0;i<x.count;i++){ x.getMatrixAt(i,m); xs.push(m.elements[12]); } });
    const hay=xs.some(x=>Math.abs(x-o.datos.x)<0.6); o.datos.x-=5; A.renderNuevo(o); return hay`);
  N.ok(mueve, 'mover una copia GLB mueve su instancia');
  const somb = await N.js(`const A=OOEditor.api; A.ponerVista('3d'); await new Promise(r=>setTimeout(r,300)); const s0=A.perf.sombras||0;
    for (let i=0;i<20;i++){ const a=i*0.01; A.camP.position.set(Math.cos(a)*140,80,Math.sin(a)*140); A.ctl3.update(); await new Promise(r=>requestAnimationFrame(r)); }
    const orbita=(A.perf.sombras||0)-s0, s1=A.perf.sombras||0;
    for (let i=0;i<10;i++){ A.marcar(); await new Promise(r=>requestAnimationFrame(r)); }
    return {orbita, escena:(A.perf.sombras||0)-s1}`);
  N.ok(somb.orbita <= 3 && somb.escena >= 8, 'orbitar reutiliza la sombra y un cambio de escena la rehace (' + JSON.stringify(somb) + ')');
}

/* ---------- de dónde sale el tiempo de un cuadro (3D): se apaga una cosa cada vez ---------- */
const desglose = await N.js(MEDIR + `const mover=${orbita}; await new Promise(r=>setTimeout(r,800));
  const luces=[]; A.scene.traverse(o=>{ if (o.isLight) luces.push(o); });
  const r={ luces_puntuales: luces.filter(l=>l.isPointLight||l.isSpotLight).filter(l=>l.visible).length, con_sombra: luces.filter(l=>l.castShadow && l.visible).length };
  const med=()=>aislado(mover, 24).mediana_ms;
  r.base=med();
  const sm=R.shadowMap.enabled; R.shadowMap.enabled=false; A.scene.traverse(o=>{ if (o.material) { const ms=Array.isArray(o.material)?o.material:[o.material]; ms.forEach(m=>m.needsUpdate=true); } }); r.sin_sombras=med(); R.shadowMap.enabled=sm; A.scene.traverse(o=>{ if (o.material) { const ms=Array.isArray(o.material)?o.material:[o.material]; ms.forEach(m=>m.needsUpdate=true); } });
  const pl=luces.filter(l=>(l.isPointLight||l.isSpotLight)&&l.visible); pl.forEach(l=>l.visible=false); r.sin_luces=med(); pl.forEach(l=>l.visible=true);
  const terr=[]; A.scene.traverse(o=>{ if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position && o.geometry.attributes.position.count>5000) terr.push(o); }); terr.forEach(o=>o.visible=false); r.sin_mallas_grandes=med(); terr.forEach(o=>o.visible=true);
  const pr=R.getPixelRatio(); R.setPixelRatio(pr*0.5); r.media_resolucion=med(); R.setPixelRatio(pr);
  /* orbitar con el ratón (solo cámara, como el usuario): draw calls y triángulos de cada cuadro del bucle real */
  const R2=A.renderer; let calls=0, tris=0, n=0; if (A.perf) A.perf.reiniciar();
  for (let i=0;i<30;i++){ const a=1+i*0.01; A.camP.position.set(Math.cos(a)*140,80,Math.sin(a)*140); A.ctl3.update(); await new Promise(res=>requestAnimationFrame(res)); calls+=R2.info.render.calls; tris+=R2.info.render.triangles; n++; }
  r.orbita_draw_calls=Math.round(calls/n); r.orbita_triangulos=Math.round(tris/n); if (A.perf) r.orbita_render_ms=+((A.perf.fases.render||0)/Math.max(1,A.perf.cuadros)).toFixed(2);
  med(); return r`);
console.log('desglose', JSON.stringify(desglose));

/* ---------- CPU: rehacer la escena entera y un cambio pequeño ---------- */
const calc = await N.js(`const A=OOEditor.api; const med=(f,n)=>{ const t=[]; for(let i=0;i<n;i++){ const a=performance.now(); f(); t.push(performance.now()-a); } t.sort((a,b)=>a-b); return +t[n>>1].toFixed(1); };
  const o=[...OOEditor.nuevos().values()].find(o=>o.tipo==='copia');
  const porTipo={}; for (const ob of OOEditor.nuevos().values()) { const t=A.tipoBase(ob.tipo)+(ob.tipo.startsWith('modelo:')?':glb':''); const a=performance.now(); for (let k=0;k<5;k++) A.partesMundo(ob); porTipo[t]=(porTipo[t]||0)+(performance.now()-a)/5; }
  for (const k in porTipo) porTipo[k]=+porTipo[k].toFixed(1);
  return { render_todo_ms: med(()=>A.renderTodo(), 5), un_objeto_ms: med(()=>{ o.datos.x+=0.01; A.renderNuevo(o); }, 10), partes_por_tipo_ms: porTipo }`);
console.log('cálculo', JSON.stringify(calc));
const gpu = await N.js(`const gl=OOEditor.api.renderer.getContext(); const e=gl.getExtension('WEBGL_debug_renderer_info'); return { webgl2: !!(gl instanceof WebGL2RenderingContext), gpu: e? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), webgpu: !!navigator.gpu }`);
const res = { fecha: new Date().toISOString(), escena, carga, vistas, desglose, calculo: calc, navegador: gpu };
fs.writeFileSync(archivoJson, JSON.stringify(res, null, 2));
console.log('resultado en ' + archivoJson);
N.ok(vistas.every(v => v.fps > 0 && v.draw_calls > 0), 'mide las tres vistas');
await N.fin();
