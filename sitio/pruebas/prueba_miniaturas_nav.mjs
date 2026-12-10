/* Miniaturas reales en el panel: el editor saca la vista desde arriba y la sube (al abrir un mapa de antes sin miniatura y al salir
   después de cambiarlo); Continuar y Mis mapas (tarjetas y lista) la muestran; un mapa vacío sigue con el plano de «mapa vacío».
   Contra un servidor de PRUEBA (no llama a la API real de Claude):
       node sitio/pruebas/prueba_miniaturas_nav.mjs http://127.0.0.1:8000 [carpeta] */
import fs from 'node:fs'; import path from 'node:path';
import { abrir } from '../../editor/pruebas/navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8000';
const N = await abrir(B, 'mc-miniaturas-', 1440, 900);
const salida = process.argv[3] || N.S; fs.mkdirSync(salida, { recursive: true });
const info = (id) => N.js(`return (await (await fetch('/api/proyectos/${id}')).json()).miniatura || null`);
/* que la imagen cargó y no es lisa (algo dibujado): desviación de los grises en una rejilla */
const IMG_OK = `const viva=img=>{if(!img||!img.complete||!img.naturalWidth)return 0;const c=document.createElement('canvas');c.width=48;c.height=27;const g=c.getContext('2d');g.drawImage(img,0,0,48,27);
  const d=g.getImageData(0,0,48,27).data;let s=0,s2=0,n=d.length/4;for(let i=0;i<d.length;i+=4){const y=(d[i]+d[i+1]+d[i+2])/3;s+=y;s2+=y*y;}return Math.sqrt(s2/n-(s/n)**2);};`;

const vacio = await N.cuentaYMapa('Miniaturas', 'vacio');
const casa = await N.js(`return (await (await fetch('/api/proyectos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Mapa casa',plantilla:'casa',ancho:60,largo:40})})).json()).id`);
const obra = await N.js(`return (await (await fetch('/api/proyectos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nombre:'Obra nueva',plantilla:'vacio',ancho:60,largo:40})})).json()).id`);

/* 1. mapa vacío: al abrirlo no se sube nada */
await N.abrirEditor(vacio); await N.dormir(5000);
N.ok(await info(vacio) === null, 'un mapa vacío no tiene miniatura');

/* 2. mapa de plantilla sin miniatura (como los de antes): se saca sola al abrirlo */
await N.abrirEditor(casa);
N.ok(!!await N.hasta(`return (await (await fetch('/api/proyectos/${casa}')).json()).miniatura`, 20000), 'abrir un mapa con cosas y sin miniatura la sube sola');

/* 3. construir en un mapa vacío y salir: se sube al salir */
await N.abrirEditor(obra); await N.dormir(3000);
const r = await N.js(`return await OOAsistente.herramientas.construir({pisos:[{x:0,z:0,ancho:10,fondo:7,y:0,grosor:0.15,color:'#d8cdb8'}],
  paredes:[{x1:-5,z1:-3.5,x2:5,z2:-3.5,alto:3},{x1:5,z1:-3.5,x2:5,z2:3.5,alto:3},{x1:5,z1:3.5,x2:-5,z2:3.5,alto:3},{x1:-5,z1:3.5,x2:-5,z2:-3.5,alto:3}],
  puertas:[{pared:2,u:0,ancho:1}],techos:[{x:0,z:0,ancho:10.6,fondo:7.6,y:3,forma:'dos_aguas',color:'#8a3b2e'}]})`);
N.ok(!r.errores?.length, 'construir una casita en «Obra nueva»', r.errores);
await N.dormir(1500);
const antes = await info(obra);
await N.ir('/app#inicio');
const v = await N.hasta(`return (await (await fetch('/api/proyectos/${obra}')).json()).miniatura`, 15000);
N.ok(!!v && v !== antes, 'al salir del editor se sube la vista de lo construido');

/* 4. panel: Continuar con las vistas reales y el plano solo en el vacío */
await N.ir('/app#inicio'); await N.hasta(`return document.querySelectorAll('.tarjeta').length>=3`, 15000);
await N.hasta(`const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Saltar');b?.click();return !!b`, 4000); await N.dormir(300);
await N.hasta(`return [...document.querySelectorAll('.tarjeta .mini img')].every(i=>i.complete)`, 8000); await N.dormir(500);
const t = await N.js(IMG_OK + `const de=id=>document.querySelector('.tarjeta[data-id="'+id+'"] .mini');
  return {casa:viva(de('${casa}').querySelector('img')), obra:viva(de('${obra}').querySelector('img')),
    vacioImg:!!de('${vacio}').querySelector('img'), vacioTxt:de('${vacio}').textContent.includes('Mapa vacío')}`);
N.ok(t.casa > 8 && t.obra > 8, 'Continuar muestra las vistas reales (no lisas)', t);
N.ok(!t.vacioImg && t.vacioTxt, 'el mapa vacío sigue con el plano «Mapa vacío»', t);
await N.foto(path.join(salida, 'panel-continuar'));

/* 5. Mis mapas: tarjetas y lista */
await N.ir('/app#mapas'); await N.hasta(`return document.querySelectorAll('.tarjeta .mini img').length>=2`, 10000); await N.dormir(600);
await N.foto(path.join(salida, 'panel-mis-mapas'));
await N.js(`[...document.querySelectorAll('[data-vista="lista"],[data-modo="lista"],button')].find(b=>/lista/i.test(b.getAttribute('aria-label')||b.title||b.dataset.vista||b.dataset.modo||''))?.click(); return 1`);
const filas = await N.hasta(IMG_OK + `const im=[...document.querySelectorAll('.fm-mini img')];return im.length>=2&&im.every(i=>viva(i)>8)&&im.length`, 8000);
N.ok(!!filas, 'Mis mapas en lista también usa las vistas reales', filas);
await N.foto(path.join(salida, 'panel-mis-mapas-lista'));
console.log('capturas en ' + salida);
await N.fin();
