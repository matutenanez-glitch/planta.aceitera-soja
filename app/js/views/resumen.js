/*
 * Vista: Resumen por mes y por día.
 *
 * Por mes: totales con la comparación contra el mes anterior, gráficos por
 * día y la tabla día por día (tocando un día se abre su detalle).
 * Por día: qué pasó ese día (camiones, secadora, turnos, aceite, expeller,
 * mantenimiento).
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

  // ---------- Tarjetas ----------
  function variacion(actual, previo) {
    if (!(previo > 0)) return null;
    return ((actual - previo) / previo) * 100;
  }

  function kpi({ titulo, valor, sub, delta, nombreMesPrevio, color }) {
    const hijos = [
      el('p', { className: 'flex items-center gap-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase' }, [
        color ? Object.assign(el('span', { className: 'inline-block h-2.5 w-2.5 rounded-sm' }), { style: `background:${color}` }) : null,
        el('span', { text: titulo }),
      ]),
      el('p', { className: 'mt-1 text-2xl font-black text-white', text: valor }),
    ];
    if (delta != null) {
      const sube = delta >= 0;
      hijos.push(el('p', { className: 'mt-1 flex items-center gap-1 text-[11px] ' + (Math.abs(delta) < 0.5 ? 'text-slate-400' : sube ? 'text-emerald-400' : 'text-red-400') }, [
        el('i', { attrs: { 'data-lucide': sube ? 'arrow-up' : 'arrow-down' }, className: 'h-3 w-3' }),
        el('span', { text: `${fmt.entero(Math.abs(delta))} % vs ${nombreMesPrevio}` }),
      ]));
    } else if (sub) {
      hijos.push(el('p', { className: 'mt-1 text-[11px] text-slate-500', text: sub }));
    }
    return el('div', { className: 'glass-panel rounded-xl p-5' }, hijos);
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

  function diasDelMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    const hoy = isoDia(new Date());
    const dias = [];
    for (let d = new Date(a, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) {
      const iso = isoDia(d);
      if (iso > hoy) break;
      dias.push(iso);
    }
    return dias;
  }

  function dibujarMes() {
    const mes = $('#resumen-mes').value;
    if (!mes) return;
    const t = totales(mes);
    const prev = totales(mesAnterior(mes));
    const nPrev = MESES[Number(mesAnterior(mes).slice(5, 7)) - 1];

    $('#res-mes-kpis').replaceChildren(
      kpi({ titulo: 'Soja ingresada', valor: fmt.toneladas(t.sojaKg), delta: variacion(t.sojaKg, prev.sojaKg), sub: `${camiones(t.camionesSoja)}`, nombreMesPrevio: nPrev }),
      kpi({ titulo: 'Aceite producido', valor: fmt.litros(t.aceiteProd), delta: variacion(t.aceiteProd, prev.aceiteProd), nombreMesPrevio: nPrev, color: 'var(--color-viz-producido)' }),
      kpi({ titulo: 'Aceite retirado', valor: fmt.kg(t.aceiteDespKg), delta: variacion(t.aceiteDespKg, prev.aceiteDespKg), sub: `${camiones(t.despAce.length)}`, nombreMesPrevio: nPrev, color: 'var(--color-viz-despachado)' }),
      kpi({ titulo: 'Expeller producido', valor: fmt.toneladas(t.expProd), delta: variacion(t.expProd, prev.expProd), nombreMesPrevio: nPrev, color: 'var(--color-viz-producido)' }),
      kpi({ titulo: 'Expeller despachado', valor: fmt.toneladas(t.expDesp), delta: variacion(t.expDesp, prev.expDesp), sub: `${camiones(t.despExp.length)}`, nombreMesPrevio: nPrev, color: 'var(--color-viz-despachado)' }),
      kpi({ titulo: 'Camiones entrada / salida', valor: `${t.camionesIn} / ${t.camionesOut}`, sub: 'ingresos / expeller despachado y aceite retirado' }),
    );
    icons.render($('#res-mes-kpis'));

    const dias = diasDelMes(mes);
    const porDia = dias.map((d) => totales(d));
    const categorias = dias.map((d) => ({ etiqueta: d.slice(8, 10), titulo: capitalizar(tituloDia(d)) }));
    const abrirDia = (i) => verDia(dias[i]);
    SoyaCore.graficos.columnas($('#res-graf-soja'), {
      titulo: 'Soja ingresada por día', categorias, unidad: 'kg', alSeleccionar: abrirDia,
      series: [{ nombre: 'Soja ingresada', color: 'var(--color-viz-soja)', valores: porDia.map((x) => x.sojaKg) }],
    });
    // El aceite producido va en litros y el retirado en kg de balanza: no se mezclan en un mismo gráfico.
    SoyaCore.graficos.columnas($('#res-graf-aceite'), {
      titulo: 'Aceite producido por día', categorias, unidad: 'L', alSeleccionar: abrirDia,
      series: [{ nombre: 'Aceite producido', color: 'var(--color-viz-producido)', valores: porDia.map((x) => x.aceiteProd) }],
    });
    SoyaCore.graficos.columnas($('#res-graf-expeller'), {
      titulo: 'Expeller producido y despachado por día', categorias, unidad: 'kg', alSeleccionar: abrirDia,
      series: [
        { nombre: 'Producido', color: 'var(--color-viz-producido)', valores: porDia.map((x) => x.expProd) },
        { nombre: 'Despachado', color: 'var(--color-viz-despachado)', valores: porDia.map((x) => x.expDesp) },
      ],
    });

    // Tabla: solo los días con algún movimiento, el más reciente arriba
    const filas = dias.map((d, i) => ({ d, x: porDia[i] }))
      .filter(({ x }) => x.ingresos.length || x.produccion.length || x.despExp.length || x.despAce.length || x.secadora.length)
      .reverse()
      .map(({ d, x }) => {
        const boton = el('button', { className: 'link-btn text-left', text: capitalizar(tituloDia(d).replace(/ de \d{4}$/, '')), attrs: { type: 'button' } });
        boton.addEventListener('click', () => verDia(d));
        const n = (v) => (v ? fmt.entero(v) : '-');
        return el('tr', null, [
          el('td', null, [boton]),
          el('td', { className: 'num', text: n(x.sojaKg) }),
          el('td', { className: 'num text-brand-300', text: n(x.aceiteProd) }),
          el('td', { className: 'num text-purple-300', text: n(x.aceiteDespKg) }),
          el('td', { className: 'num', text: n(x.expProd) }),
          el('td', { className: 'num', text: n(x.expDesp) }),
          el('td', { className: 'num', text: fmt.porcentaje(x.humedad) }),
        ]);
      });
    if (!filas.length) filas.push(el('tr', null, [el('td', { className: 'empty', text: 'Sin movimientos en este mes.', attrs: { colspan: '7' } })]));
    $('#tbody-resumen').replaceChildren(...filas);
  }

  // ---------- Por día ----------
  function filasTabla(tbodyId, registros, columnas, vacio) {
    const filas = registros.map((r) => el('tr', null, columnas.map((c) => el('td', { className: c.className || '', text: c.valor(r) }))));
    if (!filas.length) filas.push(el('tr', null, [el('td', { className: 'empty', text: vacio, attrs: { colspan: String(columnas.length) } })]));
    $(tbodyId).replaceChildren(...filas);
  }

  function dibujarDia() {
    const dia = $('#resumen-dia').value || isoDia(new Date());
    const t = totales(dia);
    $('#res-dia-titulo').textContent = capitalizar(tituloDia(dia));

    $('#res-dia-kpis').replaceChildren(
      kpi({ titulo: 'Soja ingresada', valor: fmt.kg(t.sojaKg), sub: `${camiones(t.camionesSoja)} de soja` }),
      kpi({ titulo: 'Humedad de ingreso', valor: fmt.porcentaje(t.humedad), sub: t.camionesConHumedad ? `promedio de ${camiones(t.camionesConHumedad)} de soja` : t.humedad != null ? 'anotada en la secadora (datos anteriores)' : 'sin humedad cargada en Recepción' }),
      kpi({ titulo: 'Aceite producido', valor: fmt.litros(t.aceiteProd), sub: `${t.produccion.length} cierre${t.produccion.length === 1 ? '' : 's'} de turno`, color: 'var(--color-viz-producido)' }),
      kpi({ titulo: 'Aceite retirado', valor: fmt.kg(t.aceiteDespKg), sub: `${camiones(t.despAce.length)}`, color: 'var(--color-viz-despachado)' }),
      kpi({ titulo: 'Expeller producido', valor: fmt.kg(t.expProd), sub: 'según cierres de turno', color: 'var(--color-viz-producido)' }),
      kpi({ titulo: 'Expeller despachado', valor: fmt.kg(t.expDesp), sub: `${camiones(t.despExp.length)}`, color: 'var(--color-viz-despachado)' }),
    );

    const porHora = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
    // Los 3 turnos del día en orden, con los que faltan cargar marcados (solo en días de producción).
    const control = T.control(store.todos('produccion'));
    const resumenTurnos = control.resumenDia(dia);
    const AVISOS = { falta: 'Falta cargar', enCurso: 'Todavía no terminó', pendiente: 'Todavía no terminó' };
    const turnosDia = [];
    if (resumenTurnos.seEspera || resumenTurnos.registros.length) {
      resumenTurnos.turnos.forEach((x) => {
        if (x.registros.length) x.registros.slice().sort(porHora).forEach((r) => turnosDia.push(r));
        else if (AVISOS[x.estado]) turnosDia.push({ turno: x.turno.etiqueta, falta: AVISOS[x.estado] });
      });
    }
    const filasTurnos = turnosDia.map((r) => el('tr', { className: r.falta === 'Falta cargar' ? 'text-amber-300' : r.falta ? 'text-slate-500' : '' }, [
      el('td', { text: T.corto(r.turno) }),
      el('td', { className: r.falta ? 'font-semibold' : '', text: r.falta || (r.sinProduccion ? 'No se trabajó' : r.operador || 'Sin operador') }),
      el('td', { className: 'num', text: r.falta || r.sinProduccion ? '-' : `${fmt.entero(r.aceite)}${T.textoTanques(r.aceite) ? ' (' + T.textoTanques(r.aceite) + ')' : ''}` }),
      el('td', { className: 'num', text: r.falta || r.sinProduccion ? '-' : fmt.entero(r.expeller) }),
      el('td', { className: 'text-slate-500', text: r.falta ? '' : horaDe(r) }),
    ]));
    if (!filasTurnos.length) filasTurnos.push(el('tr', null, [el('td', { className: 'empty', text: 'No hubo producción este día.', attrs: { colspan: '5' } })]));
    $('#res-dia-turnos').replaceChildren(...filasTurnos);

    const movimientos = [
      ...t.ingresos.map((r) => ({ fecha: r.fecha, tipo: `Ingreso (${r.carga || 'Soja'})`, empresa: r.empresa, cantidad: SoyaCore.views.recepcion.enPlanta(r) ? (SoyaCore.views.recepcion.faltaBruto(r) ? `tara ${fmt.kg(r.tara)} (falta bruto)` : `bruto ${fmt.kg(r.bruto)} (falta tara)`) : fmt.kg(r.neto), humedad: SoyaCore.views.recepcion.tieneHumedad(r) ? fmt.porcentaje(r.humedad) : '' })),
      ...t.despExp.map((r) => ({ fecha: r.fecha, tipo: 'Despacho expeller', empresa: r.empresa, cantidad: fmt.kg(r.neto) })),
      ...t.despAce.map((r) => ({ fecha: r.fecha, tipo: 'Retiro de aceite', empresa: r.empresa, cantidad: fmt.kg(SoyaCore.views.despachoAceite.kgDe(r)) })),
    ].sort(porHora);
    filasTabla('#res-dia-camiones', movimientos, [
      { valor: horaDe }, { valor: (r) => r.tipo }, { valor: (r) => r.empresa, className: 'max-w-48 truncate' }, { valor: (r) => r.cantidad, className: 'num' },
      { valor: (r) => r.humedad || '', className: 'num' },
    ], 'No hubo camiones este día.');

    // 2.29: la Secadora salió del menú; su tabla se ve solo si hay tomas cargadas.
    $('#res-dia-secadora').closest('.glass-panel').hidden = !store.todos('secadora').length;
    filasTabla('#res-dia-secadora', t.secadora.slice().sort(porHora), [
      { valor: horaDe }, { valor: (r) => fmt.porcentaje(r.hCaliente), className: 'num' }, { valor: (r) => fmt.porcentaje(r.hFrio), className: 'num' },
    ], 'Sin tomas de la secadora este día.');

    filasTabla('#res-dia-mant', t.mantenimiento.slice().sort(porHora), [
      { valor: horaDe }, { valor: (r) => SoyaCore.planta.nombreDe(r), className: 'max-w-64 truncate' }, { valor: (r) => r.tarea, className: 'max-w-56 truncate' },
      { valor: (r) => SoyaCore.views.mantenimiento.quedoTexto(r) },
    ], 'Sin mantenimientos este día.');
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
