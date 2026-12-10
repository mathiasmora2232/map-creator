/* «Deformar caja» y capas/grupos solos en el editor (mejoras del MCP, puntos 1 y 5), Firefox sin ventana. Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_deformar_nav.mjs http://127.0.0.1:18000 [carpeta para las capturas]
   a) un muro: Tab muestra sus 8 esquinas; arrastrar una arriba con Mayús la sube (datos.deformar, también en Y) y se dibuja como malla
      propia; escribir la posición de otra; «Recto» la quita; Deshacer vuelve atrás. Lo mismo que hace editar_vertices del MCP.
   b) una caja del catálogo deformada se exporta con sus vértices (no como caja).
   c) el construir del asistente del editor pone capas por tipo y deja lo construido en un grupo (un solo paso de Deshacer).
   Caso bueno: un objeto sin deformar sigue en las mallas instanciadas (sin malla propia). */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18000', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-deformar-');
const { js, ok, dormir } = N;
const ruta = (n) => (dest ? dest + '/' : '') + n;
const pid = await N.cuentaYMapa('Deformar');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!window.OODeformar && !!window.OOOrdenar && !!window.OOEdicion`), 'cargan deformar.js y ordenar.js');
await N.hasta(`return window.OOMotor && await OOMotor.listo`, 20000);

const raton = (tipo, p, mods = {}) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  el.dispatchEvent(new PointerEvent('${tipo}',{clientX:q.x,clientY:q.y,button:0,buttons:${tipo === 'pointerup' ? 0 : 1},pointerId:1,pointerType:'mouse',bubbles:true,shiftKey:${!!mods.shift}})); return 1`);
const arrastrar = async (de, a, mods = {}, pasos = 6) => {
  await raton('pointermove', de, mods); await raton('pointerdown', de, mods);
  for (let i = 1; i <= pasos; i++) await raton('pointermove', de.map((v, j) => v + (a[j] - v) * i / pasos), mods);
  await raton('pointerup', a, mods); await dormir(400);
};
const tecla = (key) => js(`window.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true})); return 1`);
const nuevo = (tipoItem, datos) => js(`const A=OOEditor.api, it=A.itemPorId(${JSON.stringify(tipoItem)}) || {tipo:${JSON.stringify(tipoItem)}, datos:{color:'#c8b89a'}}, id=A.nuevoId();
  A.guardar([{id, data:A.docNuevo(id,it.tipo,Object.assign({},it.datos,${JSON.stringify(datos)}))}]); await new Promise(r=>setTimeout(r,300)); return 'n'+id`);
const datos = (k) => js(`return OOEditor.nuevos().get(${JSON.stringify(k)}.slice(1)).datos`);
const mallasPropias = (k) => js(`return (OOEditor.nuevos().get(${JSON.stringify(k)}.slice(1)).formas||[]).length`);
const partesDef = (k) => js(`return (OOEditor.nuevos().get(${JSON.stringify(k)}.slice(1)).partes||[]).filter(p=>p.f==='def').length`);

/* ── a) un muro: Tab, arrastrar una esquina hacia arriba con Mayús ── */
const muro = await nuevo('muro', { x: 0, y: 0, z: 0, sx: 6, sy: 3, sz: 0.3, giroY: 0, x1: -3, z1: 0, x2: 3, z2: 0 });
const caja = await nuevo('caja_madera', { x: 10, y: 0, z: 0, sx: 2, sz: 2, sy: 1 });
await js(`__editor.mirar([0,1.5,0],[6,6,14]); OOEditor.api.seleccionar(['${muro}']); await new Promise(r=>setTimeout(r,300)); return 1`);
ok((await mallasPropias(muro)) === 0 && (await partesDef(muro)) === 0, 'bueno: un muro sin deformar va en las mallas instanciadas');
await tecla('Tab'); await dormir(300);
ok((await js(`return OOEdicion.modo()!=='deformar' && !!(window.OOParedesPuntos && OOParedesPuntos.activo())`)), 'bueno: Tab en un muro sigue siendo «Puntos de pared»');
await tecla('Escape'); await dormir(200);
await js(`OOEditor.api.renderPanel(); await new Promise(r=>setTimeout(r,200)); document.querySelector('[data-edb="deformar"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok((await js(`return OOEdicion.modo()`)) === 'deformar' && !(await js(`return OOParedesPuntos.activo()`)), 'el botón «Deformar caja» del inspector entra en el modo', await js(`return OOEdicion.modo()`));
const es = await js(`return OOEdicion.esquinas()`);
ok(Array.isArray(es) && es.length === 8 && Math.abs(es[7][1] - 3) < 0.01 && Math.abs(es[0][0] + 3) < 0.01, 'sus 8 esquinas en el mundo (la 7 arriba a 3 m)', es);
await N.foto(ruta('deformar-esquinas'));
const p7 = es[7];
await arrastrar(p7, [p7[0], p7[1] + 1.5, p7[2]], { shift: true });
const d1 = await datos(muro);
ok(Array.isArray(d1.deformar) && d1.deformar[7][1] > 1 && Math.abs(d1.deformar[7][0]) < 0.05, 'arrastrar con Mayús sube la esquina 7 (deformar[7].y ≈ +1,5)', d1.deformar);
ok((await partesDef(muro)) > 0 && (await mallasPropias(muro)) > 0, 'el muro deformado se dibuja como malla propia (f: def)');
const alto = await js(`const o=OOEditor.nuevos().get('${muro}'.slice(1)); let y=-1e9; for (const m of o.formas) { m.geometry.computeBoundingBox(); const b=m.geometry.boundingBox.clone().applyMatrix4(m.matrix); y=Math.max(y,b.max.y); } return y`);
ok(alto > 4.2, 'y la malla sube de verdad en esa esquina (' + alto.toFixed(2) + ' m)');
await N.foto(ruta('deformar-muro'));
await js(`OOEdicion.moverEsquina(0, [-3.5, 0, -0.15]); await new Promise(r=>setTimeout(r,300)); return 1`);
const d2 = await datos(muro);
ok(Math.abs(d2.deformar[0][0] + 0.5) < 0.01 && d2.deformar[7][1] > 1, 'escribir la posición de otra esquina (la 0, medio metro afuera) sin perder la primera', d2.deformar);
const pasos = await js(`return OOEditor.api.pasosDeshacer.length`);
await js(`OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(Math.abs(((await datos(muro)).deformar || [[0]])[0][0]) < 0.01, 'Deshacer quita solo el último cambio de esquina');
await js(`OOEditor.api.hacerRehacer(); await new Promise(r=>setTimeout(r,300)); document.querySelector('[data-dfb="recto"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
ok(!(await datos(muro)).deformar && (await partesDef(muro)) === 0, '«Recto» quita la deformación y vuelve a las instancias');
await tecla('Escape'); await dormir(200);
ok((await js(`return OOEdicion.modo()`)) !== 'deformar', 'Esc sale del modo');
ok((await js(`return OOEditor.api.pasosDeshacer.length`)) >= pasos, 'cada cambio es un paso de Deshacer');

/* ── b) una caja deformada sale con sus vértices al exportar ── */
await js(`OOEditor.api.seleccionar(['${caja}']); await new Promise(r=>setTimeout(r,200)); return 1`); await tecla('Tab'); await dormir(300);
ok((await js(`return OOEdicion.modo()`)) === 'deformar', 'Tab en una caja (no muro) entra en «Deformar caja»');
await js(` OOEdicion.moverEsquina(3, [11, 2, -1]); await new Promise(r=>setTimeout(r,300)); OOEdicion.salirDeformar(); return 1`);
const ex = await js(`const o=OOEditor.nuevos().get('${caja}'.slice(1)); const p=(o.partes||[]).find(p=>p.f==='def'); if(!p) return null; const g=p.geo.clone().applyMatrix4(p.mg); g.computeBoundingBox(); return g.boundingBox.max.y`);
ok(ex != null && ex > 1.9, 'la caja deformada tiene su esquina a 2 m (lo que se exporta)', ex);

/* ── c) construir del asistente: capas por tipo y un grupo ── */
const r = await js(`return await OOAsistente.herramientas.construir({paredes:[{x1:20,z1:0,x2:26,z2:0},{x1:26,z1:0,x2:26,z2:4}], pisos:[{x:23,z:2,ancho:6,fondo:4}]})`);
const info = await js(`const A=OOEditor.api, ids=${JSON.stringify((r && r.ids) || [])}; const capas=ids.map(k=>A.capaDeNuevo(OOEditor.nuevos().get(k.slice(1))));
  const g=A.efectivos('grupos').get(${JSON.stringify((r && r.grupo) || '')}); return {capas, grupo: g && g.nombre, miembros: g && g.miembros.length, hay: A.capasLista().some(c=>c.nombre==='Murallas')}`);
ok(r && r.ids && info.capas.every((c) => c === 'Murallas') && info.hay, 'construir del asistente pone paredes y piso en «Murallas» (y crea la capa)', { r, info });
ok(info.grupo === 'Edificio' && info.miembros === r.ids.length, 'y lo deja en un grupo «Edificio» con todo lo construido', info);
await js(`OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,400)); return 1`);
ok(await js(`return !OOEditor.api.efectivos('grupos').get(${JSON.stringify((r && r.grupo) || '')}) && ${JSON.stringify((r && r.ids) || [])}.every(k=>!OOEditor.nuevos().get(k.slice(1)))`),
  'un Deshacer quita lo construido y su grupo a la vez');
ok(await js(`return OOOrdenar.capaDe('luz:farola')==='Luces' && OOOrdenar.capaDe('muro')==='Murallas'`), 'capaDe por tipo (luz → Luces, muro → Murallas)');

await N.fin();
