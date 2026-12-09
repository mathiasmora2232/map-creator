/* Escaleras nuevas en el navegador (Firefox sin ventana). Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_escaleras_nav.mjs http://127.0.0.1:8000 [carpeta para las capturas de los presets]
   - Herramienta con clics de verdad: salida en el suelo y llegada sobre un piso alto → escalera nueva que termina en el borde.
   - Una pared en medio con la forma «recta»: aparecen tarjetas con las formas que caben; elegir una la crea.
   - Desde debajo de una losa: la losa se abre sola (hueco) sobre la escalera.
   - Asas (salida, llegada, ancho, descanso, alto) y el inspector; «Pasar a la escalera nueva» convierte una vieja.
   - La IA (construir con llegada y preset) usa el solucionador y avisa si la forma pedida no cabía.
   - Caminar: se sube por la escalera hasta el piso de arriba y se baja.
   - Capturas de los presets (madera en L, flotante, industrial en U, castillo). */
import { abrir, fotoEscena } from './navegador.mjs';
import fs from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8000', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-escaleras-');
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Escaleras');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!(window.OOEscaleraPlan && window.OOEscaleraNueva && window.OOBarandas)`), 'cargan los módulos de la escalera nueva');

/* escena: un piso alto (cara de arriba a 2,8 m) y una pared aparte */
const r = await js(`return await OOAsistente.herramientas.construir({ pisos:[{x:9,z:0,ancho:6,fondo:6,y:2.6,grosor:0.2,nombre:'Piso alto'}] })`);
const idPiso = r.ids[0].slice(1); await dormir(800);
const tope = await js(`const o=OOEditor.nuevos().get(${JSON.stringify(idPiso)}); return OOAnclajes.tope(o.tipo,o.datos)`);
ok(Math.abs(tope - 2.8) < 0.02, 'el piso alto tiene la cara de arriba a 2,8 m (' + tope + ')');

/* clic de verdad en la vista: proyecta un punto del mapa a la pantalla y manda los eventos del puntero */
const clic = (p) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  const ev=(t)=>el.dispatchEvent(new PointerEvent(t,{clientX:q.x,clientY:q.y,button:0,buttons:t==='pointerup'?0:1,pointerId:1,pointerType:'mouse',bubbles:true}));
  ev('pointermove'); ev('pointerdown'); ev('pointerup'); await new Promise(r=>setTimeout(r,120)); return q`);
await js(`__editor.mirar([4,1,0],[4,9,13]); return 1`); await dormir(500);
await js(`OOEditor.api.params.escalera2 = Object.assign(OOEditor.api.params.escalera2, {preset:'madera', forma:'auto', ancho:0, baranda:''}); __editor.ponerHerramienta('escalera',{forzar:true}); return 1`);
const antes = await js(`return __editor.ids('escalera').length`);
await clic([0.5, 0, 0]); await clic([9, 2.8, 0]); await dormir(600);
const creada = await js(`const ids=__editor.ids('escalera'); if (ids.length !== ${antes} + 1) return null; const d=OOEditor.nuevos().get(ids[ids.length-1]).datos; const P=OOEscaleraPlan.plan(d), f=OOEscaleraPlan.aMundo(d, OOEscaleraPlan.pieDe(d), P.fin); return {v:d.v, forma:d.forma, alto:d.alto, n:d.n, fin:f, preset:d.preset}`);
ok(creada && creada.v === 2 && creada.preset === 'madera', 'dos clics crean una escalera nueva con el preset elegido', creada);
ok(creada && Math.abs(creada.alto - 2.8) < 0.02 && creada.n === 16, 'el desnivel sale del piso de arriba (2,8 m, 16 peldaños)', creada);
ok(creada && Math.abs(creada.fin[0] - 6) < 0.05 && Math.abs(creada.fin[1]) < 0.05, 'termina justo en el borde del piso alto (x = 6)', creada && creada.fin);

/* pared en medio y forma recta: tarjetas con las que caben */
await js(`OOEditor.api.params.escalera2.forma='recta'; await OOAsistente.herramientas.construir({paredes:[{x1:3,z1:6,x2:3,z2:12,alto:3}]}); return 1`); await dormir(500);
await js(`__editor.mirar([4,1,9],[4,9,22]); __editor.ponerHerramienta('escalera',{forzar:true}); return 1`); await dormir(400);
const n2 = await js(`return __editor.ids('escalera').length`);
await clic([0.5, 0, 9]); await clic([5.3, 0, 9]); await dormir(500);
const tarj = await js(`const b=[...document.querySelectorAll('[data-esc-prop]')].filter(x=>x.dataset.escProp!=='x'); return b.map(x=>x.textContent)`);
ok(tarj.length >= 1 && !tarj.some((t) => /^Recta/.test(t)) && (await js(`return __editor.ids('escalera').length`)) === n2, 'la recta choca con la pared: no se crea y aparecen tarjetas con otras formas (' + tarj.map((t) => t.split(/\d/)[0]).join(' | ') + ')');
await js(`document.querySelector('[data-esc-prop="0"]').click(); return 1`); await dormir(500);
ok((await js(`return __editor.ids('escalera').length`)) === n2 + 1, 'elegir una tarjeta crea esa escalera');
await js(`OOEditor.api.params.escalera2.forma='auto'; __editor.ponerHerramienta('sel'); return 1`);

/* desde debajo de la losa: hueco automático */
const hueco = await js(`const X=OOEscaleraNueva; const res=X.proponer({S:[11,-2.4], E:[11,2.6], y:0, alto:2.8, preset:'industrial', forma:'U', datos:{giro:'der'}});
  if(!res.ok) return {motivo:res.motivo}; const p=res.propuestas.find(q=>q.forma==='U')||res.propuestas[0]; const id=X.crear(p.datos); await new Promise(r=>setTimeout(r,600));
  const piso=OOEditor.nuevos().get(${JSON.stringify(idPiso)}); return {id, forma:p.forma, huecos:Object.keys(piso.datos.agujeros_auto||{}).filter(k=>k===id||k.startsWith(id+'#')).length}`);
ok(hueco.huecos >= 1, 'una escalera que sube desde debajo abre el hueco en la losa (' + JSON.stringify(hueco) + ')');

/* asas e inspector */
await js(`__editor.seleccionar(['n'+${JSON.stringify(hueco.id)}]); return 1`); await dormir(500);
const asas = await js(`return OOAsas.lista().map(a=>a.id)`);
ok(['esc-pie', 'esc-fin', 'esc-ancho', 'esc-descanso', 'esc-alto'].every((k) => asas.includes(k)), 'asas de la U: salida, llegada, ancho, descanso y alto', asas);
ok(await js(`return !!document.querySelector('[data-sec="escalera2"] [data-esc2i="preset"]')`), 'el inspector muestra el panel de la escalera nueva');
const giro = await js(`const sel=document.querySelector('[data-esc2i="forma"]'); sel.value='L'; sel.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,500)); return OOEditor.nuevos().get(${JSON.stringify(hueco.id)}).datos.forma`);
ok(giro === 'L', 'cambiar la forma desde el inspector', giro);
/* escalera vieja → nueva */
const vieja = await js(`const id=OOEscaleras.crear({x:-10,z:8,y:0,alto:2.8,ancho:1.2,forma:'recta',estilo:'madera',barandas:'ambas',estiloBaranda:'barrotes'}); await new Promise(r=>setTimeout(r,400));
  __editor.seleccionar(['n'+id]); await new Promise(r=>setTimeout(r,400)); const pie0=OOEscaleras.pieDe(OOEditor.nuevos().get(id).datos);
  const b=document.querySelector('[data-esc2-a="convertir"]'); if(!b) return {sinBoton:true}; b.click(); await new Promise(r=>setTimeout(r,500));
  const d=OOEditor.nuevos().get(id).datos; return {v:d.v, preset:d.preset, pie0, pie1:OOEscaleraPlan.pieDe(d), baranda:d.baranda}`);
ok(vieja.v === 2 && Math.hypot(vieja.pie0[0] - vieja.pie1[0], vieja.pie0[1] - vieja.pie1[1]) < 0.02 && vieja.baranda.izq.estilo === 'barrotes', '«Pasar a la escalera nueva» conserva el pie y las barandas', vieja);

/* la IA: construir con llegada; la recta no cabe por una pared de la misma llamada → otra forma y aviso */
const ia = await js(`return await OOAsistente.herramientas.construir({paredes:[{x1:-18,z1:-6,x2:-18,z2:6,alto:3}], escaleras:[{x:-22,z:0,alto:2.8,llegada:[-15,0],preset:'castillo',forma:'recta',nombre:'De la IA'}]})`);
const dIA = await js(`const id=${JSON.stringify((ia.ids || []).slice(-1)[0] || '')}.slice(1); const o=OOEditor.nuevos().get(id); return o ? {v:o.datos.v, forma:o.datos.forma, preset:o.datos.preset} : null`);
ok(dIA && dIA.v === 2 && dIA.preset === 'castillo' && dIA.forma !== 'recta' && (ia.avisos || []).some((a) => /no cabe/.test(a)), 'la IA con llegada: la recta choca y pone otra forma, con aviso (' + JSON.stringify(dIA) + ' ' + JSON.stringify(ia.avisos) + ')');

/* caminar: subir por la primera escalera hasta el piso alto y volver a bajar */
await js(`__editor.seleccionar([]); OOEditor.api.ponerVista('caminar'); await new Promise(r=>setTimeout(r,500)); return 1`);
const andar = (x, z, yaw, seg) => js(`OOCaminar.ponerAtravesar(false); OOCaminar.teletransportar({x:${x},y:0,z:${z}}, ${yaw}); const A=OOEditor.api; A.andar.teclas.clear(); A.andar.teclas.add('KeyW');
  for (let i=0;i<${Math.round(seg * 30)};i++) OOCaminar.mover(1/30); A.andar.teclas.clear(); return OOCaminar.estado()`);
/* yaw: −π/2 mira hacia +X */
const arriba = await andar(1.2, 0, -Math.PI / 2, 1.8);
ok(Math.abs(arriba.pies - 2.8) < 0.08 && arriba.pos[0] > 6.3, 'Caminar: se sube por la escalera hasta el piso alto (pies ' + arriba.pies.toFixed(2) + ', x ' + arriba.pos[0].toFixed(2) + ')');
const abajo = await js(`const A=OOEditor.api; A.andar.yaw=Math.PI/2; A.andar.cambio=true; A.andar.teclas.add('KeyW'); for(let i=0;i<75;i++) OOCaminar.mover(1/30); A.andar.teclas.clear(); return OOCaminar.estado()`);
ok(abajo.pies < 0.1 && abajo.pos[0] < 1, 'y se baja hasta el suelo (pies ' + abajo.pies.toFixed(2) + ')');
await js(`OOEditor.api.ponerVista('3d'); return 1`);

/* capturas de presets, cada uno contra su piso alto */
const fotos = [];
const presets = [['madera', 'L', 'izq', 'Casa de madera en L'], ['flotante', 'recta', 'izq', 'Moderna flotante'], ['industrial', 'U', 'der', 'Industrial en U'], ['castillo', 'recta', 'izq', 'Castillo']];
const X0 = [-28, -13, 2, 17], Z0 = -14;
for (let i = 0; i < presets.length; i++) {
  const [preset, forma, giro] = presets[i], fx = X0[i];
  await js(`await OOAsistente.herramientas.construir({pisos:[{x:${fx + 6},z:${Z0},ancho:5,fondo:7,y:2.6,grosor:0.2}], paredes:[{x1:${fx + 3.5},z1:${Z0 - 3.5},x2:${fx + 8.5},z2:${Z0 - 3.5},alto:2.6,y:2.8}]});
    const X=OOEscaleraNueva; const res=X.proponer({S:[${fx - 2},${Z0 - 2.6}], E:[${fx + 3.5},${Z0 - 2.6}], y:0, alto:2.8, preset:'${preset}', forma:'${forma}', datos:{giro:'${giro}'}});
    const p=res.propuestas.find(q=>q.forma==='${forma}')||res.propuestas[0]; X.crear(p.datos); await new Promise(r=>setTimeout(r,500)); return p.forma`);
}
await dormir(800);
for (let i = 0; i < presets.length; i++) fotos.push(await fotoEscena(N, 'preset-' + presets[i][0], [X0[i] + 1.2, 1.2, Z0 - 1.8], [X0[i] - 3.2, 3.9, Z0 + 4.4]));
if (dest) { fs.mkdirSync(dest, { recursive: true }); for (const f of fotos) fs.copyFileSync(f, dest + '/escalera-' + f.split('/').pop()); console.log('capturas copiadas a ' + dest); }
console.log('capturas en ' + N.S);
await N.fin();
