/* Caminar más vivo (primera persona): lo que hace el paseo más real y más interactivo, sin tocar el movimiento ni los choques
   (eso es caminar_pro.ts). Se engancha envolviendo OOCaminar.mover y con sus propias teclas.
   - Pasos con sonido según el suelo que pisas (madera, piedra o baldosa, tierra, grava, pasto, nieve, metal; chapoteo en el agua del
     terreno), más fuertes al correr y al caer de un salto; dentro de un edificio suenan con algo de eco. Todo sintetizado (Web Audio):
     no hay archivos que bajar.
   - Ambiente: viento suave fuera y un rumor bajo dentro, con transición al cruzar una puerta. Crujido al abrir una puerta y golpe al
     cerrarla. Silenciar con M (se recuerda).
   - «Cámara viva» (B, se recuerda): balanceo de la cabeza al andar (más al correr, menos agachado) y una viñeta suave en los bordes.
   - Luces: E sobre una luz, una lámpara o un objeto con el comportamiento «Luz con interruptor» las enciende o las apaga (solo mientras
     paseas: al salir vuelven como estaban guardadas). Debajo del punto de mira se ve qué hará E.
   - Z (mantener): acercar la vista, como unos prismáticos. P: foto de lo que ves (PNG, sin la interfaz).
   API (pruebas): OOCaminarVivo.estado(), suelo(), alternarLuces(), foto(soloDatos), ponerSonido(v), ponerCamara(v), sonidos (contador). */
(function () {
  'use strict';
  const E = window.OOEditor, C = window.OOCaminar; if (!E || !E.api || !C) return;
  const A = E.api, T = A.THREE, V3 = T.Vector3, tb = A.tipoBase, nv = () => E.nuevos(), camP = A.camP, andar = A.andar;
  const ALCANCE = 3.5;
  const leer = () => { try { return JSON.parse(localStorage.getItem('oo-caminar-vivo') || '{}') || {}; } catch (e) { return {}; } };
  const st = Object.assign({ sonido: true, camara: true, volumen: 0.6 }, leer());
  const guardar = () => { try { localStorage.setItem('oo-caminar-vivo', JSON.stringify({ sonido: st.sonido, camara: st.camara, volumen: st.volumen })); } catch (e) { } };
  const v: any = { activo: false, off: new V3(), dist: 0, fase: 0, peso: 0, enSuelo: true, vyMin: 0, ultimo: null, dentro: false, tDentro: 0, abiertas: new Set<string>(), zoom: false, fovZ: null, sueloTipo: '', tSuelo: 0 };
  const sonidos: Record<string, number> = {};

  /* ---------- suelo bajo los pies: clase de sonido ---------- */
  const CLASE = { madera: 'madera', tarima: 'madera', parquet: 'madera', baldosa: 'duro', marmol: 'duro', concreto: 'duro', asfalto: 'duro', adoquin: 'duro', piedra: 'duro', bloque: 'duro', pintura: 'duro', ladrillo: 'duro',
    tierra: 'tierra', arena: 'tierra', grava: 'grava', cesped: 'pasto', bosque: 'pasto', nieve: 'nieve', metal: 'metal', chapa: 'metal', agua: 'agua', vidrio: 'duro', roca: 'duro' };
  const claseDe = (m?) => CLASE[String(m || '').toLowerCase()] || '';
  const rc = new T.Raycaster(), ABAJO = new V3(0, -1, 0), ARRIBA = new V3(0, 1, 0);
  function terrenoEn(x?, z?, pies?) {
    const Tr = window.OOTerreno, D = Tr && Tr.datos && Tr.datos(); if (!D) return null;
    const i = Math.round((x - D.x0) / D.paso), j = Math.round((z - D.z0) / D.paso); if (i < 0 || j < 0 || i >= D.nx || j >= D.nz) return null;
    const base = Tr.alturaEn ? Tr.alturaEn(x, z) : 0;
    if (D.agua != null && pies != null && pies < D.agua + (D.base_y || 0) + 0.05 && base < D.agua) return 'agua';
    const k = D.pin[j * D.nx + i]; return k === 255 ? 'cesped' : (D.paleta && D.paleta[k]) || 'cesped';
  }
  /* suelos con material (calle, piso de habitación, plataforma) cuya planta tiene el punto, a la altura de los pies */
  const SUELOS = new Set(['calle', 'habitacion', 'plataforma', 'fundacion']);
  function dentroDe(o?, x?, z?) {
    const d = o.datos || {}, g = (+d.giroY || 0) * Math.PI / 180, dx = x - (+d.x || 0), dz = z - (+d.z || 0);
    const lx = dx * Math.cos(g) - dz * Math.sin(g), lz = dx * Math.sin(g) + dz * Math.cos(g);
    const pts = d.puntos;
    if (Array.isArray(pts) && pts.length >= 3) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, az] = pts[i], [bx, bz] = pts[j]; if ((az > lz) !== (bz > lz) && lx < (bx - ax) * (lz - az) / (bz - az) + ax) c = !c; } return c; }
    return Math.abs(lx) <= (+d.sx || 0) / 2 && Math.abs(lz) <= (+d.sz || 0) / 2;
  }
  function claseColor(c?) {   /* piezas del mapa original: por el color */
    const col = new T.Color(c || '#888888'), hsl = { h: 0, s: 0, l: 0 }; col.getHSL(hsl);
    if (hsl.s > 0.18 && hsl.h > 0.17 && hsl.h < 0.45) return 'pasto';
    if (hsl.s > 0.15 && hsl.h > 0.04 && hsl.h < 0.14) return hsl.l < 0.45 ? 'tierra' : 'madera';
    return 'duro';
  }
  function suelo() {
    const e = C.estado(), p = camP.position;
    let mejor = null, ym = -Infinity;
    for (const o of nv().values()) {
      if (!SUELOS.has(tb(o.tipo)) || !o.datos) continue; const d = o.datos, y = (+d.y || 0) + (+d.sy || +d.grosor || 0);
      if (y > e.pies + 0.15 || y < e.pies - 0.35 || y <= ym || !dentroDe(o, p.x, p.z)) continue; mejor = o; ym = y;
    }
    if (mejor) return claseDe(mejor.datos.material) || claseDe((mejor.props || {}).material) || 'duro';
    rc.set(new V3(p.x, e.pies + 0.3, p.z), ABAJO); rc.near = 0; rc.far = 0.7;
    const h = A.pickRayo(rc, { todo: true });
    if (h && h.key && h.key[0] === 'n') {
      const o = nv().get(h.key.slice(1));
      if (o) { const d = o.datos || {}; const c = claseDe(d.material) || claseDe((o.props || {}).material) || (/madera|tablon|tarima/.test(o.tipo) ? 'madera' : /metal|reja|chapa/.test(o.tipo) ? 'metal' : ''); if (c) return c; }
      return 'duro';
    }
    const ter = claseDe(terrenoEn(p.x, p.z, e.pies));
    if (h && h.key && h.key[0] === 'p') { const z = A.P && A.P[+h.key.slice(1)]; if (ter && z && z.s && Math.max(z.s.x, z.s.z) > 200) return ter; return z ? claseColor('#' + z.c.getHexString()) : 'duro'; }   /* el suelo base del mapa no tapa el terreno pintado */
    return ter || 'pasto';
  }

  /* ---------- sonido (Web Audio, sintetizado) ---------- */
  let ac: any = null, maestro: any = null, eco: any = null, ruido: any = null, amb: any = null;
  function audio() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => 0); return ac; }
    const AC = window.AudioContext || (window as any).webkitAudioContext; if (!AC) return null;
    try { ac = new AC(); } catch (e) { return null; }
    maestro = ac.createGain(); maestro.gain.value = st.sonido ? st.volumen : 0; maestro.connect(ac.destination);
    /* eco de interior: un retardo corto con realimentación, apagado fuera */
    const d = ac.createDelay(0.5); d.delayTime.value = 0.055; const fb = ac.createGain(); fb.gain.value = 0.32; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    eco = ac.createGain(); eco.gain.value = 0; eco.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(maestro);
    const n = ac.sampleRate * 2, buf = ac.createBuffer(1, n, ac.sampleRate), ch = buf.getChannelData(0); for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1; ruido = buf;
    return ac;
  }
  const salida = (g?) => { g.connect(maestro); if (eco) g.connect(eco); };
  function rafaga(t0?, dur?, filtro?, frec?, q?, vol?, ataque?) {
    const s = ac.createBufferSource(); s.buffer = ruido; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter(); f.type = filtro; f.frequency.value = frec * (0.9 + Math.random() * 0.2); f.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + (ataque || 0.004)); g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    s.connect(f); f.connect(g); salida(g); s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.02);
  }
  function golpe(t0?, frec?, dur?, vol?) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(frec * 1.6, t0); o.frequency.exponentialRampToValueAtTime(frec, t0 + dur * 0.5);
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur); o.connect(g); salida(g); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function paso(clase?, fuerza?) {
    sonidos.paso = (sonidos.paso || 0) + 1; sonidos[clase] = (sonidos[clase] || 0) + 1;
    if (!st.sonido || !audio()) return; const t = ac.currentTime + 0.005, k = Math.max(0.3, Math.min(1.6, fuerza || 1));
    switch (clase) {
      case 'madera': golpe(t, 95, 0.12, 0.5 * k); rafaga(t, 0.07, 'bandpass', 900, 1.2, 0.25 * k); if (Math.random() < 0.15) rafaga(t + 0.05, 0.18, 'bandpass', 1600, 9, 0.05); break;   /* a veces cruje */
      case 'duro': golpe(t, 120, 0.06, 0.3 * k); rafaga(t, 0.05, 'highpass', 2200, 0.7, 0.3 * k); rafaga(t + 0.03, 0.05, 'bandpass', 3500, 1, 0.08 * k); break;
      case 'tierra': rafaga(t, 0.14, 'lowpass', 900, 0.8, 0.45 * k, 0.012); golpe(t, 70, 0.08, 0.22 * k); break;
      case 'grava': for (let i = 0; i < 5; i++) rafaga(t + i * 0.022 + Math.random() * 0.01, 0.05, 'bandpass', 1800 + Math.random() * 1600, 1.5, 0.22 * k); break;
      case 'pasto': rafaga(t, 0.18, 'highpass', 2600, 0.6, 0.16 * k, 0.03); rafaga(t + 0.04, 0.12, 'bandpass', 1200, 0.8, 0.08 * k, 0.02); break;
      case 'nieve': rafaga(t, 0.22, 'lowpass', 1500, 1.2, 0.32 * k, 0.04); for (let i = 0; i < 3; i++) rafaga(t + 0.04 + i * 0.04, 0.04, 'bandpass', 2400, 2, 0.08 * k); break;
      case 'metal': golpe(t, 180, 0.1, 0.25 * k); rafaga(t, 0.25, 'bandpass', 2400, 14, 0.18 * k); rafaga(t, 0.3, 'bandpass', 3900, 18, 0.08 * k); break;
      case 'agua': rafaga(t, 0.3, 'bandpass', 700, 1.5, 0.45 * k, 0.02); rafaga(t + 0.06, 0.25, 'bandpass', 1500, 3, 0.2 * k, 0.02); break;
      default: rafaga(t, 0.08, 'bandpass', 1000, 1, 0.3 * k);
    }
  }
  function sonarPuerta(abrir?) {
    sonidos[abrir ? 'abrir' : 'cerrar'] = (sonidos[abrir ? 'abrir' : 'cerrar'] || 0) + 1;
    if (!st.sonido || !audio()) return; const t = ac.currentTime + 0.01;
    if (abrir) {   /* bisagra que cruje */
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(150 + Math.random() * 40, t); o.frequency.linearRampToValueAtTime(240 + Math.random() * 60, t + 0.45);
      const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 6;
      const tr = ac.createOscillator(); tr.frequency.value = 23; const tg = ac.createGain(); tg.gain.value = 0.03; const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.06); g.gain.linearRampToValueAtTime(0.0001, t + 0.55);
      tr.connect(tg); tg.connect(g.gain); o.connect(f); f.connect(g); salida(g); o.start(t); tr.start(t); o.stop(t + 0.6); tr.stop(t + 0.6);
    } else { golpe(t, 60, 0.25, 0.6); rafaga(t, 0.12, 'lowpass', 500, 1, 0.4); }
  }
  function click() { sonidos.interruptor = (sonidos.interruptor || 0) + 1; if (!st.sonido || !audio()) return; const t = ac.currentTime + 0.005; rafaga(t, 0.018, 'highpass', 3000, 1, 0.35); golpe(t, 900, 0.02, 0.08); }
  function ambiente() {
    if (!ac || amb) return;
    const s = ac.createBufferSource(); s.buffer = ruido; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.4;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.08; const lg = ac.createGain(); lg.gain.value = 160; lfo.connect(lg); lg.connect(f.frequency);   /* ráfagas lentas */
    const g = ac.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(maestro); s.start(); lfo.start();
    amb = { s, f, g, lfo };
  }
  function ponerAmbiente() {
    if (!ac) return; ambiente(); const t = ac.currentTime;
    const vol = !v.activo ? 0 : v.dentro ? 0.035 : 0.12;
    amb.g.gain.cancelScheduledValues(t); amb.g.gain.setTargetAtTime(vol, t, 0.6); amb.f.frequency.setTargetAtTime(v.dentro ? 180 : 380, t, 0.6);
    if (eco) { eco.gain.cancelScheduledValues(t); eco.gain.setTargetAtTime(v.activo && v.dentro ? 0.5 : 0, t, 0.3); }
  }
  function ponerSonido(x?) {
    st.sonido = x == null ? !st.sonido : !!x; guardar();
    if (st.sonido) audio(); if (maestro) maestro.gain.setTargetAtTime(st.sonido ? st.volumen : 0, ac.currentTime, 0.05);
    ponerAmbiente(); hud(); A.pista(st.sonido ? 'Sonido: sí (pasos, puertas y ambiente).' : 'Sonido: no.'); return st.sonido;
  }

  /* ---------- cámara viva: balanceo y viñeta ---------- */
  let vineta: HTMLElement = null;
  function ponerCamara(x?) { st.camara = x == null ? !st.camara : !!x; guardar(); if (vineta) vineta.hidden = !(v.activo && st.camara); hud(); A.pista(st.camara ? 'Cámara viva: sí (balanceo al andar).' : 'Cámara viva: no.'); return st.camara; }

  /* ---------- luces ---------- */
  function lucesDe(h?) {
    if (!h || h.t > ALCANCE || !window.OOLuces || !OOLuces.todas) return null;
    const todas = OOLuces.todas(); if (!todas.length) return null;
    const k = h.key, o = k[0] === 'n' ? nv().get(k.slice(1)) : null;
    if (o && tb(o.tipo) === 'luz') return { keys: [k], n: 'luz' };
    const props = o ? o.props || {} : (A.leerProps ? A.leerProps([k]) : {}) || {};
    const cmp = (props.comportamientos || []).find((c?) => c.tipo === 'luz_interruptor');
    const dir = new V3(); camP.getWorldDirection(dir); const punto = camP.position.clone().addScaledVector(dir, h.t);
    if (cmp) {
      const r = Math.max(0.5, +cmp.radio || 8), grupo = String(cmp.grupo || '');
      const conGrupo = grupo ? todas.filter((l?) => { const ol = l.k[0] === 'n' && nv().get(l.k.slice(1)); return ol && ((ol.props || {}).grupo === grupo || ((ol.props || {}).nombre || '') === grupo); }) : [];
      const keys = (conGrupo.length ? conGrupo : todas.filter((l?) => l.pos.distanceTo(punto) <= r)).map((l?) => l.k);
      return keys.length ? { keys, n: 'interruptor' } : null;
    }
    /* una lámpara: la luz que tiene pegada */
    let mejor = null, dm = 1.5; for (const l of todas) { const d = l.pos.distanceTo(punto); if (d < dm) { dm = d; mejor = l.k; } }
    return mejor ? { keys: [mejor], n: 'lámpara' } : null;
  }
  function alternarLuces(sel?) {
    sel = sel || lucesDe(C.mirando()); if (!sel || !window.OOLuces || !OOLuces.alternar) return false;
    const enc = OOLuces.alternar(sel.keys); click(); A.pista((enc ? 'Encendida' : 'Apagada') + (sel.keys.length > 1 ? 's ' + sel.keys.length + ' luces.' : ': ' + (sel.n === 'luz' ? 'la luz' : 'la ' + sel.n) + '.'));
    v.tAccion = 0; return true;
  }

  /* ---------- foto ---------- */
  function foto(soloDatos?) {
    const R = A.renderer; if (!R) return null;
    R.render(A.scene, camP); let url = ''; try { url = R.domElement.toDataURL('image/png'); } catch (e) { return null; }   /* justo después de dibujar: el búfer aún tiene la imagen */
    if (soloDatos) return url;
    const a = document.createElement('a'); const f = new Date(); a.download = 'caminar-' + f.toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.png'; a.href = url; document.body.appendChild(a); a.click(); a.remove();
    if (vineta) { vineta.classList.add('flash'); setTimeout(() => vineta && vineta.classList.remove('flash'), 180); }
    A.pista('Foto guardada (' + R.domElement.width + ' × ' + R.domElement.height + ' px).'); return url;
  }

  /* ---------- cada fotograma: envuelve el movimiento ---------- */
  const mover0 = C.mover;
  C.mover = function (dt?) {
    const p = camP.position; p.sub(v.off);   /* el balanceo no entra en los choques: se quita antes y se pone después */
    let mov = mover0(dt); dt = Math.min(dt || 0, 0.1);
    const e = C.estado(); const ant = v.ultimo || p.clone(); const dxz = Math.hypot(p.x - ant.x, p.z - ant.z); v.ultimo = p.clone();
    /* pasos */
    if (!e.atravesar) {
      const corre = andar.teclas.has('ShiftLeft') || andar.teclas.has('ShiftRight'), ag = e.alto < 1.3;
      const zancada = ag ? 0.45 : corre ? 0.95 : 0.7;
      if (!e.enSuelo) v.vyMin = Math.min(v.vyMin, e.pies - (v.piesAnt == null ? e.pies : v.piesAnt));
      if (e.enSuelo && !v.enSuelo && v.vyMin < -0.02) { paso(sueloCache(true), 1.4); v.dist = 0; }   /* al caer */
      if (e.enSuelo && dxz > 0.0005 && dxz < 2) {
        v.dist += dxz; v.fase += Math.PI * dxz / zancada;
        if (v.dist >= zancada) { v.dist -= zancada; paso(sueloCache(), (corre ? 1.25 : ag ? 0.5 : 0.85) * (0.9 + Math.random() * 0.2)); }
        v.peso = Math.min(1, v.peso + dt * 6);
      } else v.peso = Math.max(0, v.peso - dt * 5);
      if (e.enSuelo) v.vyMin = 0; v.enSuelo = e.enSuelo; v.piesAnt = e.pies;
      const amp = !st.camara ? 0 : (corre ? 0.055 : ag ? 0.02 : 0.034) * v.peso;
      const r = new V3(Math.cos(andar.yaw), 0, -Math.sin(andar.yaw));
      v.off.set(0, amp * (Math.abs(Math.sin(v.fase)) - 1), 0).addScaledVector(r, amp * 0.55 * Math.sin(v.fase));
      if (v.off.lengthSq() < 1e-10) v.off.set(0, 0, 0);
    } else v.off.set(0, 0, 0);
    p.add(v.off); if (v.off.lengthSq() > 0 || v.peso > 0) mov = true;
    /* zoom */
    const fovBase = e.fov, obj = v.zoom ? Math.max(15, fovBase * 0.38) : fovBase;
    if (Math.abs(camP.fov - obj) > 0.05) { camP.fov += (obj - camP.fov) * Math.min(1, dt * 10); if (Math.abs(camP.fov - obj) < 0.06) camP.fov = obj; camP.updateProjectionMatrix(); mov = true; }
    /* puertas que se abren o se cierran (también con E o al empujarlas, que son de caminar_pro) */
    const ahora = new Set<string>(e.abiertas);   /* una puerta entra al abrirse y sale al terminar de cerrarse: ahí da el golpe */
    for (const id of ahora) if (!v.abiertas.has(id)) sonarPuerta(true);
    for (const id of v.abiertas) if (!ahora.has(id)) sonarPuerta(false);
    v.abiertas = ahora;
    /* dentro o fuera (para el ambiente y el eco), cada 400 ms */
    const t = performance.now();
    if (t - v.tDentro > 400) { v.tDentro = t; rc.set(p.clone(), ARRIBA); rc.near = 0; rc.far = 14; const h = A.pickRayo(rc, { todo: true }); const d = !!h; if (d !== v.dentro) { v.dentro = d; ponerAmbiente(); } }
    if (t - (v.tAccion || 0) > 150) { v.tAccion = t; accion(); }
    return mov;
  };
  function sueloCache(forzar?) { const t = performance.now(); if (forzar || t - v.tSuelo > 250) { v.tSuelo = t; v.sueloTipo = suelo(); } return v.sueloTipo; }

  /* ---------- interfaz ---------- */
  let elAccion: HTMLElement = null;
  function accion() {
    if (!elAccion) return; const sel = lucesDe(C.mirando());
    if (!sel) { elAccion.hidden = true; v.selLuz = null; return; }
    v.selLuz = sel; const enc = window.OOLuces && OOLuces.encendida ? OOLuces.encendida(sel.keys[0]) : true;
    elAccion.innerHTML = `<kbd>E</kbd> ${enc ? 'Apagar' : 'Encender'} ${sel.keys.length > 1 ? sel.keys.length + ' luces' : sel.n === 'luz' ? 'la luz' : 'la ' + sel.n}`; elAccion.hidden = false;
  }
  function hud() {
    const div = document.getElementById('caminarHud'); if (!div) return;
    const chips = div.querySelector('.chips');
    if (chips && !chips.querySelector('[data-camv]')) {
      chips.insertAdjacentHTML('beforeend', '<button data-camv="sonido" title="Pasos, puertas y ambiente (M)">Sonido <kbd>M</kbd></button><button data-camv="camara" title="Balanceo al andar y viñeta (B)">Cámara viva <kbd>B</kbd></button><button data-camv="foto" title="Foto de lo que ves (P)">Foto <kbd>P</kbd></button>');
      const ul = div.querySelector('.cam-ayuda ul'); if (ul) ul.insertAdjacentHTML('beforeend', '<li><kbd>E</kbd> sobre una luz, lámpara o interruptor: encender o apagar</li><li><kbd>Z</kbd> (mantener) acercar · <kbd>P</kbd> foto · <kbd>M</kbd> sonido · <kbd>B</kbd> cámara viva</li>');
    }
    const b = (k?) => div.querySelector(`[data-camv="${k}"]`); if (b('sonido')) b('sonido').classList.toggle('on', st.sonido); if (b('camara')) b('camara').classList.toggle('on', st.camara);
  }
  function entrar() {
    v.activo = true; v.ultimo = null; v.dist = 0; v.peso = 0; v.off.set(0, 0, 0); v.abiertas = new Set(); v.dentro = false; v.tDentro = 0;
    const vista = A.vistaEl;
    if (!vineta) { vineta = document.createElement('div'); vineta.className = 'cam-vineta'; vista.appendChild(vineta); }
    if (!elAccion) { elAccion = document.createElement('div'); elAccion.className = 'cam-accion'; elAccion.hidden = true; vista.appendChild(elAccion); }
    vineta.hidden = !st.camara; setTimeout(hud, 0);
    if (st.sonido && audio()) ponerAmbiente();
  }
  function salir() {
    if (!v.activo) return; v.activo = false; camP.position.sub(v.off); v.off.set(0, 0, 0); v.zoom = false;
    if (vineta) vineta.hidden = true; if (elAccion) elAccion.hidden = true;
    if (window.OOLuces && OOLuces.restablecer) OOLuces.restablecer();   /* las luces vuelven como están guardadas */
    ponerAmbiente();
  }
  E.on('vista', (x?) => { if (x === 'caminar' && !v.activo) entrar(); else if (x !== 'caminar' && v.activo) salir(); });
  E.on('mapa', () => { if (window.OOLuces && OOLuces.restablecer) OOLuces.restablecer(); });

  /* ---------- teclas (antes que las de caminar_pro: E solo se queda si apuntas a una luz) ---------- */
  const enCampo = () => /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
  window.addEventListener('keydown', (e?) => {
    if (A.vista !== 'caminar' || enCampo() || !document.getElementById('modal').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    let hecho = true;
    if (e.code === 'KeyE') { const sel = lucesDe(C.mirando()); const pu = C.mirando() && C.puertaDe(C.mirando().key); if (!sel || pu) return; alternarLuces(sel); }
    else if (e.code === 'KeyZ') { if (!v.zoom) { v.zoom = true; A.marcar(); } }
    else if (e.code === 'KeyP') { if (!e.repeat) foto(); }
    else if (e.code === 'KeyM') { if (!e.repeat) ponerSonido(); }
    else if (e.code === 'KeyB') { if (!e.repeat) ponerCamara(); }
    else hecho = false;
    if (hecho) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('keyup', (e?) => { if (e.code === 'KeyZ' && v.zoom) { v.zoom = false; A.marcar(); } }, true);
  window.addEventListener('blur', () => { v.zoom = false; });
  document.addEventListener('click', (e?) => {
    const b = e.target.closest && e.target.closest('[data-camv]'); if (!b) return; const a = b.dataset.camv;
    if (a === 'sonido') ponerSonido(); if (a === 'camara') ponerCamara(); if (a === 'foto') foto();
  });

  window.OOCaminarVivo = { estado: () => ({ activo: v.activo, sonido: st.sonido, camara: st.camara, balanceo: v.off.toArray(), dentro: v.dentro, zoom: v.zoom, fov: camP.fov, suelo: v.sueloTipo, luz: v.selLuz ? v.selLuz.keys : null }),
    suelo, alternarLuces, foto, ponerSonido, ponerCamara, ponerZoom: (x?) => { v.zoom = !!x; A.marcar(); }, sonidos };
})();
