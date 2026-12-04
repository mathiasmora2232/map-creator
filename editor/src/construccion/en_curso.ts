/* Editor del mapa: aviso visible de «estás construyendo» para las herramientas que se hacen por clics (escalera por escalones, libre…).
   OOEnCurso.poner(texto, { terminar, quitar, descartar }) lo muestra con sus botones; OOEnCurso.ocultar() lo quita. */
(function () {
  'use strict';
  const vista = document.getElementById('vista'); if (!vista) return;
  const el = document.createElement('div'); el.id = 'enCurso'; el.className = 'flot'; el.hidden = true; el.setAttribute('role', 'status');
  el.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);top:64px;z-index:30;display:none;gap:8px;align-items:center;padding:8px 12px;max-width:92%';
  vista.appendChild(el); let ac: any = {};
  function poner(texto?, acciones?) {
    ac = acciones || {};
    if (el.hidden || !el.firstElementChild) el.innerHTML = '<span></span><button data-ec="quitar" title="Retroceso">Quitar el último</button><button data-ec="descartar">Descartar</button><button data-ec="terminar" class="prim" title="Enter, Esc, doble clic o clic derecho">Terminar</button>';
    el.querySelector('span').textContent = texto;
    el.querySelectorAll('button').forEach((b: any) => { b.style.display = ac[b.dataset.ec] ? '' : 'none'; });
    el.hidden = false; el.style.display = 'flex';
  }
  function ocultar() { el.hidden = true; el.style.display = 'none'; ac = {}; }
  el.addEventListener('pointerdown', (e?) => e.stopPropagation());
  el.addEventListener('click', (e?) => { const b = (e.target as any).closest('[data-ec]'); if (b && ac[b.dataset.ec]) ac[b.dataset.ec](); });
  window.OOEnCurso = { poner, ocultar };
})();
