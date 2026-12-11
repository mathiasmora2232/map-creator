/* Editor del mapa: puertas y ventanas con detalle (pedido del dueño tras el castillo del asistente, 2026-12).
   catalogo.ts las pide aquí antes que sus modelos de siempre; si algo devuelve null se dibuja como antes.
   Puertas (estilo):
   - medieval: tablones con juntas, travesaños y cruz de San Andrés por detrás, bisagras de pletina de hierro con clavos,
     aldaba de anilla, mirilla con barrotes; una o dos hojas (`hojas`).
   - porton_castillo: portón de tablones gruesos con bandas de hierro, clavos, aldabas, portillo y marco de sillares con arco de dovelas
     (el arco se rebaja si la pared no da para medio punto: `muro_alto`); dos hojas por defecto.
   - moderna: hoja lisa con ranuras, canto de aluminio y tirador vertical largo; una o dos hojas.
   Todas las que giran llevan marco con tapajuntas por las dos caras y umbral.
   Ventanas (modeloVentana): arco (medio punto con dovelas, enjutas del color de su pared), medieval (vidrio emplomado en rombos y marco
   de piedra), aspillera (saetera abocinada sin vidrio). Todas las ventanas tienen alféizar de verdad: sale hacia fuera (+Z) con goterón
   y repisa por dentro. +Z local es siempre la cara de fuera. */
(function () {
  'use strict';
  const T = window.THREE;
  const B = (x?, y?, z?, sx?, sy?, sz?, c?, o?) => Object.assign({ f: 'b', p: [x, y, z], s: [sx, sy, sz], c }, o || {});
  const Cy = (x?, y?, z?, d?, h?, c?, o?) => Object.assign({ f: 'c', p: [x, y, z], s: [d, h, d], c }, o || {});
  const Sp = (x?, y?, z?, sx?, sy?, sz?, c?, o?) => Object.assign({ f: 's', p: [x, y, z], s: [sx, sy, sz], c }, o || {});
  function oscuro(hex?, k?) { const c = new T.Color(hex || '#888888'); c.multiplyScalar(k); return '#' + c.getHexString(); }
  const HIERRO = '#2b2926', HIERRO2 = '#45413c', ACERO = '#b8bcc0', ALU = '#9aa0a6', PIEDRA = '#a39b8b', VID = '#8fc3e6', OSCURO = '#161514';
  const SIN_COLOR = new Set(['#4a555a', '#8b6a4a', '']);   /* colores por defecto de la hoja: cada estilo pone el suyo */
  const hojaCol = (e?, def?) => (e && e.hoja && !SIN_COLOR.has(String(e.hoja).toLowerCase()) ? e.hoja : def);
  /* tono estable por índice (vetas y tablones que no son todos iguales) */
  const azar = (i?, s?) => { const x = Math.sin(i * 127.1 + (s || 0) * 311.7) * 43758.5453; return x - Math.floor(x); };

  /* hoja girada sobre su bisagra (x = xBis) y llevada al hueco; igual que catalogo.ts */
  /* `gz` = bisagra [x, z, sentido]: marca la pieza como hoja (ver catalogo.ts) */
  function hojaGirada(partes?, xBis?, zBis?, ang?, sg?) {   /* gira sobre la arista de la cara de fuera, como en catalogo.ts */
    const tall = partes.reduce((m?, p?) => Math.max(m, p.s ? p.s[1] : 0), 0), t = partes.reduce((m?, p?) => (p.f === 'b' && p.s && p.s[1] >= tall / 2 ? Math.max(m, p.s[2]) : m), 0) / 2;
    const c = Math.cos(ang), s = Math.sin(ang), gz = [xBis, zBis + t, sg || 1];
    return partes.map((p?) => { const x = p.p[0], z = p.p[2] - t; const q = Object.assign({}, p); q.p = [xBis + x * c + z * s, p.p[1], zBis + t - x * s + z * c]; const r = p.r || [0, 0, 0]; q.r = [r[0] || 0, ang + (r[1] || 0), r[2] || 0]; q.gz = gz; return q; });
  }
  /* espejo en X (hoja derecha): la rotación en Y y en Z cambia de signo */
  const espejo = (partes?) => partes.map((p?) => { const q = Object.assign({}, p); q.p = [-p.p[0], p.p[1], p.p[2]]; if (p.r) q.r = [p.r[0] || 0, -(p.r[1] || 0), -(p.r[2] || 0)]; return q; });
  /* una hoja (bisagra a la izquierda) o dos (la derecha en espejo); `hoja(W, h, lado)` dibuja de x = 0 (bisagra) a x = W, cara de fuera +Z */
  function hojas(hoja?, w?, h?, g?, n?, abre?) {
    const zb = g / 2 + 0.005, ang = -(+abre || 0);
    if (n !== 2) return hojaGirada(hoja(w, h, 'izq'), -w / 2, zb, ang);
    const wh = w / 2 - 0.003;
    return hojaGirada(hoja(wh, h, 'izq'), -w / 2, zb, ang).concat(hojaGirada(espejo(hoja(wh, h, 'der')), w / 2, zb, -ang, -1));
  }
  /* anilla (aldaba o tirador): círculo de segmentos en el plano XY, delante de la hoja */
  function anilla(x?, y?, z?, r?, grosor?, c?) {
    const a = [Cy(x, y + r, z - 0.01, r * 0.9, 0.012, c, { r: [Math.PI / 2, 0, 0] }), Sp(x, y + r, z, 0.03, 0.03, 0.03, c)], n = 12;
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n * Math.PI * 2; a.push(B(x + Math.sin(t) * r, y + r - Math.cos(t) * r, z + 0.012, 2 * Math.PI * r / n + 0.004, grosor, grosor, c, { r: [0, 0, t] })); }
    return a;
  }
  const clavos = (x0?, x1?, y?, z?, paso?, d?) => { const a = [], n = Math.max(1, Math.round((x1 - x0) / paso)); for (let k = 0; k <= n; k++) a.push(Sp(x0 + (x1 - x0) * k / n, y, z, d, d, d * 0.6, HIERRO2)); return a; };
  /* tablones verticales con juntas (cara de fuera y de dentro a la vez: son cajas del grueso de la hoja) */
  function tablones(W?, h?, t?, col?, ancho?, sem?) {
    const n = Math.max(2, Math.round(W / ancho)), pw = W / n, a = [];
    for (let k = 0; k < n; k++) a.push(B(pw * (k + 0.5), h / 2, 0, pw - 0.007, h - 0.004, t, oscuro(col, 0.86 + 0.24 * azar(k, sem))));
    for (let k = 1; k < n; k++) a.push(B(pw * k, h / 2, 0, 0.008, h - 0.01, t * 0.7, oscuro(col, 0.45)));   /* fondo de la junta */
    return a;
  }

  /* ---------- puertas ---------- */
  function hojaMedieval(col?) {
    return (W?, h?, lado?) => {
      const t = 0.06, zf = t / 2, a = tablones(W, h, t, col, 0.15, lado === 'der' ? 3 : 1);
      /* por dentro: tres travesaños y dos diagonales (la Z de las puertas de tablones) */
      const ys = [0.22, h / 2, h - 0.22], zt = -zf - 0.016;
      for (const y of ys) a.push(B(W / 2, y, zt, W - 0.05, 0.14, 0.032, oscuro(col, 0.8)));
      for (let k = 0; k < 2; k++) { const y0 = ys[k] + 0.07, y1 = ys[k + 1] - 0.07, dx = W - 0.16, dy = y1 - y0, L = Math.hypot(dx, dy); a.push(B(W / 2, (y0 + y1) / 2, zt, L, 0.11, 0.03, oscuro(col, 0.76), { r: [0, 0, Math.atan2(dy, dx)] })); }
      /* por fuera: bisagras de pletina con remate en punta, clavos y pernos de la bisagra */
      for (const y of [0.3, h - 0.3].concat(h > 2.4 ? [h / 2] : [])) {
        const L = W * 0.72;
        a.push(B(L / 2, y, zf + 0.006, L, 0.055, 0.008, HIERRO), B(L, y, zf + 0.006, 0.07, 0.07, 0.008, HIERRO, { r: [0, 0, Math.PI / 4] }));
        a.push(...clavos(0.06, L - 0.04, y, zf + 0.012, 0.11, 0.022), Cy(0.018, y, zf, 0.035, 0.12, HIERRO));   /* perno en el eje de giro */
      }
      /* aldaba de anilla y bocallave del lado que abre; tirador por dentro */
      const xm = W - 0.13;
      if (lado !== 'der' || W > 0.6) a.push(...anilla(xm, 0.95, zf + 0.012, 0.055, 0.014, HIERRO), B(xm, 0.82, zf + 0.005, 0.045, 0.07, 0.006, HIERRO), B(xm, 0.82, zf + 0.009, 0.01, 0.03, 0.004, OSCURO));
      a.push(B(xm, 1.0, -zf - 0.04, 0.025, 0.2, 0.025, HIERRO), B(xm, 1.08, -zf - 0.02, 0.025, 0.025, 0.04, HIERRO), B(xm, 0.92, -zf - 0.02, 0.025, 0.025, 0.04, HIERRO));
      /* mirilla con barrotes (solo en hojas anchas y altas) */
      if (W >= 0.75 && h >= 1.9) { const y = Math.min(1.62, h - 0.45), c = W / 2; a.push(B(c, y, zf + 0.002, 0.24, 0.2, 0.004, OSCURO)); for (const dx of [-0.06, 0, 0.06]) a.push(Cy(c + dx, y, zf + 0.012, 0.014, 0.2, HIERRO)); a.push(B(c, y + 0.105, zf + 0.008, 0.28, 0.025, 0.012, HIERRO), B(c, y - 0.105, zf + 0.008, 0.28, 0.025, 0.012, HIERRO)); }
      return a;
    };
  }
  function hojaPorton(col?, conPortillo?) {
    return (W?, h?, lado?) => {
      const t = 0.12, zf = t / 2, a = tablones(W, h, t, col, 0.22, lado === 'der' ? 7 : 5);
      const nb = Math.max(3, Math.round(h / 0.85));
      for (let k = 0; k < nb; k++) {
        const y = 0.25 + k * (h - 0.5) / (nb - 1);
        a.push(B(W / 2, y, zf + 0.008, W - 0.03, 0.09, 0.014, HIERRO), B(W / 2, y, -zf - 0.008, W - 0.03, 0.09, 0.014, HIERRO));
        a.push(...clavos(0.08, W - 0.08, y, zf + 0.018, 0.16, 0.04));
      }
      for (const y of [h * 0.33, h * 0.66]) a.push(...clavos(0.08, W - 0.08, y, zf + 0.01, 0.22, 0.032));   /* clavos entre bandas */
      for (const y of [0.25, h - 0.25]) a.push(Cy(0.036, y, zf, 0.07, 0.2, HIERRO));                        /* goznes, en el eje de giro */
      a.push(...anilla(W - 0.28, Math.min(1.35, h * 0.45), zf + 0.02, 0.09, 0.022, HIERRO));
      a.push(B(W - 0.07, h * 0.5, -zf - 0.06, 0.12, 0.12, 0.08, HIERRO));   /* dentro del canto (antes salía 1 cm y entraba en la jamba) */                                 /* soporte de la tranca */
      if (conPortillo && lado === 'izq' && h >= 2.8 && W >= 1.2) { /* portillo: puerta pequeña dentro de la hoja */
        const pw = Math.min(0.85, W - 0.4), ph = Math.min(1.9, h - 0.7), x0 = W - pw - 0.22, k = 0.012, zc = zf + 0.003;
        a.push(B(x0, ph / 2 + 0.02, zc, k, ph, 0.006, OSCURO), B(x0 + pw, ph / 2 + 0.02, zc, k, ph, 0.006, OSCURO), B(x0 + pw / 2, ph + 0.02, zc, pw, k, 0.006, OSCURO));
        a.push(...anilla(x0 + pw - 0.1, 0.9, zf + 0.02, 0.045, 0.012, HIERRO));
      }
      return a;
    };
  }
  function hojaModerna(col?) {
    return (W?, h?) => {
      const t = 0.055, zf = t / 2, a = [B(W / 2, h / 2, 0, W - 0.004, h - 0.004, t, col)];
      for (const x of [0.006, W - 0.006]) a.push(B(x, h / 2, 0, 0.008, h - 0.01, t + 0.002, ALU));         /* cantos de aluminio */
      for (const sz of [-1, 1]) for (let k = 1; k <= 4; k++) a.push(B(W / 2, h * k / 5, sz * (zf + 0.0015), W - 0.12, 0.008, 0.003, oscuro(col, 0.55)));   /* ranuras */
      const L = Math.min(1.6, h - 0.6), x = W - 0.11, y = Math.max(L / 2 + 0.25, 1.05);   /* tirador largo por las dos caras */
      for (const sz of [-1, 1]) { a.push(Cy(x, y, sz * (zf + 0.055), 0.03, L, ACERO)); for (const dy of [-L / 2 + 0.12, L / 2 - 0.12]) a.push(Cy(x, y + dy, sz * (zf + 0.028), 0.016, 0.055, ACERO, { r: [Math.PI / 2, 0, 0] })); }
      return a;
    };
  }
  const ESTILOS = new Set(['medieval', 'porton_castillo', 'moderna']);
  /* puertas que giran y llevan marco con tapajuntas y umbral */
  const CON_MARCO = new Set(['medieval', 'moderna', 'madera', 'paneles', 'doble', 'metal_oficina', 'bano_gris', 'simple', '']);
  function hojasPuerta(estilo?, w?, h?, g?, e?, abre?) {
    if (!ESTILOS.has(estilo)) return null;
    const n = +e.hojas === 2 || (estilo === 'porton_castillo' && +e.hojas !== 1 && w >= 1.6) ? 2 : 1;
    if (estilo === 'medieval') return hojas(hojaMedieval(hojaCol(e, '#6e4a2c')), w, h, g, n, abre);
    if (estilo === 'porton_castillo') return hojas(hojaPorton(hojaCol(e, '#5a3b22'), true), w, h, g, n, abre);
    return hojas(hojaModerna(hojaCol(e, '#2f3438')), w, h, g, n, abre);
  }
  /* sillares alternos a los lados de un hueco y arco de dovelas encima, por las dos caras (salen 5 cm del muro) */
  function sillares(w?, al?, h?, g?, piedra?, arco?, maxArriba?) {
    const a = [], zf = g / 2 + 0.025, alto = 0.3, n = Math.max(1, Math.round(h / alto)), sh = h / n;
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const largo = k % 2 ? 0.26 : 0.4, c = oscuro(piedra, 0.9 + 0.18 * azar(k * 2 + (s > 0 ? 1 : 0), 9));
      for (const sz of [-1, 1]) a.push(B(s * (w / 2 + largo / 2), al + sh * (k + 0.5), sz * zf, largo - 0.012, sh - 0.012, 0.05, c));
    }
    const R = w / 2 + 0.17, sube = Math.max(0, Math.min(R, (maxArriba == null ? R : maxArriba) - 0.1));
    if (arco && sube >= 0.25) { /* arco (de medio punto o rebajado) de dovelas sobre el dintel */
      const r = (R * R + sube * sube) / (2 * sube), yc = al + h + sube - r, th = Math.asin(Math.min(1, R / r)), nd = Math.max(5, Math.round(th * r * 2 / 0.32)) | 1;
      for (let k = 0; k < nd; k++) {
        const t = -th + (k + 0.5) * 2 * th / nd, ro = r + 0.17, cx = Math.sin(t) * ro, cy = yc + Math.cos(t) * ro;
        if (cy < al + h - 0.05) continue;
        const c = k === (nd >> 1) ? oscuro(piedra, 1.08) : oscuro(piedra, 0.88 + 0.2 * azar(k, 4));
        for (const sz of [-1, 1]) a.push(B(cx, cy, sz * zf, 2 * th * ro / nd - 0.014, 0.34 + (k === (nd >> 1) ? 0.06 : 0), 0.05, c, { r: [0, 0, -t] }));
      }
    } else for (const sz of [-1, 1]) { /* dintel con clave */
      a.push(B(0, al + h + 0.14, sz * zf, w + 0.7, 0.28, 0.05, oscuro(piedra, 0.95)), B(0, al + h + 0.16, sz * (zf + 0.01), 0.24, 0.34, 0.05, oscuro(piedra, 1.08)));
    }
    return a;
  }
  function marcoPuerta(estilo?, w?, h?, g?, col?, e?) {
    if (estilo === 'porton_castillo') {
      const alto = +e.muro_alto || 0, arriba = alto ? alto - h : null, piedra = e.colorPiedra || PIEDRA;
      const fw = 0.08, cj = oscuro(piedra, 0.82);   /* jambas y dintel de piedra en el marco del hueco; los sillares, por fuera de él */
      return [B(-w / 2 - fw / 2, h / 2, 0, fw, h, g + 0.02, cj), B(w / 2 + fw / 2, h / 2, 0, fw, h, g + 0.02, cj), B(0, h + fw / 2, 0, w + 2 * fw, fw, g + 0.02, cj)]
        .concat(sillares(w + 2 * fw, 0, h + fw, g, piedra, true, arriba == null ? null : arriba - fw), [B(0, 0.015, 0, w + 0.1, 0.03, g + 0.12, oscuro(piedra, 0.8))]);
    }
    if (!CON_MARCO.has(estilo || '')) return null;
    const fw = 0.08, ta = 0.075, c = estilo === 'medieval' ? (e.color && e.color !== '#5d666b' ? e.color : '#4a3220') : col, k = oscuro(c, 0.92);
    const a = [B(-w / 2 - fw / 2, h / 2, 0, fw, h, g, c), B(w / 2 + fw / 2, h / 2, 0, fw, h, g, c), B(0, h + fw / 2, 0, w + 2 * fw, fw, g, c)];
    for (const sz of [-1, 1]) {   /* tapajuntas: tapan la unión con la pared por las dos caras */
      const z = sz * (g / 2 + 0.009);
      a.push(B(-w / 2 - fw + ta / 2 - 0.01, (h + fw) / 2, z, ta, h + fw, 0.018, k), B(w / 2 + fw - ta / 2 + 0.01, (h + fw) / 2, z, ta, h + fw, 0.018, k), B(0, h + fw + ta / 2 - 0.02, z, w + 2 * fw + 0.02, ta, 0.018, k));
    }
    a.push(B(0, 0.012, 0, w, 0.024, g + 0.02, estilo === 'medieval' ? '#6f6a60' : '#8d8a84'));   /* umbral */
    return a;
  }

  /* ---------- ventanas ---------- */
  /* el color de la pared de ahora (el colorMuro guardado por versiones viejas quedaba desfasado al pintarla: auditoría 2, medio 11) */
  const colorMuro = (e?) => { const E = window.OOEditor, m = E && E.nuevos && e.muro ? E.nuevos().get(String(e.muro)) : null; return (m && m.datos && m.datos.color) || e.colorMuro || '#b5ad9c'; };
  /* alféizar: sale hacia fuera con goterón; repisa por dentro */
  function alfeizar(w?, al?, g?, c?, ancho?) {
    const W = w + 2 * (ancho || 0.08) + 0.1;
    return [B(0, al - 0.035, 0.04, W, 0.05, g + 0.08, c), B(0, al - 0.068, g / 2 + 0.07, W, 0.016, 0.02, oscuro(c, 0.8)), B(0, al - 0.02, -g / 2 - 0.03, w + 0.06, 0.03, 0.06, oscuro(c, 1.05))];
  }
  function ventArco(w?, h?, al?, g?, col?, e?) {
    const a = [], R = w / 2, ys = al + Math.max(0.2, h - R), top = al + h, ri = Math.min(R, top - ys), cm = colorMuro(e), piedra = e.colorPiedra || PIEDRA, fw = 0.07;
    const xArco = (y?) => (y <= ys ? R : R * Math.sqrt(Math.max(0, 1 - ((y - ys) / ri) ** 2)));
    /* enjutas (lo que hay entre el arco y las esquinas del hueco), del color de la pared, en franjas finas */
    const nf = 14, dy = (top - ys) / nf;
    for (let k = 0; k < nf; k++) { const y = ys + (k + 0.5) * dy, x = xArco(y + dy * 0.3); if (R - x > 0.004) for (const s of [-1, 1]) a.push(B(s * (x + R) / 2, y, 0, R - x, dy + 0.002, g - 0.004, cm)); }
    /* marco de madera: jambas rectas y arco de segmentos */
    for (const s of [-1, 1]) a.push(B(s * (R - fw / 2), (al + ys) / 2, 0, fw, ys - al, 0.1, col));
    const n = 12; for (let k = 0; k < n; k++) { const t = -Math.PI / 2 + (k + 0.5) * Math.PI / n, x = Math.sin(t) * (R - fw / 2), y = ys + Math.cos(t) * (ri - fw / 2); a.push(B(x, y, 0, Math.PI * (R - fw / 2) / n + 0.01, fw, 0.1, col, { r: [0, 0, -t] })); }
    /* vidrio: rectángulo y medio punto en franjas; parteluz, travesaño en el arranque y radios */
    const vy0 = al + fw, vh = ys - vy0; if (vh > 0.02) a.push(B(0, vy0 + vh / 2, 0, w - 2 * fw, vh, 0.012, VID, { t: true }));
    for (let k = 0; k < nf; k++) { const y = ys + (k + 0.5) * dy, x = xArco(y + dy * 0.3) - fw; if (x > 0.01) a.push(B(0, y, 0, 2 * x, dy + 0.002, 0.012, VID, { t: true })); }
    a.push(B(0, (al + ys) / 2, 0.012, 0.04, ys - al, 0.04, col), B(0, ys, 0.012, w - 2 * fw, 0.04, 0.04, col));
    for (const t of [-Math.PI / 4, 0, Math.PI / 4]) { const L = ri - fw; a.push(B(Math.sin(t) * L / 2, ys + Math.cos(t) * L / 2, 0.012, 0.03, L, 0.035, col, { r: [0, 0, -t] })); }
    /* dovelas por fuera */
    const nd = 9; for (let k = 0; k < nd; k++) { const t = -Math.PI / 2 + (k + 0.5) * Math.PI / nd, ro = R + 0.1, c = k === 4 ? oscuro(piedra, 1.08) : oscuro(piedra, 0.88 + 0.2 * azar(k, 2)); a.push(B(Math.sin(t) * ro, ys + Math.cos(t) * (ri + 0.1), g / 2 + 0.025, Math.PI * ro / nd - 0.012, 0.2 + (k === 4 ? 0.05 : 0), 0.05, c, { r: [0, 0, -t] })); }
    for (const s of [-1, 1]) a.push(B(s * (R + 0.1), (al + ys) / 2, g / 2 + 0.025, 0.2, ys - al, 0.05, oscuro(piedra, 0.95)));
    return a.concat(alfeizar(w, al, g, piedra, 0.1));
  }
  /* rombos de plomo recortados al rectángulo (x0..x1, y0..y1) */
  function emplomado(x0?, x1?, y0?, y1?, paso?, z?) {
    const a = [];
    for (const s of [1, -1]) { /* líneas y = s·x + c */
      const cs = [x0, x1].flatMap((x) => [y0 - s * x, y1 - s * x]), cmin = Math.min(...cs), cmax = Math.max(...cs);
      for (let c = Math.ceil(cmin / paso) * paso; c <= cmax; c += paso) {
        const pts = [];
        for (const x of [x0, x1]) { const y = s * x + c; if (y >= y0 - 1e-6 && y <= y1 + 1e-6) pts.push([x, y]); }
        for (const y of [y0, y1]) { const x = (y - c) * s; if (x > x0 + 1e-6 && x < x1 - 1e-6) pts.push([x, y]); }
        if (pts.length < 2) continue; const [p, q] = pts, L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.02) continue;
        a.push(B((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z, L, 0.01, 0.012, '#3b3d3f', { r: [0, 0, s * Math.PI / 4] }));
      }
    }
    return a;
  }
  function ventMedieval(w?, h?, al?, g?, col?, e?) {
    const a = [], fw = 0.06, piedra = e.colorPiedra || PIEDRA, c = col === '#3d7fbf' ? '#4a3220' : col;
    for (const s of [-1, 1]) a.push(B(s * (w / 2 - fw / 2), al + h / 2, 0, fw, h, 0.09, c));
    a.push(B(0, al + h - fw / 2, 0, w, fw, 0.09, c), B(0, al + fw / 2, 0, w, fw, 0.09, c), B(0, al + h / 2, 0, 0.05, h - 2 * fw, 0.08, c));
    for (const s of [-1, 1]) { const x0 = s < 0 ? -w / 2 + fw : 0.025, x1 = s < 0 ? -0.025 : w / 2 - fw; a.push(B((x0 + x1) / 2, al + h / 2, 0, x1 - x0, h - 2 * fw, 0.01, '#9cc2c9', { t: true }), ...emplomado(x0, x1, al + fw, al + h - fw, 0.13, 0.008)); }
    return a.concat(sillares(w, al, h, g, piedra, false), alfeizar(w, al, g, piedra, 0.12));
  }
  function ventAspillera(w?, h?, al?, g?, col?, e?) {
    /* saetera: por fuera una rendija estrecha (con cruz si cabe); por dentro el hueco entero, abocinado */
    const piedra = e.colorPiedra || PIEDRA, cm = colorMuro(e), s = Math.min(0.1, w * 0.4), prof = Math.max(0.06, g * 0.35), z = g / 2 - prof / 2 + 0.002, a = [];
    const brazo = h > 0.9 && w > 0.3 ? { y: al + h * 0.62, alto: 0.09, ancho: Math.min(w - 0.04, 0.42) } : null;
    for (const sg of [-1, 1]) {
      const x0 = s / 2, x1 = w / 2, ancho = x1 - x0; if (ancho <= 0.004) continue;
      if (!brazo) { a.push(B(sg * (x0 + ancho / 2), al + h / 2, z, ancho, h, prof, cm)); continue; }
      const xb = Math.min(brazo.ancho / 2, x1), yb0 = brazo.y - brazo.alto / 2, yb1 = brazo.y + brazo.alto / 2;
      a.push(B(sg * (x0 + ancho / 2), (al + yb0) / 2, z, ancho, yb0 - al, prof, cm), B(sg * (x0 + ancho / 2), (yb1 + al + h) / 2, z, ancho, al + h - yb1, prof, cm));
      if (x1 - xb > 0.004) a.push(B(sg * (xb + (x1 - xb) / 2), brazo.y, z, x1 - xb, brazo.alto, prof, cm));
    }
    for (const sg of [-1, 1]) a.push(B(sg * (w / 2 + 0.11), al + h / 2, g / 2 + 0.025, 0.22, h + 0.24, 0.05, oscuro(piedra, 0.9 + 0.1 * (sg > 0 ? 1 : 0))));
    a.push(B(0, al + h + 0.1, g / 2 + 0.025, w + 0.44, 0.2, 0.05, oscuro(piedra, 1.02)), B(0, al - 0.1, g / 2 + 0.025, w + 0.44, 0.2, 0.05, oscuro(piedra, 0.86)));
    return a;
  }
  const VENTANAS = { arco: ventArco, medieval: ventMedieval, aspillera: ventAspillera };
  /* {partes, conMarco}: conMarco = ya trae su marco (catalogo no pone el de siempre) */
  function ventana(m?, w?, h?, al?, g?, col?, e?) {
    const f = VENTANAS[m]; if (!f) return null;
    const k = 0.08;   /* el hueco que abre la pared es el vano más el marco (huecoDe de catalogo.ts): estas lo llenan entero */
    return { partes: f(w + 2 * k, h + 2 * k, al - k, g, col, e || {}), conMarco: true };
  }
  window.OOAberturasPro = { hojasPuerta, marcoPuerta, ventana, alfeizar, ESTILOS: [...ESTILOS], VENTANAS: Object.keys(VENTANAS) };
})();
