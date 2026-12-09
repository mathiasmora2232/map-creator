/* Balcón, terraza, pasarela y almena en el navegador (Firefox sin ventana). Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_balcones_nav.mjs http://127.0.0.1:8000 [carpeta para las capturas]
   - Balcón con un clic de verdad en la pared de la planta alta: toma el nivel del piso interior, entra hasta el eje de la pared, abre la
     puerta y pone baranda solo en los tres lados abiertos.
   - Una ventana en ese tramo pasa a puerta; en un muro de castillo de varias plantas se abre un vano a la altura del piso.
   - Caso del castillo: un piso a 40 cm delante del balcón → el balcón se estira hasta él y ese lado queda sin baranda (sin franja abierta).
     Una pared a un lado a menos de 60 cm → se estira hasta ella.
   - Terraza sobre un techo plano: baranda en los bordes sin pared. Pasarela entre dos pisos: entra en los dos y se cruza caminando.
   - Almenas encima de un muro. Caminar: se sale por la puerta al balcón y la baranda no deja caer. */
import { abrir, fotoEscena } from './navegador.mjs';
import fs from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8000', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-balcones-');
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Balcones');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!window.OOBalcones`), 'carga el módulo de balcones');
const C = (o) => js(`return await OOAsistente.herramientas.construir(${JSON.stringify(o)})`);

/* casa de dos plantas: muros de planta baja (0–2,8) y de planta alta (2,8–5,6), piso interior arriba (cara a 2,8) */
const casa = await C({
  paredes: [{ x1: -3, z1: -3, x2: 3, z2: -3, alto: 2.8 }, { x1: 3, z1: -3, x2: 3, z2: 3, alto: 2.8 }, { x1: 3, z1: 3, x2: -3, z2: 3, alto: 2.8 }, { x1: -3, z1: 3, x2: -3, z2: -3, alto: 2.8 },
    { x1: -3, z1: -3, x2: 3, z2: -3, alto: 2.8, y: 2.8 }, { x1: 3, z1: -3, x2: 3, z2: 3, alto: 2.8, y: 2.8 }, { x1: 3, z1: 3, x2: -3, z2: 3, alto: 2.8, y: 2.8 }, { x1: -3, z1: 3, x2: -3, z2: -3, alto: 2.8, y: 2.8 }],
  pisos: [{ x: 0, z: 0, ancho: 6, fondo: 6, y: 2.6, grosor: 0.2, nombre: 'Piso de arriba' }]
});
await dormir(800);
const muroSur = casa.ids[6].slice(1); /* el de arriba que va de (3,3) a (−3,3): cara de fuera hacia +Z */
const clic = (p) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  const ev=(t)=>el.dispatchEvent(new PointerEvent(t,{clientX:q.x,clientY:q.y,button:0,buttons:t==='pointerup'?0:1,pointerId:1,pointerType:'mouse',bubbles:true}));
  ev('pointermove'); ev('pointerdown'); ev('pointerup'); await new Promise(r=>setTimeout(r,150)); return q`);
await js(`__editor.mirar([0,3.5,3],[2,6,14]); OOEditor.api.params.balcon=Object.assign(OOEditor.api.params.balcon,{variante:'balcon',preset:'moderno',ancho:2.4,fondo:1.2,baranda:''}); __editor.ponerHerramienta('balcon',{forzar:true}); return 1`); await dormir(400);
const nB = await js(`return __editor.ids('balcon').length`);
await clic([0.4, 4.0, 3.08]); await dormir(700);
const b1 = await js(`const ids=__editor.ids('balcon'); if(ids.length!==${nB}+1) return null; const o=OOEditor.nuevos().get(ids[ids.length-1]);
  const puertas=[...OOEditor.nuevos().values()].filter(x=>OOEditor.api.tipoBase(x.tipo)==='puerta' && x.datos.muro===${JSON.stringify(muroSur)});
  return {d:o.datos, puertas:puertas.map(p=>({y:p.datos.y, x:p.datos.x}))}`);
ok(b1 && Math.abs(b1.d.y + b1.d.grosor - 2.8) < 0.02, 'el balcón toma el nivel del piso interior (2,8 m)', b1 && b1.d.y + b1.d.grosor);
ok(b1 && b1.d.muro === muroSur && Math.abs(b1.d.z - 3) < 0.02 && Math.abs(b1.d.puntos[0][1] + 0.075) < 0.02, 'sale de la pared clicada y entra hasta su eje (sin junta)', b1 && [b1.d.z, b1.d.puntos[0]]);
ok(b1 && JSON.stringify(b1.d.abiertos) === '[false,true,true,true]', 'baranda en los tres lados abiertos, no en el de la pared', b1 && b1.d.abiertos);
ok(b1 && b1.puertas.length === 1 && Math.abs(b1.puertas[0].y - 2.8) < 0.02, 'abre la puerta de salida en esa pared, a la altura del piso', b1 && b1.puertas);

/* una ventana en el muro de arriba del este → pasa a puerta */
const muroEste = casa.ids[5].slice(1);
await js(`const w=OOEditor.nuevos().get(${JSON.stringify(muroEste)}).datos; const id=OOEditor.api.nuevoId(); OOEditor.api.guardar([{id, data: OOEditor.api.docNuevo(id,'ventana',{x:w.x,y:w.y,z:w.z,giroY:w.giroY,sx:1.2,sy:1.2,sz:w.sz,alfeizar:0.9,muro:${JSON.stringify(muroEste)},muro_alto:w.sy,color:'#ffffff'})}]); await new Promise(r=>setTimeout(r,400)); return id`);
const vent = await js(`const r=OOBalcones.desdePared(${JSON.stringify(muroEste)},[3.5,0],{preset:'clasico'}); const s=OOBalcones.docsSalida(r.salida, r.datos.sx); OOBalcones.crear(r.datos, s.docs); await new Promise(r=>setTimeout(r,500));
  const tipos=[...OOEditor.nuevos().values()].filter(x=>x.datos.muro===${JSON.stringify(muroEste)}).map(x=>OOEditor.api.tipoBase(x.tipo)); return {que:s.que, tipos}`);
ok(/ventana pasó a puerta/.test(vent.que) && vent.tipos.includes('puerta') && !vent.tipos.includes('ventana'), 'la ventana de ese tramo pasa a puerta', vent);

/* muro de castillo de 9 m con un piso interior a 5 m: vano a esa altura */
const cast = await C({ paredes: [{ x1: 14, z1: -6, x2: 26, z2: -6, alto: 9, grosor: 1.0, color: '#8d8679' }, { x1: 26, z1: -6, x2: 26, z2: -14, alto: 9, grosor: 1.0 }, { x1: 14, z1: -6, x2: 14, z2: -14, alto: 9, grosor: 1.0 }],
  pisos: [{ x: 20, z: -10, ancho: 12, fondo: 8, y: 4.75, grosor: 0.25, nombre: 'Sala alta' }] });
await dormir(600);
const muroC = cast.ids[0].slice(1);
const bc = await js(`const r=OOBalcones.desdePared(${JSON.stringify(muroC)},[18,-4],{preset:'castillo',y:6,ancho:3,fondo:1.6}); const s=OOBalcones.docsSalida(r.salida, r.datos.sx); const id=OOBalcones.crear(r.datos, s.docs); await new Promise(r=>setTimeout(r,500));
  const v=[...OOEditor.nuevos().values()].find(x=>OOEditor.api.tipoBase(x.tipo)==='hueco' && x.datos.muro===${JSON.stringify(muroC)}); return {nivel:r.nivel, que:s.que, alf:v&&v.datos.alfeizar, id}`);
ok(Math.abs(bc.nivel - 5) < 0.02 && /vano/.test(bc.que) && Math.abs(bc.alf - 5) < 0.02, 'muro de castillo de varias plantas: balcón a 5 m con un vano a esa altura', bc);

/* caso del castillo: otro piso a 40 cm delante del balcón, a la misma altura → se estira y ese lado no lleva baranda */
await C({ pisos: [{ x: 31, z: -1.1 + 0.4 + 2, ancho: 10, fondo: 4, y: 4.75, grosor: 0.25, nombre: 'Adarve' }] });
await C({ paredes: [{ x1: 28, z1: -2, x2: 36, z2: -2, alto: 7, grosor: 0.6 }] });
await dormir(500);
const muroG = (await js(`return __editor.ids('muro').slice(-1)[0]`));
const hueco = await js(`const r=OOBalcones.desdePared(${JSON.stringify(muroG)},[31,-1],{preset:'castillo',nivel:5,ancho:3,fondo:0.6}); return {abiertos:r.datos.abiertos, F:r.datos.puntos[2][1], cerr:r.cerrados}`);
ok(hueco.abiertos[2] === false && hueco.F > 0.6 + 0.3 + 0.35, 'caso del castillo: el balcón se estira hasta el piso de delante y no deja franja abierta (' + JSON.stringify(hueco) + ')');
const lado = await js(`await OOAsistente.herramientas.construir({paredes:[{x1:33.0,z1:-1.7,x2:33.0,z2:0.2,alto:7,grosor:0.3}]}); await new Promise(r=>setTimeout(r,300));
  const r=OOBalcones.desdePared(${JSON.stringify(muroG)},[31,-1],{preset:'castillo',nivel:5,ancho:3,fondo:0.6}); return {abiertos:r.datos.abiertos, x1:r.datos.puntos[1][0]}`);
ok(lado.abiertos[1] === false && lado.x1 > 1.5 + 0.3, 'una pared a un lado a < 60 cm: el balcón se estira hasta ella y ese lado queda cerrado', lado);

/* terraza sobre un techo plano con una pared en un borde */
const ter = await js(`const r0=await OOAsistente.herramientas.construir({techos:[{x:-15,z:-12,ancho:6,fondo:5,y:3,nombre:'Techo plano'}], paredes:[{x1:-18,z1:-14.5,x2:-12,z2:-14.5,alto:2,y:3.15}]}); await new Promise(r=>setTimeout(r,400));
  const tid=r0.ids.map(i=>i.slice(1)).find(i=>OOEditor.nuevos().get(i).tipo==='techo'); const r=OOBalcones.terraza(tid,{preset:'moderno'}); if(!r) return null; OOBalcones.crear(r.datos); return {ab:r.datos.abiertos, y:r.datos.y}`);
ok(ter && ter.ab.filter(Boolean).length === 3 && ter.ab.filter((x) => !x).length === 1, 'terraza: baranda en los 3 bordes sin pared', ter);

/* pasarela entre dos pisos a 3 m, separados 4 m */
const pas = await js(`await OOAsistente.herramientas.construir({pisos:[{x:-20,z:12,ancho:4,fondo:4,y:2.8,grosor:0.2},{x:-12,z:12,ancho:4,fondo:4,y:2.8,grosor:0.2}]}); await new Promise(r=>setTimeout(r,400));
  const r=OOBalcones.pasarela([-18.5,3,12],[-13.5,3,12],{preset:'industrial',ancho:1.4}); const id=OOBalcones.crear(r.datos); await new Promise(r=>setTimeout(r,400)); return {L:r.datos.sx, x:r.datos.x, id}`);
ok(Math.abs(pas.L - 4.6) < 0.08 && Math.abs(pas.x + 16) < 0.05, 'la pasarela se pega a los dos bordes y entra 15 cm en cada piso (largo ' + pas.L + ')');
/* almenas encima del muro de castillo */
const alm = await js(`const r=OOBalcones.almena(${JSON.stringify(muroC)},{lado:1}); const id=OOBalcones.crear(r.datos); await new Promise(r=>setTimeout(r,300)); return {y:r.datos.y, id}`);
ok(Math.abs(alm.y - 9) < 0.01, 'almenas encima del muro (a 9 m)');

/* asistente: construir con balcones sobre una pared de la misma llamada (lado de fuera y nivel solos) */
const ia = await C({ paredes: [{ x1: 40, z1: 10, x2: 46, z2: 10, alto: 2.8, y: 2.8 }, { x1: 46, z1: 10, x2: 46, z2: 16, alto: 2.8, y: 2.8 }],
  pisos: [{ x: 43, z: 13, ancho: 6, fondo: 6, y: 2.6, grosor: 0.2 }], balcones: [{ tipo: 'balcon', pared: 0, u: 0, preset: 'madera' }, { tipo: 'balcon', pared: 7 }] });
const bia = await js(`const ids=${JSON.stringify(ia.ids)}.map(i=>i.slice(1)); const o=ids.map(i=>OOEditor.nuevos().get(i)).filter(x=>x&&x.tipo==='balcon')[0]; return o && {z:o.datos.z, giro:o.datos.giroY, y:o.datos.y+o.datos.grosor, ab:o.datos.abiertos}`);
ok(bia && Math.abs(bia.y - 2.812) < 0.03 && Math.abs(Math.abs(bia.giro) - 180) < 1, 'asistente: el balcón sale hacia fuera (−Z, sin piso) y al nivel del piso interior', bia);
ok(ia.errores.length === 1 && /pared 7/.test(ia.errores[0]), 'asistente: un balcón con una pared que no existe da un error claro', ia.errores);

/* Caminar: cruzar la pasarela y salir al balcón sin caerse por la baranda */
await js(`OOEditor.api.ponerVista('caminar'); await new Promise(r=>setTimeout(r,400)); return 1`);
const cruza = await js(`OOCaminar.ponerAtravesar(false); OOCaminar.teletransportar({x:-20.5,y:3,z:12}, -Math.PI/2); const A=OOEditor.api; A.andar.teclas.clear(); A.andar.teclas.add('KeyW'); for(let i=0;i<60;i++) OOCaminar.mover(1/30); A.andar.teclas.clear(); return OOCaminar.estado()`);
ok(cruza.pos[0] > -13 && Math.abs(cruza.pies - 3) < 0.1, 'Caminar: se cruza la pasarela de un piso al otro sin caer (x ' + cruza.pos[0].toFixed(2) + ', pies ' + cruza.pies.toFixed(2) + ')');
const balc = await js(`OOCaminar.teletransportar({x:0.4,y:2.8,z:1.5}, 0); const A=OOEditor.api; A.andar.yaw=Math.PI; A.andar.cambio=true; A.andar.teclas.add('KeyW'); for(let i=0;i<90;i++) OOCaminar.mover(1/30); A.andar.teclas.clear(); return OOCaminar.estado()`);
ok(balc.pos[2] > 3.3 && balc.pos[2] < 4.35 && Math.abs(balc.pies - 2.8) < 0.08, 'Caminar: se sale por la puerta al balcón y la baranda frena antes del borde (z ' + balc.pos[2].toFixed(2) + ', pies ' + balc.pies.toFixed(2) + ')');
await js(`OOEditor.api.ponerVista('3d'); return 1`);

const fotos = [await fotoEscena(N, 'balcon-casa', [0, 3, 2.5], [6, 6.5, 11]), await fotoEscena(N, 'balcon-castillo', [22, 5, -4], [30, 9, 8]), await fotoEscena(N, 'pasarela', [-16, 3, 12], [-14, 7, 20])];
if (dest) { fs.mkdirSync(dest, { recursive: true }); for (const f of fotos) fs.copyFileSync(f, dest + '/' + f.split('/').pop()); console.log('capturas copiadas a ' + dest); }
console.log('capturas en ' + N.S);
await N.fin();
