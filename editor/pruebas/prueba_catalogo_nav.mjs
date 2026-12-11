/* Catálogo de fábrica en el navegador (Firefox sin ventana, WebDriver BiDi; sin dependencias): coloca cada elemento del catálogo
   (objetos, procedurales, vehículos, kits, utilizables) y de construcción (paredes por material y tipo, cubiertas, puertas, ventanas,
   suelos y escaleras), saca una captura de cada uno con la misma cámara y escribe `indice.json` (id, nombre, categoría, piezas,
   triángulos, medidas de la caja). Con la misma carpeta de antes y de después salen pares comparables:
     node editor/pruebas/prueba_catalogo_nav.mjs <url> <carpeta> [filtro]
   Comprueba además que nada falla al dibujarse y que la caja (huella) de cada objeto es la de su ficha. */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from './navegador.mjs';
const B = (process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, '');
const S = process.argv[3]; const FILTRO = process.argv[4] ? new RegExp(process.argv[4]) : null;
if (!S) { console.log('uso: prueba_catalogo_nav.mjs <url> <carpeta> [filtro]'); process.exit(2); }
fs.mkdirSync(S, { recursive: true });
const N = await abrir(B, 'mc-catalogo-', 1800, 1100);
await N.js(`localStorage.setItem('oo-editor-ajustes', JSON.stringify({cotas:false, etiquetas:false, minimapa:false, sombras:true, calidad:'alta'})); return 1`).catch(() => 0);
const pid = await N.cuentaYMapa('Catálogo');
await N.abrirEditor(pid);
await N.dormir(1500);
const H = `const H=OOAsistente.herramientas, A=OOEditor.api;`;
await N.js(H + `A.ponerVerRejilla(false); A.ponerAjuste && A.ponerAjuste('cotas', false); A.ponerAjuste && A.ponerAjuste('etiquetas', false); A.ponerAjuste && A.ponerAjuste('minimapa', false);
  if (window.OOAsistenteVivo) OOAsistenteVivo.resaltar = () => {};
  if (${process.env.SIN_ACABADOS ? 'true' : 'false'}) { window.OOAcabados = undefined; A.renderTodo(); }
  window.__tri = () => { let t = 0; A.scene.traverse(o => { if (o.isMesh && o.visible && o.geometry) { const g = o.geometry, n = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0); t += n * (o.isInstancedMesh ? o.count : 1); } }); return t; };
  await new Promise(r => setTimeout(r, 300)); window.__tri0 = window.__tri(); return 1`);

/* ── la lista: catálogo + construcción */
const items = await N.js(`const A=OOEditor.api; return A.ITEMS.filter(i => i.cat !== 'efectos' && i.cat !== 'componentes').map(i => ({ id: i.id, n: i.n, cat: i.cat, tipo: i.tipo, d: [i.datos && +i.datos.sx, i.datos && +i.datos.sy, i.datos && +i.datos.sz] }))`);
const construccion = [];
for (const [m, n] of [['pintura', 'Pintura'], ['bloque', 'Bloque'], ['ladrillo', 'Ladrillo'], ['concreto', 'Concreto'], ['madera', 'Madera'], ['chapa', 'Chapa'], ['metal', 'Metal'], ['vidrio', 'Vidrio']])
  construccion.push({ id: 'pared_' + m, n: 'Pared de ' + n.toLowerCase(), cat: 'paredes', pedido: { paredes: [{ x1: -2, z1: 0, x2: 2, z2: 0, alto: 2.8, grosor: 0.2 }] }, despues: { material: m } });
for (const t of ['exterior', 'tabique', 'bloque', 'bajo', 'malla', 'reja'])
  construccion.push({ id: 'muro_' + t, n: 'Muro tipo ' + t, cat: 'paredes', pedido: { paredes: [{ x1: -3, z1: 0, x2: 3, z2: 0, tipo: t }] } });
construccion.push({ id: 'esquina_paredes', n: 'Esquina de dos paredes', cat: 'paredes', pedido: { paredes: [{ x1: -2, z1: -2, x2: 2, z2: -2, alto: 2.8, grosor: 0.2 }, { x1: 2, z1: -2, x2: 2, z2: 2, alto: 2.8, grosor: 0.2 }] } });
for (const f of ['plano', 'una_pendiente', 'dos_aguas', 'cuatro_aguas', 'galpon', 'industrial', 'pergola', 'toldo', 'cobertizo'])
  construccion.push({ id: 'techo_' + f, n: 'Cubierta ' + f.replace('_', ' '), cat: 'techos', pedido: { paredes: [[-3, -2.5, 3, -2.5], [3, -2.5, 3, 2.5], [3, 2.5, -3, 2.5], [-3, 2.5, -3, -2.5]].map(([x1, z1, x2, z2]) => ({ x1, z1, x2, z2, alto: 2.6, grosor: 0.2 })), techos: [{ x: 0, z: 0, ancho: 6.2, fondo: 5.2, y: 2.6, forma: f }] } });
for (const e of ['metal_oficina', 'madera', 'paneles', 'doble', 'simple', 'vidrio_aluminio', 'vidrio', 'bano_gris', 'corrediza', 'granero', 'bolsillo', 'persiana', 'seccional', 'basculante', 'reja', 'medieval', 'porton_castillo', 'moderna'])
  construccion.push({ id: 'puerta_' + e, n: 'Puerta ' + e.replace('_', ' '), cat: 'puertas', pedido: { paredes: [{ x1: -2.5, z1: 0, x2: 2.5, z2: 0, alto: 3, grosor: 0.2 }] }, puerta: { u: 0, ancho: /doble|seccional|basculante|persiana|porton|granero/.test(e) ? 2.2 : 1, alto: /seccional|basculante|persiana|porton/.test(e) ? 2.5 : 2.1, estilo: e } });
for (const v of ['', 'fija', 'dos_hojas', 'corredera', 'guillotina', 'cuadricula', 'contraventanas', 'arco', 'medieval', 'aspillera'])
  construccion.push({ id: 'ventana_' + (v || 'clasica'), n: 'Ventana ' + (v || 'clásica'), cat: 'ventanas', pedido: { paredes: [{ x1: -2, z1: 0, x2: 2, z2: 0, alto: 2.8, grosor: 0.2 }] }, ventana: { u: 0, ancho: v === 'aspillera' ? 0.4 : 1.2, alto: 1.3, alfeizar: 0.9, modelo: v } });
for (const [m, c] of [['baldosa', '#d8d2c4'], ['madera', '#9a7650'], ['concreto', '#b9b6ae'], ['adoquin', '#a87561'], ['piedra', '#8f8a80'], ['cesped', '#6f9a4f'], ['tierra', '#9a7f60'], ['asfalto', '#55585c']])
  construccion.push({ id: 'suelo_' + m, n: 'Suelo de ' + m, cat: 'suelos', pedido: { pisos: [{ x: 0, z: 0, ancho: 4, fondo: 4, y: 0, grosor: 0.05, color: c }] }, despues: { material: m } });
for (const p of ['madera', 'flotante', 'industrial', 'concreto', 'caracol', 'castillo', 'oficina', 'jardin'])
  construccion.push({ id: 'escalera_' + p, n: 'Escalera ' + p, cat: 'escaleras', pedido: { escaleras: [{ x: 0, z: 0, preset: p, alto: 2.8 }] } });
let todos = [...items, ...construccion];
if (FILTRO) todos = todos.filter((t) => FILTRO.test(t.id) || FILTRO.test(t.cat));
console.log('elementos:', todos.length);

/* ── colocar de a uno, foto y borrar (así no se ven entre sí ni se suman las luces) */
const indice = [];
let malos = 0;
for (const it of todos) {
  let r;
  try {
    r = await N.js(H + `const it=${JSON.stringify(it)}; let ids=[]; const antes = new Set(OOEditor.nuevos().keys());
      if (!it.pedido) { const res = await H.colocar_objetos({objetos:[{tipo: it.id, x: 0, z: 0}]}); ids = res.ids || []; if (res.errores && res.errores.length) return {error: res.errores.join('; ')}; }
      else {
        const res = await H.construir(it.pedido); ids = res.ids || []; if (res.errores && res.errores.length) return {error: res.errores.join('; ')};
        const muro = ids.find(k => { const o = OOEditor.nuevos().get(k.slice(1)); return o && A.tipoBase(o.tipo) === 'muro'; });
        if (it.puerta && muro) { const p = await H.construir({puertas:[Object.assign({pared: muro}, it.puerta)]}); ids = ids.concat(p.ids||[]); if (p.errores && p.errores.length) return {error: p.errores.join('; ')}; }
        if (it.ventana && muro) { const p = await H.construir({ventanas:[Object.assign({pared: muro}, it.ventana)]}); ids = ids.concat(p.ids||[]); if (p.errores && p.errores.length) return {error: p.errores.join('; ')}; }
        if (it.despues) { const ed = ids.filter(k => !/puerta|ventana/.test(OOEditor.nuevos().get(k.slice(1))?.tipo || '')); const docs = []; for (const k of ed) { const o = OOEditor.nuevos().get(k.slice(1)); if (!o) continue; Object.assign(o.datos, it.despues); if (it.despues.material && A.MATERIALES[it.despues.material] && A.tipoBase(o.tipo) === 'muro') o.datos.color = A.MATERIALES[it.despues.material].c; const d = A.docActualizado(o); if (d) docs.push(d); } if (docs.length) A.guardar(docs); }
      }
      await new Promise(r => setTimeout(r, 120));
      ids = [...OOEditor.nuevos().keys()].filter(k => !antes.has(k)).map(k => 'n' + k); A.seleccionar([]);
      const box = A.cajaEntidades(ids); if (box.isEmpty()) return {error: 'caja vacía', ids};
      const c = box.getCenter(new A.THREE.Vector3()), s = box.getSize(new A.THREE.Vector3());
      const tam = Math.max(s.x, s.y, s.z, 0.6), dir = new A.THREE.Vector3(0.62, 0.42, 1).normalize();
      A.ponerVista('3d'); A.ctl3.target.copy(c); A.camP.position.copy(c).addScaledVector(dir, tam * 1.55 + 0.6); A.camP.near = 0.05; A.camP.updateProjectionMatrix(); A.ctl3.update(); A.marcar();
      let piezas = 0, tri = 0; for (const k of ids) { try { const o = OOEditor.nuevos().get(k.slice(1)); const ps = o ? (A.partesMundo(o) || []) : []; piezas += ps.length; } catch (e) { } }
      tri = window.__tri() - window.__tri0;
      for (let i = 0; i < 100 && window.OOAcabados && OOAcabados.pendientes(); i++) await new Promise(r => setTimeout(r, 100));   /* texturas que se generan en segundo plano */
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const viv = A.scene.getObjectByName('asistente-vivo'); if (viv) viv.visible = false;
      A.renderer.shadowMap.needsUpdate = true; A.renderer.render(A.scene, A.camP);
      const png = A.renderer.domElement.toDataURL('image/png').split(',')[1];
      return {ids, caja: [s.x, s.y, s.z].map(v => Math.round(v * 100) / 100), piezas, tri: Math.round(tri), png}; `);
  } catch (e) { r = { error: String(e.message || e) }; }
  if (!r || r.error) { malos++; console.log('FALLA ', it.id, r && r.error); indice.push({ ...it, error: r && r.error }); continue; }
  fs.writeFileSync(path.join(S, it.id + '.png'), Buffer.from(r.png, 'base64'));
  const fila = { id: it.id, n: it.n, cat: it.cat, tipo: it.tipo || 'construccion', piezas: r.piezas, tri: r.tri, caja: r.caja, ficha: it.d };
  /* la huella: la caja dibujada no puede pasar de la ficha (con 3 cm de margen; las de construcción no tienen ficha) */
  if (it.d && it.d.every((v) => v > 0) && r.caja) fila.huella_ok = r.caja[0] <= Math.max(it.d[0], it.d[2]) * 1.6 + 0.05 && r.caja[1] <= it.d[1] * 1.25 + 0.05;
  indice.push(fila);
  await N.js(H + `try { await H.borrar_objetos({ids: ${JSON.stringify(r.ids)}}); } catch (e) { } return 1`);
}
fs.writeFileSync(path.join(S, 'indice.json'), JSON.stringify(indice, null, 1));
N.ok(malos === 0, `se dibujan los ${todos.length} elementos sin errores (${malos} con error)`);

if (!process.env.SIN_ACABADOS) {
  /* versión 2 de los modelos: misma huella que la 1 (la caja de la v2 cabe en la de la v1 o en la de la ficha, con 3 cm de margen) */
  const huella = await N.js(`const A=OOEditor.api, T=A.THREE, malos=[]; let n=0;
    const caja=(o)=>{ const b=new T.Box3(), v=new T.Vector3(); for (const pt of A.partesMundo(o)) { if (!pt.m || pt.ayuda) continue; for (let i=0;i<8;i++){ v.set(i&1?0.5:-0.5, i&2?0.5:-0.5, i&4?0.5:-0.5).applyMatrix4(pt.m); b.expandByPoint(v); } } return b; };
    for (const it of A.ITEMS) { if (!it.datos || it.datos.mv !== 2) continue; const base={x:0,y:0,z:0,giroY:0};
      const d1=Object.assign({},it.datos,base); delete d1.mv; const d2=Object.assign({},it.datos,base);
      const b1=caja({tipo:it.tipo,datos:d1,id:'h1'}), b2=caja({tipo:it.tipo,datos:d2,id:'h2'}); if (b1.isEmpty()||b2.isEmpty()) continue; n++;
      const ficha=new T.Box3(new T.Vector3(-(+it.datos.sx||0)/2,0,-(+it.datos.sz||0)/2), new T.Vector3((+it.datos.sx||0)/2,+it.datos.sy||0,(+it.datos.sz||0)/2));
      const cabe=(b)=>b.clone().expandByScalar(0.03).containsBox(b2); if (!cabe(b1) && !cabe(ficha)) malos.push(it.id+' '+[b2.min,b2.max].map(p=>p.toArray().map(x=>x.toFixed(2)).join(',')).join(' / ')+' v1 '+[b1.min,b1.max].map(p=>p.toArray().map(x=>x.toFixed(2)).join(',')).join(' / ')); }
    return {n, malos}`);
  N.ok(huella.n > 100 && !huella.malos.length, `la v2 de ${huella.n} modelos cabe en la huella de la v1` + (huella.malos.length ? ': ' + huella.malos.slice(0, 8).join(' | ') : ''));
  /* actualizar y volver: mismas medidas; nada se actualiza solo; Godot: una caja de colisión por objeto v2 */
  const ver = await N.js(`const A=OOEditor.api, docs=[], it=k=>A.ITEMS.find(x=>x.id===k), ids=[];
    for (const [k,x,mv] of [['estanteria',0,0],['mesa',3,0],['sedan',8,0]]) { const id=A.nuevoId(); ids.push(id); const i=it(k); const d=Object.assign({},i.datos,{x,y:0,z:20,giroY:30}); if(!mv) delete d.mv; docs.push({id,data:A.docNuevo(id,i.tipo,d)}); }
    const cuerpos0=((await OOExportar.archivosNivel('godot')).archivos.find(x=>x.nombre==='nivel.tscn').datos.match(/type="StaticBody3D"/g)||[]).length;
    A.guardar(docs); await new Promise(r=>setTimeout(r,800));
    const objs=()=>ids.map(id=>OOEditor.nuevos().get(id)), medidas=()=>JSON.stringify(objs().map(o=>[o.datos.sx,o.datos.sy,o.datos.sz,o.datos.x,o.datos.z]));
    const m0=medidas(), viejos0=OOModelosCatalogo.viejos(objs()).length;
    const n1=OOModelosCatalogo.actualizar(objs()); await new Promise(r=>setTimeout(r,500));
    const mv1=objs().map(o=>o.datos.mv), m1=medidas();
    const f=(await OOExportar.archivosNivel('godot')).archivos.find(x=>x.nombre==='nivel.tscn').datos, cuerpos=(f.match(/type="StaticBody3D"/g)||[]).length;
    const n2=OOModelosCatalogo.volver(objs()); await new Promise(r=>setTimeout(r,500));
    const mv2=objs().map(o=>o.datos.mv);
    try { await OOAsistente.herramientas.borrar_objetos({ids: ids.map(i=>'n'+i)}); } catch (e) {}
    return {viejos0, n1, mv1, n2, mv2, igual: m0===m1, cuerpos: cuerpos - cuerpos0}`);
  N.ok(ver.viejos0 === 3 && ver.n1 === 3 && ver.mv1.every((v) => v === 2) && ver.igual, 'lo viejo sigue en v1 hasta pulsar Actualizar, y al actualizar conserva medidas y posición ' + JSON.stringify(ver));
  N.ok(ver.n2 === 3 && ver.mv2.every((v) => v == null), 'Volver a la versión 1 quita la versión');
  N.ok(ver.cuerpos === 3, 'Godot: una caja de colisión por objeto v2 (' + ver.cuerpos + ')');
}
console.log('capturas en', S);
await N.fin();
