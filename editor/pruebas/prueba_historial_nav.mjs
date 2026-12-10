/* Historial del editor con los cambios del servidor (MCP, asistente) y el motor de operaciones por WASM. Contra un servidor de PRUEBA
   con el servicio «puerta» (OO_NUCLEO_URL):
     node editor/pruebas/prueba_historial_nav.mjs http://127.0.0.1:18000
   - El motor WASM y el del servidor dan lo mismo (mismo registro y mismo resultado de una operación).
   - Un cambio hecho por el MCP llega solo al editor y sale en Historial → «Cambios del MCP y del asistente».
   - «Deshacer» desde ahí lo vuelve atrás; si después se tocó el objeto en el editor, avisa y no lo pisa. */
import { abrir } from './navegador.mjs';
const B = process.argv[2] || 'http://127.0.0.1:18000';
const N = await abrir(B, 'mc-historial-');
const { js, ok, dormir } = N;
const pid = await N.cuentaYMapa('Historial');
ok(await N.abrirEditor(pid), 'abre el editor');
ok(await js(`await OOMotor.listo; return OOMotor.activo() && OOMotor.version === 9`), 'carga el motor WASM (interfaz 9)');

const id = await js(`const A=OOEditor.api, id=A.nuevoId(); const it=A.itemPorId('farola'); A.guardar([{id, data:A.docNuevo(id,it.tipo,Object.assign({},it.datos,{x:1,y:0,z:1}))}]); return id`);
await dormir(1500);

// un cliente del MCP mínimo dentro de la página (JSON-RPC por HTTP, con el token de la cuenta)
await js(`const t = await (await fetch('/api/cuenta/tokens', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({nombre:'prueba'})})).json();
  let sesion = null, n = 0;
  const rpc = async (method, params, notif) => {
    const h = {'content-type':'application/json', accept:'application/json, text/event-stream', authorization:'Bearer '+t.token};
    if (sesion) h['mcp-session-id'] = sesion;
    const r = await fetch('/mcp/', {method:'POST', headers:h, body: JSON.stringify(notif ? {jsonrpc:'2.0', method, params} : {jsonrpc:'2.0', id: ++n, method, params})});
    sesion = r.headers.get('mcp-session-id') || sesion; if (notif) return null;
    const txt = await r.text(), linea = txt.split('\\n').find(l => l.startsWith('data:'));
    return JSON.parse(linea ? linea.slice(5) : txt);
  };
  await rpc('initialize', {protocolVersion:'2025-06-18', capabilities:{}, clientInfo:{name:'prueba', version:'1'}});
  await rpc('notifications/initialized', {}, true);
  window.__mcp = async (name, args) => { const r = await rpc('tools/call', {name, arguments: args}); const c = r.result || {}; return c.isError ? {_error: (c.content||[]).map(x=>x.text).join('')} : (c.structuredContent && c.structuredContent.result !== undefined ? c.structuredContent.result : c.structuredContent || JSON.parse(c.content[0].text)); };
  return 1`);

// el mismo motor en los dos lados
const par = await js(`const reg = await __mcp('listar_operaciones', {}); const loc = OOMotor.registro();
  const e = {objetos:[{id:'a', tipo:'objeto:caja', datos:{x:0, sx:2, sy:1, sz:1}}], operaciones:[{op:'escalar', ids:['a'], eje:'x', valor:'+20'}]};
  return {n1: reg.operaciones.length, n2: loc.length, mismos: JSON.stringify(reg.operaciones.map(o=>o.nombre)) === JSON.stringify(loc.map(o=>o.nombre)), r: OOMotor.operar(e)}`);
ok(par.mismos && par.n1 === par.n2, 'el registro del servidor y el del WASM son el mismo', par);
ok(par.r.ok && par.r.objetos[0].despues.datos.sx === 22, 'el WASM aplica la misma operación (+20 a la derecha)', par.r);

const r = await js(`return await __mcp('aplicar_operaciones', {proyecto: ${JSON.stringify(pid)}, operaciones: [{op:'mover', ids:[${JSON.stringify(id)}], dx: 5}]})`);
ok(r && r.lote, 'mover por el MCP: un lote', r);
let x = null;
for (let i = 0; i < 40 && x !== 6; i++) { await dormir(250); x = await js(`return OOEditor.nuevos().get(${JSON.stringify(id)})?.datos.x`); }
ok(x === 6, 'el cambio del MCP llega solo al editor', x);

await js(`document.querySelector('#bHistorial').click(); return 1`);
await dormir(1200);
const fila = await js(`const b = document.querySelector('[data-pr="srv-deshacer"]'); return b ? b.closest('li').textContent : null`);
ok(fila && /mover/.test(fila) && /MCP/.test(fila), 'Historial muestra el lote del MCP con su botón Deshacer', fila);
await js(`document.querySelector('[data-pr="srv-deshacer"]').click(); return 1`);
x = null;
for (let i = 0; i < 40 && x !== 1; i++) { await dormir(250); x = await js(`return OOEditor.nuevos().get(${JSON.stringify(id)})?.datos.x`); }
ok(x === 1, 'Deshacer desde el Historial lo vuelve atrás en el editor', x);
ok(await js(`return !document.querySelector('[data-pr="srv-deshacer"]') && /deshecho/.test(document.querySelector('[data-pr-srv]').textContent)`), '…y el lote queda como deshecho');

// otro cambio por el MCP, luego se toca a mano en el editor: deshacer avisa y no lo pisa
await js(`return await __mcp('aplicar_operaciones', {proyecto: ${JSON.stringify(pid)}, operaciones: [{op:'mover', ids:[${JSON.stringify(id)}], dz: 3}]})`);
for (let i = 0; i < 40; i++) { await dormir(250); if (await js(`return OOEditor.nuevos().get(${JSON.stringify(id)})?.datos.z`) === 4) break; }
await js(`const A=OOEditor.api, o=OOEditor.nuevos().get(${JSON.stringify(id)}); A.guardar([A.docActualizado(o, {datos: Object.assign({}, o.datos, {x: 9})})]); return 1`);
await dormir(1500);
await js(`document.querySelector('#bHistorial').click(); await new Promise(r=>setTimeout(r,300)); if (document.querySelector('#popHistorial')?.hidden) document.querySelector('#bHistorial').click(); return 1`);
await dormir(1200);
await js(`document.querySelector('[data-pr="srv-deshacer"]').click(); return 1`);
await dormir(1200);
const z = await js(`return OOEditor.nuevos().get(${JSON.stringify(id)})?.datos`);
const pista = await js(`return document.querySelector('#pista')?.textContent || document.body.innerText.match(/No se puede deshacer[^\\n]*/)?.[0] || ''`);
ok(z.x === 9 && z.z === 4 && /No se puede deshacer/.test(pista), 'si se tocó después, avisa y no lo pisa', { z, pista });
await N.fin();
