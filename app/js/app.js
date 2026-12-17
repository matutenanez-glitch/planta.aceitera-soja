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
    $$('#nav [data-view]').forEach((b) => {
      if (b.dataset.view === vista) b.setAttribute('aria-current', 'page');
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
  }

  SoyaCore.navegar = (vista) => mostrar(vista, { foco: false });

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
      nodo.className = 'mt-0.5 text-[11px] font-semibold text-amber-400';
      return;
    }
    const fecha = new Date(ultimo);
    const dias = Math.floor((Date.now() - fecha.getTime()) / 86400000);
    nodo.textContent = 'Último backup: ' + fecha.toLocaleDateString(config.locale) + (dias > 0 ? ` (hace ${dias} d)` : ' (hoy)');
    nodo.className = 'mt-0.5 text-[11px] ' + (dias >= config.diasAvisoBackup ? 'font-semibold text-amber-400' : 'text-slate-500');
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

  // ---------- Modo día / noche ----------
  function dibujarBotonTema() {
    const dia = SoyaCore.tema.actual() === 'claro';
    const boton = $('#btn-tema');
    // El botón ofrece el otro modo.
    boton.querySelector('[data-tema-texto]').textContent = dia ? 'Modo noche' : 'Modo día';
    boton.setAttribute('aria-pressed', String(dia));
    boton.title = dia ? 'Pasar a modo noche (fondo oscuro)' : 'Pasar a modo día (fondo claro)';
    const icono = boton.querySelector('[data-tema-icono], svg');
    const nuevo = document.createElement('i');
    nuevo.dataset.lucide = dia ? 'moon' : 'sun';
    nuevo.dataset.temaIcono = '';
    nuevo.className = 'h-3.5 w-3.5';
    icono.replaceWith(nuevo);
    icons.render(boton);
  }
  $('#btn-tema').addEventListener('click', () => { SoyaCore.tema.cambiar(); dibujarBotonTema(); });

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
