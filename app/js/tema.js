/*
 * Modos de color (2.31). Se carga en el <head> SIN "defer", antes de que se dibuje la
 * página, así no parpadea al abrir. Pedido del dueño (2.32): Claro es el predeterminado; si
 * se cambia, queda en el modo elegido (también al cerrar y volver a abrir). Se recuerda en
 * cada PC (localStorage "soya_tema"); no se copia a la nube.
 *   <html data-tema="claro">     Claro: el de siempre desde la 2.31 (para la oficina)
 *   <html data-tema="exterior">  Exterior: claro con letras más grandes, en negrita y
 *                                con más contraste, para usar al sol (balanza, playa)
 *   <html data-tema="oscuro">    Noche: fondo oscuro (el de siempre hasta la 2.30)
 * El botón y su menú los conecta app.js con SoyaCore.tema.
 */
(function (SoyaCore) {
  'use strict';
  const CLAVE = 'soya_tema';
  const raiz = document.documentElement;
  const MODOS = {
    claro: { nombre: 'Claro', detalle: 'Para la oficina', icono: 'sun' },
    exterior: { nombre: 'Exterior', detalle: 'Letras grandes y bien marcadas, para usar al sol', icono: 'a-large-small' },
    oscuro: { nombre: 'Noche', detalle: 'Fondo oscuro, para poca luz', icono: 'moon' },
  };
  const ORDEN = ['claro', 'exterior', 'oscuro'];

  function leer() {
    try { const v = localStorage.getItem(CLAVE); return MODOS[v] ? v : 'claro'; } catch (_) { return 'claro'; }
  }

  function poner(tema) {
    raiz.dataset.tema = MODOS[tema] ? tema : 'claro';
    try { localStorage.setItem(CLAVE, raiz.dataset.tema); } catch (_) { /* sin almacenamiento: dura hasta cerrar */ }
  }

  raiz.dataset.tema = leer();

  SoyaCore.tema = {
    MODOS,
    ORDEN,
    actual: () => raiz.dataset.tema,
    poner,
    /** Pasa al modo siguiente (Claro → Exterior → Noche → Claro). */
    cambiar: () => poner(ORDEN[(ORDEN.indexOf(raiz.dataset.tema) + 1) % ORDEN.length]),
  };
})(window.SoyaCore = window.SoyaCore || {});
