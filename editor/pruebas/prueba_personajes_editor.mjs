/* Personajes en el editor: se crea un personaje (con su GLB armado en la página Personajes), se lleva a un mapa y se colocan tres copias
   con animaciones distintas. Cada copia tiene su propio esqueleto (SkeletonUtils) y se mueve. Captura de la escena.
     node editor/pruebas/prueba_personajes_editor.mjs http://127.0.0.1:18200 [carpeta] */
import { abrir, fotoEscena } from './navegador.mjs';
const N = await abrir((process.argv[2] || 'http://127.0.0.1:18200').replace(/\/$/, ''), 'mc-pj-editor-');
const S = process.argv[3]; const { js, hasta, ok, dormir } = N;
const J = `const pe=async(u,m='GET',b)=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)throw new Error(r.status+' '+t);return t?JSON.parse(t):null};`;
const pid = await N.cuentaYMapa('Pj editor');
/* el GLB lo arma el worker de la página (mismo motor) y se sube como haría Guardar */
await js(`location.href='/personajes'; return 1`); await dormir(500);
ok(await hasta(`return document.getElementById('pjInfo') && document.getElementById('pjInfo').textContent && document.getElementById('pjCargando').hidden`, 60000), 'Personajes arma el inicial');
const per = await js(J + `const glb=new Uint8Array(await new Promise(ok=>{const w=new Worker('/sitio/js/personajes_motor.js'); w.onmessage=e=>ok(e.data.datos); w.postMessage({id:1,tipo:'personaje',parametros:{pelo:'corto',ropa:['camisa','pantalon','zapatos']},nombre:'Peaton',paso:0.006});}));
  let s=''; for (let i=0;i<glb.length;i+=32768) s+=String.fromCharCode.apply(null, glb.subarray(i,i+32768));
  const d=await pe('/api/personajes','POST',{nombre:'Peatón',parametros:{pelo:'corto',ropa:['camisa','pantalon','zapatos'],animacion:'caminar'},glb_base64:btoa(s)});
  const r=await pe('/api/personajes/'+d.id+'/a-proyecto','POST',{proyecto:'${pid}'}); return {d, r}`);
ok(per.r.tipo_para_colocar.startsWith('modelo:'), 'el personaje está en el mapa');
ok(await N.abrirEditor(pid), 'abre el editor');
const r = await js(`const t=${JSON.stringify(per.r.tipo_para_colocar)}; return await OOAsistente.herramientas.colocar_objetos({objetos:[{tipo:t,x:0,z:0},{tipo:t,x:1.2,z:0},{tipo:t,x:-1.2,z:0.3}]})`);
ok(r && (r.ids || r.colocados || []).length !== 0, 'coloca tres copias', r);
const ids = await js(`return [...OOEditor.nuevos().values()].filter(o=>String(o.tipo).startsWith('modelo:')).map(o=>'n'+o.id)`);
const ed = await js(`return await OOAsistente.herramientas.editar_objetos({cambios:${JSON.stringify(ids)}.map((id,i)=>({id, animacion:['quieto','correr','saludar'][i]}))})`);
ok(ids.length === 3 && ed, 'editar_objetos pone una animación a cada copia', ed);
await js(`OOEditor.api.seleccionar && OOEditor.api.seleccionar([${JSON.stringify(ids[1])}]); return 1`);
ok(await hasta(`const g=OOEditor.api.scene.getObjectByName('modelosImportados'); if(!g||g.children.length<3) return false; let n=0; g.traverse(o=>{ if(o.isSkinnedMesh) n++; }); return n>=3`, 40000), 'tres copias con piel');
const mueve = await js(`const g=OOEditor.api.scene.getObjectByName('modelosImportados'); const huesos=[]; g.children.forEach(c=>{ let h=null; c.traverse(o=>{ if(!h && o.isBone && o.name==='RightUpperArm') h=o; }); huesos.push(h); });
  const q0=huesos.map(h=>h&&h.quaternion.clone()); await new Promise(r=>setTimeout(r,600)); const distintos=new Set(huesos.map(h=>h&&h.uuid)).size;
  return {distintos, cambia: huesos.filter((h,i)=>h&&q0[i]&&h.quaternion.angleTo(q0[i])>1e-3).length}`);
ok(mueve.distintos === 3, 'cada copia tiene su propio esqueleto', mueve);
ok(mueve.cambia >= 2, 'los personajes se animan (correr y saludar)', mueve);
const sel = await js(`const s=document.querySelector('select[data-k="p_animacion"]'); return s ? s.value : (OOEditor.api.seleccionar ? 'sin-selector' : 'sin-api')`);
ok(sel === 'correr' || sel === 'sin-api', 'el panel de propiedades muestra su animación', sel);
const ruta = await fotoEscena(N, S ? S + '/11-editor' : 'personajes-editor', [0, 0.9, 0], [2.5, 1.8, 4.5]);
console.log('captura: ' + ruta);
await N.fin();
