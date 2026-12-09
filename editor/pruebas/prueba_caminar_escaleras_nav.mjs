/* Caminar por escaleras y rampas de murallas sobre terreno con relieve (Firefox sin ventana), contra un servidor de PRUEBA:
     node editor/pruebas/prueba_caminar_escaleras_nav.mjs http://127.0.0.1:8000
   El caso del castillo: el patio es terreno a 2 m y la muralla mide 6 m. Antes Caminar no veía el terreno (se andaba a cota 0 por debajo)
   y las rampas y escaleras apoyadas en él quedaban a más de un paso: no se podía subir, y al bajar se acababa bajo tierra.
   - entrar en Caminar sobre el terreno; subir por una ladera suave; un barranco más alto que un paso frena
   - rampa vieja y escalera nueva desde el patio hasta el paseo de la muralla: subir y volver a bajar al terreno (no a cota 0)
   - en terreno plano (sin relieve) todo sigue igual: subir y bajar por la escalera hasta el suelo */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-caminar-esc-');
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Caminar escaleras');
ok(await N.abrirEditor(pid), 'abre el editor');

/* terreno: patio a 2 m (z > 2), ladera suave al este (x > 30: de 0 a 2 m en 10 m) y un barranco de 3 m al oeste (x < −30) */
const T = await js(`OOTerreno.asegurar(); const t=OOTerreno.datos(); const {x0,z0,paso,nx,nz,alt}=t;
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){ const x=x0+i*paso, z=z0+j*paso; let h=0;
    if (z>2 && x>-30 && x<30) h=2;
    if (x>=30 && x<40 && z>2) h=2*(1-(x-30)/10);
    if (x<=-30 && z>2) h=5;
    alt[j*nx+i]=h; }
  OOTerreno.refrescar(); return {paso, h:OOTerreno.alturaEn(0,10), h2:OOTerreno.alturaEn(-40,10)}`);
ok(Math.abs(T.h - 2) < 0.01 && Math.abs(T.h2 - 5) < 0.01, 'terreno de prueba: patio a 2 m y barranco a 5 m', T);

/* muralla de 6 m (gruesa: el paseo va encima), rampa vieja y escalera nueva desde el terreno del patio */
const C = (o) => js(`return await OOAsistente.herramientas.construir(${JSON.stringify(o)})`);
await C({ paredes: [{ x1: -25, z1: 0, x2: 25, z2: 0, alto: 6, grosor: 1.6, nombre: 'Muralla' }] });
await js(`const A=OOEditor.api, id=A.nuevoId(); const d={x:-10, y:2, z:0, giroY:90, alto:4, pendiente:50, ancho:1.6, barandas:'ninguna'}; A.guardar([{id,data:A.docNuevo(id,'rampa',d)}]); await new Promise(r=>setTimeout(r,300));
  const o=OOEditor.nuevos().get(id); const n=Object.assign({},o.datos); n.z=0.8+n.sx/2; const v=o.datos; o.datos=n; const doc=A.docActualizado(o); o.datos=v; A.guardar([doc]); await new Promise(r=>setTimeout(r,300)); return 1`);
const esc = await C({ escaleras: [{ x: 10, z: 12, y: 2, llegada: [10, 0.8], alto: 4, preset: 'castillo', forma: 'recta', nombre: 'Escalera de la muralla' }] });
ok(esc.creados === 1, 'escalera nueva del patio al paseo', esc.errores);
await dormir(500);

const A_ = `const A=OOEditor.api;`;
const andar = (x, z, yaw, pasos, y, hastaZ) => js(`${A_} if(A.vista!=='caminar'){ A.ponerVista('caminar'); await new Promise(r=>setTimeout(r,300)); } OOCaminar.ponerAtravesar(false);
  ${y != null ? `OOCaminar.teletransportar({x:${x},y:${y},z:${z}}, ${yaw});` : ''} A.andar.yaw=${yaw}; A.andar.cambio=true; A.andar.teclas.clear(); A.andar.teclas.add('KeyW');
  for(let i=0;i<${pasos};i++){ OOCaminar.mover(1/30); ${hastaZ != null ? `if (OOCaminar.estado().pos[2] < ${hastaZ}) break;` : ''} } A.andar.teclas.clear(); for(let i=0;i<20;i++) OOCaminar.mover(1/30); const s=OOCaminar.estado(); return {x:+s.pos[0].toFixed(2), z:+s.pos[2].toFixed(2), pies:+s.pies.toFixed(2)}`);

/* entrar en Caminar sobre el patio: los pies en el terreno (2 m), no a cota 0 */
const ent = await js(`${A_} A.ponerVista('3d'); __editor.mirar([0,2,10],[0,4.5,14]); await new Promise(r=>setTimeout(r,200)); A.ponerVista('caminar'); await new Promise(r=>setTimeout(r,300)); return +OOCaminar.estado().pies.toFixed(2)`);
ok(Math.abs(ent - 2) < 0.05, 'entrar en Caminar sobre el terreno: los pies a 2 m (' + ent + ')');
/* ladera suave: de 2 m a 0 m andando hacia el este (+X) y vuelta */
const l1 = await andar(25, 10, -Math.PI / 2, 150, 2.0);
ok(l1.x > 40 && Math.abs(l1.pies) < 0.05, 'bajar por la ladera hasta 0 m siguiendo el terreno', l1);
const l2 = await andar(l1.x, 10, Math.PI / 2, 150);
ok(l2.x < 30 && Math.abs(l2.pies - 2) < 0.05, 'subir la ladera de vuelta al patio (2 m)', l2);
/* barranco de 3 m: frena */
const b1 = await andar(-25, 10, Math.PI / 2, 120, 2.0);
ok(b1.x > -30 && Math.abs(b1.pies - 2) < 0.05, 'un barranco de 3 m frena como una pared', b1);

/* rampa vieja: subir desde el patio al paseo y volver a bajar al terreno */
const r1 = await andar(-10, 10.5, 0, 260, 2.0, 0.2);
ok(r1.z < 0.9 && Math.abs(r1.pies - 6) < 0.05, 'rampa: se sube del patio (2 m) al paseo de la muralla (6 m)', r1);
const r2 = await andar(-10, -0.2, Math.PI, 260, 6.0);
ok(r2.z > 9 && Math.abs(r2.pies - 2) < 0.05, 'rampa: se baja del paseo al terreno del patio (2 m, no 0)', r2);
/* escalera nueva: lo mismo */
const e1 = await andar(10, 13.5, 0, 300, 2.0, 0.2);
ok(e1.z < 0.9 && Math.abs(e1.pies - 6) < 0.05, 'escalera: se sube del patio al paseo', e1);
const e2 = await andar(10, -0.2, Math.PI, 300, 6.0);
ok(e2.z > 12 && Math.abs(e2.pies - 2) < 0.05, 'escalera: se baja del paseo al terreno del patio', e2);

/* sin relieve: una escalera del suelo (0 m) a una losa a 3 m sigue igual */
await js(`${A_} A.ponerVista('3d'); const t=OOTerreno.datos(); t.alt.fill(0); OOTerreno.refrescar(); return 1`);
await C({ pisos: [{ x: 0, z: 40, ancho: 6, fondo: 6, y: 2.8, grosor: 0.2 }], escaleras: [{ x: 0, z: 52, llegada: [0, 43], alto: 3, preset: 'madera', forma: 'recta' }] });
await dormir(500);
const p1 = await andar(0, 54, 0, 300, 0, 41);
ok(p1.z < 43 && Math.abs(p1.pies - 3) < 0.05, 'sin relieve: subir la escalera a la losa (3 m)', p1);
const p2 = await andar(0, 41, Math.PI, 300, 3);
ok(p2.z > 50 && Math.abs(p2.pies) < 0.05, 'sin relieve: bajar al suelo (0 m)', p2);
/* escalones sueltos: uno de 48 cm se sube (el paso es de 50 cm), uno de 60 cm frena */
await js(`OOEditor.api.ponerVista('3d'); return 1`);
await C({ pisos: [{ x: 20, z: 40, ancho: 3, fondo: 3, y: 0.28, grosor: 0.2, nombre: 'Escalón de 48 cm' }, { x: 28, z: 40, ancho: 3, fondo: 3, y: 0.4, grosor: 0.2, nombre: 'Escalón de 60 cm' }] });
await dormir(400);
const s1 = await andar(20, 44, 0, 40, 0);
ok(s1.z < 41.3 && Math.abs(s1.pies - 0.49) < 0.03, 'un escalón de 48 cm se sube', s1);
const s2 = await andar(28, 44, 0, 40, 0);
ok(s2.z > 41.4 && s2.pies < 0.05, 'uno de 60 cm frena', s2);
await js(`OOEditor.api.ponerVista('3d'); return 1`);
await N.fin();
