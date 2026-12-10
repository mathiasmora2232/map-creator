/* Novedades en el navegador: versión en el pie del menú y de la portada, aviso «Hay novedades» (descartable), punto rojo hasta ver la
   página, página Novedades con el historial y marca guardada en la cuenta. Con capturas (escritorio claro y oscuro, y móvil).
   Contra un servidor de PRUEBA (Firefox sin ventana; sin dependencias):
     node sitio/pruebas/prueba_novedades_nav.mjs http://127.0.0.1:18000 [carpeta-capturas] [correo] */
import fs from 'node:fs';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), DEST = process.argv[3] || '', CORREO = process.argv[4] || 'admin-prueba@prueba.test';
if (DEST) fs.mkdirSync(DEST, { recursive: true });

async function sesion(N) {
  await N.ir('/entrar');
  const st = await N.js(`const r=await fetch('/api/cuenta/entrar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:${JSON.stringify(CORREO)},clave:'clave-segura-1'})}); return r.status`);
  N.ok(st === 200, 'entra la cuenta de prueba', st);
}
const reiniciar = (N, extra = {}) => N.js(`const r=await fetch('/api/cuenta/yo',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({preferencias:Object.assign({sin_recorridos:true,novedades_vista:null,novedades_aviso:null,tema:null},${JSON.stringify(extra)})})}); return r.status`);
const estado = (N) => N.js(`return {aviso: !!document.getElementById('avisoNovedades'), punto: !document.getElementById('puntoNovedades').hidden,
  version: document.getElementById('versionApp').hidden ? '' : document.getElementById('versionApp').textContent}`);

// ── escritorio ──
{
  const N = await abrir(B, 'mc-novedades-', 1440, 900);
  const { js, hasta, foto, ok, dormir } = N;
  const capt = async (n) => { await dormir(400); await foto(DEST ? DEST + '/' + n : n); };
  try {
    const salud = await (await fetch(B + '/api/salud')).json();
    ok(/^\d+\.\d+\.\d+$/.test(salud.version), '/api/salud trae la versión', salud);
    await sesion(N);
    ok(await reiniciar(N) === 200, 'se reinician las marcas de novedades');
    await N.ir('/app#inicio');
    ok(await hasta(`return document.getElementById('avisoNovedades')`), 'sale el aviso «Hay novedades» al entrar tras una versión nueva');
    let e = await estado(N);
    ok(e.punto && e.version.startsWith('Versión ' + salud.version), 'punto rojo en Novedades y versión en el pie del menú', e);
    const aviso = await js(`const a=document.getElementById('avisoNovedades'), r=a.getBoundingClientRect(); return {txt:a.querySelector('b').textContent, n:a.querySelectorAll('li').length, dentro:r.right<=innerWidth&&r.bottom<=innerHeight&&r.left>=0}`);
    ok(aviso.txt.includes(salud.version) && aviso.n > 0 && aviso.dentro, 'el aviso dice la versión y lo principal, dentro de la pantalla', aviso);
    await capt('1-aviso');
    const menu = await js(`const l=document.querySelector('.lateral'); l.scrollTop=l.scrollHeight; await new Promise(r=>setTimeout(r,200)); const v=document.getElementById('versionApp').getBoundingClientRect(); return {visible: v.bottom<=innerHeight && v.top>=0 && v.height>0}`);
    ok(menu.visible, 'la versión del pie del menú se alcanza (el menú se desplaza)', menu);
    await capt('1b-menu-pie');
    await js(`document.querySelector('.lateral').scrollTop=0; return 1`);
    await js(`document.querySelector('#avisoNovedades [data-nov="cerrar"]').click(); return 1`);
    await dormir(600);
    e = await estado(N);
    ok(!e.aviso && e.punto, '«Ahora no» cierra el aviso pero el punto rojo sigue', e);
    await N.ir('/app#mapas'); await hasta(`return !document.getElementById('versionApp').hidden`); await dormir(500);
    e = await estado(N);
    ok(!e.aviso && e.punto, 'al volver a entrar el aviso ya no sale y el punto sigue hasta ver la página', e);
    await js(`document.querySelector('.menu a[data-vista="novedades"]').click(); return 1`);
    ok(await hasta(`return document.querySelectorAll('.nov-version').length > 5`), 'la página Novedades muestra el historial');
    const pag = await js(`const v=[...document.querySelectorAll('.nov-version')]; return {n:v.length, primera:v[0].querySelector('h2').textContent, nueva:v[0].classList.contains('nueva'), otras:v.slice(1).some(x=>x.classList.contains('nueva')),
      fecha:v[0].querySelector('time').textContent, secs:[...new Set([...document.querySelectorAll('.nov-sec h3')].map(h=>h.textContent))], menu:document.querySelector('.menu a.on')?.dataset.vista}`);
    ok(pag.primera === 'Versión ' + salud.version && pag.nueva && !pag.otras && /de diciembre de 2026/.test(pag.fecha), 'la última versión va primero, con fecha y marcada como nueva', pag);
    ok(pag.secs.every(s => ['Agregado', 'Cambiado', 'Arreglado', 'Eliminado', 'Seguridad'].includes(s)) && pag.secs.length >= 3 && pag.menu === 'novedades', 'secciones de Keep a Changelog', pag.secs);
    await dormir(600);
    e = await estado(N);
    ok(!e.punto && !e.aviso, 'al ver la página se quita el punto rojo', e);
    const prefs = await js(`return (await (await fetch('/api/novedades')).json()).vista`);
    ok(prefs === salud.version, 'la versión vista queda guardada en la cuenta', prefs);
    await capt('2-novedades');
    await N.ir('/app#inicio'); await hasta(`return !document.getElementById('versionApp').hidden`); await dormir(500);
    e = await estado(N);
    ok(!e.punto && !e.aviso, 'después ya no hay aviso ni punto', e);
    // versión anterior vista: la nueva y las intermedias salen como nuevas
    const vs = await js(`return (await (await fetch('/api/novedades')).json()).versiones.map(v=>v.version)`);
    await reiniciar(N, { novedades_vista: vs[2], novedades_aviso: vs[2], tema: 'oscuro' });
    await N.ir('/app?r=2#novedades'); await hasta(`return document.querySelector('.nov-version')`);
    const nuevas = await js(`return [...document.querySelectorAll('.nov-version.nueva')].map(v=>v.id)`);
    ok(nuevas.length === 2 && nuevas[0] === 'v' + vs[0], 'quien vio una versión vieja ve marcadas las que se perdió', nuevas);
    await capt('3-novedades-oscuro');
    await reiniciar(N, { tema: 'oscuro' });
    await N.ir('/app?r=3#inicio'); await hasta(`return document.getElementById('avisoNovedades')`);
    await capt('4-aviso-oscuro');
    // portada
    await N.ir('/'); await hasta(`return document.getElementById('versionPie')?.textContent`);
    const pie = await js(`return document.getElementById('versionPie').textContent`);
    ok(pie.includes(salud.version), 'la portada muestra la versión en el pie', pie);
    await js(`document.documentElement.style.scrollBehavior='auto'; scrollTo(0, document.documentElement.scrollHeight); return 1`); await dormir(800);
    await capt('5-portada-pie');

    // ── móvil ──
    await N.cmd('browsingContext.setViewport', { context: N.ctx, viewport: { width: 390, height: 844 } });
    await reiniciar(N);
    await N.ir('/app?r=4#inicio');
    ok(await hasta(`return document.getElementById('avisoNovedades')`), 'en el móvil también sale el aviso');
    const r = await js(`const r=document.getElementById('avisoNovedades').getBoundingClientRect(); return {l:r.left, r:r.right, w:innerWidth, b:r.bottom, h:innerHeight}`);
    ok(r.l >= 0 && r.r <= r.w && r.b <= r.h, 'el aviso cabe en el móvil', r);
    await dormir(400); await foto(DEST ? DEST + '/6-aviso-movil' : '6-aviso-movil');
    await N.ir('/app?r=5#novedades'); await hasta(`return document.querySelector('.nov-version')`);
    const ancho = await js(`return document.documentElement.scrollWidth <= innerWidth`);
    ok(ancho, 'la página Novedades no se sale de ancho en el móvil');
    await dormir(400); await foto(DEST ? DEST + '/7-novedades-movil' : '7-novedades-movil');
    await reiniciar(N);
    const errs = N.errs.filter(t => !/fedoraproject\.org/.test(t));   // fuentes de la página de inicio de Firefox: ruido
    ok(!errs.length, 'sin errores en la consola', errs.slice(0, 3));
  } catch (ex) { ok(false, 'excepción: ' + ex.message); }
  await N.fin();   // dice fallos=N y sale con 1 si algo falló
}
