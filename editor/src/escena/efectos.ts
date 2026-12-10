/* Vista previa de los efectos en el editor (docs/DISENO_UTILIZABLES_EFECTOS.md): objetos «efecto» y efectos pegados a otros objetos
   (props.efectos). Todo va en su propio grupo de la escena, no se exporta ni se elige con el ratón.
   - luz / foco / área: luces reales de three.js (las 8 más cercanas a la cámara); el área es un panel que brilla con una luz debajo.
   - partículas (fuego, humo, chispas, polvo, magia): Points animados solo si se ven y «Animar efectos» está activo; se pide el dibujo con
     marcarCam (sin rehacer las sombras).
   - estela: una cinta que se desvanece y gira alrededor del emisor (como un tajo de espada).
   - decal: un plano con una imagen dibujada en canvas, pegado a lo que tenga debajo.
   - niebla: capas translúcidas dentro de su caja.
   - postprocesado: la caja a trazos; con la cámara dentro (o si es global) la vista se ajusta aproximada con filtros CSS y una viñeta.
   Las posiciones salen igual que en el manifiesto de Unity (componentes.rs: efectos_de). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api || !window.OOComponentes) return;
  const A = E.api, T = A.THREE, C = window.OOComponentes;
  const MAX_LUCES = 8, MAX_PART = 600;
  const grupo = new T.Group(); grupo.name = 'efectosVista'; A.scene.add(grupo);
  let animar = true; try { animar = localStorage.getItem('oo-efectos-animar') !== '0'; } catch (e) { }
  const sinRayo = (o?) => { o.raycast = () => { }; return o; };
  const VOLUMEN = ['niebla', 'postpro', 'decal'];

  /* ---------- de dónde sale cada efecto (= efectos_de de nucleo/src/componentes.rs) ---------- */
  function alMundo(d?, p?) { const g = (+d.giroY || 0) * A.DEG, c = Math.cos(g), s = Math.sin(g); return new T.Vector3((+d.x || 0) + p[0] * c + p[2] * s, (+d.y || 0) + p[1], (+d.z || 0) - p[0] * s + p[2] * c); }
  function direccion(giro?, cabeceo?) { const g = giro * A.DEG, i = cabeceo * A.DEG; return new T.Vector3(Math.cos(g) * Math.cos(i), -Math.sin(i), -Math.sin(g) * Math.cos(i)); }
  function fuentes() {
    const l = [];
    for (const o of E.nuevos().values()) {
      const ci = A.capaInfo ? A.capaInfo(A.capaDeNuevo(o)) : null; if (ci && ci.visible === false) continue;
      const d = o.datos || {}, giro = +d.giroY || 0, nombre = A.nombreEntidades(['n' + o.id]);
      if (A.tipoBase(o.tipo) === 'efecto') {
        const fx = C.fx(d.efecto, d.fx);
        if (fx) {
          const caja = [+d.sx || 1, +d.sy || 1, +d.sz || 1], pos = new T.Vector3(+d.x || 0, (+d.y || 0) + (VOLUMEN.includes(d.efecto) ? caja[1] / 2 : 0), +d.z || 0);
          l.push({ k: 'n' + o.id, nombre, clase: d.efecto, pos, giro, cabeceo: d.efecto === 'foco' ? +fx.inclinacion || 0 : d.efecto === 'area' ? 90 : 0, caja, fx, componente: false });
        }
      }
      C.componentes((o.props && o.props.efectos) || []).forEach((c?, j?) => {
        l.push({ k: 'n' + o.id + '#' + j, nombre: nombre + ' · ' + C.nombreEfecto(c.clase), clase: c.clase, pos: alMundo(d, c.p), giro: giro + c.giro[0],
          cabeceo: c.clase === 'foco' ? c.giro[1] + (+c.fx.inclinacion || 0) : c.clase === 'area' ? 90 : c.giro[1], caja: c.tam, fx: c.fx, componente: true });
      });
    }
    return l;
  }

  /* ---------- texturas dibujadas (partículas y decals) ---------- */
  const texturas = new Map<string, any>();
  function textura(clave?, dibujar?) {
    let t = texturas.get(clave); if (t) return t;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); dibujar(g, 128);
    t = new T.CanvasTexture(cv); texturas.set(clave, t); return t;
  }
  const brillo = () => textura('brillo', (g?, n?) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.6)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, n, n); });
  function azar(sem?) { let s = sem >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; }; }
  function texDecal(imagen?) {
    return textura('decal:' + imagen, (g?, n?) => {
      const h = n / 2, r = azar(imagen.length * 977);
      g.clearRect(0, 0, n, n); g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.lineCap = 'round';
      const mancha = (rad?, puntas?) => { g.beginPath(); for (let a = 0; a <= puntas; a++) { const t = a / puntas * Math.PI * 2, rr = rad * (0.7 + r() * 0.5); g.lineTo(h + Math.cos(t) * rr, h + Math.sin(t) * rr); } g.closePath(); g.fill(); };
      switch (imagen) {
        case 'grieta': g.lineWidth = 3; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(h, h); let x = h, y = h; const a0 = r() * 6.28; for (let s = 0; s < 6; s++) { x += Math.cos(a0 + (r() - 0.5)) * 10; y += Math.sin(a0 + (r() - 0.5)) * 10; g.lineTo(x, y); } g.stroke(); } break;
        case 'simbolo': g.lineWidth = 6; g.beginPath(); g.arc(h, h, n * 0.38, 0, 6.28); g.stroke(); g.beginPath(); for (let k = 0; k < 6; k++) { const t = k / 5 * Math.PI * 4 - Math.PI / 2; g.lineTo(h + Math.cos(t) * n * 0.36, h + Math.sin(t) * n * 0.36); } g.stroke(); break;
        case 'flecha': g.beginPath(); g.moveTo(n * 0.15, h - 10); g.lineTo(n * 0.6, h - 10); g.lineTo(n * 0.6, h - 26); g.lineTo(n * 0.9, h); g.lineTo(n * 0.6, h + 26); g.lineTo(n * 0.6, h + 10); g.lineTo(n * 0.15, h + 10); g.closePath(); g.fill(); break;
        case 'charco': g.globalAlpha = 0.8; mancha(n * 0.42, 18); break;
        case 'musgo': for (let k = 0; k < 120; k++) { g.globalAlpha = 0.3 + r() * 0.5; g.beginPath(); g.arc(h + (r() - 0.5) * n * 0.8, h + (r() - 0.5) * n * 0.8, 2 + r() * 6, 0, 6.28); g.fill(); } break;
        case 'quemadura': { const rg = g.createRadialGradient(h, h, 4, h, h, h); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.6, 'rgba(255,255,255,0.7)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; mancha(n * 0.48, 22); break; }
        case 'sangre': mancha(n * 0.25, 14); for (let k = 0; k < 14; k++) { g.beginPath(); g.arc(h + (r() - 0.5) * n * 0.85, h + (r() - 0.5) * n * 0.85, 2 + r() * 5, 0, 6.28); g.fill(); } break;
        default: mancha(n * 0.4, 16);
      }
    });
  }

  /* ---------- un efecto en la vista ---------- */
  const vistos = new Map<string, any>();
  let luces = [], postpros = [];
  function crear(f?) {
    const fx = f.fx, color = new T.Color(fx.color || '#ffffff'), g = sinRayo(new T.Group()); g.userData.f = f;
    g.position.copy(f.pos); g.rotation.y = f.giro * A.DEG;
    switch (f.clase) {
      case 'luz': case 'foco': case 'area': {
        if (f.componente || f.clase === 'area') {   /* los componentes no tienen marca del editor: un punto que brilla */
          const m = f.clase === 'area' ? new T.Mesh(new T.PlaneGeometry(f.caja[0], f.caja[2]), new T.MeshBasicMaterial({ color, side: T.DoubleSide })) : new T.Mesh(new T.SphereGeometry(0.06, 10, 8), new T.MeshBasicMaterial({ color }));
          if (f.clase === 'area') { m.rotation.x = Math.PI / 2; m.position.y = -0.03; }
          g.add(sinRayo(m));
        }
        luces.push(f); break;
      }
      case 'particulas': {
        const n = Math.max(8, Math.min(MAX_PART, Math.round((+fx.tasa || 10) * (+fx.vida || 1))));
        const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
        const aditivo = ['fuego', 'chispas', 'magia'].includes(fx.preset);
        const mat = new T.PointsMaterial({ size: +fx.tamano || 0.3, map: brillo(), vertexColors: true, transparent: true, depthWrite: false, opacity: fx.preset === 'humo' || fx.preset === 'polvo' ? 0.45 : 0.9, blending: aditivo ? T.AdditiveBlending : T.NormalBlending, sizeAttenuation: true });
        const pts = sinRayo(new T.Points(geo, mat)); pts.frustumCulled = false;
        const r = azar(f.k.length * 131 + n), est = { n, edad: new Float32Array(n), vel: new Float32Array(n * 3), r, c0: color, c1: new T.Color(fx.color_fin || fx.color), vida: Math.max(0.05, +fx.vida || 1) };
        for (let i = 0; i < n; i++) { nacer(est, pos, i, f); est.edad[i] = r() * est.vida; }
        pts.userData.est = est; g.add(pts); g.userData.anima = true; break;
      }
      case 'estela': {
        const seg = 28, geo = new T.BufferGeometry(), pos = new Float32Array((seg + 1) * 2 * 3), col = new Float32Array((seg + 1) * 2 * 4), ind = [];
        for (let i = 0; i < seg; i++) { const a = i * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        geo.setIndex(ind); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 4));
        const m = sinRayo(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending })));
        m.frustumCulled = false; m.userData.estela = { seg, c0: color, c1: new T.Color(fx.color_fin || fx.color), w0: +fx.ancho_inicio || 0.2, w1: +fx.ancho_fin || 0, dur: +fx.duracion || 0.4, brillo: +fx.brillo || 1 };
        g.add(m); g.userData.anima = true; estelaEn(m, 0); break;
      }
      case 'decal': {
        const m = sinRayo(new T.Mesh(new T.PlaneGeometry(f.caja[0], f.caja[2]), new T.MeshBasicMaterial({ map: texDecal(fx.imagen || 'mancha'), color, transparent: true, opacity: +fx.opacidad || 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })));
        m.rotation.x = -Math.PI / 2; m.position.y = -f.caja[1] / 2 + 0.015; g.add(m); break;
      }
      case 'niebla': {
        const capas = 7, op = Math.min(0.6, (+fx.densidad || 0.4) * 0.28);
        for (let i = 0; i < capas; i++) {
          const m = sinRayo(new T.Mesh(new T.PlaneGeometry(f.caja[0], f.caja[2]), new T.MeshBasicMaterial({ color, transparent: true, opacity: op * (1 - Math.abs(i - (capas - 1) / 2) / capas), depthWrite: false, side: T.DoubleSide, map: brillo() })));
          m.rotation.x = -Math.PI / 2; m.position.y = -f.caja[1] / 2 + (i + 0.5) * f.caja[1] / capas; g.add(m);
        }
        break;
      }
      case 'postpro': {
        const geo = new T.EdgesGeometry(new T.BoxGeometry(f.caja[0], f.caja[1], f.caja[2]));
        const l = sinRayo(new T.LineSegments(geo, new T.LineDashedMaterial({ color: '#c46bff', dashSize: 0.4, gapSize: 0.25 }))); l.computeLineDistances(); g.add(l);
        postpros.push(f); break;
      }
    }
    return g;
  }
  function nacer(est?, pos?, i?, f?) {
    const r = est.r, fx = f.fx, sx = f.caja[0] * 0.5, sz = f.caja[2] * 0.5, v = +fx.velocidad || 0.5;
    pos[i * 3] = (r() - 0.5) * sx; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = (r() - 0.5) * sz;
    const ab = fx.preset === 'chispas' ? 1 : fx.preset === 'polvo' ? 0.4 : 0.25;
    est.vel[i * 3] = (r() - 0.5) * v * ab * 2; est.vel[i * 3 + 1] = fx.preset === 'polvo' ? (r() - 0.3) * v : v * (0.6 + r() * 0.6); est.vel[i * 3 + 2] = (r() - 0.5) * v * ab * 2;
    est.edad[i] = 0;
  }
  const _c = new T.Color();
  function moverParticulas(pts?, f?, dt?) {
    const est = pts.userData.est, pos = pts.geometry.attributes.position.array, col = pts.geometry.attributes.color.array, gz = +f.fx.gravedad || 0;
    for (let i = 0; i < est.n; i++) {
      est.edad[i] += dt;
      if (est.edad[i] > est.vida) { if (f.fx.bucle === false && est.hecho) continue; nacer(est, pos, i, f); }
      est.vel[i * 3 + 1] -= gz * dt;
      if (f.fx.preset === 'magia') { const a = dt * 2, x = pos[i * 3], z = pos[i * 3 + 2]; pos[i * 3] = x * Math.cos(a) - z * Math.sin(a); pos[i * 3 + 2] = x * Math.sin(a) + z * Math.cos(a); }
      pos[i * 3] += est.vel[i * 3] * dt; pos[i * 3 + 1] += est.vel[i * 3 + 1] * dt; pos[i * 3 + 2] += est.vel[i * 3 + 2] * dt;
      const t = est.edad[i] / est.vida; _c.copy(est.c0).lerp(est.c1, t).multiplyScalar(Math.max(0, 1 - t * t));
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    }
    pts.geometry.attributes.position.needsUpdate = true; pts.geometry.attributes.color.needsUpdate = true;
  }
  /* la cinta: un arco detrás del emisor que gira (tiempo t en s) */
  function estelaEn(m?, t?) {
    const e = m.userData.estela, pos = m.geometry.attributes.position.array, col = m.geometry.attributes.color.array, R = 0.6, giro = t * 4, arco = Math.min(Math.PI * 1.5, e.dur * 6);
    for (let i = 0; i <= e.seg; i++) {
      const u = i / e.seg, a = giro - u * arco, w = e.w0 + (e.w1 - e.w0) * u, x = Math.cos(a) * R, z = Math.sin(a) * R;
      pos[i * 6] = x; pos[i * 6 + 1] = w / 2; pos[i * 6 + 2] = z; pos[i * 6 + 3] = x; pos[i * 6 + 4] = -w / 2; pos[i * 6 + 5] = z;
      _c.copy(e.c0).lerp(e.c1, u).multiplyScalar(Math.min(2, e.brillo));
      for (const k of [0, 4]) { col[i * 8 + k] = _c.r; col[i * 8 + k + 1] = _c.g; col[i * 8 + k + 2] = _c.b; col[i * 8 + k + 3] = 1 - u; }
    }
    m.geometry.attributes.position.needsUpdate = true; m.geometry.attributes.color.needsUpdate = true;
  }

  /* ---------- luces reales (las más cercanas) ---------- */
  const reservaP = [], reservaS = [];
  const grupoLuces = new T.Group(); grupoLuces.name = 'efectosLuces'; A.scene.add(grupoLuces);
  function encenderLuces() {
    while (grupoLuces.children.length) grupoLuces.remove(grupoLuces.children[0]);
    const c = A.vista === 'planta' ? A.ctlP.target : A.vista === 'caminar' ? A.camP.position : A.ctl3.target;
    const usar = luces.slice().sort((a?, b?) => a.pos.distanceToSquared(c) - b.pos.distanceToSquared(c)).slice(0, MAX_LUCES);
    let nP = 0, nS = 0;
    for (const f of usar) {
      let l;
      if (f.clase === 'foco') {
        l = reservaS[nS] || (reservaS[nS] = new T.SpotLight()); nS++;
        l.angle = Math.min(85, +f.fx.angulo || 40) / 2 * A.DEG; l.penumbra = 0.4;
        l.target.position.copy(f.pos).add(direccion(f.giro, f.cabeceo).multiplyScalar(5)); grupoLuces.add(l.target);
      } else { l = reservaP[nP] || (reservaP[nP] = new T.PointLight()); nP++; }
      l.color.set(f.fx.color || '#ffffff'); l.intensity = (+f.fx.intensidad || 1) * (f.clase === 'area' ? 1.2 : 2); l.distance = f.clase === 'area' ? Math.max(4, f.caja[0] * 4) : +f.fx.alcance || 8; l.decay = 1.6;
      l.position.copy(f.pos); if (f.clase === 'area') l.position.y -= 0.25;
      grupoLuces.add(l);
    }
    const firma = nP + ':' + nS;
    if (grupoLuces.userData.n !== firma) { grupoLuces.userData.n = firma; A.scene.traverse((o?) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m?) => { m.needsUpdate = true; }); }); }
  }

  /* ---------- reconstruir cuando cambia el mapa ---------- */
  let firmaAnt = '';
  function actualizar() {
    const l = fuentes();
    const firma = JSON.stringify(l.map((f?) => [f.k, f.clase, f.pos.toArray().map((x?) => Math.round(x * 1000)), f.giro, f.cabeceo, f.caja, f.fx]));
    if (firma !== firmaAnt) {
      firmaAnt = firma; luces = []; postpros = [];
      for (const g of vistos.values()) { grupo.remove(g); g.traverse((o?) => { if (o.geometry) o.geometry.dispose(); if (o.material && !o.material.map) o.material.dispose(); }); }
      vistos.clear();
      for (const f of l) { const g = crear(f); vistos.set(f.k, g); grupo.add(g); }
      A.marcar();
    }
    encenderLuces(); revisarPostpro(); arrancar();
  }
  let pend = 0; const programar = () => { if (pend) return; pend = setTimeout(() => { pend = 0; actualizar(); }, 90) as any; };
  E.on('render', programar); E.on('mapa', programar); E.on('recompute', programar);

  /* ---------- animación ---------- */
  let corriendo = false, tAnt = 0, tTotal = 0;
  function hayAnimados() { for (const g of vistos.values()) if (g.userData.anima) return true; return false; }
  function arrancar() { if (corriendo || !animar || !hayAnimados()) return; corriendo = true; tAnt = performance.now(); requestAnimationFrame(paso); }
  function paso(t?) {
    if (!animar || !hayAnimados()) { corriendo = false; return; }
    const dt = Math.min(0.05, (t - tAnt) / 1000); tAnt = t; tTotal += dt;
    if (document.visibilityState === 'visible') {
      for (const g of vistos.values()) {
        if (!g.userData.anima) continue;
        for (const h of g.children) { if (h.userData.est) moverParticulas(h, g.userData.f, dt); if (h.userData.estela) estelaEn(h, tTotal); }
      }
      revisarPostpro();
      A.marcarCam ? A.marcarCam() : A.marcar();
    }
    requestAnimationFrame(paso);
  }
  function ponerAnimar(v?) { animar = !!v; try { localStorage.setItem('oo-efectos-animar', animar ? '1' : '0'); } catch (e) { } if (animar) arrancar(); return animar; }

  /* ---------- postprocesado aproximado con la cámara dentro ---------- */
  let capa = null, aviso = null, activo = '';
  function dentro(f?, p?) {
    if (f.fx.global) return true;
    const g = -f.giro * A.DEG, dx = p.x - f.pos.x, dz = p.z - f.pos.z, lx = dx * Math.cos(g) + dz * Math.sin(g), lz = -dx * Math.sin(g) + dz * Math.cos(g);
    return Math.abs(lx) <= f.caja[0] / 2 && Math.abs(lz) <= f.caja[2] / 2 && Math.abs(p.y - f.pos.y) <= f.caja[1] / 2;
  }
  function revisarPostpro() {
    const p = A.vista === 'planta' ? null : A.camP.position;
    const f = p ? postpros.filter((x?) => dentro(x, p)).sort((a?, b?) => (+b.fx.prioridad || 0) - (+a.fx.prioridad || 0))[0] : null;
    const clave = f ? f.k + JSON.stringify(f.fx) : '';
    if (clave === activo) return; activo = clave;
    const cv = A.renderer && A.renderer.domElement; if (!cv) return;
    if (!f) { cv.style.filter = ''; if (capa) capa.hidden = true; if (aviso) aviso.hidden = true; return; }
    const fx = f.fx, temp = +fx.temperatura || 0;
    cv.style.filter = [`brightness(${Math.pow(2, +fx.exposicion || 0).toFixed(3)})`, `contrast(${(1 + (+fx.contraste || 0) / 100).toFixed(3)})`, `saturate(${Math.max(0, 1 + (+fx.saturacion || 0) / 100).toFixed(3)})`,
      temp > 0 ? `sepia(${(temp / 250).toFixed(3)})` : temp < 0 ? `hue-rotate(${(temp * 0.3).toFixed(1)}deg)` : ''].filter(Boolean).join(' ');
    if (!capa) {
      capa = document.createElement('div'); capa.className = 'oo-postpro-capa'; capa.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;mix-blend-mode:multiply';
      aviso = document.createElement('div'); aviso.className = 'oo-postpro-aviso'; aviso.style.cssText = 'position:absolute;left:50%;bottom:72px;transform:translateX(-50%);pointer-events:none;z-index:3;padding:4px 10px;border-radius:999px;background:rgba(40,20,60,.75);color:#f3e8ff;font:12px system-ui,sans-serif';
      const padre = cv.parentElement || document.body; padre.appendChild(capa); padre.appendChild(aviso);
    }
    const vin = Math.max(0, Math.min(1, +fx.vineta || 0)), tinte = fx.tinte && fx.tinte !== '#ffffff' ? fx.tinte : null;
    capa.style.background = [vin ? `radial-gradient(ellipse at center, rgba(0,0,0,0) ${Math.round(70 - vin * 40)}%, rgba(0,0,0,${(0.35 + vin * 0.6).toFixed(2)}) 100%)` : '', tinte ? tinte : ''].filter(Boolean).join(',') || 'transparent';
    capa.hidden = false; aviso.hidden = false; aviso.textContent = 'Postprocesado: ' + f.nombre + ' (vista aproximada)';
  }

  window.OOEfectos = { actualizar, fuentes, animar: ponerAnimar, animando: () => animar, alMundo, direccion, cuantos: () => vistos.size, postproActivo: () => activo, grupo };
})();
