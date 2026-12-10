/* Utilizables y efectos en el navegador (Firefox sin ventana; docs/DISENO_UTILIZABLES_EFECTOS.md). Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_efectos_nav.mjs http://127.0.0.1:8000 [carpeta para las capturas]
   - Catálogo: categorías Utilizables y Efectos con sus objetos.
   - Asistente del editor: colocar una espada y un coche del catálogo, crear efectos sueltos (fuego, humo, chispas, polvo, magia, niebla,
     decal, luces, foco, área, postprocesado) y pegados (estela en la espada, faros en el coche), y marcar_utilizable.
   - Vista previa: las partículas se mueven, las luces reales no pasan de 8 y el postprocesado se aplica con la cámara dentro.
   - Pestaña Juego: el utilizable de la espada con sus puntos en la vista; cambiar el daño, volver a prop (props.utilizable = false).
   - Exportar: extras oo_utilizable en el GLB, manifiesto del .unitypackage (utilizable y efectos) y escena de Godot con nodos nativos.
   - Creador de assets: «Uso en el juego» marca el modelo como arma con el agarre en la pieza elegida y lo guarda con el asset. */
import { abrir, fotoEscena } from './navegador.mjs';
import fs from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8000', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-efectos-', 1440, 900);
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Efectos');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!(window.OOComponentes && window.OOEfectos && window.OOUtilizables && window.OOCatalogoJuego)`), 'cargan componentes, efectos, utilizables y su catálogo');
const cat = await js(`const A=OOEditor.api; return ['utilizable_espada','utilizable_coche','efecto_fuego','efecto_postpro','efecto_niebla'].map(i=>!!A.itemPorId(i))`);
ok(cat.every(Boolean), 'el catálogo trae utilizables y efectos', cat);
const H = (n, o) => js(`return await OOAsistente.herramientas.${n}(${JSON.stringify(o)})`);

/* ---------- asistente: utilizables del catálogo y efectos ---------- */
const col = await H('colocar_objetos', { objetos: [{ tipo: 'utilizable_espada', x: 0, z: 4, y: 0.9, en_alto: true }, { tipo: 'utilizable_coche', x: 6, z: 0, giro: 30 }, { tipo: 'utilizable_pistola', x: -1, z: 4, y: 0.9, en_alto: true }] });
ok(col.ids && col.ids.length === 3, 'colocar_objetos: espada, coche y pistola del catálogo', col);
const [esp, coche, pistola] = col.ids;
await dormir(500);
const ut = await js(`const U=OOUtilizables, g=(k)=>U.utilizableDe(OOEditor.nuevos().get(k.slice(1))); return [g(${JSON.stringify(esp)}), g(${JSON.stringify(coche)})]`);
ok(ut[0] && ut[0].clase === 'arma' && ut[0].estela === true && ut[1] && ut[1].clase === 'vehiculo' && ut[1].ruedas.length === 4, 'el catálogo los hace arma y vehículo (con ruedas)', ut);
const ef = await H('crear_efectos', { efectos: [
  { clase: 'particulas', x: -4, z: -2, y: 0, fx: { preset: 'fuego' } }, { clase: 'particulas', x: -4, z: -2, y: 0.8, fx: { preset: 'humo' } },
  { clase: 'particulas', x: -1, z: -3, y: 0, fx: { preset: 'chispas' } }, { clase: 'particulas', x: 2, z: -3, y: 0, fx: { preset: 'magia' } },
  { clase: 'particulas', x: 4, z: 4, y: 0, fx: { preset: 'polvo' } }, { clase: 'niebla', x: -6, z: 4, tamano: [6, 2, 5], fx: { densidad: 0.8 } },
  { clase: 'decal', x: 1, z: 1, tamano: [2, 0.2, 2], fx: { imagen: 'simbolo', color: '#d24bff' } }, { clase: 'luz', x: -4, z: -2, y: 1.2, fx: { color: '#ff9a3c', intensidad: 2 } },
  { clase: 'foco', x: 2, z: -6, y: 4, fx: { inclinacion: 60, color: '#bfe3ff' } }, { clase: 'area', x: -1, y: 3, z: 1, tamano: [2, 0.05, 1], fx: { color: '#fff3d6' } },
  { clase: 'postpro', x: 30, z: 30, y: 0, tamano: [10, 6, 10], fx: { exposicion: -0.15, contraste: 25, saturacion: -60, vineta: 0.7, temperatura: 40 } },
  { clase: 'estela', en_objeto: esp, p: [0.45, 0, 0], fx: { color: '#88ccff' } },
  { clase: 'foco', en_objeto: coche, p: [2.2, 0.7, 0.6], fx: { alcance: 25 } }, { clase: 'foco', en_objeto: coche, p: [2.2, 0.7, -0.6], fx: { alcance: 25 } }] });
ok(ef.ids && ef.ids.length === 11 && ef.componentes === 3, 'crear_efectos: 11 sueltos y 3 pegados (estela y faros)', ef);
const mal = await js(`try { await OOAsistente.herramientas.crear_efectos({efectos:[{clase:'laser',x:0,z:0}]}); return 'sin error'; } catch(e) { return e.message; }`);
ok(/laser/.test(mal), 'una clase de efecto que no existe da un error claro', mal);
await dormir(600);

/* ---------- vista previa ---------- */
const vista = await js(`OOEfectos.actualizar(); await new Promise(r=>setTimeout(r,200)); const g=OOEditor.api.scene.getObjectByName('efectosLuces');
  return {n: OOEfectos.cuantos(), luces: g ? g.children.filter(c=>c.isLight).length : -1, fuentes: OOEfectos.fuentes().length}`);
ok(vista.n === 14 && vista.fuentes === 14, 'la vista previa dibuja los 14 efectos (sueltos y pegados)', vista);
ok(vista.luces >= 1 && vista.luces <= 8, 'luces reales encendidas, como mucho 8', vista.luces);
const mueve = await js(`OOEfectos.animar(true); const pts=[]; OOEfectos.grupo.traverse(o=>{ if(o.isPoints) pts.push(o); }); const a=pts[0].geometry.attributes.position.array.slice(0,30);
  await new Promise(r=>setTimeout(r,400)); const b=pts[0].geometry.attributes.position.array.slice(0,30); return {n:pts.length, cambia: a.some((v,i)=>Math.abs(v-b[i])>1e-4)}`);
ok(mueve.n === 5 && mueve.cambia, 'las partículas (5 sistemas) se mueven', mueve);
const quieto = await js(`OOEfectos.animar(false); const pts=[]; OOEfectos.grupo.traverse(o=>{ if(o.isPoints) pts.push(o); }); await new Promise(r=>setTimeout(r,100)); const a=pts[0].geometry.attributes.position.array.slice(0,30);
  await new Promise(r=>setTimeout(r,300)); const b=pts[0].geometry.attributes.position.array.slice(0,30); OOEfectos.animar(true); return a.every((v,i)=>v===b[i])`);
ok(quieto, '«Animar efectos» apagado las deja quietas');

/* postprocesado: cámara dentro del volumen → filtro y viñeta; fuera → nada */
await js(`__editor.mirar([30,1.5,25],[30,2,33]); return 1`);
const ppDentro = await N.hasta(`OOEfectos.actualizar(); const c=OOEditor.api.renderer.domElement; return OOEfectos.postproActivo() && c.style.filter ? {activo:true, filtro:c.style.filter, capa:!!document.querySelector('.oo-postpro-capa:not([hidden])')} : null`, 5000);
await js(`__editor.mirar([0,0,0],[10,10,10]); return 1`);
const ppFuera = await N.hasta(`OOEfectos.actualizar(); const c=OOEditor.api.renderer.domElement; return !OOEfectos.postproActivo() && !c.style.filter ? {activo:false, filtro:''} : null`, 5000);
const pp = { dentro: ppDentro || { activo: false }, fuera: ppFuera || { activo: true } };
ok(pp.dentro.activo && /saturate\(0\.4/.test(pp.dentro.filtro) && pp.dentro.capa, 'con la cámara dentro del volumen se ve el postprocesado (filtro y viñeta)', pp.dentro);
ok(!pp.fuera.activo && pp.fuera.filtro === '', 'fuera del volumen la vista vuelve a la normal', pp.fuera);

/* ---------- pestaña Juego ---------- */
const tab = await js(`const A=OOEditor.api; A.seleccionar([${JSON.stringify(esp)}]); document.querySelector('[data-tab="juego"]').click(); await new Promise(r=>setTimeout(r,300));
  const s=document.querySelector('#insJuego [data-ut-clase]'), g=A.scene.getObjectByName('puntosUtilizable');
  return {clase: s && s.value, dano: (document.querySelector('#insJuego [data-uf="ut"][data-uk="dano"]')||{}).value, puntos: g ? g.children.map(c=>c.userData.punto) : null}`);
ok(tab.clase === 'arma' && +tab.dano === 25, 'pestaña Juego: la espada es un arma de daño 25', tab);
ok(tab.puntos && tab.puntos.includes('agarre') && tab.puntos.includes('disparo'), 'sus puntos (agarre y disparo) se ven en la vista', tab.puntos);
const cambio = await js(`const i=document.querySelector('#insJuego [data-uf="ut"][data-uk="dano"]'); i.value='60'; i.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,400));
  const o=OOEditor.nuevos().get(${JSON.stringify(esp.slice(1))}); return {props:o.props.utilizable, res:OOUtilizables.utilizableDe(o)}`);
ok(cambio.props && cambio.props.dano === 60 && cambio.res.dano === 60 && cambio.res.estela === true, 'cambiar el daño lo guarda en props.utilizable', cambio.props);
await js(`OOEditor.api.hacerDeshacer(); await new Promise(r=>setTimeout(r,300)); return 1`);
const desh = await js(`return OOUtilizables.utilizableDe(OOEditor.nuevos().get(${JSON.stringify(esp.slice(1))})).dano`);
ok(desh === 25, 'deshacer vuelve al daño del catálogo', desh);
const aProp = await js(`const s=document.querySelector('#insJuego [data-ut-clase]'); s.value=''; s.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,400));
  const o=OOEditor.nuevos().get(${JSON.stringify(pistola.slice(1))}), e=OOEditor.nuevos().get(${JSON.stringify(esp.slice(1))}); return {props:e.props.utilizable, res:OOUtilizables.utilizableDe(e), pistola: OOUtilizables.utilizableDe(o).clase}`);
ok(aProp.props === false && aProp.res === null, '«Prop» guarda props.utilizable = false (el catálogo ya no manda)', aProp);
const mu = await H('marcar_utilizable', { ids: [esp], utilizable: { clase: 'arma', dano: 80 } });
ok(mu.marcados === 1 && mu.utilizables[0].utilizable.dano === 80 && mu.utilizables[0].utilizable.estela === true, 'marcar_utilizable del asistente: vuelve a ser arma con el daño nuevo y lo demás del catálogo', mu);
const efTab = await js(`const A=OOEditor.api; A.seleccionar([${JSON.stringify(coche)}]); document.querySelector('[data-tab="juego"]').click(); await new Promise(r=>setTimeout(r,300)); const g=A.scene.getObjectByName('puntosUtilizable');
  const nPuntos = g.children.length, tipos=[...new Set(g.children.map(c=>c.userData.punto))]; return {secciones: document.querySelectorAll('#insJuego details.sec').length, nPuntos, tipos, props: (OOEditor.nuevos().get(${JSON.stringify(coche.slice(1))}).props.efectos||[]).length}`);
ok(efTab.secciones === 2 && efTab.tipos.includes('asientos') && efTab.tipos.includes('ruedas') && efTab.tipos.includes('entradas'), 'el coche: sus 2 faros en «Efectos del objeto» y asientos, entradas y ruedas en la vista', efTab);
const fotoCoche = await (async () => { await js(`__editor.mirar([6,0.8,0],[11,4,7]); await new Promise(r=>setTimeout(r,500)); return 1`); return N.foto('coche-pestana-juego'); })();
await js(`OOEditor.api.seleccionar([${JSON.stringify(esp)}]); document.querySelector('[data-tab="juego"]').click(); await new Promise(r=>setTimeout(r,300)); return 1`);
const fotoEspada = await (async () => { await js(`__editor.mirar([0,0.9,4],[1.2,1.8,6]); await new Promise(r=>setTimeout(r,500)); return 1`); return N.foto('espada-pestana-juego'); })();

/* ---------- exportar ---------- */
const exp = await js(`const fs=(await OOExportar.archivosNivel('godot')).archivos; const t=fs.find(f=>f.nombre==='nivel.tscn').datos, j=JSON.parse(fs.find(f=>f.nombre==='mapcreator.json').datos);
  const glb=(await OOExportar.archivosNivel('glb')).archivos[0].datos, txt=new TextDecoder().decode(glb.slice(20, 20+new DataView(glb.buffer, glb.byteOffset).getUint32(12,true)));
  return {nodos:['type="GPUParticles3D"','type="SpotLight3D"','type="OmniLight3D"','type="FogVolume"','type="Decal"','trail_enabled = true','node name="Utilizables"','Asiento_Conductor','_Motriz','metadata/utilizable'].filter(x=>!t.includes(x)),
    ju:{u:j.utilizables.length, e:j.efectos.length}, extras: (txt.match(/"oo_utilizable"/g)||[]).length, comp: txt.includes('"efectos":[')}`);
ok(exp.nodos.length === 0, 'Godot: partículas, focos, luces, niebla, decal, estela, utilizables y marcadores en el .tscn', exp.nodos);
ok(exp.ju.u === 3 && exp.ju.e === 14, 'Godot: mapcreator.json con 3 utilizables y 14 efectos', exp.ju);
ok(exp.extras === 3 && exp.comp, 'GLB: oo_utilizable resuelto en los 3 utilizables y los efectos pegados en los extras', exp);
const uni = await js(`if(!window.OOMotor || !(await OOMotor.listo) || !OOMotor.activo()) return {sin:true};
  const gz=(await OOExportar.archivosNivel('unitypackage')).archivos[0].datos; const ds=new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  const txt=new TextDecoder('latin1').decode(await new Response(ds).arrayBuffer()); const ini=txt.indexOf('{"version":2,"nombre":');
  let prof=0, fin=ini; for(let k=ini;k<txt.length;k++){ if(txt[k]==='{') prof++; else if(txt[k]==='}'){ prof--; if(!prof){ fin=k; break; } } }
  const m=JSON.parse(txt.slice(ini, fin+1)); const us=m.objetos.filter(o=>o.con_utilizable);
  return {u: us.map(o=>o.utilizable.clase), ef: m.efectos.map(e=>e.clase).sort(), pegados: m.efectos.filter(e=>e.componente).length, coche: (us.find(o=>o.utilizable.clase==='vehiculo')||{utilizable:{}}).utilizable.ruedas}`);
if (uni.sin) console.log('(sin motor: no se prueba el .unitypackage)');
else {
  ok(uni.u.length === 3 && uni.u.includes('vehiculo'), 'Unity: el manifiesto trae los 3 utilizables', uni.u);
  ok(uni.ef.length === 14 && uni.pegados === 3 && ['estela', 'particulas', 'postpro', 'decal', 'niebla', 'foco', 'area', 'luz'].every(c => uni.ef.includes(c)), 'Unity: los 14 efectos de las 8 clases, 3 pegados a su objeto', uni);
  ok(Array.isArray(uni.coche) && uni.coche.length === 4, 'Unity: las 4 ruedas del coche', uni.coche);
}

/* ---------- capturas de la escena ---------- */
await js(`OOEditor.api.seleccionar([]); return 1`);
const fotos = [fotoEspada, fotoCoche,
  await fotoEscena(N, 'efectos-escena', [-1, 1, 0], [6, 6, 12]),
  await fotoEscena(N, 'fuego-humo-luz', [-4, 1, -2], [-1, 2.5, 3])];
await js(`for (const b of document.querySelectorAll('button')) if (b.textContent.trim() === 'Saltar' && b.offsetParent) b.click(); return 1`);   /* el recorrido de bienvenida, si salió */
/* el volumen de postprocesado se lleva a la escena para la captura: la cámara dentro mira el fuego y el coche */
await H('editar_objetos', { cambios: [{ id: ef.ids[10], x: 1, z: 1, en_alto: true }] });
await js(`__editor.mirar([-1,0.8,0],[4.5,3,5.5]); await new Promise(r=>setTimeout(r,400)); OOEfectos.actualizar(); await new Promise(r=>setTimeout(r,300)); return 1`);
await N.hasta(`OOEfectos.actualizar(); return !!OOEfectos.postproActivo()`, 5000);
fotos.push(await N.foto('postprocesado-dentro'));
await js(`__editor.mirar([0,0,0],[10,10,10]); return 1`);

/* ---------- creador de assets: «Uso en el juego» ---------- */
await N.ir('/creador');
ok(await N.hasta(`return !!window.__creador && !!document.querySelector('[data-a=juego]')`), 'el creador tiene «Uso en el juego»');
const cr = await js(`const c=window.__creador; c.cargar([{forma:'caja',centro:[0,0.5,0],tamano:[0.06,1,0.06],color:'#8a6b4a'},{forma:'caja',centro:[0,1.05,0],tamano:[0.5,0.12,0.12],color:'#9aa0a6'}],{nombre:'Martillo de prueba',reiniciar:true});
  await new Promise(r=>setTimeout(r,300)); c.seleccionar([0]); await new Promise(r=>setTimeout(r,100)); const elegidas=c.sel().slice(); document.querySelector('[data-a=juego]').click(); await new Promise(r=>setTimeout(r,200));
  const s=document.querySelector('#crJuego [data-clase]'); s.value='arma'; s.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,150));
  document.querySelector('#crJuego [data-campo="agarre"] [data-pieza-punto]').click(); await new Promise(r=>setTimeout(r,150));
  const d=document.querySelector('#crJuego [data-k="dano"]'); d.value='40'; d.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,150));
  return {elegidas, err: (document.querySelector('#crJuego [data-juego-err]')||{}).textContent, abierto: document.querySelector('#crJuego').open, agarre: [...document.querySelectorAll('#crJuego [data-k="agarre"]')].map(i=>+i.value)}`);
ok(cr.abierto && JSON.stringify(cr.agarre) === '[0,0.5,0]', 'creador: arma con el agarre en el centro de la pieza elegida', cr);
const fotoCreador = await N.foto('creador-uso-en-el-juego');
fotos.push(fotoCreador);
const guardado = await js(`document.querySelector('#crJuego [data-juego-ok]').click(); await new Promise(r=>setTimeout(r,300));
  document.querySelector('[data-a=guardar]').click(); await new Promise(r=>setTimeout(r,1200)); document.querySelector('#crGuardarOk').click();
  for(let i=0;i<40 && !new URLSearchParams(location.search).get('id');i++) await new Promise(r=>setTimeout(r,250));
  const id=new URLSearchParams(location.search).get('id'); if(!id) return null; const a=await (await fetch('/api/biblioteca/assets/'+id)).json();
  return {categoria:a.categoria, subcategoria:a.subcategoria, u:a.utilizable, boton: document.querySelector('[data-a=juego]').textContent}`);
ok(guardado && guardado.u && guardado.u.clase === 'arma' && guardado.u.dano === 40 && guardado.categoria === 'utilizables' && guardado.subcategoria === 'armas', 'creador: al guardar queda como arma en la categoría Utilizables', guardado);
const lista = await js(`const l=await (await fetch('/api/biblioteca/assets?biblioteca=mio&uso=utilizables')).json(), p=await (await fetch('/api/biblioteca/assets?biblioteca=mio&uso=props')).json(); return {u:l.map(a=>a.nombre), p:p.map(a=>a.nombre)}`);
ok(lista.u.includes('Martillo de prueba') && !lista.p.includes('Martillo de prueba'), 'Mis assets: sale en Utilizables y no en Props', lista);

if (dest) { fs.mkdirSync(dest, { recursive: true }); for (const f of fotos) fs.copyFileSync(f, dest + '/' + f.split('/').pop()); console.log('capturas copiadas a ' + dest); }
await N.fin();
