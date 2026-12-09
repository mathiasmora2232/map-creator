/* Creador de assets en el navegador: modelado (Tab, extruir, biselar, corte en bucle, mover exacto, medidas, simetría, unir, separar),
   que lo guardado lo acepte el servidor (forma «malla»), y piezas reutilizables (guardar, insertar enlazada, versión nueva, actualizar
   copias, guardar cambios desde una copia). Capturas en la carpeta que imprime.
     node sitio/pruebas/prueba_creador_nav.mjs http://127.0.0.1:18100 [carpeta de capturas] */
import { abrir } from '../../editor/pruebas/navegador.mjs';

const B = process.argv[2] || 'http://127.0.0.1:18100';
const N = await abrir(B, 'mc-creador-');
const DEST = process.argv[3] || N.S;
const { js, ok, dormir, hasta } = N;
console.log('capturas en', DEST);
const foto = (n) => N.foto(DEST + '/' + n);

await N.cuentaYMapa('Modeladora');
await N.ir('/creador');
ok(await hasta(`return !!(window.__creador && document.querySelector('#crFormas button'))`, 30000), 'el creador arranca');
await dormir(800);
const C = `const C=window.__creador;`;

// ── convertir y extruir ──
let r = await js(C + `C.cargar([{forma:'caja',centro:[0,0.5,0],tamano:[1,1,1],color:'#c8a273'}],{reiniciar:true}); C.seleccionar([0]);
  document.querySelector('[data-a=editar-malla]').click(); await new Promise(r=>setTimeout(r,200));
  const p=C.piezas()[0]; return {forma:p.forma, v:p.vertices.length, f:p.poligonos.length, activo:C.edicion.estado().activo, panel:!!document.querySelector('[data-ed=extruir]')}`);
ok(r.forma === 'malla' && r.v === 8 && r.f === 6 && r.activo && r.panel, 'botón «Convertir y editar malla»: caja → malla de 6 quads y panel de edición', r);
// elegir la cara de arriba con un clic de verdad (proyectando su centro a la pantalla)
r = await js(C + `const p=C.piezas()[0], m=C.mallas()[0]; const i=p.poligonos.findIndex(f=>f.every(k=>p.vertices[k][1]>0.4));
  const c=[0,1,2].map(k=>f=>0); const cen=p.poligonos[i].reduce((s,k)=>s.map((x,j)=>x+p.vertices[k][j]/4),[0,0,0]);
  const v=new m.position.constructor(cen[0],cen[1],cen[2]); m.updateMatrixWorld(); v.applyMatrix4(m.matrixWorld).project(C.camara);
  const R=document.querySelector('#crVista canvas').getBoundingClientRect();
  C.edicion.clic(new MouseEvent('pointerup',{clientX:R.left+(v.x+1)/2*R.width, clientY:R.top+(1-v.y)/2*R.height}));
  return {i, elegidas:C.edicion.estado().caras}`);
ok(r.elegidas.length === 1 && r.elegidas[0] === r.i, 'clic en la cara de arriba: queda elegida', r);
r = await js(C + `document.getElementById('crEdExt').value='0.5'; document.querySelector('[data-ed=extruir]').click(); await new Promise(r=>setTimeout(r,150));
  const p=C.piezas()[0]; return {t:p.tamano, c:p.centro, f:p.poligonos.length, medidas:document.getElementById('crEdDatos').textContent}`);
ok(Math.abs(r.t[1] - 1.5) < 1e-3 && Math.abs(r.c[1] - 0.75) < 1e-3 && r.f === 10, 'extruir 0,5 m desde el panel: 1,5 m de alto exactos y la base en su sitio', r);
await foto('creador-extruir');

// ── biselar (Ctrl+B) y corte en bucle (Ctrl+R) con el teclado ──
r = await js(C + `const p=C.piezas()[0], V=p.vertices, t=p.tamano; const top=V.map((v,i)=>i).filter(i=>V[i][1]>0.49);
  const ar=[]; p.poligonos.forEach(f=>f.forEach((a,j)=>{const b=f[(j+1)%f.length]; if(top.includes(a)&&top.includes(b)&&a<b&&V[a][2]>0.49&&V[b][2]>0.49) ar.push([a,b]);}));
  C.edicion.elegir('arista',[ar[0]]); document.getElementById('crEdBis').value='0.05';
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'b',ctrlKey:true,bubbles:true})); await new Promise(r=>setTimeout(r,150));
  return {f:C.piezas()[0].poligonos.length}`);
ok(r.f === 11, 'Ctrl+B bisela la arista elegida (una cara más)', r);
r = await js(C + `const p=C.piezas()[0], V=p.vertices; let ar=null;
  p.poligonos.forEach(f=>f.length===4&&f.forEach((a,j)=>{const b=f[(j+1)%4]; if(!ar&&Math.abs(V[a][0]-V[b][0])<1e-6&&Math.abs(V[a][2]-V[b][2])<1e-6&&V[a][0]<-0.4&&V[a][2]<-0.4) ar=[a,b];}));
  C.edicion.elegir('arista',[ar]); document.getElementById('crEdCorte').value='0.5';
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true})); await new Promise(r=>setTimeout(r,150));
  return {f:C.piezas()[0].poligonos.length, nuevas:C.edicion.estado().aristas.length}`);
ok(r.f > 11 && r.nuevas >= 4, 'Ctrl+R hace el corte en bucle y deja elegido el anillo nuevo', r);
await foto('creador-bisel-corte');

// ── mover exacto y medida exacta ──
r = await js(C + `const p=C.piezas()[0]; const i=p.poligonos.findIndex(f=>f.every(k=>p.vertices[k][1]>0.49));
  C.edicion.elegir('cara',[i]); const antes=C.piezas()[0].tamano[1];
  document.getElementById('crEdMy').value='0.25'; document.querySelector('[data-ed=mover]').click(); await new Promise(r=>setTimeout(r,100));
  const tras=C.piezas()[0].tamano[1];
  const campo=document.querySelector('[data-ed-medida="0"]'); campo.value='0.6'; campo.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,100));
  return {antes, tras, txt:document.getElementById('crEdDatos').textContent}`);
ok(Math.abs(r.tras - r.antes - 0.25) < 1e-3 && /0,6 ×/.test(r.txt), 'mover lo elegido 0,25 m exactos y dejar la cara en 0,6 m de ancho', r);

// ── simetría ──
r = await js(C + `document.querySelector('[data-ed=sim-x]').click(); await new Promise(r=>setTimeout(r,100)); const p=C.piezas()[0];
  return {sim:p.simetria, ancho:p.tamano[0], todosPos:p.vertices.every(v=>v[0]>=-1e-9)}`);
ok(r.sim === 'x' && r.todosPos && Math.abs(r.ancho - 1) < 1e-3, 'simetría X: se edita la mitad positiva y mide lo mismo', r);
r = await js(C + `const p=C.piezas()[0]; const i=p.poligonos.findIndex(f=>f.every(k=>p.vertices[k][0]>0.49));
  C.edicion.elegir('cara',[i]); document.getElementById('crEdExt').value='0.2'; document.dispatchEvent(new KeyboardEvent('keydown',{key:'e',bubbles:true}));
  await new Promise(r=>setTimeout(r,100)); const q=C.piezas()[0]; return {ancho:q.tamano[0], cx:q.centro[0]}`);
ok(Math.abs(r.ancho - 1.4) < 1e-3 && Math.abs(r.cx) < 1e-3, 'con simetría, extruir +X crece igual a los dos lados', r);
await foto('creador-simetria');
r = await js(C + `document.querySelector('[data-ed=aplicar-sim]').click(); await new Promise(r=>setTimeout(r,100)); const p=C.piezas()[0]; return {sim:p.simetria||'', minx:Math.min(...p.vertices.map(v=>v[0]))}`);
ok(r.sim === '' && r.minx < -0.49, 'aplicar la simetría la vuelve malla entera', r);

// ── deshacer dentro del modo edición y salir con Tab ──
r = await js(C + `document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true})); await new Promise(r=>setTimeout(r,100));
  const a=C.piezas()[0].simetria; document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true})); await new Promise(r=>setTimeout(r,100));
  return {sim:a, activo:C.edicion.estado().activo, props:!!document.querySelector('[data-a=editar-malla]')}`);
ok(r.sim === 'x' && !r.activo && r.props, 'Ctrl+Z deshace «aplicar simetría» y Tab sale del modo edición', r);

// ── guardar en la biblioteca: el servidor acepta la malla ──
r = await js(`const C=window.__creador; const res=await fetch('/api/biblioteca/modelos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Malla de prueba',piezas:C.piezas()})});
  const j=await res.json(); return {st:res.status, err:j.error, forma:j.piezas&&j.piezas[0].forma, sim:j.piezas&&j.piezas[0].simetria, mini:!!(j.asset&&j.asset.mini)}`);
ok(r.st === 200 && r.forma === 'malla' && r.sim === 'x' && r.mini, 'guardar: el servidor acepta la malla editada (con simetría) y hace su miniatura', r);

// ── unir y separar ──
r = await js(C + `C.cargar([{forma:'caja',centro:[0,0.5,0],tamano:[1,1,1],color:'#c8a273'},{forma:'cilindro',centro:[2,0.5,0],tamano:[0.6,1,0.6],color:'#5577aa',detalle:'basico'}]);
  C.seleccionar([0,1]); document.querySelector('[data-a=unir]').click(); await new Promise(r=>setTimeout(r,150));
  const u=C.piezas(); const n1=u.length, f1=u[0].forma, ancho=u[0].tamano[0];
  document.querySelector('[data-a=separar-partes]').click(); await new Promise(r=>setTimeout(r,150));
  return {n1, f1, ancho, n2:C.piezas().length, c2:C.piezas()[1].centro}`);
ok(r.n1 === 1 && r.f1 === 'malla' && Math.abs(r.ancho - 2.8) < 1e-2 && r.n2 === 2 && Math.abs(r.c2[0] - 2) < 1e-2, 'unir dos piezas en una malla y separarlas otra vez en su sitio', r);

// ── piezas reutilizables ──
r = await js(C + `C.cargar([{forma:'caja',nombre:'Marco',centro:[0,0.75,0],tamano:[1.2,1.5,0.1],color:'#6b4a2f'},{forma:'caja',nombre:'Vidrio',centro:[0,0.75,0],tamano:[1,1.3,0.12],color:'#a8c8e0',opacidad:0.4}]);
  C.seleccionar([0,1]); document.querySelector('#crProps [data-a=pieza-guardar]').click(); await new Promise(r=>setTimeout(r,200));
  const d=document.getElementById('crPiezaDlg'); d.querySelector('[name=nombre]').value='Ventana del creador'; d.querySelector('[name=categoria]').value='ventanas';
  d.querySelector('button[value=si]').click(); for(let i=0;i<40&&!C.piezas()[0].pieza;i++) await new Promise(r=>setTimeout(r,150));
  return {enlace:C.piezas().map(p=>p.pieza)}`);
ok(r.enlace.every(e => e && e.v === 1) && r.enlace[0].ins === r.enlace[1].ins, 'guardar lo elegido como pieza: queda como copia enlazada (v1)', r);
const pzId = r.enlace[0].id;
r = await js(`const r=await fetch('/api/piezas/${pzId}'); const j=await r.json(); return {n:j.n_partes, mini:(j.miniatura||'').slice(0,22), cat:j.categoria, y:j.contenido.partes[0].centro[1]}`);
ok(r.n === 2 && r.mini === 'data:image/png;base64,' && r.cat === 'ventanas' && Math.abs(r.y - 0.75) < 1e-3, 'la pieza guarda sus partes relativas a la base y la foto del creador', r);
await js(`document.querySelector('[data-pestana=piezas]').click(); return 1`);
r = await hasta(`return document.querySelector('[data-pieza-lib="${pzId}"]') ? 1 : 0`, 8000) || await js(`window.__creador.piezasCr.refrescar(); await new Promise(r=>setTimeout(r,800)); return !!document.querySelector('[data-pieza-lib="${pzId}"]')`);
ok(r, 'sale en la pestaña Piezas');
r = await js(C + `document.querySelector('[data-pieza-lib="${pzId}"]').click(); for(let i=0;i<40&&C.piezas().length<4;i++) await new Promise(r=>setTimeout(r,150));
  const ps=C.piezas(); return {n:ps.length, ins:[...new Set(ps.map(p=>p.pieza&&p.pieza.ins))].length, x:ps[2]&&ps[2].centro[0]}`);
ok(r.n === 4 && r.ins === 2 && r.x > 1, 'insertar la pieza: otra copia enlazada al lado del modelo', r);
await foto('creador-piezas');
// versión nueva desde fuera (p. ej. otra pestaña) → aviso → actualizar copias
await js(`await fetch('/api/piezas/${pzId}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({contenido:{partes:[{forma:'caja',nombre:'Marco',centro:[0,0.8,0],tamano:[1.4,1.6,0.1],color:'#222222'}]}})}); return 1`);
r = await js(C + `await C.piezasCr.revisar(); return !!document.getElementById('crAvisoPiezas')`);
ok(r, 'al haber versión nueva sale el aviso «Actualizar copias»');
await foto('creador-aviso-version');
r = await js(C + `document.querySelector('#crAvisoPiezas [data-a=piezas-actualizar]').click(); for(let i=0;i<40&&C.piezas().length!==2;i++) await new Promise(r=>setTimeout(r,150));
  const ps=C.piezas(); return {n:ps.length, v:ps.map(p=>p.pieza&&p.pieza.v), col:ps.map(p=>p.color), xs:ps.map(p=>p.centro[0])}`);
ok(r.n === 2 && r.v.every(v => v === 2) && r.col.every(c => c === '#222222') && Math.abs(r.xs[0]) < 1e-3 && r.xs[1] > 1, 'actualizar: cada copia pasa a la versión 2 en su sitio', r);
// guardar cambios desde una copia
r = await js(C + `window.confirm=()=>true; const ps=C.piezas(); const i=ps.findIndex(p=>p.centro[0]>1); C.seleccionar([i]);
  ps[i].color='#aa3333'; document.querySelector('[data-a=pieza-guardar-cambios]').click();
  for(let k=0;k<40&&C.piezas()[i].pieza.v!==3;k++) await new Promise(r=>setTimeout(r,150));
  const j=await (await fetch('/api/piezas/${pzId}')).json(); return {v:j.version, col:j.contenido.partes[0].color, x:j.contenido.partes[0].centro[0], local:C.piezas()[i].pieza.v}`);
ok(r.v === 3 && r.col === '#aa3333' && Math.abs(r.x) < 1e-3 && r.local === 3, '«Guardar cambios en la pieza» desde una copia: versión 3 (relativa a su base)', r);
r = await js(C + `await C.piezasCr.revisar(); return !!document.getElementById('crAvisoPiezas')`);
ok(r, 'la otra copia (v2) avisa de la versión 3');
r = await js(C + `const i=C.piezas().findIndex(p=>p.pieza.v===3); C.seleccionar([i]); document.querySelector('[data-a=pieza-desenlazar]').click(); await new Promise(r=>setTimeout(r,100)); return C.piezas().filter(p=>!p.pieza).length`);
ok(r === 1, 'desenlazar una copia');

await N.fin();
