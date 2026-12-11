/* Exportar a Unity una escena parecida al castillo del informe (docs/exportar/INFORME_UNITY_2026-12-09.md) y comprobar cada arreglo
   (docs/exportar/ESTADO_UNITY.md) en el .glb y en el .unitypackage de verdad: assets de la biblioteca hechos con piezas (con textura),
   un enemigo «con barra de vida», un modelo que no existe, paredes con puerta abierta y cerrada, escalera, suelo de adoquín, luz,
   terreno y una llave en una ladera.
   Firefox sin ventana (navegador.mjs). Contra un servidor de PRUEBA:
       node editor/pruebas/prueba_exportar_unity.mjs http://127.0.0.1:8000 [carpeta]
   Deja el .unitypackage y el .glb en la carpeta. */
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-unity-'); const S = process.argv[3] || N.S; fs.mkdirSync(S, { recursive: true });
const { js, hasta, ok, dormir } = N;
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
await N.ir('/entrar');
const pid = await js(J + `await pe('/api/cuenta/registro','POST',{nombre:'Unity',email:'u'+Date.now()+'@prueba.test',clave:'clave-segura-1'});
  await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true}}).catch(()=>0);
  return (await pe('/api/proyectos','POST',{nombre:'Castillo de prueba'})).id`);
/* dos modelos con piezas: un arco con textura de piedra y un zombi con su barra de vida dibujada */
const arco = await js(J + `return (await pe('/api/biblioteca/modelos','POST',{nombre:'Arco de piedra',proyecto:'${pid}',piezas:[
  {nombre:'pilar izquierdo',forma:'caja',tamano:[0.6,3,0.6],posicion:[-1.5,1.5,0],color:'#a0a0a0',textura:{id:'piedra'}},
  {nombre:'pilar derecho',forma:'caja',tamano:[0.6,3,0.6],posicion:[1.5,1.5,0],color:'#a0a0a0',textura:{id:'piedra'}},
  {nombre:'dintel',forma:'caja',tamano:[3.6,0.6,0.6],posicion:[0,3.3,0],color:'#a0a0a0',textura:{id:'piedra'}}]})).proyecto`);
const zombi = await js(J + `return (await pe('/api/biblioteca/modelos','POST',{nombre:'Zombi con barra de vida',proyecto:'${pid}',piezas:[
  {nombre:'cuerpo',forma:'caja',tamano:[0.5,1.2,0.3],posicion:[0,0.9,0],color:'#557744'},
  {nombre:'cabeza',forma:'esfera',tamano:[0.35,0.35,0.35],posicion:[0,1.7,0],color:'#668855'},
  {nombre:'barra de vida',forma:'caja',tamano:[0.8,0.08,0.02],posicion:[0,2.2,0],color:'#ff2020'}]})).proyecto`);
ok(arco && arco.tipo_para_colocar && zombi && zombi.tipo_para_colocar, 'modelos con piezas en el mapa: ' + (arco && arco.tipo_para_colocar) + ', ' + (zombi && zombi.tipo_para_colocar));
const mapa = await js(J + `return (await pe('/api/proyectos/${pid}')).mapa_inicial`);
await N.ir('/editor/?p=' + pid + '&m=' + encodeURIComponent(mapa));
ok(await hasta(`return !!(window.OOEditor&&OOEditor.api&&OOEditor.api.guardar&&window.OOAsistente&&window.OOExportar)`, 60000), 'abre el editor');
await dormir(2000);
await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`);
ok(await hasta(`return window.OOMotor && await OOMotor.listo && OOMotor.activo()`, 20000), 'el motor cargó');
await hasta(`return ['${arco.asset_proyecto}','${zombi.asset_proyecto}'].every(id=>OOEditor.api.efectivos('assets').get(id))`, 15000);
const H = `const H=OOAsistente.herramientas;`;
const terr = await js(H + `try { const r = await H.generar_terreno({estilo:'montanas',semilla:7}); return JSON.stringify(r).slice(0,160); } catch (e) { return 'error: ' + e.message; }`);
ok(!/^error/.test(terr), 'terreno generado: ' + terr);
const ids = await js(H + `const r=await H.colocar_objetos({objetos:[
  {tipo:'${arco.tipo_para_colocar}',x:0,z:-6,nombre:'Arco de entrada al cementerio'},{tipo:'${arco.tipo_para_colocar}',x:6,z:-6},
  {tipo:'${zombi.tipo_para_colocar}',x:2,z:2,nombre:'E2 Zombi – patrulla – vida 120'}]}); return r.ids||r`);
const cons = await js(H + `const r=await H.construir({paredes:[{x1:-5,z1:5,x2:5,z2:5,alto:3},{x1:5,z1:5,x2:5,z2:12,alto:3}],
  puertas:[{pared:0,u:-2,estilo:'medieval',auto:'no'},{pared:0,u:2,estilo:'medieval',auto:'no'}], escaleras:[{x:0,z:9,ancho:1.2,largo:3.5,alto:3,giro:0}]}); return r`);
ok(ids && cons && cons.creados >= 4, 'escena armada: ' + JSON.stringify(cons).slice(0, 100));
/* nombres de juego, una puerta «abierta», un suelo de adoquín, una luz, un modelo que no existe y una llave en la ladera más empinada */
const extra = await js(`const A=OOEditor.api, E=OOEditor; const ns=[...E.nuevos().values()];
  const puertas=ns.filter(o=>A.tipoBase(o.tipo)==='puerta');
  const lista=[];
  const ren=(o,nombre)=>lista.push({id:o.id,data:Object.assign({},A.docNuevo(o.id,o.tipo,o.datos),{props:Object.assign({},o.props||{},{nombre})})});
  ren(puertas[0],'Balcón → Galería de la Capilla (abierta)'); ren(puertas[1],'Capilla → Mazmorra (necesita LLAVE 7)');
  const id1=A.nuevoId()+'s', id2=A.nuevoId()+'f', id3=A.nuevoId()+'l';
  lista.push({id:id1,data:A.docNuevo(id1,'plataforma',{x:-10,y:0.5,z:10,sx:4,sy:0.2,sz:4,material:'adoquin',color:'#8a8580'},{props:{nombre:'Patio empedrado',libre:true}})});
  lista.push({id:id2,data:A.docNuevo(id2,'modelo:as-noexiste0000',{x:9,y:0,z:0,sx:2,sy:3,sz:1},{props:{nombre:'Antepecho gótico'}})});
  const luz=(A.ITEMS||[]).find(i=>/^(luz|lampara|foco|farol)/.test(i.id)&&i.tipo);
  if(luz) lista.push({id:id3,data:A.docNuevo(id3,luz.tipo,Object.assign({},luz.datos,{x:-3,y:0,z:-3}),{props:{nombre:'Farol del patio'}})});
  /* la ladera más empinada cerca del centro */
  let mejor=null; for(let x=-120;x<=120;x+=2) for(let z=-120;z<=120;z+=2){ const h=OOTerreno.alturaEn(x,z), gx=(OOTerreno.alturaEn(x+0.5,z)-OOTerreno.alturaEn(x-0.5,z)), gz=(OOTerreno.alturaEn(x,z+0.5)-OOTerreno.alturaEn(x,z-0.5)); const g=Math.atan(Math.hypot(gx,gz))*180/Math.PI; if(Math.abs(x)<12&&Math.abs(z)<14) continue; if(!mejor||g>mejor.g) mejor={x,z,h,g}; }
  const id4=A.nuevoId()+'k'; lista.push({id:id4,data:A.docNuevo(id4,'${zombi.tipo_para_colocar}',{x:mejor.x,y:mejor.h,z:mejor.z,sx:0.3,sy:0.3,sz:0.3},{props:{nombre:'LLAVE 3'}})});
  A.guardar(lista,{etiqueta:'prueba'}); return {luz:luz&&luz.id, ladera:mejor}`);
ok(extra.ladera && extra.ladera.g > 30, 'llave en una ladera de ' + Math.round(extra.ladera.g) + '° y luz «' + extra.luz + '»');
await dormir(1500);
/* captura de descargas */
await js(`window.__desc=[]; HTMLAnchorElement.prototype.click=function(){ const a=this; fetch(a.href).then(r=>r.arrayBuffer()).then(b=>{ let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768)); window.__desc.push({nombre:a.download,b64:btoa(s)}); }); }; return 1`);
async function exportar(cuerpo) {
  await js(`window.__desc=[]; ${cuerpo}; return 1`);
  const d = await hasta(`return window.__desc.length ? window.__desc[0] : null`, 120000); if (!d) return null;
  const f = path.join(S, d.nombre); fs.writeFileSync(f, Buffer.from(d.b64, 'base64'));
  return { nombre: d.nombre, ruta: f, b: fs.readFileSync(f), pista: await js(`return (document.getElementById('pista')||{}).textContent||''`) };
}
const glb = await exportar(`OOExportar.exportarGLB(null,'')`);
const up = await exportar(`OOExportar.exportarFormato('unitypackage',null,'')`);
ok(glb && up, 'exportó .glb y .unitypackage');

/* ── el .glb ── */
const jl = glb.b.readUInt32LE(12), G = JSON.parse(glb.b.subarray(20, 20 + jl).toString()), BIN = glb.b.subarray(20 + jl + 8);
const nodo = (re) => G.nodes.findIndex((n) => re.test(n.name || ''));
const bajo = (i) => { const out = []; const ir = (k) => { out.push(k); (G.nodes[k].children || []).forEach(ir); }; ir(i); return out; };
const verts = (k) => G.nodes[k].mesh == null ? 0 : G.meshes[G.nodes[k].mesh].primitives.reduce((s, p) => s + G.accessors[p.attributes.POSITION].count, 0);
const nArco = nodo(/^Arco_de_entrada_al_cementerio/);
ok(nArco >= 0 && bajo(nArco).some((k) => verts(k) > 24), 'el arco de la biblioteca sale con su malla real (' + bajo(nArco).map(verts).filter(Boolean).join('+') + ' vértices)');
const falta = nodo(/^Antepecho_gotico/);
ok(falta >= 0 && bajo(falta).every((k) => G.nodes[k].mesh == null) && bajo(falta).some((k) => G.nodes[k].name === 'FALTA_MODELO'), 'el modelo que no existe queda como nodo vacío FALTA_MODELO, no como caja');
ok(/no cargaron Antepecho|no cargaron .*as-noexiste/.test(up.pista) || /no cargaron/.test(up.pista), 'la exportación avisa de los modelos que faltan: «' + up.pista.slice(-150) + '»');
/* colores de vértice del zombi: float y de verdad (no 1/255) */
const zom = nodo(/^E2_Zombi_patrulla_vida_120/);
const prims = bajo(zom).filter((k) => G.nodes[k].mesh != null).flatMap((k) => G.meshes[G.nodes[k].mesh].primitives);
const colOk = prims.every((p) => { const a = p.attributes.COLOR_0 == null ? null : G.accessors[p.attributes.COLOR_0]; if (!a) return true; if (a.componentType !== 5126) return false; const v = G.bufferViews[a.bufferView]; const o = (v.byteOffset || 0) + (a.byteOffset || 0); return BIN.readFloatLE(o + 12) > 0.5 && BIN.readFloatLE(o) > 0.5; });
ok(prims.length && colOk, 'colores de vértice de los modelos en float y con valores de verdad (alfa 1, no 1/255)');
ok(bajo(zom).some((k) => G.nodes[k].name === 'BarraVida'), 'la barra de vida del zombi va en su propio nodo «BarraVida»');
const esc = nodo(/^Escalera_/);
const rampa = bajo(esc).find((k) => G.nodes[k].name === 'Escalera_Colision-colonly');
ok(rampa != null && verts(rampa) >= 6, 'la escalera lleva su rampa de colisión «Escalera_Colision-colonly» (' + (rampa != null ? verts(rampa) : 0) + ' vértices)');
const patio = nodo(/^Patio_empedrado/);
const matPatio = bajo(patio).filter((k) => G.nodes[k].mesh != null).map((k) => G.materials[G.meshes[G.nodes[k].mesh].primitives[0].material]);
ok(matPatio.some((m) => m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture), 'el suelo de adoquín sale con su textura (' + matPatio.map((m) => m && m.name).join(',') + ')');
ok(!G.materials.some((m) => m.extensions && m.extensions.KHR_texture_transform) && !JSON.stringify(G.materials).includes('KHR_texture_transform'), 'la repetición de las texturas va horneada en las UV (sin KHR_texture_transform)');
const raiz = G.nodes[G.scenes[G.scene || 0].nodes[0]];
ok(raiz.extras && raiz.extras.oo_ambiente && raiz.extras.oo_ambiente.direccion, 'el ambiente va en la raíz (oo_ambiente)');
const largo = G.nodes.find((n) => /^R5_|^E2_Zombi/.test(n.name || ''));
ok(largo && largo.extras && largo.extras.oo_nombre === 'E2 Zombi – patrulla – vida 120', 'el nombre completo va en extras.oo_nombre');

/* ── el .unitypackage ── */
const tar = zlib.gunzipSync(up.b), T = []; let q = 0;
while (q + 512 <= tar.length && tar[q]) { const n = tar.subarray(q, q + 100).toString().replace(/\0.*$/s, ''); const sz = parseInt(tar.subarray(q + 124, q + 136).toString().replace(/\0/g, '').trim(), 8); T.push({ n, d: tar.subarray(q + 512, q + 512 + sz) }); q += 512 + Math.ceil(sz / 512) * 512; }
const rutas = T.filter((e) => e.n.endsWith('/pathname')).map((e) => e.d.toString());
const M = JSON.parse(T.find((e) => e.n.endsWith('/asset') && e.d.subarray(0, 11).toString() === '{"version":').d.toString());
fs.writeFileSync(path.join(S, 'mapcreator.json'), JSON.stringify(M, null, 1));
ok(M.version === 2 && /−z/.test(M.ejes), 'manifiesto versión 2 con los ejes explicados');
const mt = M.materiales.find((m) => m.terreno);
ok(mt && mt.nombre === 'Terreno' && /Texturas\/Terreno\.png$/.test(mt.textura) && rutas.some((r) => /Texturas\/Terreno\.png$/.test(r)), 'terreno con su textura horneada (' + (mt && mt.textura) + ')');
ok(M.materiales.filter((m) => m.textura).length >= 3, 'materiales con textura: ' + M.materiales.filter((m) => m.textura).map((m) => m.nombre).join(', '));
const O = (n) => M.objetos.find((o) => o.nombre_completo === n);
const ent = O('Arco de entrada al cementerio'), dArco = JSON.parse(ent.datos).oo_doc.datos;
ok(ent.posicion[0] === dArco.x && ent.posicion[2] === -dArco.z, 'posición en ejes de Unity: x = x del editor, z = −z (el FBX va girado, sin espejo) (' + ent.posicion + ')');
const zo = O('E2 Zombi – patrulla – vida 120');
ok(zo && zo.con_juego && zo.juego.rol === "enemigo" && zo.juego.vida === 120 && zo.juego.comportamiento === "patrulla" && zo.juego.clase === "zombi", 'datos de juego del zombi en campos: ' + JSON.stringify(zo && zo.juego));
const pa = O('Balcón → Galería de la Capilla (abierta)'), pc = O('Capilla → Mazmorra (necesita LLAVE 7)');
ok(pa && pa.juego.rol === 'puerta' && pa.juego.abierta && pa.juego.apertura === 'abierta', 'puerta abierta: apertura «abierta»');
ok(pc && pc.juego.requiere_llave === 7 && pc.juego.apertura === 'llave', 'puerta con llave: requiere_llave 7');
const k3 = O('LLAVE 3');
ok(k3 && k3.juego.rol === 'llave' && k3.juego.llave === 3, 'la llave 3 tiene su rol y su número (pendiente ' + (k3 && k3.pendiente) + '°)');
ok(extra.ladera.g <= 40 || M.avisos.some((a) => /LLAVE 3/.test(a) && /ladera/.test(a)), 'aviso de la llave en la ladera: ' + (M.avisos.find((a) => /LLAVE 3/.test(a)) || '(ladera de ' + Math.round(extra.ladera.g) + '°)'));
ok(M.avisos.some((a) => /FALTA_MODELO/.test(a)), 'aviso de los modelos que faltaron en el manifiesto');
ok(M.solo_colision.some((r) => /Escalera_Colision$/.test(r)) && M.sin_colision.some((r) => /\/Escalera_[^/]+$/.test(r)), 'la rampa queda como colisión invisible y los peldaños sin colisión');
ok(!extra.luz || M.luces.length >= 1, 'luces en el manifiesto: ' + M.luces.length);
ok(M.ambiente && M.ambiente.hay && M.ambiente.direccion.length === 3, 'ambiente: ' + (M.ambiente && M.ambiente.astro) + ' a las ' + (M.ambiente && M.ambiente.hora));
ok(M.prefabs_objetos === false, 'sin un prefab por objeto salvo que se pida');
const cs = T.find((e) => e.n.endsWith('/asset') && e.d.includes('class MapCreatorImportador'));
ok(cs && /BarraVida/.test(cs.d.toString()) && /solo_colision/.test(cs.d.toString()) && /Ambiente\(/.test(cs.d.toString()), 'el importador apaga las barras de vida, usa las rampas y pone el ambiente');
const fbx = T.find((e) => e.n.endsWith('/asset') && e.d.subarray(0, 18).toString() === 'Kaydara FBX Binary');
ok(fbx && fbx.d.includes('BarraVida'), 'el FBX del paquete lleva la barra de vida en su propio nodo «BarraVida»');
/* la llave en la ladera: aviso en la pestaña Juego y «Bajar al punto caminable más cercano» */
const lad = await js(`const o=[...OOEditor.nuevos().values()].find(o=>o.props&&o.props.nombre==='LLAVE 3'); const L=OOLaderas.enLadera(o);
  OOEditor.api.seleccionar(['n'+o.id]); const caja=document.createElement('div'); caja.innerHTML=OOLaderas.avisoHtml(o); document.body.appendChild(caja); const b=caja.querySelector('[data-bajar-caminable]');
  const x0=o.datos.x, z0=o.datos.z; if(b) b.click(); await new Promise(r=>setTimeout(r,600)); caja.remove();
  const o2=OOEditor.nuevos().get(o.id); return {g:L&&L.pendiente, boton:!!b, movido:Math.hypot(o2.datos.x-x0,o2.datos.z-z0), despues:OOLaderas.enLadera(o2)}`);
ok(extra.ladera.g <= 40 || (lad.boton && lad.movido > 0.3 && !lad.despues), 'la llave en la ladera: botón «Bajar al punto caminable» y queda en sitio caminable ' + JSON.stringify(lad));
await N.fin();
