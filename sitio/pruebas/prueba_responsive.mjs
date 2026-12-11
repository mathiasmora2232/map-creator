/* Revisión responsive completa en pantallas de laptop (1366×768, 1536×864, 1920×1080 y 16" 1920×1200, a 100 % y 125 %).
   Editor: barra superior (con su menú «⋯»), barra de herramientas y cada uno de sus menús, paneles acoplados (con algo seleccionado), menús Paneles y
   Exportar, Ajustes, Atajos, lista de cambios, Asistente y menú contextual. Panel: todas las vistas de la barra lateral (también
   Administración), el diálogo «Nuevo mapa» y el de compartir.
   En cada una mira, de forma genérica: textos cortados sin «…», textos que se salen de su caja (se montan sobre lo de al lado),
   hermanos que se pisan, ventanas y menús que se salen de la pantalla y scroll horizontal de la página. Deja capturas.
   Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test y el Claude falso (no llama a la API real):
       node sitio/pruebas/prueba_responsive.mjs http://127.0.0.1:8000 [carpeta] [solo-tamaño] */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-responsive-', 1366, 657);
const salida = process.argv[3] || N.S; fs.mkdirSync(salida, { recursive: true });
const SOLO = process.argv[4] || '';
const PANTALLAS = [
  ['1366x768-100', 1366, 657, 1], ['1366x768-125', 1093, 526, 1.25], ['1536x864-100', 1536, 753, 1], ['1536x864-125', 1229, 602, 1.25],
  ['1920x1080-100', 1920, 969, 1], ['1920x1080-125', 1536, 775, 1.25], ['1920x1200-125-16pulgadas', 1536, 850, 1.25]].filter((p) => !SOLO || p[0] === SOLO);

/* revisor genérico: se inyecta en la página; revisar(raíz, comoVentana) devuelve la lista de problemas */
const REV = `if(!window.__rev){
  const vis=e=>{const r=e.getBoundingClientRect();if(r.width<1||r.height<1)return false;const c=getComputedStyle(e);return c.visibility!=='hidden'&&+c.opacity>0.05;};
  const des=e=>(e.id?'#'+e.id:e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/).slice(0,2).join('.'):''))+' «'+(e.textContent||e.value||e.placeholder||'').trim().replace(/\\s+/g,' ').slice(0,38)+'»';
  /* ¿lo tapa un antepasado que recorta (overflow) o queda fuera de la parte visible de su scroll? entonces no se mira */
  const tapado=e=>{const r=e.getBoundingClientRect();for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p);if(c.overflowX!=='visible'||c.overflowY!=='visible'){const q=p.getBoundingClientRect();if(r.bottom<=q.top+1||r.top>=q.bottom-1||r.right<=q.left+1||r.left>=q.right-1)return true;}}return false;};
  const conTexto=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>1);
  window.__rev=(raiz,ventana)=>{const mal=[];if(!raiz||!vis(raiz))return mal;
    if(ventana){const r=raiz.getBoundingClientRect();if(r.top<-1||r.left<-1||r.bottom>innerHeight+1||r.right>innerWidth+1)mal.push('se sale de la pantalla: '+des(raiz)+' ['+[r.left,r.top,r.right,r.bottom].map(Math.round)+'] en '+innerWidth+'×'+innerHeight);}
    for(const e of raiz.querySelectorAll('*')){
      if(!vis(e)||tapado(e)||e.matches('.sr,.sr-only,.visually-hidden,textarea'))continue;const c=getComputedStyle(e);if(c.clip&&c.clip!=='auto'||(e.clientWidth<=1&&e.clientHeight<=1))continue;
      if(c.display==='inline'||e.matches('svg *,canvas,select option,script,style,input[type=range],input[type=checkbox],input[type=radio],input[type=color]'))continue;
      const t=conTexto(e)||(e.matches('input,select,textarea')&&(e.value||e.placeholder));
      if(t){
        const anchoMal=e.scrollWidth>e.clientWidth+2, altoMal=e.scrollHeight>e.clientHeight+3;
        const recorta=c.overflowX!=='visible', puntos=c.textOverflow==='ellipsis', lineas=c.webkitLineClamp&&c.webkitLineClamp!=='none';
        if(anchoMal&&recorta&&!puntos&&!e.matches('input,select,textarea,pre,code')&&c.overflowX!=='auto'&&c.overflowX!=='scroll')mal.push('texto cortado (ancho): '+des(e));
        if(anchoMal&&!recorta&&c.whiteSpace!=='normal'&&c.whiteSpace!=='pre-wrap')mal.push('texto que se sale: '+des(e)+' ('+e.scrollWidth+'>'+e.clientWidth+')');
        if(altoMal&&c.overflowY==='hidden'&&!lineas&&!puntos)mal.push('texto cortado (alto): '+des(e)+' ('+e.scrollHeight+'>'+e.clientHeight+')');
        if(altoMal&&c.overflowY==='visible'&&e.clientHeight>0&&c.height!=='auto'&&e.scrollHeight>e.clientHeight+6&&!e.matches('label,details,summary,ul,ol'))mal.push('texto que se sale (alto): '+des(e)+' ('+e.scrollHeight+'>'+e.clientHeight+')');
      }
      /* hermanos en el flujo que se pisan */
      const k=[...e.children].filter(x=>{if(!vis(x))return false;const s=getComputedStyle(x);return s.position!=='absolute'&&s.position!=='fixed'&&s.display!=='inline'&&s.float==='none';});
      for(let i=0;i+1<k.length;i++){const a=k[i].getBoundingClientRect(),b=k[i+1].getBoundingClientRect();
        const dx=Math.min(a.right,b.right)-Math.max(a.left,b.left),dy=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
        if(dx>3&&dy>3&&!tapado(k[i])&&!tapado(k[i+1]))mal.push('se pisan: '+des(k[i])+' y '+des(k[i+1]));}
    }
    return [...new Set(mal)];};
  window.__scrollX=()=>document.documentElement.scrollWidth>innerWidth+1?['la página tiene scroll horizontal ('+document.documentElement.scrollWidth+'>'+innerWidth+')']:[];
} return 1`;
const problemas = {};
async function mirar(nom, escena, raiz, ventana = false, foto = true) {
  try { await mirar2(nom, escena, raiz, ventana, foto); } catch (e) { N.ok(false, `${nom}: ${escena} no se pudo revisar`, String(e)); }
}
async function mirar2(nom, escena, raiz, ventana, foto) {
  await N.js(REV);
  const mal = await N.js(`return [...window.__rev(${raiz},${ventana}),...window.__scrollX()]`);
  N.ok(!mal.length, `${nom}: ${escena} sin textos cortados, montados ni fuera de la pantalla`, mal.slice(0, 8));
  if (mal.length) (problemas[escena] ||= {})[nom] = mal;
  if (foto) await N.foto(path.join(salida, nom + '-' + escena));
}
const clicTexto = (sel, re) => N.js(`const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>${re}.test(x.textContent.trim())); b?.click(); return !!b`);
const cerrar = () => N.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); document.querySelector('#modal:not([hidden]) [data-cerrar],#modal:not([hidden]) .cerrar')?.click(); if(window.OOUI)OOUI.cerrarMenus(); document.querySelectorAll('dialog[open]').forEach(d=>d.close()); return 1`);

/* datos: admin (para Administración) con mapas de plantilla, un asset y una carpeta */
await N.ir('/entrar');
await N.js(`const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return r};
  let r=await pe('/api/cuenta/registro','POST',{nombre:'Admin de prueba',email:'admin-prueba@prueba.test',clave:'clave-segura-1'});
  if(!r.ok) r=await pe('/api/cuenta/entrar','POST',{email:'admin-prueba@prueba.test',clave:'clave-segura-1'});
  await pe('/api/cuenta/yo','PATCH',{preferencias:{sin_recorridos:true}}); return r.status`);
const pid = await N.js(`const ps=await (await fetch('/api/proyectos')).json(); let c=ps.find(p=>p.nombre==='Responsive casa');
  for(const [n,pl] of [['Responsive casa','casa'],['Responsive oficina con un nombre bastante largo para ver si se corta','oficina'],['Responsive vacío','vacio']])
    if(!ps.find(p=>p.nombre===n)){const x=await (await fetch('/api/proyectos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:n,plantilla:pl,ancho:60,largo:40})})).json(); if(pl==='casa')c=x;}
  return c.id`);

const VISTAS = ['inicio', 'asistente', 'assets', 'juegos', 'mapas', 'compartidos', 'favoritos', 'plantillas', 'personajes', 'piezas', 'biblioteca', 'papelera', 'atajos', 'cuenta', 'admin'];
for (const [nom, w, h, z] of PANTALLAS) {
  await N.vista(w, h, z);
  /* ───── panel ───── */
  for (const v of VISTAS) {
    await N.ir('/app#' + v).catch((e) => console.log('carga lenta de #' + v, e.message)); await N.dormir(v === 'inicio' ? 1200 : 900);
    if (await clicTexto('button', '/^Saltar$/')) await N.dormir(300);
    await mirar(nom, 'panel-' + v, `document.querySelector('.lateral')?.parentElement||document.body`, false, ['inicio', 'mapas', 'cuenta', 'admin', 'assets', 'juegos'].includes(v));
  }
  await N.ir('/app#inicio'); await N.dormir(900);
  await N.js(`document.querySelector('.lateral [data-a=nuevo]')?.click(); return 1`); await N.dormir(500);
  await mirar(nom, 'panel-dialogo-nuevo', `document.querySelector('dialog[open],.modal:not([hidden]),.dialogo:not([hidden])')`, true);
  await cerrar(); await N.dormir(300);
  await N.js(`document.querySelector('.tarjeta [data-a=compartir],.tarjeta [data-a=menu],.tarjeta .mas')?.click(); return 1`); await N.dormir(300);
  await clicTexto('.menu-tarjeta button,[role=menu] button,.menu button', '/^Compartir/');
  await N.dormir(500);
  await mirar(nom, 'panel-dialogo-compartir', `document.querySelector('dialog[open],.modal:not([hidden]),.dialogo:not([hidden])')`, true);
  await cerrar();

  /* ───── editor ───── */
  await N.abrirEditor(pid); await N.dormir(600);
  if (await clicTexto('button', '/^Saltar$/')) await N.dormir(300);
  await N.js(`try{const k=OOEditor.api.efectivos?OOEditor.api.efectivos():[];OOEditor.api.seleccionar(['p2'])}catch(e){} return 1`); await N.dormir(400);
  await mirar(nom, 'editor', 'document.getElementById("app")');
  const rail = await N.js(`return [...document.querySelectorAll('#herramientas [data-rail]')].length`);
  for (let i = 0; i < rail; i++) {
    const n = await N.js(`const b=document.querySelectorAll('#herramientas [data-rail]')[${i}]; b.click(); return (b.title||b.textContent||'').trim().split(/[\\s(]/)[0].toLowerCase()||'${i}'`); await N.dormir(350);
    await mirar(nom, 'editor-menu-' + n, 'document.getElementById("menuHerr")', true, ['construir', 'objetos', 'terreno'].includes(n));
    await cerrar(); await N.dormir(150);
  }
  if (await N.js(`const b=document.getElementById('bMas'); if(!b||b.hidden) return false; b.click(); return true`)) {
    await N.dormir(300); await mirar(nom, 'editor-menu-mas', `document.getElementById('menuMas')`, true); await cerrar(); await N.dormir(150);
  }
  for (const [id, esc] of [['bPanel', 'menu-paneles'], ['bExportar', 'menu-exportar']]) {
    await N.js(`document.getElementById('${id}').click(); return 1`); await N.dormir(350);
    await mirar(nom, 'editor-' + esc, `document.querySelector('.menu-flot:not([hidden])')`, true);
    await cerrar(); await N.dormir(150);
  }
  for (const [id, esc] of [['bAjustes', 'ajustes'], ['bAtajos', 'atajos'], ['bContador', 'cambios']]) {
    await N.js(`document.getElementById('${id}').click(); return 1`); await N.dormir(500);
    await mirar(nom, 'editor-' + esc, `document.querySelector('#modal:not([hidden]) .modal-caja,#modal:not([hidden])>*,.modal:not([hidden])>*,dialog[open]')`, true);
    await cerrar(); await N.dormir(200);
  }
  if (await N.js(`const b=document.getElementById('asisBurbuja'); if(!b||b.hidden) return false; b.click(); return true`)) {   /* el Asistente es solo la burbuja */
    await N.dormir(800);
    await mirar(nom, 'editor-asistente', `document.querySelector('#asistente,.asistente-panel,[data-pnl=asistente],.chat-ia')`, true);
    await cerrar();
  }
  const vp = await N.js(`const r=document.querySelector('#vista3d,#lienzo,canvas').getBoundingClientRect(); return [r.right-10, r.bottom-10]`);
  await N.clic(vp[0], vp[1], 2); await N.dormir(300);
  await mirar(nom, 'editor-menu-contextual', 'document.getElementById("menuCtx")', true, false);
  await cerrar();
}
fs.writeFileSync(path.join(salida, 'problemas.json'), JSON.stringify(problemas, null, 1));
console.log('capturas y problemas.json en ' + salida);
await N.fin();
