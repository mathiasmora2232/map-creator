/* Administración en el navegador: enlaces de registro (crear con rol y permisos y vista previa, QR, volver a copiar, usos y quién lo
   usó, editar), tabla de roles, usuarios con buscador y filtros, ficha ordenada y la página pública del enlace. Con capturas.
   Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test (Firefox sin ventana; sin dependencias):
     node sitio/pruebas/prueba_admin_enlaces_nav.mjs http://127.0.0.1:18000 [carpeta-capturas] [correo-admin] */
import fs from 'node:fs';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = (process.argv[2] || 'http://127.0.0.1:18000').replace(/\/$/, ''), DEST = process.argv[3] || '', ADMIN = process.argv[4] || 'admin-prueba@prueba.test';
const N = await abrir(B, 'mc-admin-enl-', 1440, 960);
const { js, hasta, foto, ok, dormir } = N;
const suf = Date.now().toString(36);
const capt = async (n) => { await dormir(350); await foto(DEST ? DEST + '/' + n : n); };
if (DEST) fs.mkdirSync(DEST, { recursive: true });
const clic = (sel) => js(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return false; e.click(); return true`);
const valor = (sel, v) => js(`const e=document.querySelector(${JSON.stringify(sel)}); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true`);

try {
  await N.ir('/entrar');
  const st = await js(`const r=await fetch('/api/cuenta/entrar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:${JSON.stringify(ADMIN)},clave:'clave-segura-1'})}); return r.status`);
  ok(st === 200, 'entra el admin', st);
  await js(`await fetch('/api/cuenta/yo',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({preferencias:{sin_recorridos:true}})}); localStorage.setItem('mc-admin-tab','roles'); return 1`);
  await N.ir('/app#admin');

  // ── roles ──
  ok(await hasta(`return document.querySelector('.tabla-roles tbody tr')`), 'la tabla de roles sale');
  const roles = await js(`return [...document.querySelectorAll('.tabla-roles tbody tr')].map(t=>[t.cells[0].textContent.trim(), ...[...t.cells].slice(1).map(c=>c.querySelector('.chip').textContent)])`);
  const exp = roles.find(r => r[0].startsWith('Exportar'));
  ok(exp && exp[1] === 'Crear y editar' && exp[3] === 'Sin acceso', 'explica qué da cada rol por sección', exp);
  await capt('1-roles');

  // ── nuevo enlace con rol y permisos ──
  await clic('[data-a="adm-pestana"][data-t="enlaces"]');
  await hasta(`return document.querySelector('.segmentado [data-a="enl-filtro"]')`);
  await clic('[data-a="nuevo-registro"]');
  ok(await hasta(`return document.getElementById('dlgEnlace')?.open && document.querySelector('#enlPrevia table')`), 'se abre el diálogo con vista previa');
  await valor('#dlgEnlace input[name="nota"]', 'Grupo muertos ' + suf);
  await valor('#dlgEnlace select[name="usos_max"]', '5');
  await valor('#dlgEnlace select[name="cuenta_rol"]', 'lector');
  await js(`document.querySelector('#dlgEnlace details').open=true; return 1`);
  await valor('#dlgEnlace select[name="p_asistente"]', 'editar');
  const previa = await js(`const p=document.getElementById('enlPrevia'); return {txt:p.querySelector('p').textContent, filas:Object.fromEntries([...p.querySelectorAll('tr')].map(t=>[t.cells[0].textContent, t.cells[1].textContent]))}`);
  ok(/Solo lectura/.test(previa.txt) && previa.filas['Asistente (IA)'] === 'Crear y editar' && previa.filas['Exportar e importar'] === 'Sin acceso' && previa.filas['Biblioteca'] === 'Solo ver',
    'la vista previa dice el rol y lo que podrá hacer', previa);
  await capt('2-enlace-nuevo');
  await js(`document.querySelector('#dlgEnlace button.prim').click(); return 1`);
  ok(await hasta(`return document.getElementById('dlgQR')?.open && document.querySelector('#dlgQR .qr svg') && document.querySelector('#dlgQR input').value.includes('/invitacion/')`), 'al crearlo enseña el QR y el enlace');
  const enlace = await js(`return document.querySelector('#dlgQR input').value`);
  ok(await js(`return !!document.querySelector('#dlgQR a[download]')?.href.startsWith('data:image/png')`), 'se puede descargar el QR en PNG');
  await capt('3-enlace-qr');
  await js(`document.getElementById('dlgQR').close(); return 1`);

  // ── dos personas lo usan (sin tocar la sesión del admin) ──
  const token = enlace.split('/invitacion/')[1];
  for (const [n, e] of [['Calavera Uno', 'calavera1'], ['Calavera Dos', 'calavera2']]) {
    const r = await js(`const r=await fetch('/api/cuenta/registro',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:${JSON.stringify(n)},email:${JSON.stringify(e + '-' + suf + '@prueba.test')},clave:'clave-segura-1',invitacion:${JSON.stringify(token)}})}); return r.status`);
    ok(r === 200, 'se registra ' + n, r);
  }
  await clic('[data-a="adm-pestana"][data-t="enlaces"]'); await dormir(800); await hasta(`return document.querySelector('.enl')`);
  const tarjeta = await js(`const t=[...document.querySelectorAll('.enl')].find(x=>x.querySelector('h3').textContent.includes(${JSON.stringify(suf)})); if(!t) return null;
    return {url:t.querySelector('.enl-url input')?.value, usos:t.querySelector('.enl-usos-txt').textContent.replace(/\\s+/g,' '), quien:[...t.querySelectorAll('.enl-quien li b')].map(b=>b.textContent), rol:t.querySelector('.enl-perm .chip').textContent, id:t.dataset.id}`);
  ok(tarjeta && tarjeta.url === enlace, 'el enlace se puede volver a ver y copiar', tarjeta);
  ok(tarjeta && /2 usos de 5 · 3 quedan/.test(tarjeta.usos), 'usos hechos y restantes', tarjeta?.usos);
  ok(tarjeta && tarjeta.quien.join() === 'Calavera Uno,Calavera Dos', 'quién lo usó', tarjeta?.quien);
  ok(tarjeta && tarjeta.rol === 'Solo lectura', 'dice con qué rol entra', tarjeta?.rol);
  await js(`document.querySelector('.enl[data-id="${tarjeta?.id}"]').scrollIntoView({block:'center'}); return 1`);
  await capt('4-enlaces');

  // ── editar el enlace ──
  await clic(`.enl[data-id="${tarjeta?.id}"] [data-a="enl-editar"]`);
  await hasta(`return document.getElementById('dlgEnlace')?.open`);
  ok(await js(`return document.querySelector('#dlgEnlace select[name="cuenta_rol"]').value==='lector' && document.querySelector('#dlgEnlace select[name="p_asistente"]').value==='editar'`), 'al editar trae el rol y los permisos');
  await valor('#dlgEnlace select[name="cuenta_rol"]', 'editor');
  await js(`document.querySelector('#dlgEnlace button.prim').click(); return 1`);
  ok(await hasta(`const t=document.querySelector('.enl[data-id="${tarjeta?.id}"]'); return t && t.querySelector('.enl-perm .chip').textContent==='Editor' && t.querySelector('.enl-url input').value===${JSON.stringify(enlace)}`), 'guarda el cambio y el enlace sigue igual');

  // ── usuarios: filtros, buscador y ficha ──
  await clic('[data-a="adm-pestana"][data-t="usuarios"]');
  await hasta(`return document.getElementById('admBuscarUsuario')`);
  await clic('[data-a="adm-frol"][data-f="lector"]');
  const lectores = await js(`return [...document.querySelectorAll('.tabla-usuarios tbody tr')].map(t=>t.querySelector('.chip')?.textContent)`);
  ok(lectores.length >= 2 && lectores.every(r => r === 'Solo lectura'), 'filtra por rol', lectores);
  await valor('#admBuscarUsuario', 'calavera');
  const filas = await js(`return [...document.querySelectorAll('.tabla-usuarios tbody tr b')].map(b=>b.textContent)`);
  ok(filas.length >= 2 && filas.every(n => /Calavera/.test(n)), 'el buscador junta con el filtro', filas);
  await capt('5-usuarios');
  await clic('.tabla-usuarios tbody tr [data-a="adm-usuario"]');
  ok(await hasta(`return document.querySelector('#dlgUsuario #fichaPrevia table')`), 'la ficha abre con lo que puede hacer');
  const ficha = await js(`return Object.fromEntries([...document.querySelectorAll('#fichaPrevia tr')].map(t=>[t.cells[0].textContent, t.cells[1].textContent]))`);
  ok(ficha['Asistente (IA)'] === 'Crear y editar' && ficha['Exportar e importar'] === 'Sin acceso', 'la ficha muestra los permisos que le dio el enlace', ficha);
  await valor('#dlgUsuario select[name="rol"]', 'editor');
  ok(await hasta(`return [...document.querySelectorAll('#fichaPrevia tr')].find(t=>t.cells[0].textContent.startsWith('Exportar'))?.cells[1].textContent==='Crear y editar'`), 'cambiar el rol actualiza la vista previa');
  await valor('#dlgUsuario select[name="rol"]', 'lector');
  await capt('6-ficha');
  await js(`document.getElementById('dlgUsuario').close(); return 1`);

  // ── tema oscuro y móvil ──
  await clic('[data-a="adm-pestana"][data-t="enlaces"]'); await hasta(`return document.querySelector('.enl')`);
  await js(`document.documentElement.dataset.theme='dark'; return 1`);
  await capt('7-enlaces-oscuro');
  await js(`document.documentElement.dataset.theme='light'; return 1`);
  await N.vista(390, 844);
  await js(`location.reload(); return 1`).catch(() => 0); await dormir(1500); await hasta(`return document.querySelector('.enl')`);
  const desborda = await js(`return document.getElementById('principal').getBoundingClientRect().width > innerWidth + 1 || [...document.querySelectorAll('.enl')].some(e=>e.getBoundingClientRect().right > innerWidth + 1)`);
  ok(!desborda, 'en el móvil las tarjetas caben');
  await capt('8-enlaces-movil');
  await N.vista(1440, 960);

  // ── página pública del enlace ──
  await js(`await fetch('/api/cuenta/salir',{method:'POST'}); return 1`);
  await N.ir('/invitacion/' + token);
  ok(await hasta(`return document.querySelector('.inv-cuenta')?.textContent.includes('Editor')`), 'la página del enlace dice con qué cuenta entras');
  await capt('9-invitacion');
} catch (ex) { ok(false, 'la prueba siguió hasta el final', String(ex)); }
await N.fin();
