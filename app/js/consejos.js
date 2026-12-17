/*
 * Consejos (2.32): un mini tutorial por pantalla.
 *
 * La primera vez que se abre cada pantalla aparece una tarjeta abajo con 2 o 3 consejos.
 *   Entendido                 no vuelve a aparecer en esa pantalla (en esta PC)
 *   ✕ (cerrar)                se cierra por ahora; vuelve la próxima vez que se entre
 *   No mostrar más consejos   no aparece ninguno más (el botón "?" de arriba los muestra igual)
 * El botón "?" del encabezado muestra el consejo de la pantalla en la que se está, siempre.
 * Se guarda en localStorage "soya_consejos" (por PC, no va a la nube).
 *
 * En las pruebas automáticas (navigator.webdriver) no aparecen solos, para no tapar botones;
 * la prueba de los consejos los pide con window.__soyaConsejos = true.
 */
(function (SoyaCore) {
  'use strict';
  const CLAVE = 'soya_consejos';

  const TEXTOS = {
    inicio: ['Hoy en la planta', [
      'Es el resumen de hoy: el Silo 1, los camiones, el aceite, el mantenimiento y los repuestos.',
      'Cada tarjeta tiene un botón para ir a esa pantalla.',
    ]],
    recepcion: ['Recepción de camiones', [
      'En "Nuevo camión" cargá el peso que tengas en ese momento (lleno o vacío): no hacen falta los dos.',
      'El camión queda en "Camiones en planta": ahí se escribe el otro peso y se agregan más viajes.',
      '"Terminar" cierra el camión y saca el comprobante en PDF, para mandarlo por WhatsApp.',
    ]],
    silo: ['Silo 1', [
      'Se llena solo con cada camión de soja que descarga en el Silo 1.',
      'Cuando se vacía en la secadora, tocá "Se vació en la secadora" para que vuelva a contar.',
    ]],
    despacho: ['Despacho de expeller', [
      'Cada camión que sale con expeller: la empresa, el chofer, el bruto y la tara.',
      'Lo que se carga acá aparece en el Resumen como expeller que salió.',
    ]],
    despachoAceite: ['Retiro de aceite', [
      'Los camiones de las empresas que vienen a buscar aceite, con los kilos de la balanza.',
    ]],
    produccion: ['Producción por turno', [
      'Al terminar cada turno, cargá los litros de aceite con los botones de tanques y el expeller.',
      'Si un turno no se trabajó, marcalo con "No se trabajó" así no queda como faltante.',
    ]],
    aceite: ['Aceite por turno', [
      'Cuánto aceite salió en cada turno, día por día.',
      'Los turnos que faltan cargar aparecen marcados para no olvidarlos.',
    ]],
    secadora: ['Secadora', [
      'Las tomas de humedad de la soja en la secadora (caliente y frío).',
    ]],
    equipos: ['Estado de equipos', [
      'Cada lugar muestra cuántos equipos van hechos y si alguno está fuera de servicio.',
      'Tocá "Ver los equipos" para ver la lista, y un equipo para ver su historial.',
    ]],
    mantenimiento: ['Mantenimientos', [
      'Tildá cada equipo a medida que se le hace el mantenimiento.',
      'En "Qué se usó" anotá el aceite, la grasa y los repuestos (salen del stock) y agregá fotos.',
      'Al final tocá "Terminar mantenimiento": queda guardado y los tildes vuelven a cero.',
    ]],
    stock: ['Stock de repuestos', [
      'Arriba están los repuestos que hay que comprar.',
      'Cuando llega la compra tocá "Cargar compra"; lo que se usa en Mantenimientos se descuenta solo.',
    ]],
    resumen: ['Resumen', [
      'Por mes: lo que entró, lo que se produjo y lo que salió de la planta, cada uno con su gráfico.',
      'Tocá una barra del gráfico (o un día de la tabla) para ver qué pasó ese día.',
    ]],
  };

  let vistaDelConsejo = null;

  function leer() {
    try { const v = JSON.parse(localStorage.getItem(CLAVE) || '{}'); return { vistos: Array.isArray(v.vistos) ? v.vistos : [], apagados: !!v.apagados }; } catch (_) { return { vistos: [], apagados: false }; }
  }
  function guardar(estado) {
    try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch (_) { /* sin almacenamiento: dura hasta cerrar */ }
  }

  const caja = () => document.getElementById('consejo');

  function ocultar() {
    const c = caja();
    if (c) c.hidden = true;
    vistaDelConsejo = null;
  }

  /** Muestra la tarjeta de una pantalla (sin mirar si ya se vio). */
  function dibujar(vista) {
    const c = caja();
    const texto = TEXTOS[vista];
    if (!c || !texto) return false;
    const [titulo, puntos] = texto;
    c.querySelector('#consejo-titulo').textContent = titulo;
    c.querySelector('#consejo-lista').replaceChildren(...puntos.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
    c.dataset.vista = vista;
    vistaDelConsejo = vista;
    c.hidden = false;
    return true;
  }

  const automaticos = () => !(navigator.webdriver && !window.__soyaConsejos);

  /** Al entrar a una pantalla: si su consejo no se vio (y no se apagaron), aparece. */
  function alEntrar(vista) {
    if (vistaDelConsejo && vistaDelConsejo !== vista) ocultar();
    if (!automaticos()) return;
    const estado = leer();
    if (estado.apagados || estado.vistos.includes(vista) || !TEXTOS[vista]) return;
    // Si hay una ventana abierta (por ejemplo, la bienvenida de la prueba), espera a que se cierre.
    const abierta = document.querySelector('dialog[open]');
    if (abierta) { abierta.addEventListener('close', () => { if (SoyaCore.vistaActual && SoyaCore.vistaActual() === vista) alEntrar(vista); }, { once: true }); return; }
    setTimeout(() => { if (!SoyaCore.vistaActual || SoyaCore.vistaActual() === vista) dibujar(vista); }, 350);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const c = caja();
    if (!c) return;
    c.querySelector('#consejo-ok').addEventListener('click', () => {
      const estado = leer();
      if (vistaDelConsejo && !estado.vistos.includes(vistaDelConsejo)) estado.vistos.push(vistaDelConsejo);
      guardar(estado);
      ocultar();
    });
    c.querySelector('#consejo-cerrar').addEventListener('click', ocultar);
    c.querySelector('#consejo-apagar').addEventListener('click', () => {
      const estado = leer();
      estado.apagados = true;
      guardar(estado);
      ocultar();
      SoyaCore.ui.toast('Listo, no aparecen más. Para ver el consejo de una pantalla, tocá el botón "?" de arriba.', 'ok');
    });
    c.addEventListener('keydown', (e) => { if (e.key === 'Escape') ocultar(); });
    const ayuda = document.getElementById('btn-ayuda');
    if (ayuda) ayuda.addEventListener('click', () => {
      const vista = SoyaCore.vistaActual ? SoyaCore.vistaActual() : null;
      if (vista && dibujar(vista)) c.querySelector('#consejo-ok').focus();
    });
  });

  SoyaCore.consejos = { alEntrar, ocultar, mostrar: dibujar, TEXTOS };
})(window.SoyaCore = window.SoyaCore || {});
