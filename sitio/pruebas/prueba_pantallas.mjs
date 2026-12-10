/* Pantallas de laptop (16" a 100 % y 125 %): menú Exportar del editor, menú contextual, botón «Nuevo mapa», etiqueta de las tarjetas y
   barra lateral del panel. Comprueba que nada se monte, se aplaste ni se salga de la ventana, y deja capturas.
   Contra un servidor de PRUEBA (no llama a la API real de Claude):
       node sitio/pruebas/prueba_pantallas.mjs http://127.0.0.1:8000 [carpeta] [etiqueta]
   Tamaños en px CSS (lo que queda dentro del navegador): pantalla menos ~110 px de barras; con zoom 125 % se divide entre 1,25. */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const DIR = process.argv[3] || ''; const ETQ = process.argv[4] || 'despues';
const N = await abrir(B, 'mc-pantallas-', 1366, 657);
const salida = DIR ? path.join(DIR, ETQ) : N.S; fs.mkdirSync(salida, { recursive: true });
const PANTALLAS = [
  ['1366x768-100', 1366, 657, 1], ['1366x768-125', 1093, 526, 1.25], ['1536x864-100', 1536, 753, 1], ['1536x864-125', 1229, 602, 1.25],
  ['1920x1080-100', 1920, 969, 1], ['1920x1080-125', 1536, 775, 1.25], ['1920x1200-125-16pulgadas', 1536, 850, 1.25]];
const pid = await N.cuentaYMapa('Pantallas', 'vacio');
await N.js(`for (const pl of ['casa','plaza','oficina']) await fetch('/api/proyectos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Mapa '+pl,plantilla:pl,ancho:60,largo:40})}); return 1`);
/* reglas comunes que se miran en cada pantalla */
const SOLAPES = `const choca=(a,b)=>{const r=a.getBoundingClientRect(),s=b.getBoundingClientRect();return Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>1&&Math.min(r.right,s.right)-Math.max(r.left,s.left)>1;};
  const visible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
  const fuera=e=>{const r=e.getBoundingClientRect();return r.top<-1||r.left<-1||r.bottom>innerHeight+1||r.right>innerWidth+1;};
  const filas=m=>[...m.children].filter(visible).flatMap(c=>c.matches('[data-solo-local]')?[...c.children].filter(visible):[c]);
  const montados=m=>{const f=filas(m),mal=[];for(let i=0;i+1<f.length;i++)if(choca(f[i],f[i+1]))mal.push(f[i].textContent.trim().slice(0,40));return mal;};
  const desborda=m=>filas(m).filter(e=>e.scrollHeight>e.clientHeight+2&&getComputedStyle(e).overflowY==='visible').map(e=>e.textContent.trim().slice(0,40));`;
for (const [nom, w, h, z] of PANTALLAS) {
  await N.vista(w, h, z);
  /* panel: Inicio con la barra lateral y las tarjetas */
  await N.ir('/app#inicio'); await N.hasta(`return document.querySelectorAll('.tarjeta').length>=4`, 15000); await N.dormir(400);
  await N.js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar')?.click(); return 1`); await N.dormir(300);
  const p = await N.js(SOLAPES + `const b=document.querySelector('.lateral [data-a=nuevo]'), lat=document.querySelector('.lateral');
    const etq=[...document.querySelectorAll('.tarjeta .mini')].map(m=>{const e=m.querySelector('.etq'),s=m.querySelector('svg');if(!e||!s)return 0;
      const re=e.getBoundingClientRect(), rs=s.getBoundingClientRect(); const libre=rs.top+rs.height*36/180; return re.bottom<=libre+0.5?0:1;}).reduce((a,b)=>a+b,0);
    const enlaces=[...lat.querySelectorAll('.menu a')].filter(visible);
    return {boton:[b.getBoundingClientRect().height, b.scrollHeight<=b.clientHeight+1], etq,
      aplastados:enlaces.filter(a=>a.getBoundingClientRect().height<28||a.scrollHeight>a.clientHeight+2).length,
      montadosLat:montados(lat.querySelector('.menu')), scrollLat:lat.scrollHeight>lat.clientHeight,
      yo:(()=>{const y=lat.querySelector('.yo');return !!y&&y.offsetTop+y.offsetHeight<=lat.scrollHeight+1;})()}`);
  N.ok(p.boton[0] >= 36 && p.boton[1], `${nom}: «Nuevo mapa» con su alto (${p.boton[0].toFixed(0)} px) y el texto entero`);
  N.ok(p.etq === 0, `${nom}: la etiqueta de las tarjetas no pisa el dibujo`, p.etq);
  N.ok(p.aplastados === 0 && !p.montadosLat.length && p.yo, `${nom}: barra lateral sin enlaces aplastados ni montados${p.scrollLat ? ' (hace scroll)' : ''}`, p);
  await N.foto(path.join(salida, nom + '-panel-inicio'));
  await N.js(`document.querySelector('.tarjetas').scrollIntoView({block:'center'}); return 1`); await N.dormir(300);
  await N.foto(path.join(salida, nom + '-panel-tarjetas'));
  /* editor: menú Exportar */
  await N.abrirEditor(pid); await N.dormir(800);
  await N.js(`document.getElementById('bExportar').click(); return 1`); await N.dormir(400);
  const e = await N.js(SOLAPES + `const m=document.getElementById('menuExportar'); const r=m.getBoundingClientRect(), bt=document.getElementById('bExportar').getBoundingClientRect();
    return {abierto:!m.hidden, montados:montados(m), desborda:desborda(m), fuera:fuera(m), tapaBoton:r.top<bt.bottom-1, scroll:m.scrollHeight>m.clientHeight}`);
  N.ok(e.abierto && !e.montados.length && !e.desborda.length, `${nom}: menú Exportar sin textos montados`, e);
  N.ok(!e.fuera && !e.tapaBoton, `${nom}: menú Exportar dentro de la ventana y bajo su botón${e.scroll ? ' (scroll dentro)' : ''}`, e);
  await N.foto(path.join(salida, nom + '-editor-exportar'));
  if (nom === '1366x768-125') {   /* el final del menú se alcanza con el scroll de dentro */
    await N.js(`const m=document.getElementById('menuExportar'); m.scrollTop=m.scrollHeight; return 1`); await N.dormir(200);
    await N.foto(path.join(salida, nom + '-editor-exportar-final'));
  }
  await N.js(`document.body.click(); return 1`);
  /* menú contextual (clic derecho) abajo a la derecha: no se sale */
  const vp = await N.js(`const r=document.getElementById('vista3d')?.getBoundingClientRect()||document.querySelector('canvas').getBoundingClientRect(); return [r.right-8, r.bottom-8]`);
  await N.clic(vp[0], vp[1], 2); await N.dormir(300);
  const c = await N.js(SOLAPES + `const m=document.getElementById('menuCtx'); return {abierto:!m.hidden, fuera:fuera(m), montados:m.hidden?[]:montados(m)}`);
  N.ok(!c.abierto || (!c.fuera && !c.montados.length), `${nom}: menú contextual dentro de la ventana`, c);
  await N.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); return 1`);
}
console.log('capturas en ' + salida);
await N.fin();
