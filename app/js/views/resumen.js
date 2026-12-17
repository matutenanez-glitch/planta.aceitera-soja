/*
 * Vista: Resumen por mes y por día.
 *
 * Por mes y por día (2.30.1, "que se entienda"): lo mismo en los dos, en el orden del
 * camino de la soja: qué entró a la planta, qué se produjo y qué salió. Debajo, en el
 * mes, los gráficos de soja y aceite por día y la tabla día por día (tocando un día
 * se abre su detalle); en el día, una tabla por cosa: camiones que entraron,
 * producción por turno, camiones que salieron y mantenimiento. La variación del mes
 * en curso es contra los mismos días del mes anterior.
 */
(function (SoyaCore) {
  'use strict';

  const { $, $$, el, fmt, fillSelect } = SoyaCore.ui;
  const store = SoyaCore.store;
  const icons = SoyaCore.icons;
  const T = SoyaCore.turnos;

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const pad = (n) => String(n).padStart(2, '0');
  const esSoja = (c) => (c.carga || 'Soja').toLowerCase().includes('soja');
  const mesDe = (r) => String(r.fecha).slice(0, 7);
  const diaDe = (r) => String(r.fecha).slice(0, 10);
  const horaDe = (r) => String(r.fecha).slice(11, 16);
  const nombreMes = (m) => { const [a, mm] = m.split('-'); return `${MESES[Number(mm) - 1]} ${a}`; };
  const mesAnterior = (m) => { const [a, mm] = m.split('-').map(Number); const d = new Date(a, mm - 2, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const fechaDia = (d) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  const isoDia = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const tituloDia = (d) => { const f = fechaDia(d); return `${DIAS[f.getDay()]} ${f.getDate()} de ${MESES[f.getMonth()]} de ${f.getFullYear()}`; };
  const capitalizar = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const camiones = (n) => `${n} ${n === 1 ? 'camión' : 'camiones'}`;

  let modo = 'mes';

  /** Totales de un conjunto de registros filtrados por un prefijo de fecha ("2026-10" o "2026-10-08"). */
  function totales(prefijo) {
    // Los cierres de turno cuentan en el día del turno (el Turno 3 que se carga pasada la medianoche es del día anterior).
    const fechaDe = (col, r) => (col === 'produccion' ? T.diaDe(r) : String(r.fecha));
    const de = (col) => store.todos(col).filter((r) => fechaDe(col, r).startsWith(prefijo));
    const ingresos = de('ingresos');
    // Los camiones que todavía esperan la tara no tienen neto: no cuentan hasta completarse.
    const soja = ingresos.filter((r) => esSoja(r) && !SoyaCore.views.recepcion.enPlanta(r));
    const produccion = de('produccion');
    const despExp = de('despachos');
    const despAce = de('despachosAceite');
    const secadora = de('secadora');
    // Humedad de ingreso: la de cada camión de soja (Recepción), ponderada por kg.
    // Para días anteriores a la v2.18 se usa la que se anotaba en la secadora.
    const recepcion = SoyaCore.views.recepcion;
    const conHumedad = soja.filter(recepcion.tieneHumedad);
    const humedadesViejas = secadora.map((r) => r.hCamion).filter((v) => v != null && v !== '' && !isNaN(Number(v))).map(Number);
    const sum = (lista, campo) => lista.reduce((t, r) => t + (Number(r[campo]) || 0), 0);
    return {
      ingresos, produccion, despExp, despAce, secadora,
      mantenimiento: de('mantenimiento').filter((r) => !r.parte), // los partes (Terminar mantenimiento) no son un trabajo
      sojaKg: sum(soja, 'neto'),
      camionesSoja: soja.length,
      aceiteProd: sum(produccion, 'aceite'),
      aceiteDespKg: despAce.reduce((t, r) => t + SoyaCore.views.despachoAceite.kgDe(r), 0),
      expProd: sum(produccion, 'expeller'),
      expDesp: sum(despExp, 'neto'),
      camionesIn: ingresos.length,
      camionesOut: despExp.length + despAce.length,
      camionesConHumedad: conHumedad.length,
      humedad: conHumedad.length
        ? recepcion.humedadPonderada(conHumedad)
        : humedadesViejas.length ? humedadesViejas.reduce((a, b) => a + b, 0) / humedadesViejas.length : null,
    };
  }

  // ---------- Qué entró → qué se produjo → qué salió (2.30.1) ----------
  function variacion(actual, previo) {
    if (!(previo > 0)) return null;
    return ((actual - previo) / previo) * 100;
  }

  /** Texto llano de la variación: "12 % más que en noviembre". */
  function textoVariacion(delta, contra) {
    if (delta == null) return null;
    if (Math.abs(delta) < 0.5) return el('p', { className: 'flujo-variacion', text: `Igual que ${contra}` });
    return el('p', { className: 'flujo-variacion ' + (delta > 0 ? 'sube' : 'baja'), text: `${fmt.entero(Math.abs(delta))} % ${delta > 0 ? 'más' : 'menos'} que ${contra}` });
  }

  /** Un número grande con lo que es al lado ("575,1 tn de soja") y debajo el detalle. */
  function dato(numero, que, detalles, extra) {
    return el('div', { className: 'flujo-dato' }, [
      el('p', { className: 'flujo-numero' }, [document.createTextNode(numero + ' '), el('span', { className: 'flujo-que', text: que })]),
      ...detalles.filter(Boolean).map((d) => el('p', { className: 'flujo-detalle', text: d })),
      extra || null,
    ]);
  }

  /** "6 tanques", "1 tanque" o "Unos 44 tanques" (redondeado, para leer rápido). */
  function textoTanques(litros) {
    const n = litros / SoyaCore.config.litrosPorTanque;
    if (Number.isInteger(n)) return `${n} tanque${n === 1 ? '' : 's'}`;
    const r = Math.round(n * 10) / 10;
    return `Unos ${Number.isInteger(r) ? fmt.entero(r) : fmt.decimal1(r)} tanques`;
  }

  /** Lo que va en cada una de las tres partes, en el orden del camino de la soja. */
  function partes(t, { unidad, contra, prev }) {
    const peso = unidad === 'tn' ? fmt.toneladas : fmt.kg;
    const v = (campo) => (prev ? textoVariacion(variacion(t[campo], prev[campo]), contra) : null);
    const humedad = t.humedad != null ? `Humedad promedio: ${fmt.porcentaje(t.humedad)}` : '';
    return [
      { titulo: 'Entró a la planta', datos: [
        dato(peso(t.sojaKg), 'de soja', [t.camionesSoja ? `En ${camiones(t.camionesSoja)}` : 'No entraron camiones de soja', humedad], v('sojaKg')),
      ] },
      { titulo: 'Se produjo', datos: [
        dato(fmt.litros(t.aceiteProd), 'de aceite', [t.aceiteProd > 0 ? textoTanques(t.aceiteProd) : (t.produccion.length ? '' : 'No hay turnos cargados')], v('aceiteProd')),
        dato(peso(t.expProd), 'de expeller', []),
      ] },
      { titulo: 'Salió de la planta', datos: [
        dato(peso(t.expDesp), 'de expeller', [t.despExp.length ? `En ${camiones(t.despExp.length)}` : 'No salieron camiones con expeller']),
        dato(fmt.kg(t.aceiteDespKg), 'de aceite', [t.despAce.length ? `En ${camiones(t.despAce.length)}` : 'No salieron camiones con aceite']),
      ] },
    ];
  }

  const columnaFlujo = (p, i) => el('div', { className: 'flujo-col' }, [
    el('h4', { className: 'flujo-titulo' }, [el('span', { className: 'res-paso', text: String(i + 1), attrs: { 'aria-hidden': 'true' } }), document.createTextNode(p.titulo)]),
    ...p.datos,
  ]);

  /** Día: las tres partes en columnas. */
  function flujo(caja, t, opciones) {
    caja.replaceChildren(...partes(t, opciones).map(columnaFlujo));
  }

  /** Mes (2.31): una fila por parte, con sus números y su gráfico por día al lado. */
  function filasMes(caja, t, opciones, graficos) {
    caja.replaceChildren(...partes(t, opciones).map((p, i) => {
      const g = graficos[i];
      const lugar = el('div');
      const fila = el('section', { className: 'res-fila glass-panel rounded-2xl', attrs: { 'aria-label': p.titulo, 'data-parte': String(i + 1) } }, [
        columnaFlujo(p, i),
        el('div', { className: 'res-fila-grafico' }, [
          el('h5', { className: 'mb-2 text-xs font-medium text-slate-500', text: g.subtitulo }),
          lugar,
        ]),
      ]);
      g.lugar = lugar;
      return fila;
    }));
    // Los gráficos se dibujan ya puestos en la página (miden el ancho de su lugar).
    graficos.forEach((g) => SoyaCore.graficos.columnas(g.lugar, g.opciones));
  }

  const CAMPOS_SUMA = ['sojaKg', 'aceiteProd', 'aceiteDespKg', 'expProd', 'expDesp'];
  function sumarDias(dias) {
    const s = Object.fromEntries(CAMPOS_SUMA.map((c) => [c, 0]));
    dias.forEach((d) => { const x = totales(d); CAMPOS_SUMA.forEach((c) => { s[c] += x[c]; }); });
    return s;
  }

  // ---------- Por mes ----------
  function mesesDisponibles() {
    const meses = new Set([isoDia(new Date()).slice(0, 7)]);
    ['ingresos', 'despachos', 'despachosAceite', 'secadora'].forEach((c) => store.todos(c).forEach((r) => meses.add(mesDe(r))));
    store.todos('produccion').forEach((r) => meses.add(T.diaDe(r).slice(0, 7)));
    return [...meses].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().reverse();
  }

  function cargarMeses() {
    const select = $('#resumen-mes');
    const lista = mesesDisponibles();
    const elegido = lista.includes(select.value) ? select.value : lista[0];
    fillSelect(select, lista.map((m) => ({ value: m, label: capitalizar(nombreMes(m)) })), elegido);
  }

  /** Todos los días del mes (también los que no llegaron). */
  function todosLosDias(mes) {
    const [a, m] = mes.split('-').map(Number);
    const dias = [];
    for (let d = new Date(a, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) dias.push(isoDia(d));
    return dias;
  }
  const diasDelMes = (mes) => { const hoy = isoDia(new Date()); return todosLosDias(mes).filter((d) => d <= hoy); };
  const huboAlgo = (x) => x.ingresos.length || x.produccion.length || x.despExp.length || x.despAce.length || x.secadora.length;

  function dibujarMes() {
    const mes = $('#resumen-mes').value;
    if (!mes) return;
    const hoy = isoDia(new Date());
    const enCurso = mes === hoy.slice(0, 7);
    const nombre = MESES[Number(mes.slice(5, 7)) - 1];
    const t = totales(mes);
    const dias = diasDelMes(mes);
    const porDia = dias.map((d) => totales(d));

    // Comparación: contra el mes anterior entero; si el mes está en curso, contra los mismos días del anterior.
    const anterior = mesAnterior(mes);
    const nombreAnterior = MESES[Number(anterior.slice(5, 7)) - 1];
    let prev = totales(anterior);
    let contra = `en ${nombreAnterior}`;
    if (enCurso) {
      const diasPrev = todosLosDias(anterior).slice(0, Number(hoy.slice(8, 10)));
      prev = sumarDias(diasPrev);
      contra = diasPrev.length > 1 ? `del 1 al ${diasPrev.length} de ${nombreAnterior}` : `el 1 de ${nombreAnterior}`;
    }

    $('#res-mes-titulo').textContent = capitalizar(nombreMes(mes));
    $('#res-mes-curso').hidden = !enCurso;
    const ultimo = enCurso ? Number(hoy.slice(8, 10)) : todosLosDias(mes).length;
    $('#res-mes-periodo').textContent = mes > hoy.slice(0, 7) ? 'Este mes todavía no empezó.' : `Del 1 al ${ultimo} de ${nombre}${enCurso ? ' (hasta hoy)' : ''}.`;
    const categorias = dias.map((d) => ({ etiqueta: d.slice(8, 10), titulo: capitalizar(tituloDia(d)) }));
    const abrirDia = (i) => verDia(dias[i]);
    const tn = (kg) => kg / 1000;
    const enTn = (v) => `${fmt.decimal1(v)} tn`;
    /** Promedio de los días en que hubo algo (los días parados no bajan el promedio). */
    const promedio = (valores) => { const con = valores.filter((x) => x > 0); return con.length ? con.reduce((s, x) => s + x, 0) / con.length : 0; };
    const soja = porDia.map((x) => tn(x.sojaKg));
    const aceite = porDia.map((x) => x.aceiteProd);
    filasMes($('#res-mes-kpis'), t, { unidad: 'tn', contra, prev: CAMPOS_SUMA.some((c) => prev[c] > 0) ? prev : null }, [
      { subtitulo: 'Soja que entró cada día (toneladas). La línea punteada es el promedio de los días con camiones.', opciones: {
        titulo: 'Soja que entró, por día', categorias, unidad: 'tn', formato: enTn, promedio: promedio(soja), alSeleccionar: abrirDia,
        series: [{ nombre: 'Soja que entró', color: 'var(--color-viz-soja)', valores: soja }],
        vacio: 'No entró soja este mes.' } },
      { subtitulo: 'Aceite producido cada día (litros). La línea punteada es el promedio de los días trabajados.', opciones: {
        titulo: 'Aceite producido, por día', categorias, unidad: 'L', formato: (v) => fmt.litros(v), promedio: promedio(aceite), alSeleccionar: abrirDia,
        series: [{ nombre: 'Aceite producido', color: 'var(--color-viz-producido)', valores: aceite }],
        vacio: 'No hay producción cargada este mes.' } },
      { subtitulo: 'Lo que salió cada día (toneladas).', opciones: {
        titulo: 'Expeller y aceite que salieron, por día', categorias, unidad: 'tn', formato: enTn, alSeleccionar: abrirDia,
        series: [
          { nombre: 'Expeller', color: 'var(--color-viz-despachado)', valores: porDia.map((x) => tn(x.expDesp)) },
          { nombre: 'Aceite', color: 'var(--color-viz-producido)', valores: porDia.map((x) => tn(x.aceiteDespKg)) },
        ],
        vacio: 'No salieron camiones este mes.' } },
    ]);

    // Tabla: solo los días con algún movimiento, el más reciente arriba, con la unidad en cada número
    const o = (v, f) => (v ? f(v) : '-');
    const filaNumeros = (x) => [
      el('td', { className: 'num', text: o(x.sojaKg, fmt.toneladas) }),
      el('td', { className: 'num', text: o(x.aceiteProd, fmt.litros) }),
      el('td', { className: 'num', text: o(x.expProd, fmt.toneladas) }),
      el('td', { className: 'num', text: o(x.expDesp, fmt.toneladas) }),
      el('td', { className: 'num', text: o(x.aceiteDespKg, fmt.kg) }),
      el('td', { className: 'num', text: fmt.porcentaje(x.humedad) }),
    ];
    const filas = dias.map((d, i) => ({ d, x: porDia[i] }))
      .filter(({ x }) => huboAlgo(x))
      .reverse()
      .map(({ d, x }) => {
        const f = fechaDia(d);
        const boton = el('button', { className: 'dia-btn', text: `${capitalizar(DIAS[f.getDay()])} ${f.getDate()}`, attrs: { type: 'button', 'aria-label': `Ver el ${tituloDia(d)}` } });
        boton.addEventListener('click', () => verDia(d));
        return el('tr', null, [el('td', null, [boton]), ...filaNumeros(x)]);
      });
    if (!filas.length) filas.push(el('tr', null, [el('td', { className: 'empty', text: 'Sin movimientos en este mes.', attrs: { colspan: '7' } })]));
    $('#tbody-resumen').replaceChildren(...filas);
    $('#res-mes-total').replaceChildren(...(filas.length && huboAlgo(t) ? [el('tr', null, [el('td', { text: 'Total del mes' }), ...filaNumeros(t)])] : []));
  }

  // ---------- Por día ----------
  function filasTabla(tbodyId, registros, columnas, vacio) {
    const filas = registros.map((r) => el('tr', { className: r.claseFila || '' }, columnas.map((c) => el('td', { className: c.className || '', text: c.valor(r) }))));
    if (!filas.length) filas.push(el('tr', null, [el('td', { className: 'empty', text: vacio, attrs: { colspan: String(columnas.length) } })]));
    $(tbodyId).replaceChildren(...filas);
  }

  /** Los 3 turnos del día en orden; los que faltan cargar, marcados. */
  function filasTurnos(dia) {
    const porHora = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
    const r = T.control(store.todos('produccion')).resumenDia(dia);
    if (!r.seEspera && !r.registros.length) return [];
    const AVISOS = { falta: 'Falta cargar', enCurso: 'Todavía no terminó', pendiente: 'Todavía no empezó' };
    const filas = [];
    r.turnos.forEach((x) => {
      const turno = `${x.turno.nombre} (${x.turno.desde} a ${x.turno.hasta} h)`;
      if (!x.registros.length) {
        if (AVISOS[x.estado]) filas.push({ turno, operador: AVISOS[x.estado], aceite: '-', expeller: '-', claseFila: x.estado === 'falta' ? 'text-amber-300' : 'text-slate-500' });
        return;
      }
      x.registros.slice().sort(porHora).forEach((y) => filas.push(y.sinProduccion
        ? { turno, operador: 'No se trabajó', aceite: '-', expeller: '-', claseFila: 'text-slate-500' }
        : { turno, operador: y.operador || 'Sin operador', aceite: fmt.litros(y.aceite), expeller: fmt.kg(y.expeller) }));
    });
    return filas;
  }

  function dibujarDia() {
    const dia = $('#resumen-dia').value || isoDia(new Date());
    const t = totales(dia);
    const rec = SoyaCore.views.recepcion;
    const porHora = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
    $('#res-dia-titulo').textContent = capitalizar(tituloDia(dia));
    flujo($('#res-dia-kpis'), t, { unidad: 'kg' });

    filasTabla('#res-dia-entraron', t.ingresos.slice().sort(porHora).map((r) => Object.assign({}, r, { claseFila: rec.enPlanta(r) ? 'text-amber-300' : '' })), [
      { valor: horaDe },
      { valor: (r) => r.empresa || '-', className: 'max-w-48 truncate' },
      { valor: (r) => r.carga || 'Soja' },
      { valor: (r) => (rec.enPlanta(r) ? (rec.faltaBruto(r) ? 'Falta el bruto' : 'Falta la tara') : fmt.kg(r.neto)), className: 'num' },
      { valor: (r) => (rec.tieneHumedad(r) ? fmt.porcentaje(r.humedad) : '-'), className: 'num' },
    ], 'No entraron camiones este día.');

    filasTabla('#res-dia-turnos', filasTurnos(dia), [
      { valor: (r) => r.turno }, { valor: (r) => r.operador, className: 'max-w-40 truncate' }, { valor: (r) => r.aceite, className: 'num' }, { valor: (r) => r.expeller, className: 'num' },
    ], 'No hubo producción este día.');

    const salieron = [
      ...t.despExp.map((r) => ({ fecha: r.fecha, llevo: 'Expeller', empresa: r.empresa, kilos: fmt.kg(r.neto) })),
      ...t.despAce.map((r) => ({ fecha: r.fecha, llevo: 'Aceite', empresa: r.empresa, kilos: fmt.kg(SoyaCore.views.despachoAceite.kgDe(r)) })),
    ].sort(porHora);
    filasTabla('#res-dia-salieron', salieron, [
      { valor: horaDe }, { valor: (r) => r.llevo }, { valor: (r) => r.empresa || '-', className: 'max-w-48 truncate' }, { valor: (r) => r.kilos, className: 'num' },
    ], 'No salieron camiones este día.');

    filasTabla('#res-dia-mant', t.mantenimiento.slice().sort(porHora), [
      { valor: horaDe }, { valor: (r) => SoyaCore.planta.nombreDe(r), className: 'max-w-64 truncate' }, { valor: (r) => r.tarea, className: 'max-w-56 truncate' },
      { valor: (r) => SoyaCore.views.mantenimiento.quedoTexto(r) },
    ], 'Sin mantenimientos este día.');

    // 2.29: la Secadora salió del menú; su tabla se ve solo si hay tomas cargadas.
    $('#res-dia-secadora').closest('.glass-panel').hidden = !store.todos('secadora').length;
    filasTabla('#res-dia-secadora', t.secadora.slice().sort(porHora), [
      { valor: horaDe }, { valor: (r) => fmt.porcentaje(r.hCaliente), className: 'num' }, { valor: (r) => fmt.porcentaje(r.hFrio), className: 'num' },
    ], 'Sin tomas de la secadora este día.');
  }

  // ---------- Navegación entre modos ----------
  function ponerModo(nuevo) {
    modo = nuevo;
    $('#res-tab-mes').setAttribute('aria-selected', String(modo === 'mes'));
    $('#res-tab-dia').setAttribute('aria-selected', String(modo === 'dia'));
    $('#res-mes').hidden = modo !== 'mes';
    $('#res-dia').hidden = modo !== 'dia';
    $('#res-ctrl-mes').hidden = modo !== 'mes';
    $('#res-ctrl-dia').hidden = modo !== 'dia';
    refrescar();
  }

  function verDia(dia) {
    $('#resumen-dia').value = dia;
    ponerModo('dia');
  }

  function refrescar() {
    if (modo === 'mes') { cargarMeses(); dibujarMes(); } else dibujarDia();
  }

  SoyaCore.views = SoyaCore.views || {};
  SoyaCore.views.resumen = {
    init() {
      $('#resumen-dia').value = isoDia(new Date());
      $('#res-tab-mes').addEventListener('click', () => ponerModo('mes'));
      $('#res-tab-dia').addEventListener('click', () => ponerModo('dia'));
      $('#resumen-mes').addEventListener('change', dibujarMes);
      $('#resumen-dia').addEventListener('change', dibujarDia);
      $('#res-hoy').addEventListener('click', () => verDia(isoDia(new Date())));
      $$('[data-mover-mes]').forEach((b) => b.addEventListener('click', () => {
        // la lista está ordenada del más nuevo al más viejo
        const select = $('#resumen-mes');
        const i = select.selectedIndex - Number(b.dataset.moverMes);
        if (i >= 0 && i < select.options.length) { select.selectedIndex = i; dibujarMes(); }
      }));
      $$('[data-mover-dia]').forEach((b) => b.addEventListener('click', () => {
        const d = fechaDia($('#resumen-dia').value || isoDia(new Date()));
        d.setDate(d.getDate() + Number(b.dataset.moverDia));
        $('#resumen-dia').value = isoDia(d);
        dibujarDia();
      }));
    },
    refresh: refrescar,
  };
})(window.SoyaCore = window.SoyaCore || {});
