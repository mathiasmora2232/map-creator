/* Portada (/): se ve bien en escritorio, laptop al 125 % y móvil, en tema claro y oscuro; sin scroll horizontal; todas las imágenes y el
   video cargan; los botones llevan a «Pedir acceso» (siempre); el formulario envía la solicitud; Entrar y
   Registro siguen funcionando. Deja capturas de página entera.
   Contra un servidor de PRUEBA:  node sitio/pruebas/prueba_landing.mjs http://127.0.0.1:8000 [carpeta] */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-landing-', 1440, 900);
const salida = process.argv[3] || N.S; fs.mkdirSync(salida, { recursive: true });
const TAMANOS = [['escritorio-1440', 1440, 900, 1], ['laptop-1366x768-125', 1093, 526, 1.25], ['tableta-820', 820, 1180, 2], ['movil-390', 390, 844, 3]];

for (const tema of ['claro', 'oscuro']) {
  for (const [nom, w, h, z] of TAMANOS) {
    await N.vista(w, h, z);
    await N.ir('/'); await N.js(`localStorage.setItem('mc-tema','${tema}'); return 1`); await N.ir('/');
    await N.hasta(`return document.fonts.status==='loaded'`, 5000);
    /* bajar despacio para que carguen las imágenes diferidas */
    await N.js(`for (let y=0; y<document.body.scrollHeight; y+=innerHeight*0.8){ scrollTo({top:y,behavior:'instant'}); await new Promise(r=>setTimeout(r,120)); } scrollTo({top:0,behavior:'instant'}); await new Promise(r=>setTimeout(r,300)); return 1`);
    await N.js(`document.querySelectorAll('img[loading=lazy]').forEach(i=>{i.loading='eager'}); return 1`);   /* que carguen todas aunque no se hayan visto */
    const ok = await N.hasta(`return [...document.images].every(i=>i.complete&&i.naturalWidth>0)`, 15000);
    const r = await N.js(`const v=document.querySelector('.hero-video');
      return {scrollX:document.documentElement.scrollWidth>innerWidth+1?document.documentElement.scrollWidth:0, malas:[...document.images].filter(i=>!i.naturalWidth).map(i=>i.currentSrc||i.src),
        video:!!v&&v.readyState>=1, tema:getComputedStyle(document.body).backgroundColor, h1:document.querySelector('h1').getBoundingClientRect().width<=innerWidth,
        cortados:[...document.querySelectorAll('.btn,.nav a,h1,h2,h3')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent.trim().slice(0,30))}`);
    N.ok(ok && !r.malas.length, `${tema} ${nom}: todas las imágenes cargan`, r.malas);
    N.ok(r.video, `${tema} ${nom}: el video del hero carga`);
    N.ok(!r.scrollX, `${tema} ${nom}: sin scroll horizontal`, r.scrollX);
    N.ok(!r.cortados.length && r.h1, `${tema} ${nom}: botones y títulos sin cortar`, r.cortados);
    N.ok(tema === 'oscuro' ? /rgb\((1[0-9]|[0-9]),/.test(r.tema) : /rgb\(2[0-9]{2},/.test(r.tema), `${tema} ${nom}: tema ${tema} (${r.tema})`);
    await N.fotoCompleta(path.join(salida, `${tema}-${nom}`));
    await N.foto(path.join(salida, `${tema}-${nom}-pantalla`));
  }
}
await N.vista(1440, 900, 1);
await N.ir('/'); await N.js(`localStorage.removeItem('mc-tema'); return 1`); await N.ir('/'); await N.dormir(800);
/* rendimiento de la primera carga (sin bajar): LCP y bytes. Lighthouse da la nota oficial; esto avisa si algo se dispara */
await N.ir('/'); await N.dormir(2500);
const rend = await N.js(`const lcp = await new Promise(r => { let v = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) v = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => r(v), 400); });
  const rec = performance.getEntriesByType('resource'), nav = performance.getEntriesByType('navigation')[0];
  const kb = n => Math.round(n / 1024); const sinVideo = rec.filter(e => !/\.(webm|mp4)$/.test(e.name));
  return { lcp: Math.round(lcp), html: kb(nav.transferSize || nav.encodedBodySize), recursos: kb(sinVideo.reduce((a, e) => a + (e.transferSize || e.encodedBodySize || 0), 0)),
    js: kb(rec.filter(e => /\.js/.test(e.name)).reduce((a, e) => a + (e.encodedBodySize || 0), 0)), css: kb(rec.filter(e => /landing\.css/.test(e.name)).reduce((a, e) => a + (e.encodedBodySize || 0), 0)),
    imagenesArriba: rec.filter(e => e.name.includes('/img/') && !/\.(webm|mp4)$/.test(e.name)).map(e => e.name.split('/').pop()) }`);
console.log('rendimiento', JSON.stringify(rend));
N.ok(rend.lcp > 0 && rend.lcp < 2500, `LCP en local por debajo de 2,5 s (${rend.lcp} ms)`);
N.ok(rend.recursos < 700, `la primera carga sin el video pesa poco (${rend.recursos} KB; JS ${rend.js} KB, CSS ${rend.css} KB)`, rend.imagenesArriba);
/* los botones de la cabecera y del hero: siempre «Pedir acceso» al formulario (acceso por invitación), aunque el registro esté abierto */
const cta = await N.js(`return [...document.querySelectorAll('[data-cta]')].map(a=>[a.textContent.trim(), a.getAttribute('href')])`);
N.ok(cta.length >= 2 && cta.every(([t, h]) => t === 'Pedir acceso' && h === '#acceso'), 'los botones dicen «Pedir acceso» y llevan al formulario', cta);
N.ok(!(await N.js(`return document.body.innerText.includes('Crear cuenta')`)), 'no aparece «Crear cuenta» en la portada');
N.ok(await N.js(`return [...document.querySelectorAll('a[href="/entrar"]')].map(a=>a.textContent.trim()).join('|')`).then(t => /Entrar/.test(t) && /Ya tengo cuenta/.test(t)), 'quedan «Entrar» y «Ya tengo cuenta»');
/* el tema se cambia con el botón */
const t0 = await N.js(`return getComputedStyle(document.body).backgroundColor`);
await N.js(`document.querySelector('[data-a=tema]').click(); return 1`); await N.dormir(200);
const t1 = await N.js(`return [getComputedStyle(document.body).backgroundColor, localStorage.getItem('mc-tema')]`);
N.ok(t1[0] !== t0 && ['claro', 'oscuro'].includes(t1[1]), 'el botón cambia el tema y lo recuerda', t1);
await N.js(`localStorage.removeItem('mc-tema'); return 1`);
/* formulario «Pedir acceso» */
const correo = 'landing-' + Date.now() + '@prueba.test';
await N.js(`const f=document.getElementById('formAcceso'); f.scrollIntoView(); f.nombre.value=''; f.requestSubmit(); return 1`); await N.dormir(300);
N.ok(await N.js(`return document.querySelector('.form-msj').classList.contains('err')`), 'sin nombre avisa y no envía');
await N.js(`const f=document.getElementById('formAcceso'); f.nombre.value='Persona de prueba'; f.email.value='${correo}'; f.mensaje.value='Para niveles de un juego.'; f.requestSubmit(); return 1`);
const env = await N.hasta(`const f=document.getElementById('formAcceso'); return f.classList.contains('enviado') && document.querySelector('.form-msj').textContent`, 8000);
N.ok(!!env, 'el formulario envía la solicitud y lo confirma', env);
await N.foto(path.join(salida, 'formulario-enviado'));
/* Entrar y Registro siguen funcionando */
for (const [ruta, sel] of [['/entrar', '#formCuenta'], ['/registro', '.form-caja']]) {
  await N.ir(ruta); await N.dormir(600);
  N.ok(await N.js(`return !!document.querySelector('${sel}')`), `${ruta} sigue funcionando`);
}
await N.ir('/'); await N.js(`document.querySelector('.cab a[href="/entrar"]').click(); return 1`); await N.dormir(800);
N.ok(await N.js(`return location.pathname`) === '/entrar', '«Entrar» de la cabecera lleva a /entrar');
console.log('capturas en ' + salida);
await N.fin();
