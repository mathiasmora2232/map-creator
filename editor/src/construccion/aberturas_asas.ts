/* Editor del mapa: puertas, ventanas y huecos a la medida. Al elegir uno salen cuatro asas en sus bordes (izquierdo, derecho, arriba y
   abajo); arrastrarlas cambia el ancho, el alto o la altura desde el suelo sin mover el borde contrario y sin salirse de su pared.
   API: OOAberturas.estirar(datos, muro, borde, valor) → datos nuevos (valor en metros: a lo largo de la pared o altura). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !window.OOAsas) return;
  const A = E.api, V3 = A.THREE.Vector3, DEG = A.DEG, r3 = A.r3, tb = A.tipoBase, MIN = 0.2, MG = 0.05;
  const eje = (w?) => { const g = (+w.giroY || 0) * DEG; return [Math.cos(g), -Math.sin(g)]; };
  const uDe = (w?, x?, z?) => { const [ux, uz] = eje(w); return (x - w.x) * ux + (z - w.z) * uz; };
  const lim = (v?, a?, b?) => Math.max(a, Math.min(b, v));
  function estirar(d?, w?, borde?, v?) {
    const [ux, uz] = eje(w), L = (+w.sx || 1) / 2 - MG, u = uDe(w, d.x, d.z), sx = +d.sx || 1, sy = +d.sy || 2, al = +d.alfeizar || 0, alto = +w.sy || 2.6, n = Object.assign({}, d);
    if (borde === 'izq' || borde === 'der') {
      let a = u - sx / 2, b = u + sx / 2; if (borde === 'izq') a = lim(v, -L, b - MIN); else b = lim(v, a + MIN, L);
      const c = (a + b) / 2; n.sx = r3(b - a); n.x = r3(w.x + ux * c); n.z = r3(w.z + uz * c);
    } else if (borde === 'arriba') n.sy = r3(lim(v, al + MIN, alto - MG) - al);
    else { const na = lim(v, 0, al + sy - MIN); n.alfeizar = r3(na); n.sy = r3(al + sy - na); }
    return n;
  }
  OOAsas.registrar((sel?) => {
    if (sel.length !== 1 || sel[0][0] !== 'n') return null; const o = E.nuevos().get(sel[0].slice(1)); if (!o) return null;
    const b = tb(o.tipo); if (!['puerta', 'ventana', 'hueco'].includes(b) || typeof o.datos.muro !== 'string') return null;
    const m = E.nuevos().get(o.datos.muro); if (!m || +m.datos.curva) return null;
    const w = m.datos, d0 = o.datos, [ux, uz] = eje(w), u = uDe(w, d0.x, d0.z), y0 = +w.y || 0, sx = +d0.sx || 1, sy = +d0.sy || 2, al = +d0.alfeizar || 0;
    const en = (uu?, h?) => new V3(w.x + ux * uu, y0 + h, w.z + uz * uu), medio = al + sy / 2;
    const bordes: any[] = [['izq', u - sx / 2, medio], ['der', u + sx / 2, medio], ['arriba', u, al + sy]]; if (b !== 'puerta') bordes.push(['abajo', u, al]);
    return bordes.map(([borde, uu, h]) => {
      let nd = null; const vertical = borde === 'arriba' || borde === 'abajo', paso = A.AJ.ajuste ? Math.min(0.1, A.AJ.paso || 0.1) : 0.01;
      const poner = (x?) => { o.datos = x; A.renderTodo(); };
      return { id: 'ab-' + borde, tipo: vertical ? 'vertical' : 'plano', color: 0x8e44ad, pos: en(uu, h), planoY: y0 + h, titulo: 'Arrastra el borde para cambiar la medida',
        mover: (p?) => {
          const v = Math.round((vertical ? p.y - y0 : uDe(w, p.x, p.z)) / paso) * paso; nd = estirar(d0, w, borde, v); poner(nd);
          A.etqVivas = [{ p: en(uDe(w, nd.x, nd.z), (+nd.alfeizar || 0) + nd.sy + 0.25), t: A.fmt(nd.sx) + ' × ' + A.fmt(nd.sy) + ' m' + (b === 'puerta' ? '' : ' · a ' + A.fmt(+nd.alfeizar || 0) + ' m del suelo'), c: 'vivo' }];
        },
        soltar: () => { A.etqVivas = []; if (!nd) return; o.datos = nd; const doc = A.docActualizado(o); o.datos = d0; nd = null; if (doc) A.guardar([doc], { etiqueta: 'Cambiar la medida' }); else A.recompute(); },
        cancelar: () => { A.etqVivas = []; nd = null; o.datos = d0; A.renderTodo(); } };
    });
  });
  window.OOAberturas = { estirar };
})();
