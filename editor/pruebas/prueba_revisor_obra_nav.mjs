/* Revisor de la construcción en el navegador (Firefox sin ventana), contra un servidor de PRUEBA:
     node editor/pruebas/prueba_revisor_obra_nav.mjs http://127.0.0.1:8000
   Cada regla con un caso malo (avisa) y uno bueno (no avisa de más):
   - hueco: losa a 3 m con el muro de la escalera a 40 cm (el caso real) / balcón pegado
   - caída: plataforma a 3 m sin baranda / la misma con terraza (baranda en los bordes)
   - paso bloqueado: puerta con una caja invisible en el vano, arco con un muro detrás / puerta y arco libres; Caminar confirma los dos
   - flota y atraviesa: silla a 1,5 m y árbol metido en una pared / en el suelo y lejos
   - paso estrecho: candelabro delante de una puerta con un altar al lado (45 cm) / el candelabro a un lado
   - llegada: escalera que se queda a 13 cm de la galería / después de «Arreglar»
   Además: las cuentas las hace el motor (Rust) y el asistente recibe los avisos en revisar_mapa. */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-revisor-');
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Revisor');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`await OOMotor.listo; return OOMotor.activo() && !!OOMotor.revisar && !!window.OORevisorObra`), 'el motor (Rust) carga con el revisor');
const C = (o) => js(`return await OOAsistente.herramientas.construir(${JSON.stringify(o)})`);
const colocar = (o) => js(`return await OOAsistente.herramientas.colocar_objetos({objetos:${JSON.stringify(o)}})`);
const rev = (ids) => js(`return OORevisorObra.revisar(${ids ? JSON.stringify({ ids }) : ''})`);
const de = (r, clase, id) => r.avisos.filter((a) => a.clase === clase && (!id || a.ids.includes(id)));
const nid = (r, i = 0) => r.ids[i];

/* hueco: losa a 3 m (sobre pilares) y el muro de una escalera a 40 cm */
const h1 = await C({ pisos: [{ x: 0, z: 0, ancho: 6, fondo: 4, y: 2.8, grosor: 0.2, nombre: 'Losa del balcón' }], paredes: [{ x1: 3.5, z1: -3, x2: 3.5, z2: 3, alto: 3.9, grosor: 0.2, nombre: 'Muro de la escalera' }] });
await dormir(400);
const losa = h1.ids.find((k) => k !== h1.ids[0]) && (await js(`return ${JSON.stringify(h1.ids)}.find(k=>OOEditor.nuevos().get(k.slice(1)).tipo==='habitacion')`));
const muroE = await js(`return ${JSON.stringify(h1.ids)}.find(k=>OOEditor.nuevos().get(k.slice(1)).tipo==='muro')`);
let r = await rev();
const hu = de(r, 'hueco', losa);
ok(hu.length === 1 && hu[0].ids.includes(muroE) && /40 cm|45 cm/.test(hu[0].texto), 'hueco: la losa a 40 cm del muro de la escalera avisa «hueco» (no «caída»)', hu.map((a) => a.texto));
ok(de(r, 'caida', losa).length === 3, 'caída: los otros tres bordes de la losa (sin baranda, 3 m) avisan', de(r, 'caida', losa).map((a) => a.texto));
/* bueno: pegarla al muro (se estira 40 cm) → sin hueco */
await js(`const o=OOEditor.nuevos().get(${JSON.stringify(losa.slice(1))}); const d=Object.assign({},o.datos); d.puntos=d.puntos.map(p=>[p[0]>0?p[0]+0.4:p[0],p[1]]); d.x=d.x+0.2; d.puntos=d.puntos.map(p=>[p[0]-0.2,p[1]]); const v=o.datos; o.datos=d; const doc=OOEditor.api.docActualizado(o); o.datos=v; OOEditor.api.guardar([doc]); await new Promise(r=>setTimeout(r,300)); return 1`);
r = await rev();
ok(de(r, 'hueco', losa).length === 0, 'hueco: pegada al muro ya no avisa', de(r, 'hueco', losa).map((a) => a.texto));
/* caída → terraza con baranda en los bordes abiertos: ya no avisa */
await js(`const t=OOBalcones.terraza(${JSON.stringify(losa.slice(1))},{preset:'industrial'}); OOBalcones.crear(t.datos); await new Promise(r=>setTimeout(r,400)); return t.datos.abiertos`);
r = await rev();
ok(de(r, 'caida', losa).length === 0, 'caída: con la terraza (baranda en los bordes abiertos) ya no avisa', de(r, 'caida', losa).map((a) => a.texto));
/* plataforma baja (40 cm): nunca avisa */
const baja = await C({ pisos: [{ x: 0, z: 14, ancho: 4, fondo: 4, y: 0.2, grosor: 0.2, nombre: 'Tarima' }] });
r = await rev();
ok(de(r, 'caida', nid(baja)).length === 0, 'caída: una tarima de 40 cm no avisa');

/* pasos: dos paredes con puerta; una con una caja invisible (transparente) en el vano */
const pp = await C({ paredes: [{ x1: 10, z1: -6, x2: 16, z2: -6, alto: 3 }, { x1: 10, z1: 6, x2: 16, z2: 6, alto: 3 }] });
await dormir(300);
const [mA, mB] = await js(`return ${JSON.stringify(pp.ids)}.filter(k=>OOEditor.nuevos().get(k.slice(1)).tipo==='muro')`);
const pu = await C({ puertas: [{ pared: mA, u: 0, nombre: 'Puerta libre' }, { pared: mB, u: 0, nombre: 'Puerta tapada' }] });
await dormir(300);
const invisible = await js(`const A=OOEditor.api, id=A.nuevoId(); A.guardar([{id, data:A.docNuevo(id,'copia',{x:13,y:0,z:6.4,giroY:0,sx:1.2,sy:2.4,sz:0.2,d0:[1.2,2.4,0.2],partes:[{f:'b',p:[0,1.2,0],s:[1.2,2.4,0.2],c:'#ffffff',t:true}]},{props:{nombre:'Caja invisible'}})}]); await new Promise(r=>setTimeout(r,300)); return 'n'+id`);
r = await rev();
const bA = de(r, 'bloqueado', pu.ids[0]), bB = de(r, 'bloqueado', pu.ids[1]);
ok(bA.length === 0, 'paso: la puerta libre no avisa', bA.map((a) => a.texto));
ok(bB.length === 1 && bB[0].ids.includes(invisible) && /Caja invisible/.test(bB[0].texto), 'paso: la puerta tapada dice qué la bloquea («Caja invisible»)', bB.map((a) => a.texto));
/* arco del catálogo: libre / con un muro detrás que corta el paso */
const arcos = await colocar([{ tipo: 'proc_arco', x: 22, z: 0, nombre: 'Arco libre' }, { tipo: 'proc_arco', x: 28, z: 0, nombre: 'Arco con muro' }]);
await C({ paredes: [{ x1: 26.5, z1: 0.3, x2: 29.5, z2: 0.3, alto: 3, grosor: 0.2, nombre: 'Muro mal puesto' }] });
await dormir(300);
r = await rev();
const ar = arcos.ids || arcos.colocados?.map((c) => c.id) || [];
ok(ar.length === 2 && de(r, 'bloqueado', ar[0]).length === 0, 'paso: el arco libre no avisa (su forma es exacta, no la caja)', r.avisos.filter((a) => a.clase === 'bloqueado').map((a) => a.texto));
ok(de(r, 'bloqueado', ar[1]).length === 1 && /Muro mal puesto/.test(de(r, 'bloqueado', ar[1])[0].texto), 'paso: el arco con un muro detrás avisa y lo nombra', de(r, 'bloqueado', ar[1]).map((a) => a.texto));

/* Caminar confirma: por la puerta libre se pasa, por la tapada no */
await js(`OOEditor.api.ponerVista('caminar'); await new Promise(r=>setTimeout(r,300)); OOCaminar.ponerAtravesar(false); return 1`);
const anda = (x, z, yaw) => js(`OOCaminar.teletransportar({x:${x},y:0,z:${z}}, ${yaw}); const A=OOEditor.api; A.andar.yaw=${yaw}; A.andar.cambio=true; A.andar.teclas.clear(); A.andar.teclas.add('KeyW'); for(let i=0;i<80;i++) OOCaminar.mover(1/30); A.andar.teclas.clear(); return OOCaminar.estado().pos`);
const pasaA = await anda(13, -4.5, 0), pasaB = await anda(13, 7.5, 0);
ok(pasaA[2] < -7, 'Caminar: por la puerta libre se pasa (z ' + pasaA[2].toFixed(2) + ')');
ok(pasaB[2] > 6.3, 'Caminar: por la tapada no se pasa, como dijo el revisor (z ' + pasaB[2].toFixed(2) + ')');
await js(`OOEditor.api.ponerVista('3d'); return 1`);

/* flota y atraviesa */
const ob = await colocar([{ tipo: 'silla', x: -12, z: 0, y: 1.5, en_alto: true, nombre: 'Silla en el aire' }, { tipo: 'silla', x: -14, z: 0, nombre: 'Silla bien' }, { tipo: 'arbol', x: -12, z: 8, nombre: 'Árbol en la pared' }, { tipo: 'arbol', x: -20, z: 8, nombre: 'Árbol bien' }]);
await C({ paredes: [{ x1: -16, z1: 8, x2: -8, z2: 8, alto: 3, nombre: 'Pared del patio' }] });
await dormir(300);
r = await rev();
const ids = ob.ids || [];
ok(de(r, 'flota', ids[0]).length === 1, 'flota: la silla a 1,5 m avisa', de(r, 'flota', ids[0]).map((a) => a.texto));
ok(de(r, 'flota', ids[1]).length === 0, 'flota: la silla en el suelo no avisa');
ok(de(r, 'atraviesa', ids[2]).length === 1 && /Pared del patio/.test(de(r, 'atraviesa', ids[2])[0].texto), 'atraviesa: el árbol metido en la pared avisa', de(r, 'atraviesa', ids[2]).map((a) => a.texto));
ok(de(r, 'atraviesa', ids[3]).length === 0 && de(r, 'flota', ids[3]).length === 0, 'atraviesa: el árbol lejos no avisa');
/* lo que construye bien el propio editor no avisa: casa de dos plantas con escalera y balcón */
const casa = await C({ paredes: [{ x1: 30, z1: 20, x2: 36, z2: 20 }, { x1: 36, z1: 20, x2: 36, z2: 26 }, { x1: 36, z1: 26, x2: 30, z2: 26 }, { x1: 30, z1: 26, x2: 30, z2: 20 },
  { x1: 30, z1: 20, x2: 36, z2: 20, y: 2.8 }, { x1: 36, z1: 20, x2: 36, z2: 26, y: 2.8 }, { x1: 36, z1: 26, x2: 30, z2: 26, y: 2.8 }, { x1: 30, z1: 26, x2: 30, z2: 20, y: 2.8 }],
  pisos: [{ x: 33, z: 23, ancho: 6, fondo: 6, y: 2.6, grosor: 0.2 }], balcones: [{ tipo: 'balcon', pared: 6, u: 0 }] });
await dormir(500);
r = await rev(casa.ids);
ok(r.avisos.filter((a) => a.clase !== 'flota').length === 0, 'una casa con balcón hecha con las herramientas no avisa de más', r.avisos.map((a) => a.texto));

/* paso estrecho (informe de Unity: candelabro delante de la Puerta 7, paso de 45 cm) */
const caja = (nombre, x, z, sx, sy, sz) => js(`const A=OOEditor.api, id=A.nuevoId(); A.guardar([{id, data:A.docNuevo(id,'copia',{x:${x},y:0,z:${z},giroY:0,sx:${sx},sy:${sy},sz:${sz},d0:[${sx},${sy},${sz}],partes:[{f:'b',p:[0,${sy / 2},0],s:[${sx},${sy},${sz}],c:'#c0a060'}]},{props:{nombre:${JSON.stringify(nombre)}}})}]); await new Promise(r=>setTimeout(r,300)); return 'n'+id`);
const p7 = await C({ paredes: [{ x1: 30, z1: -20, x2: 36, z2: -20, alto: 3, nombre: 'Muro de la capilla' }] });
await dormir(300);
await C({ puertas: [{ pared: p7.ids[0], u: 0, nombre: 'Puerta 7' }] });
const altar = await caja('Altar', 31.9, -19.2, 0.9, 1, 1);
const cand = await caja('Capilla – candelabro del altar', 33.25, -19.35, 0.5, 1.6, 0.5);
r = await rev();
const es = de(r, 'estrecho', cand);
ok(es.length === 1 && es[0].ancho >= 0.38 && es[0].ancho <= 0.52 && /Puerta 7/.test(es[0].texto) && /candelabro/.test(es[0].texto), 'paso estrecho: el candelabro deja unos 45 cm delante de la Puerta 7', es.map((a) => a.texto));
await js(`const o=OOEditor.nuevos().get(${JSON.stringify(cand.slice(1))}); const v=o.datos; o.datos=Object.assign({},v,{x:35.5}); const d=OOEditor.api.docActualizado(o); o.datos=v; OOEditor.api.guardar([d]); await new Promise(r=>setTimeout(r,300)); return 1`);
r = await rev();
ok(de(r, 'estrecho').filter((a) => a.ids.includes(altar) || a.ids.includes(cand)).length === 0, 'paso estrecho: con el candelabro a un lado ya no avisa (el altar solo no estrecha la puerta)', de(r, 'estrecho').map((a) => a.texto));

/* llegada (informe de Unity: hueco de 13 cm en la escalera de la Capilla) */
const gal = await C({ pisos: [{ x: 47.065, z: 0, ancho: 3.87, fondo: 6, y: 2.8, grosor: 0.2, nombre: 'Galería alta' }] });
await dormir(300);
const escId = await js(`const A=OOEditor.api, id=A.nuevoId(); const d=OOEscaleraPlan.colocar({v:2,preset:'castillo',forma:'recta',y:0,alto:3,ancho:1.2},[45,0],[1,0]);
  A.guardar([{id, data:A.docNuevo(id,'escalera',d,{props:{nombre:'Escalera de la Capilla'}})}]); await new Promise(r=>setTimeout(r,400)); return 'n'+id`);
r = await rev();
const ll = de(r, 'llegada', escId);
ok(ll.length === 1 && /13 cm/.test(ll[0].texto) && /Galería alta/.test(ll[0].texto), 'llegada: la escalera a 13 cm de la galería se marca', ll.map((a) => a.texto));
const pa = await js(`OORevisorObra.mostrar(); const b=document.querySelector('#revisorObra [data-ro-arreglar]'); const hay=!!b; if(b) b.click(); await new Promise(r=>setTimeout(r,500)); OORevisorObra.cerrar(); return hay`);
r = await rev();
ok(pa && de(r, 'llegada', escId).length === 0, 'llegada: «Arreglar» la recoloca hasta el borde y ya no avisa', de(r, 'llegada', escId).map((a) => a.texto));

/* asistente: revisar_mapa trae los avisos de la obra */
const ra = await js(`return await OOAsistente.herramientas.revisar_mapa({})`);
ok(Array.isArray(ra.obra) && ra.obra.some((a) => a.clase === 'bloqueado') && ra.obra.some((a) => a.clase === 'atraviesa'), 'asistente: revisar_mapa incluye los avisos de la construcción', ra.obra && ra.obra.length);
/* panel: Construir → Revisar construcción */
const pan = await js(`OORevisorObra.mostrar(); const p=document.getElementById('revisorObra'); const n=p.querySelectorAll('[data-ro]').length; OORevisorObra.cerrar(); return {n, oculto:p.hidden}`);
ok(pan.n > 3 && pan.oculto, 'el panel lista los avisos y se cierra', pan);
const t = await js(`const t0=performance.now(); for(let i=0;i<3;i++) OORevisorObra.revisar(); return (performance.now()-t0)/3`);
ok(t < 1500, 'revisar tarda poco (' + Math.round(t) + ' ms)');
await N.fin();
