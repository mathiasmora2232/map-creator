/* Escalar en el editor con ratón y teclado DE VERDAD (WebDriver BiDi input.performActions, no eventos inventados). Contra un servidor de PRUEBA:
     node editor/pruebas/prueba_escalar_nav.mjs http://127.0.0.1:18100 [carpeta para las capturas]
   Para cada tipo (cubo, objeto, muro, suelo con polígono, losa con polígono, plataforma, modelo de la biblioteca, pieza, grupo y selección
   múltiple): tecla K, tirar del asa de la cara derecha (el lado izquierdo queda fijo), escribir «+1» y Enter, tirar de una esquina, tirar
   del cuerpo del objeto (en Escalar nunca lo mueve: escala desde el asa más cercana) y esperar al guardado (nada pisa el tamaño nuevo).
   El tamaño se mide en lo dibujado (OOEdicion.cajaSel sale de las mallas), no en los datos. */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18100', dest = process.argv[3] || null;
const N = await abrir(B, 'mc-escalar-');
const { js, ok, dormir, hasta } = N;
const ruta = (n) => (dest ? dest + '/' : '') + n;
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;

const pid = await N.cuentaYMapa('Escalar');
const modelo = await js(J + `return (await pe('/api/biblioteca/modelos','POST',{nombre:'Arco de prueba',proyecto:'${pid}',piezas:[
  {nombre:'pilar izquierdo',forma:'caja',tamano:[0.5,2.5,0.5],posicion:[-1.2,1.25,0],color:'#a0a0a0'},
  {nombre:'pilar derecho',forma:'caja',tamano:[0.5,2.5,0.5],posicion:[1.2,1.25,0],color:'#a0a0a0'},
  {nombre:'dintel',forma:'caja',tamano:[2.9,0.5,0.5],posicion:[0,2.75,0],color:'#a0a0a0'}]})).proyecto`);
ok(await N.abrirEditor(pid), 'abre el editor');
const quitarRecorrido = () => js(`for (let i=0;i<20;i++){ const b=document.querySelector('[data-r="saltar"]'); if(!b && !document.querySelector('.mcr-velo')) break; b?.click(); await new Promise(r=>setTimeout(r,250)); } return !document.querySelector('.mcr-velo')`);
await quitarRecorrido();
ok(await hasta(`return window.OOMotor && await OOMotor.listo && OOMotor.activo()`, 20000), 'el motor cargó');
await hasta(`return OOEditor.api.efectivos('assets').get('${modelo.asset_proyecto}')`, 15000);

/* ── la escena: cada cosa en su sitio, separadas ── */
const K = await js(`const A=OOEditor.api, N=(t,d,extra)=>{ const id=A.nuevoId(); A.guardar([{id, data:A.docNuevo(id,t,d,extra)}]); return 'n'+id; };
  const k={};
  k.cubo=N('proc:cubo',{x:-24,y:0,z:0,giroY:0,ancho:2,alto:1,fondo:2,sx:2,sy:1,sz:2});
  k.objeto=N('objeto:banca',{x:-16,y:0,z:0,giroY:0,sx:1.8,sy:0.85,sz:0.6});
  k.muro=N('muro',{x:-8,y:0,z:0,x1:-10,z1:0,x2:-6,z2:0,sx:4,sy:2.6,sz:0.2,giroY:0});
  k.suelo=N('habitacion',{x:0,y:0,z:0,giroY:0,puntos:[[-2,-1.5],[2,-1.5],[2,1.5],[-2,1.5]],area:12,sx:4,sz:3,sy:0.03,alto:2.6,suelo:true});
  k.losa=N('fundacion',{x:8,y:0,z:0,giroY:0,forma:'poligono',puntos:[[-2,-2],[2,-2],[2,2],[-2,2]],sx:4,sy:0.3,sz:4,elevacion:0.3});
  k.plataforma=N('fundacion',{x:16,y:0,z:0,giroY:0,sx:3,sy:0.4,sz:3,elevacion:0.4});
  k.modelo=N('${modelo.tipo_para_colocar}',{x:24,y:0,z:0,giroY:0,sx:2.9,sy:3,sz:0.5});
  k.g1=N('fundacion',{x:-6,y:0,z:12,giroY:0,sx:2,sy:0.4,sz:2,elevacion:0.4}); k.g2=N('fundacion',{x:-2,y:0,z:12,giroY:0,sx:2,sy:0.4,sz:2,elevacion:0.4});
  k.m1=N('fundacion',{x:6,y:0,z:12,giroY:0,sx:2,sy:0.4,sz:2,elevacion:0.4}); k.m2=N('objeto:banca',{x:10,y:0,z:12,giroY:0,sx:1.8,sy:0.85,sz:0.6});
  await new Promise(r=>setTimeout(r,600)); return k`);
/* pieza del creador (partes) insertada: entra como modelo enlazado */
K.pieza = await js(`const r=await fetch('/api/piezas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Banco pieza '+Date.now(),origen:'modelo',categoria:'muebles',contenido:{partes:[{forma:'caja',centro:[0,0.45,0],tamano:[1.6,0.08,0.45],color:'#8a5a34'},{forma:'caja',centro:[-0.7,0.22,0],tamano:[0.08,0.45,0.4],color:'#5a3a24'},{forma:'caja',centro:[0.7,0.22,0],tamano:[0.08,0.45,0.4],color:'#5a3a24'}]}})});
  const p=await r.json(); const pz=await OOPiezas.completa(p.id); const ids=await OOPiezas.insertar(pz,18,0,12,0); await new Promise(r=>setTimeout(r,900)); return 'n'+ids[0]`);
/* grupo de dos plataformas */
await js(`OOEditor.api.seleccionar(['${K.g1}','${K.g2}']); window.dispatchEvent(new KeyboardEvent('keydown',{key:'g',code:'KeyG',ctrlKey:true,bubbles:true})); await new Promise(r=>setTimeout(r,600)); return 1`);
const gid = await js(`return OOEditor.api.grupoDe('${K.g1}')`);
ok(!!gid, 'grupo de dos plataformas', gid);
await hasta(`return [...OOEditor.nuevos().keys()].length >= 11`, 5000);

const casos = [
  ['cubo', [K.cubo]], ['objeto (banca)', [K.objeto]], ['muro', [K.muro]], ['suelo con polígono', [K.suelo]], ['losa con polígono', [K.losa]],
  ['plataforma', [K.plataforma]], ['modelo de la biblioteca', [K.modelo]], ['pieza', [K.pieza]], ['grupo', [K.g1, K.g2]], ['selección múltiple', [K.m1, K.m2]],
];
const P = (p) => js(`return __editor.proyectar(${JSON.stringify(p)})`);
const caja = () => js(`const c=OOEdicion.cajaSel(); return c && {mn:c.mn, mx:c.mx, L:c.mx.map((v,i)=>+(v-c.mn[i]).toFixed(3))}`);
const asas = () => js(`return OOEdicion.asas()`);
const cara = (l, eje, sg) => l.find((a) => a.tipo === 'cara' && a.eje === eje && a.sg === sg);
const lejos = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/* punto del mundo d metros más allá del asa, hacia fuera de la caja (de la cara opuesta a esta) */
const fuera = (a, op, d) => { const u = a.pos.map((v, i) => v - op.pos[i]), n = Math.hypot(...u); return a.pos.map((v, i) => v + u[i] / n * d); };
let primera = true;

const encuadrar = () => js(`const A=OOEditor.api; const c=A.cajaEntidades(A.sel), p=c.getCenter(new A.THREE.Vector3()), s=c.getSize(new A.THREE.Vector3()), L=Math.max(s.x,s.z,2);
  __editor.mirar(p.toArray(), [p.x+L*0.35, p.y+L*1.1+3, p.z+L*1.6+4]); await new Promise(r=>setTimeout(r,350)); return 1`);
for (const [nombre, keys] of casos.filter(([n]) => !process.env.SOLO || process.env.SOLO.split(',').some(x => n.startsWith(x)))) {
  await js(`const A=OOEditor.api; A.ponerGizmo('translate'); A.seleccionar(${JSON.stringify(keys)}); document.activeElement && document.activeElement.blur && document.activeElement.blur();
    const c=A.cajaEntidades(A.sel), p=c.getCenter(new A.THREE.Vector3()), s=c.getSize(new A.THREE.Vector3()), L=Math.max(s.x,s.z,2);
    __editor.mirar(p.toArray(), [p.x+L*0.35, p.y+L*1.1+3, p.z+L*1.6+4]); return 1`);
  await dormir(500);
  await N.teclear('k'); await dormir(450);
  const est = await js(`return {gizmo:OOEditor.api.gizmoModo, modo:OOEdicion.modo(), sel:OOEditor.api.sel.length}`);
  if (!ok(est.gizmo === 'scale' && est.modo === 'escalar', `${nombre}: la tecla K pone el modo Escalar con su caja`, est)) continue;
  if (primera && dest) { await N.foto(ruta('escalar-asas')); primera = false; }
  const l0 = await asas(), c0 = await caja();
  const der = cara(l0, 'x', 1), izq = cara(l0, 'x', -1);
  if (!ok(der && izq && l0.filter((a) => a.tipo === 'esquina').length === 4, `${nombre}: asas en las caras y en las esquinas`, l0.length)) continue;

  // 1) asa de la cara derecha: +2 m, la izquierda no se mueve
  const p0 = await P(der.pos), p1 = await P(fuera(der, izq, 2));
  await N.arrastrar(p0.x, p0.y, p1.x, p1.y); await dormir(400);
  const c1 = await caja(), l1 = await asas();
  ok(Math.abs(c1.L[0] - (c0.L[0] + 2)) < 0.4 && lejos(cara(l1, 'x', -1).pos, izq.pos) < 0.05, `${nombre}: tirar del asa derecha crece ~2 m y el lado izquierdo queda fijo`, { antes: c0.L, despues: c1.L, izq0: izq.pos, izq1: cara(l1, 'x', -1).pos });

  // 2) medida exacta: «+1» y Enter
  await N.teclear('+1', 'Enter'); await dormir(400);
  const c2 = await caja();
  ok(Math.abs(c2.L[0] - (c1.L[0] + 1)) < 0.03, `${nombre}: escribir «+1» y Enter suma 1 m exacto`, { antes: c1.L, despues: c2.L });

  await encuadrar();
  // 3) esquina de delante a la derecha: +1 m en ancho y +1 m en fondo
  const l2 = await asas(), esq = l2.find((a) => a.tipo === 'esquina' && a.sx === 1 && a.sz === 1);
  const q0 = await P(esq.pos), q1 = await P([esq.pos[0] + 1, esq.pos[1], esq.pos[2] + 1]);
  await N.arrastrar(q0.x, q0.y, q1.x, q1.y); await dormir(400);
  const c3 = await caja();
  ok(Math.abs(c3.L[0] - (c2.L[0] + 1)) < 0.4 && Math.abs(c3.L[2] - (c2.L[2] + 1)) < 0.4, `${nombre}: tirar de una esquina +1 m en diagonal agranda ancho y fondo ~1 m`, { antes: c2.L, despues: c3.L, esq: esq.pos, mn: c2.mn, mx: c2.mx, q0, q1, bajo: await js(`const e=document.elementFromPoint(${Math.round(q0.x)},${Math.round(q0.y)}); return e && (e.tagName+'.'+(e.getAttribute('class')||''))`) });

  await encuadrar();
  // 4) el cuerpo del objeto, cerca del lado derecho: en Escalar escala desde esa cara, nunca mueve
  const l3 = await asas(), d3 = cara(l3, 'x', 1), i3 = cara(l3, 'x', -1);
  const dentro = d3.pos.map((v, i) => v + (i3.pos[i] - v) * 0.12); dentro[1] = c3.mx[1] > c3.mn[1] + 0.05 ? (await js(`const c=OOEditor.api.cajaEntidades(OOEditor.api.sel); return c.max.y`)) : dentro[1];
  const b0 = await P(dentro), b1 = await P(fuera({ pos: dentro }, i3, 1));
  await N.arrastrar(b0.x, b0.y, b1.x, b1.y); await dormir(400);
  const c4 = await caja(), l4 = await asas();
  ok(Math.abs(cara(l4, 'x', -1).pos[0] - i3.pos[0]) < 0.05 && c4.L[0] > c3.L[0] + 0.4, `${nombre}: arrastrar el cuerpo en Escalar escala (no mueve)`, { antes: c3.L, despues: c4.L, izq0: i3.pos, izq1: cara(l4, 'x', -1).pos });

  // 5) guardado: tras un rato el tamaño sigue (nada lo pisa) y lo guardado coincide con lo dibujado
  await dormir(1200);
  const c5 = await caja();
  const guardado = await js(`const A=OOEditor.api; return ${JSON.stringify(keys)}.every(k=>{ if(k[0]!=='n') return true; const o=OOEditor.nuevos().get(k.slice(1)), d=A.efectivos().get(o.docId); return d && JSON.stringify(d.datos)===JSON.stringify(A.docActualizado(o)?.datos ?? d.datos); })`);
  ok(Math.abs(c5.L[0] - c4.L[0]) < 0.01 && Math.abs(c5.L[2] - c4.L[2]) < 0.01 && guardado, `${nombre}: el tamaño nuevo se queda al guardar`, { c4: c4.L, c5: c5.L, guardado });
}

/* ── vista en planta: la cara de arriba no tiene asa (se ve de canto) y la derecha y el cuerpo escalan ── */
await js(`const A=OOEditor.api; A.ponerVista('planta'); await new Promise(r=>setTimeout(r,500)); A.seleccionar(['${K.plataforma}']); A.ponerGizmo('scale'); __editor.mirar && 0; A.encuadrarCaja ? A.encuadrarCaja(A.cajaEntidades(A.sel)) : 0; await new Promise(r=>setTimeout(r,600)); return 1`);
{
  const l = await asas(), c0 = await caja(), d = cara(l, 'x', 1), i = cara(l, 'x', -1), arriba = cara(l, 'y', 1);
  ok(arriba && !arriba.visible && d && d.visible, 'planta: el asa de arriba se esconde (se ve de canto) y la de la derecha se ve', { arriba, d });
  const p0 = await P(d.pos), p1 = await P(fuera(d, i, 1.5));
  await N.arrastrar(p0.x, p0.y, p1.x, p1.y); await dormir(400);
  const c1 = await caja(), l1 = await asas(), d1 = cara(l1, 'x', 1), i1 = cara(l1, 'x', -1);
  ok(Math.abs(c1.L[0] - (c0.L[0] + 1.5)) < 0.4 && Math.abs(i1.pos[0] - i.pos[0]) < 0.05, 'planta: tirar del asa derecha crece y el lado izquierdo queda fijo', { antes: c0.L, despues: c1.L, izq0: i.pos, izq1: i1.pos });
  const dentro = d1.pos.map((v, j) => v + (i1.pos[j] - v) * 0.15), b0 = await P(dentro), b1 = await P(fuera({ pos: dentro }, i1, 1));
  await N.arrastrar(b0.x, b0.y, b1.x, b1.y); await dormir(400);
  const c2 = await caja(), i2 = cara(await asas(), 'x', -1);
  ok(c2.L[0] > c1.L[0] + 0.4 && Math.abs(i2.pos[0] - i1.pos[0]) < 0.05, 'planta: arrastrar el cuerpo escala, no mueve', { antes: c1.L, despues: c2.L, izq1: i1.pos, izq2: i2.pos });
  await js(`OOEditor.api.ponerVista('3d'); await new Promise(r=>setTimeout(r,500)); return 1`);
}

/* ── aspecto de las asas: tamaño constante en pantalla, hover y cursor ── */
await js(`const A=OOEditor.api; A.seleccionar(['${K.plataforma}']); A.ponerGizmo('scale'); __editor.mirar([16,0.4,0],[17,9,12]); return 1`); await dormir(600);
const tam = () => js(`const r=[...document.querySelectorAll('.oo-asa-escala .asa.esquina')].filter(e=>e.getAttribute('visibility')!=='hidden').map(e=>e.querySelector('.forma').getBoundingClientRect()); return r.length ? +Math.max(...r.map(b=>b.width)).toFixed(1) : 0`);
const t1 = await tam();
await js(`__editor.mirar([16,0.4,0],[18,30,40]); return 1`); await dormir(600);
const t2 = await tam();
ok(t1 >= 12 && Math.abs(t1 - t2) < 1, 'las asas miden lo mismo en pantalla cerca y lejos (y no son diminutas)', { cerca: t1, lejos: t2 });
await encuadrar(); await dormir(300);
const ad = (await asas()).find((a) => a.tipo === 'cara' && a.eje === 'x' && a.sg === 1), pa = await P(ad.pos);
await N.moverRaton(pa.x + 6, pa.y + 5); await dormir(250);
const hover = await js(`const a=document.querySelector('.oo-asa-escala .asa.on'); const el=document.elementFromPoint(${Math.round(pa.x + 6)}, ${Math.round(pa.y + 5)});
  return {asa: !!a && a.classList.contains('cara'), on: !!a, cursor: a ? getComputedStyle(a).cursor : '', encima: el && (el.closest('[data-asa]') ? 'asa' : el.tagName + '.' + (el.className || ''))}`);
ok(hover.asa && hover.on && /resize/.test(hover.cursor), 'pasar por encima de un asa (cerca, no justo encima): se resalta y el cursor es de redimensionar', hover);
const ver = await js(`const s=getComputedStyle(document.querySelector('.oo-asa-escala path.bajo')); return {caja: (document.querySelector('.oo-asa-escala path.alto').getAttribute('d')||'').length > 50, borde: s.stroke}`);
ok(ver.caja, 'la caja de la selección se dibuja (línea clara sobre otra oscura)', ver);
if (dest) await N.foto(ruta('escalar-asas-lejos'));
await N.fin();
