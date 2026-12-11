/* Cabecera del editor (nucleo/cabecera.ts) en pantallas de laptop: 1366×768, 1536×864 y 1920×1080 al 100 % y al 125 %, y 16" (1920×1200)
   al 125 %. En cada tamaño:
   - nada se sale de la barra ni queda cortado (botones enteros, sin scroll escondido);
   - siempre a la vista: nombre del mapa (recortado con «…» y entero en el tooltip), estado del guardado, 3D / Planta / Caminar,
     deshacer y rehacer, y Exportar;
   - lo que no cabe está en el menú «⋯», que se abre dentro de la pantalla y cuyas opciones funcionan (Ajustes abre su ventana);
   - un solo Asistente (la burbuja, sin botón arriba) y un solo atajo (Ctrl+I abre y cierra el chat).
   Además: al volver a una pantalla grande todo regresa a la barra, el recorrido guiado señala el «⋯» si el botón se fue ahí y la barra
   del catálogo cambia las fichas de filtro por una lista cuando el panel es estrecho.
   Contra un servidor de PRUEBA con el Claude falso (no llama a la API real):
       node editor/pruebas/prueba_cabecera_nav.mjs http://127.0.0.1:8000 [carpeta-capturas] */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-cabecera-', 1366, 657);
const salida = process.argv[3]; if (salida) fs.mkdirSync(salida, { recursive: true });
const { ok, js, dormir } = N;
const NOMBRE = 'Casa de campo con un nombre bastante largo para ver la cabecera';
const PANTALLAS = [['1366x768-100', 1366, 657, 1], ['1366x768-125', 1093, 526, 1.25], ['1536x864-100', 1536, 753, 1], ['1536x864-125', 1229, 602, 1.25],
  ['1920x1080-100', 1920, 969, 1], ['1920x1080-125', 1536, 775, 1.25], ['1920x1200-125-16pulgadas', 1536, 850, 1.25]];

const pid = await N.cuentaYMapa('Cabecera', 'casa');
await js(`await fetch('/api/proyectos/${pid}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:${JSON.stringify(NOMBRE)}})}); return 1`);
ok(await N.abrirEditor(pid), 'el editor abre el mapa');
await N.hasta(`return document.querySelector('.nube-nombre')&&!document.getElementById('asisBurbuja').hidden`, 15000);

/* revisión genérica de la barra: devuelve la lista de problemas */
const REVISAR = `const b=document.getElementById('barra'), rb=b.getBoundingClientRect(), mal=[];
  const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none';};
  const nom=e=>(e.id?'#'+e.id:e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0])+' «'+(e.textContent||'').trim().slice(0,20)+'»';
  if (b.scrollWidth>b.clientWidth+1) mal.push('la barra no cabe: '+b.scrollWidth+'>'+b.clientWidth);
  for (const e of b.querySelectorAll('button,a,select,label,.estado,.nube-rol,.seg,.marca')) { if(!vis(e)) continue; const r=e.getBoundingClientRect();
    if (r.left<rb.left-1||r.right>rb.right+1||r.top<rb.top-1||r.bottom>rb.bottom+1) mal.push('se sale de la barra: '+nom(e));
    if (e.matches('button,.nube-rol') && e.scrollWidth>e.clientWidth+2) mal.push('cortado: '+nom(e)); }
  for (const s of b.querySelectorAll('.seg')) { const rs=s.getBoundingClientRect(); for (const x of s.children) { const r=x.getBoundingClientRect(); if (r.right>rs.right+1) mal.push('cortado dentro de '+nom(s)+': '+nom(x)); } }
  const n=b.querySelector('.nube-nombre'); if (n && n.scrollWidth>n.clientWidth+1 && getComputedStyle(n).textOverflow!=='ellipsis') mal.push('el nombre se corta sin «…»');
  return mal;`;
const siempre = ['.nube-nombre', '#estado', '.seg-vista [data-vista="3d"]', '.seg-vista [data-vista="planta"]', '.seg-vista [data-vista="caminar"]', '#bDeshacer', '#bRehacer', '#bExportar'];

for (const [nom, w, h, z] of PANTALLAS) {
  await N.vista(w, h, z); await dormir(700);
  const mal = await js(REVISAR);
  ok(!mal.length, `${nom}: la cabecera entra sin nada cortado ni fuera`, mal.slice(0, 6));
  const faltan = await js(`const b=document.getElementById('barra'), rb=b.getBoundingClientRect();
    return ${JSON.stringify(siempre)}.filter(s=>{const e=b.querySelector(s); if(!e) return true; const r=e.getBoundingClientRect(); return !(r.width>4&&r.left>=rb.left-1&&r.right<=rb.right+1);})`);
  ok(!faltan.length, `${nom}: nombre, guardado, vista, deshacer/rehacer y Exportar siempre a la vista`, faltan);
  ok(await js(`const n=document.querySelector('.nube-nombre'); return n.title.startsWith(${JSON.stringify(NOMBRE)})`), `${nom}: el nombre completo está en el tooltip`);
  ok(await js(`return !document.getElementById('bAsistente') && [...document.querySelectorAll('button')].filter(x=>/asistente/i.test(x.title+' '+(x.getAttribute('aria-label')||'')+' '+x.textContent)&&x.getBoundingClientRect().width>0).map(x=>x.id).join()==='asisBurbuja'`),
    `${nom}: un solo botón de Asistente (la burbuja)`);
  const enMenu = await js(`return OOCabecera.enMenu()`);
  const masVisible = await js(`return !document.getElementById('bMas').hidden`);
  ok(masVisible === enMenu.length > 0, `${nom}: «⋯» solo aparece si hay algo dentro (${enMenu.join(', ') || 'nada'})`);
  if (masVisible) {
    await js(`document.getElementById('bMas').click(); return 1`); await dormir(300);
    const m = await js(`const m=document.getElementById('menuMas'), r=m.getBoundingClientRect(); return {abierto:!m.hidden, dentro:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      textos:[...m.children].map(x=>x.textContent.trim().replace(/\\s+/g,' ')), vacios:[...m.children].filter(x=>!x.textContent.trim()&&!x.querySelector('select')).length}`);
    ok(m.abierto && m.dentro, `${nom}: el menú «⋯» se abre dentro de la pantalla`, m);
    ok(!m.vacios, `${nom}: cada opción del «⋯» tiene su texto (${m.textos.join(' · ')})`);
    if (salida) await N.foto(path.join(salida, `${nom}-menu-mas`));
    await js(`OOUI.cerrarMenus(); return 1`);
  }
  if (salida) await N.foto(path.join(salida, nom));
}

/* 1366×768 al 125 %: lo más justo. Ajustes desde el «⋯», recorrido guiado y vuelta a una pantalla grande */
await N.vista(1093, 526, 1.25); await dormir(700);
const movidos = await js(`return OOCabecera.enMenu()`);
ok(movidos.includes('bAjustes') || await js(`return !!document.querySelector('#barra #bAjustes')`), 'Ajustes está en la barra o en el «⋯»');
if (movidos.includes('bAtajos')) ok(await js(`return OOCabecera.visible('#bAtajos')==='#bMas'`), 'el recorrido guiado señala el «⋯» para un botón que se fue ahí');
await js(`document.getElementById('bMas').click(); return 1`); await dormir(250);
await js(`document.getElementById('bAjustes').click(); return 1`); await dormir(500);
ok(await js(`return !document.getElementById('modal').hidden && document.getElementById('menuMas').hidden`), 'una opción del «⋯» (Ajustes) abre su ventana y cierra el menú');
await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); document.querySelector('#modal [data-cerrar],#modal .cerrar')?.click(); return 1`); await dormir(300);
await N.vista(1920, 969, 1); await dormir(700);
ok(await js(`return OOCabecera.enMenu().length===0 && document.getElementById('bMas').hidden && !!document.querySelector('#barra #bTema') && !!document.querySelector('#barra #bAtajos')`),
  'en una pantalla grande todo vuelve a la barra y el «⋯» se esconde');

/* un solo atajo para el asistente: Ctrl+I abre y cierra el chat */
const ctrlI = () => N.cmd('input.performActions', { context: N.ctx, actions: [{ type: 'key', id: 'teclado', actions: [{ type: 'keyDown', value: '' }, { type: 'keyDown', value: 'i' }, { type: 'keyUp', value: 'i' }, { type: 'keyUp', value: '' }] }] });
await js(`document.activeElement?.blur(); return 1`); await N.clic(700, 300); await dormir(200);
const antes = await js(`return document.getElementById('asis').hidden`);
await ctrlI(); await dormir(400);
const abierto = await js(`return document.getElementById('asis').hidden`);
await js(`document.activeElement?.blur(); return 1`); await ctrlI(); await dormir(400);
const cerrado = await js(`return document.getElementById('asis').hidden`);
ok(antes === true && abierto === false && cerrado === true, 'Ctrl+I abre y cierra el asistente', { antes, abierto, cerrado });
ok(await js(`return /Ctrl\\+I/.test(document.getElementById('asisBurbuja').title)`), 'la burbuja dice su atajo');

/* barra del catálogo: con el panel estrecho, filtros en una lista */
for (const [w, h] of [[1093, 526], [1229, 602]]) {
await N.vista(w, h, 1.25); await dormir(700);
const cat = await js(`const s=document.getElementById('catFiltroSel'), ch=document.getElementById('catFiltros'), b=document.querySelector('.cat-barra'), rb=b.getBoundingClientRect();
  const fuera=[...b.querySelectorAll(':scope > *, :scope .seg > button')].filter(x=>{const r=x.getBoundingClientRect(), p=x.parentElement.getBoundingClientRect(); return r.width>0&&(r.right>rb.right+1||r.left<rb.left-1||r.right>p.right+1);}).map(x=>x.id||x.className||x.title);
  return {lista:getComputedStyle(s).display!=='none', fichas:getComputedStyle(ch).display!=='none', fuera, ancho:Math.round(rb.width)}`);
ok(cat.lista && !cat.fichas && !cat.fuera.length, `catálogo estrecho (${w}×${h} al 125 %): filtros en una lista y nada cortado en su barra`, cat);
}
const n0 = await js(`return document.querySelectorAll('#catItems .item').length`);
await js(`const s=document.getElementById('catFiltroSel'); s.value='puerta'; s.dispatchEvent(new Event('change')); return 1`); await dormir(400);
const n1 = await js(`return document.querySelectorAll('#catItems .item').length`);
ok(n1 > 0 && n1 < n0 && await js(`return document.querySelector('#catFiltros .chip.on').dataset.filtro==='puerta'`), `la lista de filtros filtra igual que las fichas (${n0} → ${n1})`);
await js(`const s=document.getElementById('catFiltroSel'); s.value='todo'; s.dispatchEvent(new Event('change')); return 1`);
if (salida) await N.foto(path.join(salida, 'catalogo-estrecho'));
await N.fin();
