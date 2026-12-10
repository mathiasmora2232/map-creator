/* Piezas reutilizables en el editor del mapa (Firefox sin ventana). Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_piezas_nav.mjs http://127.0.0.1:18100 [carpeta para las capturas]
   - Guardar una pared con su puerta y una farola como pieza (miniatura, partes aproximadas); quedan como copia enlazada.
   - Insertarla con un clic de verdad, girada 90°: la puerta apunta a la pared nueva y todo queda en un grupo.
   - Versión nueva desde otra pestaña → aviso → «Actualizar copias»: cada copia en su sitio y con su giro.
   - «Guardar cambios en la pieza» desde una copia girada (vuelve a ejes de la pieza), desenlazar.
   - Una pieza hecha en el creador (solo partes) entra como modelo GLB. Y la sección «Piezas» del panel (búsqueda, publicar). */
import { abrir, fotoEscena } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18100', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-piezas-');
const { js, ok, dormir } = N;
const SUF = String(Date.now());
const ruta = (n) => (dest ? dest + '/' : '') + n;
const pid = await N.cuentaYMapa('Piezas');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!window.OOPiezas`), 'carga el módulo de piezas');
const C = (o) => js(`return await OOAsistente.herramientas.construir(${JSON.stringify(o)})`);

const r0 = await C({ paredes: [{ x1: -2, z1: 0, x2: 2, z2: 0, alto: 2.6 }] });
await dormir(500);
const muro = r0.ids[0].slice(1);
await C({ puertas: [{ pared: 'n' + muro, u: 0 }] });
await js(`const A=OOEditor.api, id=A.nuevoId(); const it=A.itemPorId('farola'); A.guardar([{id, data:A.docNuevo(id,it.tipo,Object.assign({},it.datos,{x:1.5,y:0,z:1.2}))}]); return id`);
await dormir(800);
const sel = await js(`const A=OOEditor.api; const ks=[...OOEditor.nuevos().values()].map(o=>'n'+o.id); A.seleccionar(ks); return ks.length`);
ok(sel === 3, 'pared, puerta y farola elegidas', sel);

// ── guardar como pieza ──
const g = await js(`const p=await OOPiezas.guardarSeleccion({nombre:'Pared con puerta y farola', categoria:'muros', etiquetas:'prueba', sinPreguntar:true});
  await new Promise(r=>setTimeout(r,600));
  const enl=[...OOEditor.nuevos().values()].map(o=>o.props&&o.props.pieza);
  return {id:p&&p.id, n:p&&p.n_objetos, partes:p&&p.contenido.partes.length, mini:(p&&p.miniatura||'').slice(0,22), enl, objs:p&&p.contenido.objetos.map(o=>({t:o.tipo, muro:o.datos.muro, x:o.datos.x, y:o.datos.y, id:o.id}))}`);
ok(g.id && g.n === 3 && g.partes >= 3 && g.mini === 'data:image/png;base64,', 'guardar la selección como pieza (3 objetos, partes aproximadas y miniatura)', g);
ok(g.objs && g.objs.find(o => o.t === 'puerta')?.muro === g.objs.find(o => o.t !== 'puerta' && !/poste|farola/.test(o.t))?.id, 'la puerta sigue apuntando a su pared dentro de la pieza', g.objs);
ok(g.enl.every(e => e && e.id === g.id && e.v === 1) && new Set(g.enl.map(e => e.ins)).size === 1, 'lo elegido queda como copia enlazada (v1)', g.enl);

// ── insertar con un clic, girada 90° ──
await js(`__editor.mirar([12,0,0],[22,18,22]); __editor.ponerHerramienta('pieza',{forzar:true}); await new Promise(r=>setTimeout(r,500));
  document.querySelector('[data-pz-id="${g.id}"]').click(); await new Promise(r=>setTimeout(r,500));
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true})); return 1`);
await dormir(300);
const clic = (p) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  const ev=(t)=>el.dispatchEvent(new PointerEvent(t,{clientX:q.x,clientY:q.y,button:0,buttons:t==='pointerup'?0:1,pointerId:1,pointerType:'mouse',bubbles:true}));
  ev('pointermove'); ev('pointerdown'); await new Promise(r=>setTimeout(r,30)); ev('pointerup'); await new Promise(r=>setTimeout(r,900)); return q`);
await clic([12, 0, 0]);
const ins = await js(`const todos=[...OOEditor.nuevos().values()]; const nuevos=todos.filter(o=>o.props&&o.props.pieza&&Math.abs(o.datos.x-12)<4);
  const pared=nuevos.find(o=>OOEditor.api.tipoBase(o.tipo)==='muro'), puerta=nuevos.find(o=>OOEditor.api.tipoBase(o.tipo)==='puerta');
  const grupos=[...OOEditor.api.efectivos('grupos').values()].filter(x=>x&&x.pieza==='${g.id}');
  return {n:nuevos.length, giro:pared&&pared.datos.giroY, px:pared&&pared.datos.x, pz:pared&&pared.datos.z, puertaMuro:puerta&&puerta.datos.muro, paredId:pared&&pared.id, grupo:grupos.length&&grupos[0].miembros.length, o:nuevos[0]&&nuevos[0].props.pieza.o}`);
ok(ins.n === 3 && Math.abs(Math.abs(ins.giro) - 90) < 0.5, 'insertar con un clic: 3 objetos, girados 90° con R', ins);
ok(ins.puertaMuro === ins.paredId, 'la puerta de la copia apunta a la pared nueva', ins);
ok(ins.grupo === 3, 'la copia queda agrupada (un clic la coge entera)', ins);
await js(`__editor.ponerHerramienta('sel'); return 1`);
const fotoIns = await fotoEscena(N, ruta('editor-piezas-insertada'), [6, 1, 0], [6, 14, 18]);

// ── versión nueva y actualizar copias ──
const farAntes = await js(`return [...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&/poste|farola/.test(o.tipo)).map(o=>({x:o.datos.x, z:o.datos.z, g:o.props.pieza.o[3]}))`);
await js(`const p=await OOPiezas.completa('${g.id}',true); const c=JSON.parse(JSON.stringify(p.contenido));
  const far=c.objetos.find(o=>/poste|farola/.test(o.tipo)); far.datos.x+=0.8;
  await fetch('/api/piezas/${g.id}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({contenido:c})}); return 1`);
const pend = await js(`const p=await OOPiezas.revisar(); return {n:p.length, aviso:!!document.getElementById('ooAvisoPiezas')}`);
ok(pend.n === 1 && pend.aviso, 'versión nueva: sale el aviso «Actualizar copias»', pend);
await N.foto(ruta('editor-piezas-aviso'));
const act = await js(`document.querySelector('#ooAvisoPiezas [data-pz-act]').click(); for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,200)); if(!document.getElementById('ooAvisoPiezas')) break; }
  await new Promise(r=>setTimeout(r,800));
  const objs=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza);
  const far=objs.filter(o=>/poste|farola/.test(o.tipo)).map(o=>({x:o.datos.x, z:o.datos.z, v:o.props.pieza.v}));
  return {n:objs.length, vs:[...new Set(objs.map(o=>o.props.pieza.v))], far}`);
// copia original en (cx, 0, cz) sin giro: farola de x 1.5 → 2.3 ; copia girada 90° en (12,0,0): farola local (dx, dz) → (dz, -dx)
ok(act.n === 6 && act.vs.length === 1 && act.vs[0] === 2, 'actualizar: las dos copias pasan a la versión 2', act);
// la farola se movió +0,8 m en x de la pieza: en la copia sin giro es +0,8 en x; en la girada 90°, −0,8 en z
const sinGiro = farAntes.find(f => !f.g), girada = farAntes.find(f => f.g);
ok(act.far.some(f => Math.abs(f.x - sinGiro.x - 0.8) < 0.02 && Math.abs(f.z - sinGiro.z) < 0.02) && act.far.some(f => Math.abs(f.x - girada.x) < 0.02 && Math.abs(f.z - girada.z + 0.8) < 0.02),
  'cada copia en su sitio y con su giro (la farola se movió 0,8 m en ejes de la pieza)', { farAntes, despues: act.far });

// ── guardar cambios desde la copia girada ──
const gc = await js(`const A=OOEditor.api; const objs=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&Math.abs(o.datos.x-12)<4);
  const far=objs.find(o=>/poste|farola/.test(o.tipo)); A.seleccionar(objs.map(o=>'n'+o.id));
  const antes={x:far.datos.x,z:far.datos.z,o:far.props.pieza.o}; const o2=Object.assign({},far,{datos:Object.assign({},far.datos,{z:far.datos.z-0.5})}); A.guardar([A.docActualizado(o2)]); await new Promise(r=>setTimeout(r,400)); const tras=OOEditor.nuevos().get(far.id).datos.z;
  setTimeout(()=>document.querySelector('[data-a="m-si"]')?.click(),300);
  const nueva=await OOPiezas.guardarCambios(); await new Promise(r=>setTimeout(r,600));
  const f=nueva&&nueva.contenido.objetos.find(o=>/poste|farola/.test(o.tipo));
  return {antes, tras, v:nueva&&nueva.version, fx:f&&f.datos.x, fz:f&&f.datos.z, locales:[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&Math.abs(o.datos.x-12)<4).map(o=>o.props.pieza.v)}`);
// la copia está girada 90°: mover −0,5 en z del mundo es +0,5 en x de la pieza
ok(gc.v === 3 && Math.abs(gc.fx - (-(gc.antes.z - gc.antes.o[2]) + 0.5)) < 0.02 && Math.abs(gc.fz - (gc.antes.x - gc.antes.o[0])) < 0.02 && gc.locales.every(v => v === 3), '«Guardar cambios en la pieza» desde una copia girada vuelve a ejes de la pieza (v3)', gc);
const des = await js(`const objs=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&Math.abs(o.datos.x-12)<4); OOEditor.api.seleccionar(objs.map(o=>'n'+o.id));
  OOPiezas.desenlazar(); await new Promise(r=>setTimeout(r,500)); return [...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza).length`);
ok(des === 3, 'desenlazar la copia: solo quedan enlazados los 3 de la original', des);

// ── pieza del creador (solo partes) → modelo GLB en el mapa ──
const pm = await js(`const r=await fetch('/api/piezas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Banco del creador ${SUF}',origen:'modelo',categoria:'muebles',contenido:{partes:[{forma:'caja',centro:[0,0.45,0],tamano:[1.6,0.08,0.45],color:'#8a5a34'},{forma:'caja',centro:[-0.7,0.22,0],tamano:[0.08,0.45,0.4],color:'#333333'},{forma:'caja',centro:[0.7,0.22,0],tamano:[0.08,0.45,0.4],color:'#333333'}]}})});
  const p=await r.json(); const pz=await OOPiezas.completa(p.id); const ids=await OOPiezas.insertar(pz,-8,0,6,0); await new Promise(r=>setTimeout(r,800));
  const o=OOEditor.nuevos().get(ids[0]); return {tipo:o&&o.tipo, enl:o&&o.props.pieza&&o.props.pieza.id===p.id, sx:o&&o.datos.sx}`);
ok(pm.tipo && /^(asset|modelo):/.test(pm.tipo) && pm.enl && Math.abs(pm.sx - 1.6) < 0.05, 'una pieza del creador entra como modelo GLB, enlazada', pm);
await fotoEscena(N, ruta('editor-piezas-banco'), [-8, 0.3, 6], [-6, 2.5, 9]);

// ── el asistente las usa y las crea (mismas herramientas que le da el servidor; aquí sin Claude) ──
const ia = await js(`const H=OOAsistente&&OOAsistente.herramientas; if(!H||!H.buscar_piezas) return {sin:true};
  const b=await H.buscar_piezas({texto:'${SUF}'}); const pid=b.piezas[0]&&b.piezas[0].id;
  const r=await H.insertar_pieza({pieza:pid, x:-8, z:-6, giro:0}); await new Promise(r=>setTimeout(r,800));
  const it=OOEditor.api.itemPorId('farola'); const id=OOEditor.api.nuevoId(); OOEditor.api.guardar([{id, data:OOEditor.api.docNuevo(id,it.tipo,Object.assign({},it.datos,{x:-14,y:0,z:-6}))}]);
  await new Promise(r=>setTimeout(r,400));
  const g=await H.guardar_pieza({ids:['n'+id], nombre:'Farola IA ${SUF}', categoria:'exterior', etiquetas:['luz']});
  const b2=await H.buscar_piezas({texto:'Farola IA ${SUF}'});
  let err=''; try{ await H.guardar_pieza({ids:['nnoexiste'], nombre:'x'}); }catch(e){ err=e.message }
  return {total:b.total, ins:r.ids.length, como:r.como, g:g.id, priv:g.privada, enc:b2.total, enl:!!OOEditor.nuevos().get(id).props.pieza, err}`);
ok(!ia.sin && ia.total >= 1 && ia.ins === 1 && ia.g && ia.priv && ia.enc === 1 && ia.enl && /ids/.test(ia.err),
  'asistente: buscar_piezas, insertar_pieza y guardar_pieza (privada, queda enlazada; ids malos dan un error claro)', ia);

// ── creador: el asistente inserta y guarda piezas por el mismo camino que la pestaña Piezas ──
await N.ir('/creador');
const cr = await N.hasta(`if(!window.__creador||!__creador.piezasCr) return 0; const C=__creador;
  C.cargar([{forma:'caja',centro:[0,0.5,0],tamano:[1,1,1],color:'#888888'}],{reiniciar:true});
  const b=await (await fetch('/api/piezas?q=${SUF}')).json(); const banco=b.piezas.find(p=>p.origen==='modelo');
  const r=await C.piezasCr.insertarEn(banco.id,[2,0,0]); const n1=C.piezas().length;
  const p=await C.piezasCr.guardarIndices([0],{nombre:'Cubo IA ${SUF}',categoria:'general',etiquetas:''});
  return {idx:r.indices, n1, enl:C.piezas()[0].pieza&&C.piezas()[0].pieza.id===p.id, x:C.piezas()[1].centro[0]}`, 20000);
ok(cr && cr.idx.join() === '1,2,3' && cr.n1 === 4 && cr.enl && Math.abs(cr.x - 2) < 0.01, 'creador: insertar en un sitio y guardar partes como pieza (para el asistente)', cr);

// ── panel → Piezas ──
await N.ir('/app#piezas');
await N.hasta(`const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar'); if(b){b.click(); return 1} return 0`, 4000);
const pan = await N.hasta(`return document.querySelectorAll('[data-pieza-tarjeta]').length >= 2 ? document.querySelectorAll('[data-pieza-tarjeta]').length : 0`, 15000);
ok(pan >= 2, 'el panel tiene la sección Piezas con miniaturas', pan);
const bus = await js(`const i=document.querySelector('#pzBuscar'); i.value='Banco del creador ${SUF}'; i.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,700));
  return [...document.querySelectorAll('[data-pieza-tarjeta]')].map(x=>x.textContent.trim().slice(0,30))`);
ok(bus.length === 1 && /Banco/.test(bus[0]), 'buscar en el panel', bus);
await N.foto(ruta('panel-piezas'));
const pub = await js(`document.querySelector('[data-pieza-tarjeta] [data-pz-publicar]').click(); await new Promise(r=>setTimeout(r,400));
  document.querySelector('dialog[open] [value=si], dialog[open] [data-si]')?.click(); await new Promise(r=>setTimeout(r,900));
  const j=await (await fetch('/api/piezas?q=${SUF}')).json(); return j.piezas[0].publicada`);
ok(pub === true, 'publicar desde el panel (con confirmación)', pub);

console.log('capturas:', fotoIns.replace(/[^/]+$/, ''));
await N.fin();
