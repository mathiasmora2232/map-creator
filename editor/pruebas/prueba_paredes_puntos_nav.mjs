/* Editar puntos de las paredes (paredes_puntos.ts), Firefox sin ventana. Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_paredes_puntos_nav.mjs http://127.0.0.1:18100 [carpeta para las capturas]
   Dos paredes unidas en L, con una puerta en cada una. Con el ratón: Tab entra; mover el extremo libre (la puerta no se mueve);
   doble clic en la pared: punto nuevo (la puerta se queda en su tramo y en su sitio); arrastrar el cubo verde: pared curva con la
   puerta sobre el arco y su vano abierto; partir la pared curva en dos arcos; elegir un punto y Supr lo quita; deshacer todo deja el
   mapa como estaba. */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18100', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-paredes-pts-');
const { js, ok, dormir } = N;
const ruta = (n) => (dest ? dest + '/' : '') + n;
const pid = await N.cuentaYMapa('ParedesPuntos');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`return !!window.OOParedesPuntos && !!window.OOParedesCalc`), 'carga el modo de puntos de pared');

const raton = (tipo, p) => js(`const q=__editor.proyectar(${JSON.stringify(p)}), el=OOEditor.api.dom;
  el.dispatchEvent(new PointerEvent('${tipo}',{clientX:q.x,clientY:q.y,button:0,buttons:${tipo === 'pointerup' ? 0 : 1},pointerId:1,pointerType:'mouse',bubbles:true})); return 1`);
const arrastrar = async (de, a, pasos = 6) => {
  await raton('pointermove', de); await raton('pointerdown', de);
  for (let i = 1; i <= pasos; i++) await raton('pointermove', de.map((v, j) => v + (a[j] - v) * i / pasos));
  await raton('pointerup', a); await dormir(400);
};
const clic = async (p) => { await raton('pointermove', p); await raton('pointerdown', p); await raton('pointerup', p); await dormir(300); };
const dobleClic = async (p) => { await js(`const q=__editor.proyectar(${JSON.stringify(p)}); OOEditor.api.dom.dispatchEvent(new MouseEvent('dblclick',{clientX:q.x,clientY:q.y,button:0,bubbles:true})); return 1`); await dormir(500); };
const tecla = (key) => js(`window.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true})); await new Promise(r=>setTimeout(r,300)); return 1`);
const muros = () => js(`return [...OOEditor.nuevos().values()].filter(o=>OOEditor.api.tipoBase(o.tipo)==='muro').map(o=>({id:o.id, d:o.datos}))`);
const puertas = () => js(`return [...OOEditor.nuevos().values()].filter(o=>OOEditor.api.tipoBase(o.tipo)==='puerta').map(o=>({id:o.id, d:o.datos}))`);
/* claves ordenadas: lo que vuelve a leer del servidor trae el mismo JSON con otro orden (jsonb) */
const huella = () => js(`const orden=(v)=>Array.isArray(v)?v.map(orden):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,orden(v[k])])):v;
  return JSON.stringify([...OOEditor.nuevos().values()].map(o=>[o.id,o.tipo,JSON.stringify(orden(o.datos))]).sort())`);
const cerca = (a, b, t = 0.02) => Math.abs(a - b) <= t;

/* dos paredes en L: (0,0)→(10,0) y (10,0)→(10,6), 2,6 m de alto; una puerta en cada una */
const r = await js(`return await OOAsistente.herramientas.construir({paredes:[{x1:0,z1:0,x2:10,z2:0,alto:2.6},{x1:10,z1:0,x2:10,z2:6,alto:2.6}], puertas:[{pared:0,u:-2},{pared:1,u:0.5}]})`);
await dormir(800);
ok(r && r.ids && r.ids.length >= 4, 'dos paredes y dos puertas', r);
const [w0, w1] = r.ids.slice(0, 2).map((k) => k.slice(1));
const p0 = (await puertas()).find((p) => p.d.muro === w0), p1 = (await puertas()).find((p) => p.d.muro === w1);
ok(p0 && cerca(p0.d.x, 3) && cerca(p0.d.z, 0), 'puerta 1 a 3 m del inicio', p0 && p0.d);
const h0 = await huella();
await js(`__editor.mirar([5,0,3],[4,16,17]); OOEditor.api.seleccionar(['n${w0}']); await new Promise(r=>setTimeout(r,300)); return 1`);
await N.foto(ruta('antes-paredes-puntos'));

/* Tab entra: tres puntos (dos extremos y la esquina) y un cubo de curva por pared */
await tecla('Tab');
ok(await js(`return OOParedesPuntos.activo()`), 'Tab con una pared elegida: modo puntos de pared');
let as = await js(`return OOParedesPuntos.asas()`);
ok(as.filter((a) => a.tipo === 'punto').length === 3 && as.filter((a) => a.tipo === 'curva').length === 2, 'asas: 3 puntos y 2 curvas (la pared y la que se le une)', as);
ok(await js(`return !document.querySelector('.oo-modo-paredes').hidden`), 'aviso del modo a la vista');
await N.foto(ruta('despues-paredes-puntos-modo'));

/* 1. mover el extremo libre (0,0) a (−4,0): la pared crece y la puerta no se mueve */
let ext = as.find((a) => a.tipo === 'punto' && cerca(a.pos[0], 0) && cerca(a.pos[2], 0));
await arrastrar(ext.pos, [-4, ext.pos[1], 0]);
let m = (await muros()).find((x) => x.id === w0), pu = (await puertas()).find((p) => p.id === p0.id);
ok(m && cerca(m.d.sx, 14, 0.05) && cerca(m.d.x1, -4, 0.05), 'arrastrar el extremo: la pared va de −4 a 10', m && m.d);
ok(pu && cerca(pu.d.x, 3) && cerca(pu.d.z, 0), 'la puerta se queda en su sitio del mundo', pu && pu.d);

/* 2. doble clic en la pared en x = 5: punto nuevo; la puerta (x = 3) sigue en el primer tramo */
await dobleClic([5, 1.3, 0]);
let ms = await muros();
ok(ms.length === 3, 'doble clic en la pared: queda partida en dos (3 paredes)', ms.map((x) => [x.d.x1, x.d.z1, x.d.x2, x.d.z2]));
pu = (await puertas()).find((p) => p.id === p0.id);
const tramo = ms.find((x) => x.id === pu.d.muro);
ok(pu && cerca(pu.d.x, 3) && tramo && Math.min(tramo.d.x1, tramo.d.x2) < 3 && Math.max(tramo.d.x1, tramo.d.x2) > 3, 'la puerta queda en el tramo que la contiene y en el mismo sitio', { pu: pu && pu.d, tramo: tramo && tramo.d });
ok(await js(`return OOParedesPuntos.activo() && OOParedesPuntos.vertices().length===4`), 'sigue en el modo, ahora con 4 puntos', await js(`return OOParedesPuntos.vertices()`));

/* 3. arrastrar el cubo verde de la pared (10,0)→(10,6) 1,5 m hacia fuera: curva, con la puerta sobre el arco y su vano abierto */
as = await js(`return OOParedesPuntos.asas()`);
const cv = as.find((a) => a.tipo === 'curva' && a.id === w1);
await arrastrar(cv.pos, [cv.pos[0] + 1.5, cv.pos[1], cv.pos[2]]);
m = (await muros()).find((x) => x.id === w1);
ok(m && cerca(Math.abs(m.d.curva || 0), 1.5, 0.06), 'arrastrar el cubo verde: pared curva con 1,5 m de flecha', m && m.d);
const enArco = await js(`const C=OOParedesCalc, o=OOEditor.nuevos().get('${w1}'), p=OOEditor.nuevos().get('${p1.id}'), s=C.sDe(o.datos,p.datos.x,p.datos.z), q=C.enS(o.datos,s);
  const hs=(o.huecos||[]).length, partes=OO.construir({tipo:o.tipo, datos:o.datos, huecos:o.huecos, ext:[0,0]});
  return {d:Math.hypot(q.x-p.datos.x,q.z-p.datos.z), giro:Math.abs(Math.sin((q.giro-p.datos.giroY)*Math.PI/180)), hs, dintel: partes.some(b=>b.p ? b.p[1]>1.5 && b.s[1]<1.2 : (b.y>1.5 && b.sy<1.2))}`);
ok(enArco.d < 0.01 && enArco.giro < 0.02, 'la puerta queda sobre el arco y mirando como la pared curva', enArco);
ok(enArco.hs === 1, 'la pared curva abre el vano de su puerta', enArco);
await N.foto(ruta('despues-pared-curva'));
const pd = (await puertas()).find((p) => p.id === p1.id).d;
await js(`OOEditor.api.seleccionar([]); __editor.mirar([${pd.x},1.2,${pd.z}],[${pd.x + 5},2.2,${pd.z + 1.5}]); await new Promise(r=>setTimeout(r,500)); return 1`);
await N.foto(ruta('despues-puerta-en-curva'));
await js(`__editor.mirar([5,0,3],[4,16,17]); OOEditor.api.seleccionar(['n${w1}']); OOParedesPuntos.entrar('${w1}'); await new Promise(r=>setTimeout(r,400)); return 1`);

/* 4. doble clic sobre el arco: dos arcos del mismo círculo que se tocan */
const medio = await js(`const q=OOParedesCalc.enS(OOEditor.nuevos().get('${w1}').datos, -1.8); return [q.x, 1.3, q.z]`);
await dobleClic(medio);
ms = await muros();
const curvas = ms.filter((x) => x.d.curva);
ok(ms.length === 4 && curvas.length === 2 && Math.sign(curvas[0].d.curva) === Math.sign(curvas[1].d.curva), 'partir la pared curva: dos paredes curvas', ms.map((x) => x.d.curva || 0));
const pt = (await puertas()).find((p) => p.id === p1.id);
ok(pt && curvas.some((c) => c.id === pt.d.muro), 'la puerta de la curva sigue en uno de los arcos', pt && pt.d);

/* 5. elegir el punto (5,0) y Supr: se une con su vecina en una recta de −4 a 10; la puerta no se mueve */
as = await js(`return OOParedesPuntos.asas()`);
const v5 = as.find((a) => a.tipo === 'punto' && cerca(a.pos[0], 5, 0.3) && cerca(a.pos[2], 0, 0.1));
await clic(v5.pos);
ok(/Supr/.test(await js(`return document.querySelector('.oo-modo-paredes').textContent`)), 'un clic elige el punto (el aviso dice Supr)');
await tecla('Delete');
ms = await muros();
const recta = ms.find((x) => !x.d.curva && cerca(Math.min(x.d.x1, x.d.x2), -4, 0.05) && cerca(Math.max(x.d.x1, x.d.x2), 10, 0.05));
ok(ms.length === 3 && recta, 'Supr quita el punto: una sola pared de −4 a 10', ms.map((x) => [x.d.x1, x.d.z1, x.d.x2, x.d.z2]));
pu = (await puertas()).find((p) => p.id === p0.id);
ok(pu && cerca(pu.d.x, 3) && pu.d.muro === recta.id, 'la puerta pasa a la pared que queda, en su sitio', pu && pu.d);
await N.foto(ruta('despues-paredes-puntos-final'));

/* 6. Esc sale; deshacer los cinco pasos deja el mapa como estaba; rehacer vuelve */
await tecla('Escape');
ok(!(await js(`return OOParedesPuntos.activo()`)), 'Esc sale del modo');
for (let i = 0; i < 5; i++) { await js(`OOEditor.api.hacerDeshacer(); return 1`); await dormir(250); }
for (let t = 0; t < 12 && (await huella()) !== h0; t++) await dormir(250);   // el último paso tarda un poco más si las paredes están en un grupo
ok((await huella()) === h0, 'deshacer 5 veces: paredes y puertas exactamente como estaban');
for (let i = 0; i < 5; i++) { await js(`OOEditor.api.hacerRehacer(); return 1`); await dormir(250); }
ok((await muros()).length === 3, 'rehacer 5 veces: vuelve el resultado');

/* 7. la API pura del modo (lo que usará el motor): mover un punto por número */
await js(`OOEditor.api.seleccionar(['n'+${JSON.stringify(recta.id)}]); OOParedesPuntos.entrar(); return 1`); await dormir(300);
const vs = await js(`return OOParedesPuntos.vertices()`), i10 = vs.findIndex((v) => cerca(v.p[0], 10, 0.05) && cerca(v.p[1], 0, 0.05));
await js(`OOParedesPuntos.moverPunto(${i10}, [11, -1]); return 1`); await dormir(400);
ms = await muros();
ok(ms.filter((x) => [[x.d.x1, x.d.z1], [x.d.x2, x.d.z2]].some(([a, b]) => cerca(a, 11, 0.05) && cerca(b, -1, 0.05))).length >= 2, 'mover la esquina: las dos paredes que llegan la siguen', ms.map((x) => [x.d.x1, x.d.z1, x.d.x2, x.d.z2]));
await tecla('Tab');
ok(!(await js(`return OOParedesPuntos.activo()`)), 'Tab sale del modo');

await N.fin();
