/* «Reportar un fallo» de punta a punta en el navegador (sitio/src/fallos.ts, editor/src/nucleo/fallos_editor.ts, vistas/fallos.ts y
   admin_fallos.ts): el bicho de la barra del editor con la captura de la vista y el contexto (errores de consola y de red sin «?…»),
   quitar y volver a poner la captura, enviar con Ctrl+Enter; «Reportar un fallo» del menú Ayuda del panel con una imagen adjunta; el
   botón del creador y de Personajes; Administración → Fallos reportados (filtro, ficha, responder y cambiar estado) y, de vuelta como
   autor, el punto de «Mis reportes», la respuesta y un comentario.
   Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test:
     node sitio/pruebas/prueba_fallos_nav.mjs <url> [carpeta para las capturas] */
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), dir = process.argv[3] || null;
const N = await abrir(B, 'mc-fallos-'); const { js, dormir, ok, hasta } = N;
const foto = async (n) => { if (dir) { await dormir(300); await N.foto(dir + '/' + n); } };
const entrar = (email, nombre) => js(`const h = {'Content-Type':'application/json'};
  await fetch('/api/cuenta/salir', {method:'POST'});
  let r = await fetch('/api/cuenta/entrar',{method:'POST',headers:h,body:JSON.stringify({email:'${email}',clave:'clave-segura-1'})});
  if (!r.ok) r = await fetch('/api/cuenta/registro',{method:'POST',headers:h,body:JSON.stringify({nombre:'${nombre}',email:'${email}',clave:'clave-segura-1'})});
  await fetch('/api/cuenta/preferencias',{method:'PATCH',headers:h,body:JSON.stringify({sin_recorridos:true})}).catch(()=>0); return r.status`);
const clicEn = async (sel) => {
  const r = await js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}`);
  if (r) await N.clic(r.x, r.y); return !!r;
};
const MARCA = 'm' + Date.now().toString(36);   /* texto único de esta pasada */
const dialogoAbierto = `return !!document.querySelector('dialog.mcf-dlg[open]')`;

/* ── 1. editor: bicho de la barra con la captura de la vista ── */
const pid = await N.cuentaYMapa('Rita', 'vacio');
const yo = await js(`return (await (await fetch('/api/cuenta/yo')).json()).email`);
ok(await N.abrirEditor(pid), 'el editor abre');
ok(await js(`const b = document.getElementById('bFallos'); return !!b && !!b.closest('#barra') && b.title === 'Reportar un fallo' && b.getBoundingClientRect().width > 20`), 'el bicho «Reportar un fallo» está en la barra');
await hasta(`const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Saltar'); if (s) s.click(); return !!s`, 5000);   /* recorrido de bienvenida */
await dormir(500);
await js(`console.error('prueba-fallo-consola', {a: 1}); await fetch('/api/no-existe?token=abc123'); return 1`);
ok(await clicEn('#bFallos'), 'clic en el bicho');
ok(await hasta(dialogoAbierto), 'se abre el formulario');
ok(await hasta(`const i = document.querySelector('.mcf-img img'); return i && i.naturalWidth > 200`), 'trae la captura de la vista');
const ctx = await js(`return document.getElementById('mcfCtx').textContent`);
ok(ctx.includes('prueba-fallo-consola') && ctx.includes('/api/no-existe?…') && !ctx.includes('abc123'), 'el contexto lleva el error de consola y el de red, sin la parte «?…»', ctx.slice(0, 300));
ok(ctx.includes(pid) && ctx.includes('"donde": "editor"') && /"motor": \d+/.test(ctx), 'y el mapa abierto, dónde y la versión del motor');
await js(`document.querySelector('[data-mcf="sin-captura"]').click(); return 1`);
ok(await js(`return !document.querySelector('.mcf-img') && !!document.querySelector('[data-mcf="con-captura"]')`), 'la captura se puede quitar');
await js(`document.querySelector('[data-mcf="con-captura"]').click(); return 1`);
ok(await js(`return !!document.querySelector('.mcf-img img')`), 'y volver a incluir');
await js(`document.querySelector('.mcf-dlg textarea[name="que"]').focus(); return 1`);
await N.teclear('La puerta quedó flotando al mover la pared ' + MARCA + '.');
await js(`document.querySelector('.mcf-dlg input[value="bloquea"]').click(); return 1`);
await foto('fallos-1-editor-formulario');
await js(`document.querySelector('.mcf-dlg textarea[name="que"]').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true})); return 1`);
const n1 = await hasta(`const b = document.querySelector('.mcf-ok b'); return b && (b.textContent.match(/#(\\d+)/) || [])[1]`);
ok(n1, 'Ctrl+Enter lo envía y da el número', n1);
await foto('fallos-2-editor-enviado');
const f1 = await js(`return (await (await fetch('/api/fallos')).json()).fallos[0]`);
const d1 = await js(`return await (await fetch('/api/fallos/${f1.id}')).json()`);
ok(f1.numero == n1 && d1.captura && d1.gravedad === 'bloquea' && d1.contexto.mapa?.id === pid && d1.contexto.errores.some(e => /prueba-fallo-consola/.test(e.msg)),
  'en el servidor: captura, gravedad, mapa y errores', JSON.stringify(d1).slice(0, 300));
await js(`document.querySelector('.mcf-dlg [data-mcf="cerrar"]').click(); return 1`);
ok(await hasta(`return !document.querySelector('dialog.mcf-dlg')`), 'Cerrar quita el formulario');
/* pantalla justa (1366×768 al 125 %): la cabecera (cabecera.ts) lo lleva al «⋯» con su texto y sigue funcionando */
await N.vista(1093, 526, 1.25); await dormir(800);
ok(await hasta(`return OOCabecera.enMenu().includes('bFallos') && /Reportar un fallo/.test(document.querySelector('#menuMas #bFallos')?.textContent || '')`),
  'en una pantalla justa el bicho pasa al menú «⋯» como «Reportar un fallo»', await js(`return OOCabecera.enMenu()`));
ok(await js(`const b = document.getElementById('barra'); return b.scrollWidth <= b.clientWidth + 1`), 'y la cabecera sigue cabiendo');
await clicEn('#bMas'); await dormir(300);
await clicEn('#menuMas #bFallos');
ok(await hasta(dialogoAbierto), 'desde el «⋯» también abre el formulario');
await js(`document.querySelector('.mcf-dlg [data-mcf="cerrar"]').click(); return 1`);
await N.vista(1400, 900, 1); await dormir(800);
ok(await js(`return !!document.querySelector('#barra #bFallos')`), 'en una pantalla grande vuelve a la barra');

/* ── 2. panel: menú Ayuda → Reportar un fallo, con imagen adjunta ── */
await N.ir('/app#inicio');
ok(await hasta(`return !!document.getElementById('menuReportar')`), 'el menú Ayuda del panel tiene «Reportar un fallo» y «Mis reportes»');
await clicEn('#menuReportar');
ok(await hasta(dialogoAbierto), 'se abre el formulario desde el panel');
ok(await js(`return location.hash === '#inicio' && !document.querySelector('.mcf-img')`), 'sin cambiar de vista y sin captura (el panel no tiene vista 3D)');
await js(`const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200; const g = cv.getContext('2d'); g.fillStyle = '#2a6'; g.fillRect(0, 0, 300, 200);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'pantallazo.png', {type: 'image/png'}));
  const inp = document.getElementById('mcfArchivo'); inp.files = dt.files; inp.dispatchEvent(new Event('change')); return 1`);
ok(await hasta(`return [...document.querySelectorAll('.mcf-img span')].some(s => s.textContent === 'Imagen adjunta')`), 'se adjunta una imagen');
await js(`document.querySelector('.mcf-dlg textarea[name="que"]').value = 'La biblioteca no carga las miniaturas.'; document.querySelector('#mcfEnviar').click(); return 1`);
ok(await hasta(`return !!document.querySelector('.mcf-ok')`), 'se envía desde el panel');
await js(`document.querySelector('.mcf-dlg [data-mcf="cerrar"]').click(); return 1`);
const f2 = await js(`return (await (await fetch('/api/fallos')).json()).fallos[0]`);
ok(f2.imagen && !f2.captura && f2.pagina === 'panel', 'llega con la imagen adjunta y desde el panel', f2);

/* ── 3. creador y Personajes ── */
for (const [ruta, donde] of [['/creador', 'creador'], ['/personajes', 'personajes']]) {
  await N.ir(ruta);
  ok(await hasta(`return !!document.querySelector('.cr-acciones [data-fallos]')`, 20000), `${donde}: el bicho está en la barra`);
  await dormir(1500);
  await clicEn('.cr-acciones [data-fallos]');
  ok(await hasta(dialogoAbierto), `${donde}: abre el formulario`);
  ok(await hasta(`const i = document.querySelector('.mcf-img img'); return i && i.naturalWidth > 200`), `${donde}: con la captura del visor`);
  ok(await js(`return document.getElementById('mcfCtx').textContent.includes('"donde": "${donde}"')`), `${donde}: el contexto dice dónde`);
  if (donde === 'personajes') await foto('fallos-3-personajes');
  await js(`document.querySelector('.mcf-dlg [data-mcf="cerrar"]').click(); return 1`);
}

/* ── 4. administración ── */
await entrar('admin-prueba@prueba.test', 'Admin');
await js(`localStorage.setItem('mc-admin-tab', 'fallos'); return 1`);
await N.ir('/app#admin');
ok(await hasta(`return !!document.getElementById('falFiltros')`), 'Administración → Fallos reportados abre con filtros');
ok(await js(`return [...document.querySelectorAll('[data-a="adm-pestana"]')].some(b => /Fallos reportados/.test(b.textContent) && b.querySelector('.insignia'))`), 'la pestaña lleva la insignia de nuevos');
await js(`const f = document.getElementById('falFiltros'); f.texto.value = '${MARCA}'; f.requestSubmit(); return 1`);
ok(await hasta(`return [...document.querySelectorAll('.fal-tabla tbody tr')].length === 1 && document.querySelector('.fal-tabla td.mono').textContent == '${n1}'`), 'el filtro de texto lo encuentra');
await foto('fallos-4-admin-lista');
await clicEn('.fal-tabla tbody tr .fal-enl');
ok(await hasta(`return !!document.querySelector('#dlgFallo[open] .fal-ctx')`), 'la ficha se abre con el contexto');
ok(await hasta(`const i = document.querySelector('#dlgFallo .fal-img img'); return i && i.naturalWidth > 100`), 'y la captura');
ok(await js(`return /prueba-fallo-consola/.test(document.querySelector('#dlgFallo').textContent) && /Visto/.test(document.querySelector('#dlgFallo .chips').textContent)`), 'con los errores de consola; abrirla la dejó «visto»');
await js(`const f = document.querySelector('#dlgFallo form'); f.estado.value = 'arreglado'; f.respuesta.value = 'Gracias, Rita: ya está arreglado.'; f.querySelector('button[type=submit]').click(); return 1`);
ok(await hasta(`return /Arreglado/.test(document.querySelector('#dlgFallo .chips')?.textContent || '') && /ya está arreglado/.test(document.querySelector('#dlgFallo .fal-hilo')?.textContent || '')`), 'responder y marcar arreglado');
await foto('fallos-5-admin-ficha');
await js(`document.querySelector('#dlgFallo').close(); return 1`);

/* ── 5. de vuelta como autora: punto, respuesta y comentario ── */
await entrar(yo, 'Rita');
await N.ir('/app#inicio');
ok(await hasta(`const p = document.getElementById('puntoFallos'); return p && !p.hidden`), 'el menú marca «Mis reportes» con un punto',
  await js(`const r = await fetch('/api/fallos/sin-leer'); return [r.status, await r.text(), document.getElementById('puntoFallos')?.outerHTML]`));
await N.ir('/app#fallos?id=' + f1.id);
ok(await hasta(`return /ya está arreglado/.test(document.querySelector('.fal-tarjeta.abierta .fal-hilo')?.textContent || '')`), 'el enlace del aviso abre el reporte con la respuesta');
ok(await hasta(`return document.getElementById('puntoFallos').hidden`), 'y se quita el punto');
await js(`const f = document.querySelector('.fal-tarjeta.abierta form.fal-comentar'); f.texto.value = 'Gracias, ya funciona.'; f.querySelector('button').click(); return 1`);
ok(await hasta(`return /ya funciona/.test(document.querySelector('.fal-tarjeta.abierta .fal-hilo')?.textContent || '')`), 'puede agregar un comentario');
ok(await js(`return /Arreglado/.test(document.querySelector('.fal-tarjeta.abierta .fal-cab').textContent)`), 'y sigue «Arreglado» (un gracias no lo reabre)');
await foto('fallos-6-mis-reportes');
await N.fin();
