/*
 * Almacenamiento de datos del navegador (o de Electron).
 *
 * - Desde la 2.28 los registros se guardan en IndexedDB (base "gestion-aceitera"),
 *   donde entra muchísimo más que en localStorage (que se llenaba en 2 o 3 años de
 *   uso). Cada colección es una lista, igual que antes; los datos se leen una vez al
 *   abrir (store.listo) y después se trabaja en memoria: las lecturas son inmediatas
 *   y cada cambio se escribe enseguida en la base.
 * - Al abrir la 2.28 por primera vez, lo que había en localStorage (soya_*) pasa
 *   solo a IndexedDB y recién entonces se borra de localStorage. Si una versión
 *   vieja vuelve a dejar datos en localStorage, se suman (gana el más nuevo).
 * - Si el navegador no tiene IndexedDB o no deja abrirlo, sigue todo en
 *   localStorage, como hasta la 2.27.
 * - Lo chico (meta, cambios pendientes de la nube, tema, datos de la planta) sigue
 *   en localStorage.
 * - Si una colección está dañada, NO la borra: guarda una copia aparte
 *   (soya_<clave>_dañado_<fecha>) y sigue funcionando con el resto.
 * - Normaliza números guardados como texto por versiones anteriores.
 * - Exporta e importa un backup completo en JSON.
 * - Para la copia en la nube (nube.js): cada registro guarda cuándo se
 *   modificó y, mientras la PC está vinculada a la cuenta del dueño, anota
 *   los cambios que faltan subir (también los borrados).
 */
(function (SoyaCore) {
  'use strict';

  const PREFIX = 'soya_';
  const SCHEMA = 2;

  /** nombre en el código → clave en localStorage (+ campos numéricos) */
  const COLECCIONES = {
    ingresos:      { clave: 'camiones',      etiqueta: 'Recepción de camiones', numeros: ['bruto', 'tara', 'neto', 'humedad'] },
    despachos:     { clave: 'expeller',      etiqueta: 'Despacho de expeller',  numeros: ['neto'] },
    secadora:      { clave: 'secadora',      etiqueta: 'Secadora',              numeros: ['hCamion', 'hCaliente', 'hFrio'] },
    produccion:    { clave: 'produccion',    etiqueta: 'Producción',            numeros: ['expeller', 'aceite'] },
    mantenimiento: { clave: 'mantenimiento', etiqueta: 'Mantenimiento',         numeros: [] },
    despachosAceite: { clave: 'aceite_despachos', etiqueta: 'Retiro de aceite', numeros: ['bruto', 'tara', 'neto', 'litros'] },
    stock:         { clave: 'stock_items',       etiqueta: 'Stock de repuestos',     numeros: ['minimo'] },
    stockMovimientos: { clave: 'stock_movimientos', etiqueta: 'Movimientos de stock', numeros: ['cantidad'] },
    silo:          { clave: 'silo',              etiqueta: 'Silo',                    numeros: ['quedan', 'capacidad', 'umbral'] },
  };

  const datos = {};
  Object.keys(COLECCIONES).forEach((nombre) => { datos[nombre] = []; }); // hasta que terminen de leerse
  const errores = [];
  let meta = { schema: SCHEMA, ultimoBackup: null };
  const listeners = [];

  // ---------- Dónde se guarda: IndexedDB (o localStorage si no hay) ----------
  // La versión de prueba (prueba/aislar-datos.js) usa otra base, para no mezclar datos.
  const BASE = ((window.SoyaPrueba && window.SoyaPrueba.prefijoDatos) || '') + 'gestion-aceitera';
  const ALMACEN = 'colecciones'; // clave = la de cada colección ('camiones'…), valor = la lista
  let modo = 'indexeddb';        // o 'localStorage'
  let db = null;                 // conexión abierta con la base
  let cerrada = false;           // se soltó la base (otra ventana la borró): no se guarda más
  let cargado = false;           // no se guarda nada hasta terminar de leer (no pisar datos)

  const nuevoId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  /**
   * Marca de modificación de un cambio sobre un registro: la hora actual, pero siempre
   * mayor que la versión que se tenía. Así un cambio hecho después de ver una versión
   * le gana a esa versión aunque el reloj de otra PC esté adelantado.
   */
  const siguienteMarca = (anterior) => Math.max(Date.now(), ((anterior && anterior.modificado) || 0) + 1);

  /** Completa id y convierte a número los campos numéricos. Marca `cambio` si tocó algo. */
  function normalizar(nombre, registro, estado) {
    const r = Object.assign({}, registro);
    if (r.id == null) {
      r.id = nuevoId();
      if (estado) estado.cambio = true;
    }
    COLECCIONES[nombre].numeros.forEach((campo) => {
      if (typeof r[campo] === 'string' && r[campo] !== '') {
        r[campo] = Number(r[campo]);
        if (estado) estado.cambio = true;
      }
    });
    // v2.14: los turnos pasan a 1 (00–08), 2 (08–16) y 3 (16–00), y cada cierre guarda su día.
    if (nombre === 'produccion' && SoyaCore.turnos) {
      const etiqueta = SoyaCore.turnos.normalizarEtiqueta(r.turno);
      if (etiqueta !== r.turno) {
        r.turno = etiqueta;
        if (estado) estado.cambio = true;
      }
      if (!SoyaCore.turnos.esDia(r.dia)) {
        r.dia = SoyaCore.turnos.diaDe(r);
        if (estado) estado.cambio = true;
      }
    }
    // La 2.21.0 llamó "extrusoras" a las prensas por error: sus repuestos vuelven a ser "para prensas".
    if (nombre === 'stock' && r.categoria === 'Extrusora') {
      r.categoria = 'Prensa';
      if (estado) estado.cambio = true;
    }
    // v2.24.1: la "Extrusora tanques" se llama Decantador (mismo id, así sigue su historial).
    if (nombre === 'mantenimiento' && r.equipoId === 'TQ-EXTRUSORA' && (r.tipo === 'Extrusor' || r.equipo === 'Extrusora tanques')) {
      r.tipo = 'Decantador';
      r.equipo = 'Decantador';
      if (estado) estado.cambio = true;
    }
    // v2.23: los aceites y las grasas que estaban en "General" pasan a sus categorías.
    if (nombre === 'stock' && r.categoria === 'General') {
      const n = String(r.nombre || '').trim().toLowerCase();
      const nueva = n.startsWith('aceite') ? 'Aceite' : n.startsWith('grasa') ? 'Grasa' : null;
      if (nueva) {
        r.categoria = nueva;
        if (estado) estado.cambio = true;
      }
    }
    return r;
  }

  // ---------- IndexedDB ----------
  /**
   * Abre la base, o devuelve null si no se puede. Si el navegador no contesta en unos
   * segundos se sigue con localStorage: no se pierde nada, porque lo que quede ahí se
   * suma a la base la próxima vez que abra bien.
   */
  function abrirBase() {
    return new Promise((resolve) => {
      let req;
      let resuelto = false;
      const terminar = (base) => { if (!resuelto) { resuelto = true; resolve(base); } };
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) { terminar(null); return; }
        req = indexedDB.open(BASE, 1);
      } catch (_) { terminar(null); return; }
      const espera = setTimeout(() => {
        console.error('[SoyaCore] IndexedDB no respondió; se usa localStorage');
        terminar(null);
      }, 6000);
      req.onupgradeneeded = () => { req.result.createObjectStore(ALMACEN); };
      req.onsuccess = () => {
        clearTimeout(espera);
        const base = req.result;
        if (resuelto) { base.close(); return; } // llegó tarde: ya se sigue con localStorage
        // Otra ventana pide borrar la base ("Datos de prueba"): se suelta y ya no se guarda acá.
        base.onversionchange = () => { base.close(); if (db === base) { db = null; cerrada = true; } };
        terminar(base);
      };
      req.onerror = () => { clearTimeout(espera); terminar(null); };
    });
  }

  /** Todo lo guardado en la base: { clave: valor }. */
  function leerBase(base) {
    return new Promise((resolve, reject) => {
      const tx = base.transaction(ALMACEN, 'readonly');
      const salida = {};
      const req = tx.objectStore(ALMACEN).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (c) { salida[c.key] = c.value; c.continue(); }
      };
      tx.oncomplete = () => resolve(salida);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('se canceló la lectura'));
    });
  }

  /**
   * Escribe [[clave, valor], …] en una sola transacción (todo o nada). Los valores se
   * copian en el momento de la llamada, así que cambios posteriores en memoria no se
   * mezclan. "strict": queda en el disco aunque se corte la luz enseguida.
   */
  function escribirBase(pares) {
    const tx = db.transaction(ALMACEN, 'readwrite', { durability: 'strict' });
    const almacen = tx.objectStore(ALMACEN);
    pares.forEach(([clave, valor]) => almacen.put(valor, clave));
    const fin = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('se canceló el guardado'));
    });
    if (typeof tx.commit === 'function') tx.commit();
    return fin;
  }

  // Escrituras en curso, para poder esperar a que terminen (store.guardado()).
  let enCurso = 0;
  let alTerminar = [];
  function seguirEscritura(promesa, nombres) {
    enCurso++;
    promesa
      .catch((err) => avisarQueNoSeGuardo(nombres, err))
      .finally(() => {
        enCurso--;
        if (!enCurso) { const fns = alTerminar; alTerminar = []; fns.forEach((fn) => fn()); }
      });
  }
  const guardado = () => (enCurso ? new Promise((resolve) => alTerminar.push(resolve)) : Promise.resolve());

  function avisarQueNoSeGuardo(nombres, err) {
    console.error('[SoyaCore] No se pudo guardar', nombres, err);
    const lleno = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
    SoyaCore.ui.toast(lleno
      ? 'No se pudo guardar: el disco de esta PC está lleno. Exportá un backup y liberá espacio.'
      : 'No se pudo guardar: el almacenamiento está lleno o bloqueado. Exportá un backup.', 'error');
  }

  // ---------- localStorage (versiones hasta la 2.27, o si no hay IndexedDB) ----------
  /** La lista guardada en localStorage, o null si no hay nada. */
  function leerLocal(clave) {
    const raw = localStorage.getItem(PREFIX + clave);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('el contenido no es una lista');
    return parsed;
  }

  function guardarLocal(nombre) {
    try {
      localStorage.setItem(PREFIX + COLECCIONES[nombre].clave, JSON.stringify(datos[nombre]));
      return true;
    } catch (err) {
      avisarQueNoSeGuardo([nombre], err);
      return false;
    }
  }

  /** Suma a la lista de la base lo que quedó en localStorage: por id, gana el más nuevo. */
  function unir(base, local) {
    if (!base.length) return local.slice();
    const lista = base.slice();
    const posicion = new Map(lista.map((r, i) => [r && r.id, i]));
    local.forEach((r) => {
      if (!r || typeof r !== 'object') return;
      const i = r.id != null ? posicion.get(r.id) : undefined;
      if (i === undefined) insertarOrdenado(lista, r);
      else if ((Number(r.modificado) || 0) > (Number(lista[i].modificado) || 0)) lista[i] = r;
    });
    return lista;
  }

  /** Copia aparte una colección dañada de localStorage y la deja vacía. Devuelve la clave de la copia. */
  function apartarDanado(clave) {
    try {
      const copia = `${PREFIX}${clave}_dañado_${Date.now()}`;
      localStorage.setItem(copia, localStorage.getItem(PREFIX + clave));
      // Solo si la copia quedó guardada se limpia la clave original.
      localStorage.setItem(PREFIX + clave, '[]');
      return copia;
    } catch (_) {
      return null; // sin espacio: se deja la clave original intacta
    }
  }

  async function cargar() {
    try {
      meta = Object.assign(meta, JSON.parse(localStorage.getItem(PREFIX + 'meta')) || {});
    } catch (_) { /* meta dañada: se usan valores por defecto */ }

    db = await abrirBase();
    let enBase = {};
    if (db) {
      try {
        enBase = await leerBase(db);
      } catch (err) {
        console.error('[SoyaCore] No se pudo leer IndexedDB; se usa localStorage', err);
        try { db.close(); } catch (_) { /* nada */ }
        db = null;
      }
    }
    modo = db ? 'indexeddb' : 'localStorage';

    const aGuardar = new Set();   // colecciones a escribir en la base al terminar
    const extras = [];            // copias de colecciones dañadas en la base
    const migradas = [];          // claves de localStorage que pasan a la base
    Object.entries(COLECCIONES).forEach(([nombre, def]) => {
      const estado = { cambio: false };
      let lista = [];
      const guardada = enBase[def.clave];
      if (guardada !== undefined) {
        if (Array.isArray(guardada)) {
          lista = guardada;
        } else {
          const copia = `${def.clave}_dañado_${Date.now()}`;
          extras.push([copia, guardada]);
          estado.cambio = true;
          errores.push({ nombre, copia, mensaje: 'el contenido no es una lista' });
          console.error('[SoyaCore] Colección dañada en IndexedDB', def.clave);
        }
      }
      let local = null;
      try {
        local = leerLocal(def.clave);
      } catch (err) {
        errores.push({ nombre, copia: apartarDanado(def.clave), mensaje: err.message });
        console.error('[SoyaCore] No se pudo leer', def.clave, err);
      }
      if (local) {
        lista = modo === 'indexeddb' ? unir(lista, local) : local;
        if (modo === 'indexeddb') { migradas.push(def.clave); estado.cambio = true; }
      }
      // Migraciones (v2.8 y otras): se guardan una sola vez, con ids y números normalizados.
      datos[nombre] = lista.filter((r) => r && typeof r === 'object').map((r) => normalizar(nombre, r, estado));
      if (estado.cambio) aGuardar.add(nombre);
    });

    // Versión de prueba: los datos de ejemplo (prueba/datos-ejemplo.js) se ponen acá.
    const preparar = window.SoyaPrueba && window.SoyaPrueba.prepararDatos;
    if (typeof preparar === 'function') {
      const actuales = {};
      Object.entries(COLECCIONES).forEach(([nombre, def]) => { actuales[def.clave] = datos[nombre]; });
      let nuevos = null;
      try { nuevos = preparar(actuales); } catch (err) { console.error('[SoyaCore] Datos de ejemplo', err); }
      if (nuevos) {
        Object.entries(COLECCIONES).forEach(([nombre, def]) => {
          datos[nombre] = (nuevos[def.clave] || []).map((r) => normalizar(nombre, r));
          aGuardar.add(nombre);
        });
      }
    }

    // Cambios pendientes de subir a la nube (se leen después de los datos de ejemplo,
    // que pueden borrarlos al renovarse).
    try { pendientes = JSON.parse(localStorage.getItem(CLAVE_PENDIENTES)) || {}; } catch (_) { pendientes = {}; }

    cargado = true;
    if (modo === 'indexeddb') {
      const pares = extras.concat([...aGuardar].map((n) => [COLECCIONES[n].clave, datos[n]]));
      if (pares.length) {
        try {
          await escribirBase(pares);
          // Recién con todo en la base se libera localStorage.
          migradas.forEach((clave) => { try { localStorage.removeItem(PREFIX + clave); } catch (_) { /* nada */ } });
        } catch (err) {
          avisarQueNoSeGuardo([...aGuardar], err);
        }
      }
      // Pide que el navegador no borre la base solo cuando le falte espacio.
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (_) { /* nada */ }
    } else {
      [...aGuardar].forEach(guardarLocal);
    }
  }

  /** Guarda una o más colecciones. false si no se pudo (y quien llamó deshace el cambio). */
  function persistir(...nombres) {
    if (!nombres.length) return true;
    if (!cargado) {
      console.error('[SoyaCore] Se intentó guardar antes de terminar de leer los datos', nombres);
      return false;
    }
    if (modo === 'localStorage') return nombres.every(guardarLocal);
    if (!db) {
      if (cerrada) SoyaCore.ui.toast('Esta ventana ya no puede guardar: los datos se borraron o se abrieron en otra ventana. Volvé a abrir la app.', 'error');
      return false;
    }
    try {
      seguirEscritura(escribirBase(nombres.map((n) => [COLECCIONES[n].clave, datos[n]])), nombres);
      return true;
    } catch (err) {
      avisarQueNoSeGuardo(nombres, err);
      return false;
    }
  }

  /** Borra la base de este navegador (lo usa la versión de prueba para empezar de cero). */
  function borrarBase() {
    return new Promise((resolve) => {
      try {
        if (db) { db.close(); db = null; }
        cerrada = true;
        if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(); return; }
        const req = indexedDB.deleteDatabase(BASE);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => setTimeout(resolve, 2000); // otra pestaña abierta: se borra al cerrarla
      } catch (_) {
        resolve();
      }
    });
  }

  function guardarMeta() {
    try { localStorage.setItem(PREFIX + 'meta', JSON.stringify(meta)); } catch (_) { /* no crítico */ }
  }

  const notificar = (nombre) => listeners.forEach((fn) => fn(nombre));

  // ---------- Cambios pendientes de subir a la nube ----------
  // pendientes["coleccion/id"] = { coleccion, id, borrado, modificado, registro? }
  // Un borrado guarda el registro, para que en la nube quede como "borrado" con su contenido.
  const CLAVE_PENDIENTES = PREFIX + 'sync_pendientes';
  let seguir = false;
  let pendientes = {}; // se lee en cargar()
  const clavePendiente = (nombre, id) => `${nombre}/${id}`;

  function guardarPendientes() {
    try { localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(pendientes)); } catch (_) { /* se reintenta en el próximo cambio */ }
  }

  function marcar(nombre, registro, borrado) {
    if (!seguir) return;
    pendientes[clavePendiente(nombre, registro.id)] = borrado
      ? { coleccion: nombre, id: registro.id, borrado: true, modificado: siguienteMarca(registro), registro }
      : { coleccion: nombre, id: registro.id, borrado: false, modificado: registro.modificado || 0 };
    guardarPendientes();
  }

  /** Todos los registros locales pasan a pendientes (al vincular la PC con la cuenta). */
  function marcarTodo() {
    Object.keys(COLECCIONES).forEach((nombre) => datos[nombre].forEach((r) => {
      const k = clavePendiente(nombre, r.id);
      if (!pendientes[k]) pendientes[k] = { coleccion: nombre, id: r.id, borrado: false, modificado: r.modificado || 0 };
    }));
    guardarPendientes();
  }

  /** Saca de pendientes lo que ya se subió, si no volvió a cambiar mientras tanto. */
  function limpiarPendientes(subidos) {
    subidos.forEach((p) => {
      const k = clavePendiente(p.coleccion, p.id);
      if (pendientes[k] && pendientes[k].modificado === p.modificado && pendientes[k].borrado === p.borrado) delete pendientes[k];
    });
    guardarPendientes();
  }

  /** Inserta respetando el orden por fecha, para que las tablas sigan en orden. */
  function insertarOrdenado(lista, r) {
    const i = lista.findIndex((x) => String(x.fecha) > String(r.fecha));
    if (i < 0) lista.push(r);
    else lista.splice(i, 0, r);
  }

  /**
   * Aplica cambios que vienen de la nube: [{ coleccion, registro, borrado, modificado }].
   * Gana el cambio más nuevo: si lo que hay en esta PC es más reciente, se deja el
   * local y se vuelve a anotar para subirlo. Devuelve false si no se pudo guardar.
   */
  function aplicarRemotos(cambios) {
    const tocadas = new Set();
    cambios.forEach(({ coleccion, registro, borrado, modificado }) => {
      if (!COLECCIONES[coleccion] || !registro || registro.id == null) return;
      const k = clavePendiente(coleccion, registro.id);
      const p = pendientes[k];
      if (p && p.modificado > modificado) return;
      if (p) delete pendientes[k];
      const lista = datos[coleccion];
      const i = lista.findIndex((r) => r.id === registro.id);
      if (i >= 0 && (lista[i].modificado || 0) > modificado) {
        marcar(coleccion, lista[i]);
        return;
      }
      if (borrado) {
        if (i >= 0) { lista.splice(i, 1); tocadas.add(coleccion); }
        return;
      }
      const r = normalizar(coleccion, registro);
      r.modificado = modificado;
      if (i >= 0) {
        if (JSON.stringify(lista[i]) === JSON.stringify(r)) return;
        lista[i] = r;
      } else {
        insertarOrdenado(lista, r);
      }
      tocadas.add(coleccion);
    });
    guardarPendientes();
    const ok = persistir(...tocadas);
    tocadas.forEach(notificar);
    return ok;
  }

  /** Deja esta PC sin datos (al pasarla a otra cuenta, cuyos datos se bajan de la nube). */
  function vaciar() {
    Object.keys(COLECCIONES).forEach((nombre) => { datos[nombre] = []; });
    persistir(...Object.keys(COLECCIONES));
    pendientes = {};
    guardarPendientes();
    notificar('*');
  }

  /** Devuelve una copia de la colección (para que nadie la modifique por accidente). */
  const todos = (nombre) => datos[nombre].slice();

  function agregar(nombre, registro) {
    const r = normalizar(nombre, registro);
    r.modificado = Date.now();
    datos[nombre].push(r);
    if (!persistir(nombre)) {
      datos[nombre].pop();
      return null;
    }
    marcar(nombre, r);
    notificar(nombre);
    return r;
  }

  const buscar = (nombre, id) => datos[nombre].find((r) => r.id === id) || null;

  /** Reemplaza los campos de un registro existente. Marca cuándo se editó. */
  function actualizar(nombre, id, cambios) {
    const i = datos[nombre].findIndex((r) => r.id === id);
    if (i < 0) return null;
    const anterior = datos[nombre][i];
    const nuevo = normalizar(nombre, Object.assign({}, anterior, cambios, { id, editado: SoyaCore.ui.ahora(), modificado: siguienteMarca(anterior) }));
    datos[nombre][i] = nuevo;
    if (!persistir(nombre)) {
      datos[nombre][i] = anterior;
      return null;
    }
    marcar(nombre, nuevo);
    notificar(nombre);
    return nuevo;
  }

  /** Borra un registro. Devuelve lo necesario para deshacer: { registro, indice }. */
  function borrar(nombre, id) {
    const i = datos[nombre].findIndex((r) => r.id === id);
    if (i < 0) return null;
    const [registro] = datos[nombre].splice(i, 1);
    if (!persistir(nombre)) {
      datos[nombre].splice(i, 0, registro);
      return null;
    }
    marcar(nombre, registro, true);
    notificar(nombre);
    return { registro, indice: i };
  }

  /** Vuelve a poner un registro borrado en su lugar (botón "Deshacer"). */
  function restaurar(nombre, { registro, indice }) {
    if (buscar(nombre, registro.id)) return false;
    const r = Object.assign({}, registro, { modificado: siguienteMarca(registro) });
    datos[nombre].splice(Math.min(indice, datos[nombre].length), 0, r);
    if (!persistir(nombre)) {
      datos[nombre].splice(datos[nombre].indexOf(r), 1);
      return false;
    }
    marcar(nombre, r);
    notificar(nombre);
    return true;
  }

  const totalRegistros = () => Object.values(datos).reduce((n, lista) => n + lista.length, 0);

  function exportarBackup() {
    const contenido = {
      app: 'Gestión Aceitera',
      version: SoyaCore.config.version,
      schema: SCHEMA,
      exportado: new Date().toISOString(),
      datos,
    };
    meta.ultimoBackup = contenido.exportado;
    guardarMeta();
    notificar('meta');
    return JSON.stringify(contenido, null, 2);
  }

  /** Valida un backup y devuelve cuántos registros trae por colección. */
  function validarBackup(texto) {
    let obj;
    try {
      obj = JSON.parse(texto);
    } catch (_) {
      throw new Error('el archivo no es un JSON válido.');
    }
    if (!obj || typeof obj !== 'object' || !obj.datos || typeof obj.datos !== 'object') {
      throw new Error('El archivo no es un backup de Gestión Aceitera.');
    }
    const resumen = {};
    Object.keys(COLECCIONES).forEach((nombre) => {
      const lista = obj.datos[nombre];
      if (lista !== undefined && !Array.isArray(lista)) throw new Error(`"${nombre}" no es una lista.`);
      resumen[nombre] = (lista || []).length;
    });
    return { obj, resumen };
  }

  /**
   * Reemplaza TODOS los datos por los del backup. Si la PC está vinculada a la
   * nube, el backup manda en todas las PCs: sus registros quedan como los más
   * nuevos y se borran los que no trae. Si no está vinculada, cada registro
   * conserva la fecha en que se modificó.
   */
  function importarBackup(obj) {
    const anteriores = {};
    Object.keys(COLECCIONES).forEach((nombre) => {
      anteriores[nombre] = datos[nombre];
      const previos = new Map(datos[nombre].map((r) => [r.id, r]));
      datos[nombre] = (obj.datos[nombre] || []).filter((r) => r && typeof r === 'object').map((r) => {
        const n = normalizar(nombre, r);
        n.modificado = seguir ? siguienteMarca(previos.get(n.id)) : Number(r.modificado) || 0;
        return n;
      });
    });
    const ok = persistir(...Object.keys(COLECCIONES)); // en IndexedDB, todo junto: o se guarda todo o nada
    if (!ok) {
      Object.assign(datos, anteriores);
      // En localStorage pudo quedar guardada una parte: se vuelve a lo que había.
      if (modo === 'localStorage') Object.keys(COLECCIONES).forEach(guardarLocal);
      return false;
    }
    Object.keys(COLECCIONES).forEach((nombre) => {
      const nuevos = new Set(datos[nombre].map((r) => r.id));
      anteriores[nombre].filter((r) => !nuevos.has(r.id)).forEach((r) => marcar(nombre, r, true));
      datos[nombre].forEach((r) => marcar(nombre, r));
    });
    notificar('*');
    return true;
  }

  /** Se cumple cuando terminaron de leerse los datos (la app arranca recién ahí). */
  const listo = cargar().catch((err) => {
    console.error('[SoyaCore] No se pudieron leer los datos', err);
    errores.push({ nombre: 'datos', copia: null, mensaje: err.message });
  });

  SoyaCore.store = {
    listo,
    guardado,
    dondeGuarda: () => modo,
    borrarBase,
    todos,
    buscar,
    agregar,
    actualizar,
    borrar,
    restaurar,
    totalRegistros,
    exportarBackup,
    validarBackup,
    importarBackup,
    errores: () => errores.slice(),
    etiqueta: (nombre) => (COLECCIONES[nombre] ? COLECCIONES[nombre].etiqueta : nombre),
    meta: () => Object.assign({}, meta),
    alCambiar: (fn) => listeners.push(fn),
    // Para la copia en la nube (nube.js)
    colecciones: () => Object.keys(COLECCIONES),
    seguirCambios: (activo) => { seguir = !!activo; },
    marcarTodo,
    pendientes: () => Object.values(pendientes).map((p) => Object.assign({}, p)),
    limpiarPendientes,
    descartarPendientes: () => { pendientes = {}; guardarPendientes(); },
    aplicarRemotos,
    vaciar,
    siguiendo: () => seguir,
  };
})(window.SoyaCore = window.SoyaCore || {});
