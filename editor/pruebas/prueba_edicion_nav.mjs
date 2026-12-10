/* Edición directa en el editor del mapa (docs/AUDITORIA_EDICION.md), Firefox sin ventana. Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_edicion_nav.mjs http://127.0.0.1:18100 [carpeta para las capturas]
   a) 3 objetos: tirar de la cara derecha con el ratón (el lado izquierdo no se mueve), escribir «+20» y Enter; Alt desde el centro;
      el campo «Tamaño por lado» con ancla; una losa con textura se elige con un clic.
   b) un rectángulo pasa a polígono: punto nuevo con doble clic en un lado, se mueve solo ese punto, Supr lo quita, estrella y redondeo.
   c/d) copias de una pieza: una con cambio local no se pisa al actualizar; revertir; desvincular.
   e) 15 acciones mezcladas (grupos, puntos, escalar, mover) y se deshacen todas: el mapa vuelve a como estaba.
   f) objetos de capas distintas: material a la vez. Y entrar a un grupo con doble clic, editar una pieza y salir. */
import { abrir, fotoEscena } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18100', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-edicion-');
const { js, ok, dormir } = N;
const ruta = (n) => (dest ? dest + '/' : '') + n;
const pid = await N.cuentaYMapa('Edicion');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!window.OOEdicion`), 'carga el módulo de edición');

/* ratón de verdad sobre el lienzo (eventos de puntero en coordenadas de pantalla) */
const raton = (tipo, p, mods = {}) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  el.dispatchEvent(new PointerEvent('${tipo}',{clientX:q.x,clientY:q.y,button:0,buttons:${tipo === 'pointerup' ? 0 : 1},pointerId:1,pointerType:'mouse',bubbles:true,altKey:${!!mods.alt},shiftKey:${!!mods.shift},ctrlKey:${!!mods.ctrl}}));
  ${tipo === 'dblclick' ? `el.dispatchEvent(new MouseEvent('dblclick',{clientX:q.x,clientY:q.y,button:0,bubbles:true}));` : ''} return 1`);
const arrastrar = async (de, a, mods = {}, pasos = 6) => {
  await raton('pointermove', de, mods); await raton('pointerdown', de, mods);
  for (let i = 1; i <= pasos; i++) await raton('pointermove', de.map((v, j) => v + (a[j] - v) * i / pasos), mods);
  await raton('pointerup', a, mods); await dormir(350);
};
const clic = async (p, mods = {}) => { await raton('pointermove', p, mods); await raton('pointerdown', p, mods); await raton('pointerup', p, mods); await dormir(300); };
const dobleClic = async (p) => { await js(`const q=__editor.proyectar(${JSON.stringify(p)}); OOEditor.api.dom.dispatchEvent(new MouseEvent('dblclick',{clientX:q.x,clientY:q.y,button:0,bubbles:true})); return 1`); await dormir(400); };
const tecla = (key, mods = {}) => js(`window.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,altKey:${!!mods.alt},shiftKey:${!!mods.shift},ctrlKey:${!!mods.ctrl}})); return 1`);
const escribir = async (t) => { for (const c of t) await tecla(c); };
const nuevo = (tipoItem, datos) => js(`const A=OOEditor.api, it=A.itemPorId(${JSON.stringify(tipoItem)}), id=A.nuevoId();
  A.guardar([{id, data:A.docNuevo(id,it.tipo,Object.assign({},it.datos,${JSON.stringify(datos)}))}]); await new Promise(r=>setTimeout(r,250)); return 'n'+id`);
const caja = () => js(`const c=OOEdicion.cajaSel(); return c.mundo||c`);
const d = (k) => js(`return OOEditor.nuevos().get(${JSON.stringify(k)}.slice(1)).datos`);
const huella = () => js(`const o=[...OOEditor.nuevos().values()].map(o=>[o.id,o.tipo,JSON.stringify(o.datos)]).sort(); const g=[...OOEditor.api.efectivos('grupos').entries()].filter(([k,v])=>v).map(([k,v])=>k+':'+(v.miembros||[]).join(',')).sort(); return JSON.stringify([o,g])`);

/* ── a) tres objetos, alargar solo el lado derecho ── */
const c1 = await nuevo('est_fundacion', { x: -6, y: 0, z: 0, sx: 4, sz: 4, sy: 0.4, elevacion: 0.4 });
const c2 = await nuevo('est_fundacion', { x: 0, y: 0, z: 0, sx: 4, sz: 4, sy: 0.4, elevacion: 0.4 });
const c3 = await nuevo('est_fundacion', { x: 6, y: 0, z: 0, sx: 4, sz: 4, sy: 0.4, elevacion: 0.4 });
await js(`__editor.mirar([0,0,0],[0,26,30]); return 1`); await dormir(500);
await clic([-6, 0.4, 0]);
ok(await js(`return OOEditor.api.sel.length===1 && OOEditor.api.sel[0]==='${c1}'`), 'una losa con textura se elige con un clic (antes el rayo la atravesaba)', await js(`return OOEditor.api.sel`));
await js(`OOEditor.api.seleccionar(['${c1}','${c2}','${c3}']); OOEditor.api.ponerGizmo('scale'); await new Promise(r=>setTimeout(r,300)); return 1`);
const asas = await js(`return OOEdicion.asas()`);
ok(asas.filter(a => a.tipo === 'cara').length === 6 && asas.filter(a => a.tipo === 'esquina').length === 4, 'modo Escalar: 6 asas en las caras y 4 en las esquinas', asas.length);
await N.foto(ruta('despues-caja-escalar'));
const k0 = await caja(); const der = asas.find(a => a.tipo === 'cara' && a.eje === 'x' && a.sg > 0);
await arrastrar(der.pos, [der.pos[0] + 5, der.pos[1], der.pos[2]]);
const k1 = await caja();
ok(Math.abs(k1.mn[0] - k0.mn[0]) < 0.01 && Math.abs(k1.mx[0] - (k0.mx[0] + 5)) < 0.3, 'tirar de la cara derecha: crece a la derecha y el lado izquierdo no se mueve', { k0, k1 });
await escribir('+20'); await tecla('Enter'); await dormir(300);
const k2 = await caja();
ok(Math.abs(k2.mn[0] - k0.mn[0]) < 0.01 && Math.abs((k2.mx[0] - k2.mn[0]) - (k1.mx[0] - k1.mn[0] + 20)) < 0.02, 'escribir «+20» y Enter: 20 m más por la derecha, exactos', { k1, k2 });
const ds = await js(`return ['${c1}','${c2}','${c3}'].map(k=>OOEditor.nuevos().get(k.slice(1)).datos).map(d=>[d.x,d.sx])`);
ok(ds[0][1] > 4 && ds[2][0] > 6, 'los tres crecen y se reparten (escala de la selección entera)', ds);
await N.foto(ruta('despues-escalar-mas20'));
await js(`OOEditor.api.hacerDeshacer(); OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,300)); return 1`);
const k3 = await caja();
ok(Math.abs(k3.mx[0] - k0.mx[0]) < 0.01, 'deshacer dos veces: vuelve al tamaño de antes', { k0, k3 });
// Alt: desde el centro
const asas2 = await js(`return OOEdicion.asas()`); const der2 = asas2.find(a => a.tipo === 'cara' && a.eje === 'x' && a.sg > 0);
await arrastrar(der2.pos, [der2.pos[0] + 2, der2.pos[1], der2.pos[2]], { alt: true });
const k4 = await caja();
ok(Math.abs((k4.mn[0] + k4.mx[0]) / 2 - (k0.mn[0] + k0.mx[0]) / 2) < 0.05 && k4.mx[0] - k0.mx[0] > 1.5, 'con Alt crece desde el centro (los dos lados)', { k0, k4 });
await js(`OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,300)); return 1`);
// campo exacto con ancla derecha: el lado derecho queda fijo
await js(`OOEditor.api.renderPanel(); await new Promise(r=>setTimeout(r,200)); const s=document.querySelector('[data-edan="x"]'); s.value='max'; s.dispatchEvent(new Event('change',{bubbles:true}));
  const i=document.querySelector('[data-edt="x"]'); i.value='30'; i.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,300)); return 1`);
const k5 = await caja();
ok(Math.abs(k5.mx[0] - k0.mx[0]) < 0.01 && Math.abs(k5.mx[0] - k5.mn[0] - 30) < 0.01, 'panel «Tamaño por lado»: ancho 30 con el lado derecho fijo', k5);

/* ── un solo objeto girado: los ejes son los suyos ── */
const g1 = await nuevo('est_fundacion', { x: 0, y: 0, z: 14, sx: 6, sz: 3, sy: 0.5, elevacion: 0.5, giroY: 30 });
await js(`OOEditor.api.seleccionar(['${g1}']); await new Promise(r=>setTimeout(r,300)); return 1`);
await js(`OOEdicion.exacto('x', 4, 'min', true); return 1`);
const dg = await d(g1);
ok(Math.abs(dg.sx - 10) < 0.01 && Math.abs(dg.sz - 3) < 0.01 && Math.abs(dg.giroY - 30) < 0.01, 'un objeto girado crece en su propio eje (+4 m de largo, mismo giro)', dg);

/* ── b) rectángulo → polígono de 5 puntos, mover solo el nuevo ── */
const f1 = await nuevo('est_fundacion', { x: 0, y: 0, z: -14, sx: 8, sz: 6, sy: 0.3, elevacion: 0.3 });
await js(`__editor.mirar([0,0,-14],[0,22,8]); OOEditor.api.ponerGizmo('translate'); OOEditor.api.seleccionar(['${f1}']); await new Promise(r=>setTimeout(r,400)); return 1`);
await N.foto(ruta('antes-losa-rectangulo'));
await tecla('Tab'); await dormir(300);
ok(await js(`return OOEdicion.modo()==='puntos' && OOEdicion.puntos().length===4`), 'Tab: modo Editar puntos; la plataforma rectangular pasa a polígono de 4 puntos', await js(`return [OOEdicion.modo(), OOEdicion.puntos()]`));
ok((await d(f1)).forma === 'poligono', 'la plataforma queda con forma polígono');
await dobleClic([0, 0.31, -17]);   // lado de delante (z = -17)
const p5 = await js(`return OOEdicion.puntos()`);
ok(p5.length === 5, 'doble clic en un lado: punto nuevo (5 puntos)', p5);
const nuevoI = p5.findIndex(p => Math.abs(p[1] + 17) < 0.05 && Math.abs(p[0]) < 1);
const antes5 = p5.map(p => p.slice());
await arrastrar([p5[nuevoI][0], 0.31, p5[nuevoI][1]], [p5[nuevoI][0], 0.31, -20]);
const p5b = await js(`return OOEdicion.puntos()`);
ok(Math.abs(p5b[nuevoI][1] + 20) < 0.15 && p5b.every((p, i) => i === nuevoI || (Math.abs(p[0] - antes5[i][0]) < 0.01 && Math.abs(p[1] - antes5[i][1]) < 0.01)), 'se mueve solo el punto nuevo (los otros 4 quietos)', { antes5, p5b });
await N.foto(ruta('despues-losa-5-puntos'));
await fotoEscena(N, ruta('despues-losa-5-puntos-escena'), [0, 0, -15], [0, 16, -2]);
await js(`OOEdicion.elegirPunto(${nuevoI}); return 1`); await tecla('Delete'); await dormir(250);
ok((await js(`return OOEdicion.puntos().length`)) === 4, 'Supr quita el punto elegido');
await js(`document.querySelector('[data-edp="puntas"]').value='5'; document.querySelector('[data-edf="estrella"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok((await js(`return OOEdicion.puntos().length`)) === 10, 'forma paramétrica: estrella de 5 puntas (10 puntos)');
await N.foto(ruta('despues-estrella'));
await js(`document.querySelector('[data-edp="ancho"]').value='8'; document.querySelector('[data-edp="fondo"]').value='6'; document.querySelector('[data-edf="rectangulo"]').click(); await new Promise(r=>setTimeout(r,200)); document.querySelector('[data-edp="radio"]').value='1'; document.querySelector('[data-edf="redondear"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok((await js(`return OOEdicion.puntos().length`)) === 20, 'rectángulo con esquinas redondeadas (4 × 5 puntos)');
// un lado entero
const pr = await js(`return OOEdicion.puntos()`);
await js(`document.querySelector('[data-edp="ancho"]').value='8'; document.querySelector('[data-edp="fondo"]').value='6'; document.querySelector('[data-edf="rectangulo"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
const rect = await js(`return OOEdicion.puntos()`);
const lado = await js(`return OOEdicion.asas().find(a=>a.tipo==='arista' && Math.abs(a.pos[0]-4)<0.1)`);
await arrastrar(lado.pos, [lado.pos[0] + 2, lado.pos[1], lado.pos[2]]);
const rect2 = await js(`return OOEdicion.puntos()`);
ok(rect2.filter(p => Math.abs(p[0] - 6) < 0.1).length === 2 && rect2.filter(p => Math.abs(p[0] + 4) < 0.1).length === 2, 'arrastrar un lado mueve sus dos puntos (8 → 10 m de ancho)', { rect, rect2, pr: pr.length });
await tecla('Escape'); await dormir(200);
ok(await js(`return OOEdicion.modo()!=='puntos'`), 'Esc sale del modo Editar puntos');
// escalar un polígono por un lado (suelos y plataformas con puntos)
await js(`OOEditor.api.ponerGizmo('scale'); await new Promise(r=>setTimeout(r,200)); return 1`);
const kp0 = await caja(); await js(`OOEdicion.exacto('x', 20, 'min', true); return 1`); const kp1 = await caja();
ok(Math.abs(kp1.mn[0] - kp0.mn[0]) < 0.01 && Math.abs(kp1.mx[0] - kp0.mx[0] - 20) < 0.02, 'un polígono también crece solo por un lado (+20 m)', { kp0, kp1 });
await js(`OOEditor.api.ponerGizmo('translate'); return 1`);

/* ── cualquier caja pasa a polígono: una pieza del mapa original (el suelo de la plantilla, 60 × 40) ── */
const cv = await js(`const A=OOEditor.api; A.seleccionar(['p0']); await new Promise(r=>setTimeout(r,200)); if(!OOEdicion.convertible('p0')) return {no:true};
  const k=OOEdicion.convertir('p0'); await new Promise(r=>setTimeout(r,400)); const o=OOEditor.nuevos().get(k.slice(1));
  const r={tipo:A.tipoBase(o.tipo), forma:o.datos.forma, sx:o.datos.sx, sz:o.datos.sz, alto:o.datos.elevacion, modo:OOEdicion.modo(), borrada:!A.existe('p0')||A.P[0].del};
  OOEdicion.salirPuntos(); A.hacerDeshacer(); await new Promise(r=>setTimeout(r,400)); r.vuelve=!A.P[0].del && !OOEditor.nuevos().get(k.slice(1)); return r`);
ok(cv.tipo === 'fundacion' && cv.forma === 'poligono' && Math.abs(cv.sx - 60) < 0.01 && Math.abs(cv.sz - 40) < 0.01 && cv.modo === 'puntos' && cv.borrada && cv.vuelve, 'convertir una caja del mapa original en polígono (misma huella, a Editar puntos) y deshacerlo en un paso', cv);

/* ── suelo de una habitación con paredes: Editar puntos mueve la esquina y las paredes la siguen ── */
const r = await js(`return await OOAsistente.herramientas.construir({paredes:[{x1:14,z1:-4,x2:20,z2:-4},{x1:20,z1:-4,x2:20,z2:2},{x1:20,z1:2,x2:14,z2:2},{x1:14,z1:2,x2:14,z2:-4}]})`);
await dormir(800);
const hab = await js(`const h=[...OOEditor.nuevos().values()].find(o=>OOEditor.api.tipoBase(o.tipo)==='habitacion'); return h&&'n'+h.id`);
if (hab) {
  await js(`OOEditor.api.seleccionar(['${hab}']); await new Promise(r=>setTimeout(r,200)); OOEdicion.entrarPuntos(); return 1`);
  const ph = await js(`return OOEdicion.puntos()`); const i = ph.findIndex(p => Math.abs(p[0] - 20) < 0.2 && Math.abs(p[1] - 2) < 0.2);
  await js(`OOEdicion.moverPunto(${i}, [22, 3]); await new Promise(r=>setTimeout(r,500)); return 1`);
  const muros = await js(`return [...OOEditor.nuevos().values()].filter(o=>OOEditor.api.tipoBase(o.tipo)==='muro').map(o=>({x:o.datos.x,z:o.datos.z,sx:o.datos.sx}))`);
  ok(muros.some(m => m.sx > 6.2), 'mover la esquina del suelo de una habitación estira sus paredes', muros);
  await tecla('Escape');
} else ok(false, 'se creó la habitación de prueba', r);

/* ── grupos: entrar con doble clic, editar una pieza, salir; desagrupar y deshacer ── */
const a1 = await nuevo('est_fundacion', { x: -14, y: 0, z: 10, sx: 2, sz: 2, sy: 1, elevacion: 1 });
const a2 = await nuevo('est_fundacion', { x: -10, y: 0, z: 10, sx: 2, sz: 2, sy: 1, elevacion: 1 });
await js(`__editor.mirar([-12,0,10],[-12,14,22]); OOEditor.api.seleccionar(['${a1}','${a2}']); OOEditor.api.agrupar(); await new Promise(r=>setTimeout(r,400)); OOEditor.api.seleccionar([]); await new Promise(r=>setTimeout(r,300)); return 1`);
await clic([-14, 1, 10]);
ok((await js(`return OOEditor.api.sel.length`)) === 2, 'agrupado: un clic coge el grupo entero');
await dobleClic([-14, 1, 10]);
ok(await js(`return OOEdicion.modo()==='grupo'`), 'doble clic: dentro del grupo (aviso arriba)');
await N.foto(ruta('despues-dentro-grupo'));
await clic([-14, 1, 10]);
ok(await js(`return OOEditor.api.sel.length===1 && OOEditor.api.sel[0]==='${a1}'`), 'dentro del grupo un clic elige una sola pieza', await js(`return OOEditor.api.sel`));
await js(`OOEditor.api.ponerGizmo('scale'); await new Promise(r=>setTimeout(r,200)); OOEdicion.exacto('y', 3, 'min'); OOEditor.api.ponerGizmo('translate'); return 1`);
ok(Math.abs((await d(a1)).elevacion - 3) < 0.01 && Math.abs((await d(a2)).elevacion - 1) < 0.01, 'se edita solo esa pieza (alto 3 m), la otra sigue igual');
await tecla('Escape'); await dormir(200);
ok(await js(`return OOEdicion.modo()!=='grupo' && OOEditor.api.sel.length===2 && !!OOEditor.api.grupoDe('${a1}')`), 'Esc sale del grupo: sigue entero y elegido');
await js(`OOEditor.api.desagrupar(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(await js(`return !OOEditor.api.grupoDe('${a1}')`), 'desagrupar');
await js(`OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(await js(`return !!OOEditor.api.grupoDe('${a1}')`), 'Ctrl+Z vuelve a juntar el grupo (antes no se podía deshacer)');

/* ── f) capas distintas: material a la vez ── */
await js(`const A=OOEditor.api; const ds=[A.docActualizado(OOEditor.nuevos().get('${a1}'.slice(1)),{capa:'Muros'}), A.docActualizado(OOEditor.nuevos().get('${c3}'.slice(1)),{capa:'Suelos'})]; A.guardar(ds); await new Promise(r=>setTimeout(r,300));
  A.seleccionar(['${a1}','${c3}','${f1}']); await new Promise(r=>setTimeout(r,300)); A.renderPanel(); await new Promise(r=>setTimeout(r,200)); return 1`);
const mats = await js(`const s=document.querySelector('[data-msv="t:material"]'); return s?[...s.options].map(o=>o.value).filter(Boolean).slice(0,40):null`);
ok(mats && mats.length > 3, 'panel de varios: material para todo lo elegido (cualquier tipo)', mats);
const mat = mats && (mats.includes('piedra') ? 'piedra' : mats[1]);
await js(`const s=document.querySelector('[data-msv="t:material"]'); s.value='${mat}'; s.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,400)); return 1`);
const capas = await js(`return ['${a1}','${c3}','${f1}'].map(k=>{const o=OOEditor.nuevos().get(k.slice(1)); return [OOEditor.api.capaDeNuevo(o), o.datos.material]})`);
ok(new Set(capas.map(c => c[0])).size === 3 && capas.every(c => c[1] === mat), 'tres objetos de capas distintas con el mismo material en un paso', capas);
ok(await js(`return !!document.querySelector('[data-ms="aislar"]') && !!document.querySelector('[data-ms="ocultar"]')`), 'botones Aislar y Ocultar a la vista en el panel de varios');
await js(`document.querySelector('[data-ms="aislar"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(await js(`return !OOEditor.api.seleccionable('${c1}') && OOEditor.api.seleccionable('${a1}')`), 'aislar: lo demás no se puede elegir');
await js(`OOProductividad.aislar(null); await new Promise(r=>setTimeout(r,200)); return 1`);

/* ── c/d) pieza con 10 copias más la original: una con cambio local, otra movida entera ── */
const pc = await js(`const A=OOEditor.api, w=(ms)=>new Promise(r=>setTimeout(r,ms||250)), it=A.itemPorId('est_fundacion'), ks=[];
  for (const [x,e] of [[30,0.5],[32,1.5]]) { const id=A.nuevoId(); ks.push('n'+id); A.guardar([{id, data:A.docNuevo(id,it.tipo,Object.assign({},it.datos,{x,y:0,z:30,sx:1.5,sz:1.5,sy:e,elevacion:e}))}]); }
  await w(); const pz=await OOPiezas.guardarSeleccion({nombre:'Torre ${Date.now()}', sinPreguntar:true, keys:ks}); await w();
  const copias=[]; for (let i=0;i<10;i++){ const ids=await OOPiezas.insertar(await OOPiezas.completa(pz.id), 40+i*4, 0, 30, 0); copias.push(ids.map(x=>'n'+x)); await w(80); }
  await w(400);
  const ins=(k)=>OOEditor.nuevos().get(k.slice(1)).props.pieza.ins;
  // cambio local en la copia 3: la torre alta pasa a 4 m
  const o3=OOEditor.nuevos().get(copias[3][1].slice(1)); A.guardar([A.docActualizado(o3,{datos:Object.assign({},o3.datos,{elevacion:4,sy:4})})]); await w();
  return {pz:pz.id, copias, local3:OOPiezas.conCambios(ins(copias[3][0])), local5:OOPiezas.conCambios(ins(copias[5][0])), local0:OOPiezas.conCambios(ins(copias[0][0]))}`);
ok(pc.local3 === true && pc.local0 === false, 'la copia cambiada a mano queda marcada con cambios locales; las otras no', pc);
// mover la copia 5 entera con el gizmo (estado) — no es un cambio local
await js(`const A=OOEditor.api; const ks=${JSON.stringify(pc.copias[5])}; const docs=ks.map(k=>{const o=OOEditor.nuevos().get(k.slice(1)); return A.docActualizado(o,{datos:Object.assign({},o.datos,{z:o.datos.z+6})})}); A.guardar(docs); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(await js(`return !OOPiezas.conCambios(OOEditor.nuevos().get('${pc.copias[5][0]}'.slice(1)).props.pieza.ins)`), 'mover una copia entera no cuenta como cambio local');
// versión nueva de la pieza desde «otra pestaña»: la torre baja pasa a 1 m
await js(`const p=await (await fetch('/api/piezas/${pc.pz}')).json(); p.contenido.objetos.forEach(o=>{ if (o.datos.elevacion<1) { o.datos.elevacion=1; o.datos.sy=1; } });
  const r=await fetch('/api/piezas/${pc.pz}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({contenido:p.contenido})}); return r.status`);
const act = await js(`const n=await OOPiezas.actualizar('${pc.pz}'); await new Promise(r=>setTimeout(r,500));
  const todas=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&o.props.pieza.id==='${pc.pz}');
  const porIns={}; for (const o of todas){ (porIns[o.props.pieza.ins]=porIns[o.props.pieza.ins]||[]).push(o); }
  const c3=OOEditor.nuevos().get('${pc.copias[3][1]}'.slice(1));
  return {n, saltadas:OOPiezas.saltadas, copias:Object.keys(porIns).length, v:Object.values(porIns).map(l=>l[0].props.pieza.v), c3:c3&&[c3.props.pieza.v,c3.datos.elevacion],
    c5:Object.values(porIns).filter(l=>l.some(o=>Math.abs(o.datos.z-36)<0.01)).map(l=>l.map(o=>[o.datos.x,o.datos.z,o.datos.elevacion]))}`);
ok(act.n === 10 && act.saltadas === 1 && act.c3 && act.c3[1] === 4 && act.v.filter(v => v === 2).length === 10, 'actualizar: 10 copias a la versión nueva y la que tiene un cambio local no se toca', act);
ok(act.c5.length === 1 && act.c5[0].every(o => Math.abs(o[1] - 36) < 0.01) && act.c5[0].some(o => o[2] === 1), 'la copia movida se actualiza donde está (no vuelve a su sitio de antes)', act.c5);
// revertir la copia con cambios
await js(`OOEditor.api.seleccionar(${JSON.stringify(pc.copias[3])}); await new Promise(r=>setTimeout(r,200)); OOEditor.api.renderPanel(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(await js(`return !!document.querySelector('[data-pz-local]') && !!document.querySelector('[data-pz-revertir]') && !!document.querySelector('[data-pz-cambios]')`), 'en el panel de la copia: «Con cambios locales», «Revertir a la pieza», «Aplicar al original» y «Desvincular»');
await js(`document.querySelector('[data-pz-revertir]').click(); await new Promise(r=>setTimeout(r,800)); return 1`);
const rev = await js(`const l=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&o.props.pieza.id==='${pc.pz}'&&Math.abs(o.datos.x-52)<2.5); return l.map(o=>[o.props.pieza.v,o.datos.elevacion])`);
ok(rev.length === 2 && rev.every(r => r[0] === 2) && rev.some(r => r[1] === 1) && !rev.some(r => r[1] === 4), 'revertir: la copia vuelve a ser igual que la pieza (versión 2)', rev);
// d) desvincular una copia y cambiarla: las otras y la pieza no cambian
const dv = await js(`const A=OOEditor.api; const l=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&o.props.pieza.id==='${pc.pz}'&&Math.abs(o.datos.x-48)<2.5);
  A.seleccionar(l.map(o=>'n'+o.id)); await new Promise(r=>setTimeout(r,200)); OOPiezas.desenlazar(); await new Promise(r=>setTimeout(r,300));
  const o=OOEditor.nuevos().get(l[0].id); A.guardar([A.docActualizado(o,{datos:Object.assign({},o.datos,{elevacion:7,sy:7})})]); await new Promise(r=>setTimeout(r,300));
  const otras=[...OOEditor.nuevos().values()].filter(o=>o.props&&o.props.pieza&&o.props.pieza.id==='${pc.pz}');
  const p=await (await fetch('/api/piezas/${pc.pz}')).json();
  return {enl:!!OOEditor.nuevos().get(l[0].id).props.pieza, grupo:!!A.grupoDe('n'+l[0].id), otras7:otras.filter(o=>o.datos.elevacion===7).length, v:p.version, siete:p.contenido.objetos.some(o=>o.datos.elevacion===7)}`);
ok(!dv.enl && dv.grupo && dv.otras7 === 0 && dv.v === 2 && !dv.siete, 'desvincular: la copia sigue agrupada, se cambia sola y ni las otras ni la pieza cambian', dv);

/* ── e) 15 acciones mezcladas y deshacerlas todas ── */
const h0 = await huella();
const pasos0 = await js(`return OOEditor.api.pasosDeshacer.length`);
await js(`const A=OOEditor.api, S=(k)=>A.seleccionar(k), w=()=>new Promise(r=>setTimeout(r,250));
  S(['${c1}','${c2}']); A.ponerGizmo('scale'); await w(); OOEdicion.exacto('x', 6, 'min', true); await w();          // 1 escalar por un lado
  OOEdicion.exacto('z', 3, 'max', true); await w();                                                                  // 2
  A.agrupar(); await w();                                                                                            // 3 agrupar
  S(['${c3}']); await w(); OOEdicion.escalar([1.5,1,1],[-1,-1,0]); await w();                                         // 4
  A.ponerGizmo('translate'); S(['${f1}']); await w(); OOEdicion.entrarPuntos(); await w();
  OOEdicion.insertarPunto(0, 0.5); await w();                                                                        // 5 punto nuevo
  OOEdicion.moverPunto(1, [1, -19]); await w();                                                                      // 6 mover punto
  OOEdicion.quitarPunto(2); await w();                                                                               // 7 quitar punto
  OOEdicion.forma('poligono', {lados: 7}); await w();                                                                 // 8 forma
  OOEdicion.salirPuntos(); S(['${c1}']); await w(); A.desagrupar(); await w();                                       // 9 desagrupar
  S(['${a1}']); await w(); A.desagrupar(); await w();                                                                // 10 desagrupar el otro grupo
  S(['${a1}','${a2}','${g1}']); await w(); A.agrupar(); await w();                                                   // 11 agrupar
  A.ponerGizmo('scale'); await w(); OOEdicion.exacto('y', 2, 'min', true); await w();                                // 12
  A.ponerGizmo('translate'); S(['${g1}']); await w(); A.duplicar && A.duplicar(); await w();                          // 13 duplicar
  OOSeleccionMultiple.aplicar([OOEditor.nuevos().get('${c2}'.slice(1))], {color:'#ff0000'}, 'color'); await w();      // 14 color
  S(['${f1}']); await w(); OOEdicion.entrarPuntos(); await w(); OOEdicion.forma('estrella', {puntas: 6}); await w(); OOEdicion.salirPuntos(); // 15
  return 1`);
const pasos1 = await js(`return OOEditor.api.pasosDeshacer.length`);
ok(pasos1 - pasos0 >= 15, '15 acciones mezcladas (escalar, grupos, puntos, formas, duplicar, color) quedan en Deshacer', pasos1 - pasos0);
await js(`for (let i=0;i<${pasos1 - pasos0};i++){ OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,120)); } await new Promise(r=>setTimeout(r,500)); return 1`);
const h1 = await huella();
ok(h1 === h0, 'deshacerlas todas: los objetos y los grupos vuelven exactamente a como estaban', h1 === h0 ? '' : { antes: h0.slice(0, 300), despues: h1.slice(0, 300) });
await js(`for (let i=0;i<${pasos1 - pasos0};i++){ OOEditor.api.hacerRehacer(); await new Promise(r=>setTimeout(r,120)); } await new Promise(r=>setTimeout(r,500)); return 1`);
ok((await js(`return OOEditor.api.pasosDeshacer.length`)) === pasos1, 'y rehacerlas todas');

await N.fin();
