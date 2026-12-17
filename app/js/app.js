/*
 * Arranque de la app: navegación entre vistas, panel de datos y backup.
 * Se carga último (todos los scripts usan "defer"), con el HTML ya listo.
 */
(function (SoyaCore) {
  'use strict';

  const { $, $$, fmt, toast, alerta, descargar } = SoyaCore.ui;
  const { config, store, views, icons } = SoyaCore;

  let vistaActual = 'inicio';

  // ---------- Navegación ----------
  function mostrar(vista, { foco } = {}) {
    if (!config.vistas[vista]) return;
    // Otra pantalla empieza arriba de todo (antes quedaba bajada si la anterior lo estaba).
    if (vista !== vistaActual) $('main').scrollTop = 0;
    vistaActual = vista;

    $$('.view').forEach((s) => { s.hidden = s.id !== 'view-' + vista; });
    $$('#nav [data-view], #barra-abajo [data-ir-abajo]').forEach((b) => {
      if ((b.dataset.view || b.dataset.irAbajo) === vista) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });

    $('#page-name').textContent = config.vistas[vista].titulo;
    icons.swap($('#page-icon'), config.vistas[vista].icono);
    document.title = `${config.vistas[vista].titulo} · Gestión Aceitera`;

    views[vista].refresh();
    if (foco) $('#page-title').focus();
    // La pantalla queda en la dirección (…/#recepcion): al recargar se vuelve a la misma,
    // y la PC de la balanza puede tener un acceso directo que abre en Recepción.
    try { if (location.hash !== '#' + vista) history.replaceState(null, '', '#' + vista); } catch (_) { /* sin historial (página dentro de otra) */ }
    // 2.32: el consejo de la pantalla, la primera vez
    if (SoyaCore.consejos) SoyaCore.consejos.alEntrar(vista);
  }

  SoyaCore.navegar = (vista) => mostrar(vista, { foco: false });
  SoyaCore.vistaActual = () => vistaActual;

  // ---------- Menú en pantallas angostas (2.29.1) ----------
  // Debajo de 1024 px la barra lateral se esconde y se abre con "Menú"; al elegir una
  // pantalla, tocar afuera o apretar Escape, se cierra. En pantallas anchas está siempre.
  const lateral = $('#menu-lateral');
  const fondo = $('#menu-fondo');
  function menu(abrir) {
    lateral.classList.toggle('-translate-x-full', !abrir);
    fondo.hidden = !abrir;
    $('#btn-menu').setAttribute('aria-expanded', String(abrir));
    if (abrir) { const actual = lateral.querySelector('[aria-current]'); if (actual) actual.focus(); }
  }
  $('#btn-menu').addEventListener('click', () => menu(lateral.classList.contains('-translate-x-full')));
  fondo.addEventListener('click', () => menu(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fondo.hidden) menu(false); });

  // Barra de abajo (celular y tablet, 2.32)
  $('#barra-abajo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ir-abajo]');
    if (b) { menu(false); mostrar(b.dataset.irAbajo, { foco: true }); }
  });
  $('#barra-mas').addEventListener('click', () => menu(lateral.classList.contains('-translate-x-full')));

  $('#nav').addEventListener('click', (e) => {
    const boton = e.target.closest('[data-view]');
    if (!boton) return;
    menu(false);
    mostrar(boton.dataset.view, { foco: true });
  });

  // Enlaces internos entre vistas (por ejemplo, "Registrar retiro de aceite")
  document.addEventListener('click', (e) => {
    const enlace = e.target.closest('[data-ir]');
    if (enlace) mostrar(enlace.dataset.ir, { foco: true });
  });

  // ---------- Panel "Datos en este equipo" ----------
  function actualizarPanelDatos() {
    $('#datos-resumen').textContent = `${fmt.entero(store.totalRegistros())} registros guardados`;

    const ultimo = store.meta().ultimoBackup;
    const nodo = $('#datos-backup');
    if (!ultimo) {
      nodo.textContent = 'Último backup: nunca';
      nodo.className = 'mt-0.5 text-xs font-semibold text-amber-400';
      return;
    }
    const fecha = new Date(ultimo);
    const dias = Math.floor((Date.now() - fecha.getTime()) / 86400000);
    nodo.textContent = 'Último backup: ' + fecha.toLocaleDateString(config.locale) + (dias > 0 ? ` (hace ${dias} d)` : ' (hoy)');
    nodo.className = 'mt-0.5 text-xs ' + (dias >= config.diasAvisoBackup ? 'font-semibold text-amber-400' : 'text-slate-500');
  }

  $('#btn-backup-exportar').addEventListener('click', () => {
    const contenido = store.exportarBackup();
    const sello = SoyaCore.ui.ahora().replace(' ', '_').replace(':', '-');
    descargar(`gestion_aceitera_backup_${sello}.json`, contenido, 'application/json');
    toast('Backup exportado. Guardalo fuera de esta PC (pendrive, nube).', 'ok');
  });

  $('#btn-backup-importar').addEventListener('click', () => $('#input-backup').click());

  $('#input-backup').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!archivo) return;
    try {
      const { obj, resumen } = store.validarBackup(await archivo.text());
      const nube = SoyaCore.nube.info();
      // Con la nube, primero se baja lo último para que el backup reemplace todo.
      if (nube.email) await SoyaCore.nube.sincronizar();
      const detalle = Object.entries(resumen).map(([k, n]) => `• ${store.etiqueta(k)}: ${n}`).join('\n');
      const alcance = nube.email
        ? `Esta PC está conectada a la nube de ${nube.email}: el backup va a reemplazar los datos en TODAS las PCs de la planta`
        : `Se van a REEMPLAZAR todos los datos de esta PC`;
      const mensaje = `${alcance} (${store.totalRegistros()} registros) por los del backup:\n\n${detalle}\n\n¿Continuar?`;
      if (!window.confirm(mensaje)) return;
      if (store.importarBackup(obj)) {
        toast('Backup importado correctamente', 'ok');
        mostrar(vistaActual);
      }
    } catch (err) {
      toast('No se pudo importar: ' + err.message, 'error');
    }
  });

  store.alCambiar(actualizarPanelDatos);

  // ---------- Modos de color (2.31: Claro, Exterior y Noche) ----------
  const menuTema = $('#tema-menu');
  function dibujarBotonTema() {
    const modo = SoyaCore.tema.MODOS[SoyaCore.tema.actual()];
    const boton = $('#btn-tema');
    boton.querySelector('[data-tema-texto]').textContent = modo.nombre;
    boton.title = `Modo de color: ${modo.nombre}. Tocá para elegir otro.`;
    boton.setAttribute('aria-label', `Modo de color: ${modo.nombre}`);
    const icono = boton.querySelector('[data-tema-icono], svg');
    const nuevo = document.createElement('i');
    nuevo.dataset.lucide = modo.icono;
    nuevo.dataset.temaIcono = '';
    nuevo.className = 'h-3.5 w-3.5';
    icono.replaceWith(nuevo);
    icons.render(boton);
    menuTema.querySelectorAll('[data-tema-elegir]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.temaElegir === SoyaCore.tema.actual())));
  }
  function abrirMenuTema(abrir) {
    menuTema.hidden = !abrir;
    $('#btn-tema').setAttribute('aria-expanded', String(abrir));
    if (abrir) (menuTema.querySelector('[aria-checked="true"]') || menuTema.querySelector('[data-tema-elegir]')).focus();
  }
  $('#btn-tema').addEventListener('click', (e) => { e.stopPropagation(); abrirMenuTema(menuTema.hidden); });
  menuTema.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tema-elegir]');
    if (!b) return;
    SoyaCore.tema.poner(b.dataset.temaElegir);
    dibujarBotonTema();
    abrirMenuTema(false);
    $('#btn-tema').focus();
    // Los gráficos toman los colores al dibujarse: se redibuja la pantalla.
    mostrar(vistaActual);
  });
  menuTema.addEventListener('keydown', (e) => {
    const items = [...menuTema.querySelectorAll('[data-tema-elegir]')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    if (e.key === 'Escape') { abrirMenuTema(false); $('#btn-tema').focus(); }
  });
  document.addEventListener('click', (e) => { if (!menuTema.hidden && !menuTema.contains(e.target)) abrirMenuTema(false); });

  // ---------- Arranque ----------
  $('#app-version').textContent = 'v' + config.version;
  icons.render();
  dibujarBotonTema();
  // Los datos se leen de la base del navegador (IndexedDB), que tarda unos milisegundos:
  // las pantallas arrancan cuando ya están.
  store.listo.then(() => {
    Object.values(views).forEach((v) => v.init());
    SoyaCore.comprobantes.init();
    SoyaCore.cuenta.init();

    store.errores().forEach((err) => {
      alerta(
        `No se pudieron leer los datos de "${store.etiqueta(err.nombre)}": el contenido guardado está dañado. ` +
        (err.copia
          ? `Se guardó una copia del contenido dañado en la clave "${err.copia}" y la sección arrancó vacía. Importá tu último backup o pedí ayuda para recuperarla.`
          : 'La sección arrancó vacía y no se tocó el contenido original. Exportá un backup y pedí ayuda.')
      );
    });

    actualizarPanelDatos();
    // 2.29: la app abre en Inicio (el resumen de hoy), o en la pantalla de la dirección (#recepcion).
    const pedida = decodeURIComponent(location.hash.slice(1));
    mostrar(config.vistas[pedida] ? pedida : 'inicio');
    document.documentElement.dataset.listo = '1';
  });
})(window.SoyaCore = window.SoyaCore || {});
