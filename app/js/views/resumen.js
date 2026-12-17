/*
 * Vista: Resumen por mes y por día.
 *
 * Por mes (2.30): una frase con lo principal, los totales en lista (con la
 * variación contra el mes anterior, o contra los mismos días si el mes está en
 * curso), el calendario del mes (tocando un día se abre su detalle), los
 * gráficos por día y la tabla, plegada.
 * Por día: una frase, los totales, los 3 turnos, los camiones en orden de hora
 * y el mantenimiento.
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
  // En las frases, el número y su unidad no se separan en dos renglones.
  const junto = (texto) => String(texto).replace(/ /g, '\u00a0');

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

  // ---------- Totales en lista (2.30: en vez de 6 recuadros iguales) ----------
  function variacion(actual, previo) {
    if (!(previo > 0)) return null;
    return ((actual - previo) / previo) * 100;
  }

  /** Una fila de la lista de totales: nombre, número grande, detalle chico y, si hay, la variación. */
  function total({ titulo, valor, detalle, delta, contra, muestra }) {
    const fila = [el('dd', { className: 'valor', text: valor })];
    if (delta != null) {
      const igual = Math.abs(delta) < 0.5;
      const texto = igual ? 'igual' : `${delta > 0 ? '+' : '−'}${fmt.entero(Math.abs(delta))} %`;
      const explicacion = igual ? `Igual que ${contra}` : `${fmt.entero(Math.abs(delta))} % ${delta > 0 ? 'más' : 'menos'} que ${contra}`;
      fila.push(el('dd', { className: 'variacion ' + (igual ? '' : delta > 0 ? 'sube' : 'baja'), text: texto, attrs: { title: explicacion, 'aria-label': explicacion } }));
    }
    return el('div', null, [
      el('dt', null, [muestra ? el('span', { className: `muestra muestra-${muestra}`, attrs: { 'aria-hidden': 'true' } }) : null, el('span', { text: titulo })]),
      el('div', { className: 'flex items-baseline justify-between gap-3' }, fila),
      detalle ? el('dd', { className: 'detalle', text: detalle }) : null,
    ]);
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

  /** Calendario del mes: el fondo de cada día es más fuerte cuanta más soja entró; la barra naranja es el aceite. */
  function dibujarCalendario(mes, dias, porDia) {
    const hoy = isoDia(new Date());
    const datos = new Map(dias.map((d, i) => [d, porDia[i]]));
    const maxSoja = Math.max(0, ...porDia.map((x) => x.sojaKg));
    const maxAceite = Math.max(0, ...porDia.map((x) => x.aceiteProd));
    const celdas = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map((d) => el('div', { className: 'cal-cabeza', text: d, attrs: { 'aria-hidden': 'true' } }));
    const todos = todosLosDias(mes);
    const corrimiento = (fechaDia(todos[0]).getDay() + 6) % 7; // la semana empieza el lunes
    for (let i = 0; i < corrimiento; i++) celdas.push(el('div', { attrs: { 'aria-hidden': 'true' } }));
    todos.forEach((d) => {
      const numero = el('span', { className: 'num-dia', text: String(Number(d.slice(8, 10))) });
      const x = datos.get(d);
      if (!x) { celdas.push(el('div', { className: 'cal-dia cal-futuro', attrs: { 'aria-hidden': 'true' } }, [numero])); return; }
      const nivel = x.sojaKg > 0 && maxSoja > 0 ? Math.max(1, Math.ceil((x.sojaKg / maxSoja) * 5)) : 0;
      const hijos = [numero];
      if (x.sojaKg > 0) hijos.push(el('span', { className: 'soja', text: fmt.toneladas(x.sojaKg) }));
      if (x.aceiteProd > 0) {
        hijos.push(el('span', { className: 'aceite', text: fmt.litros(x.aceiteProd) }));
        const barra = el('span', { className: 'barra', attrs: { 'aria-hidden': 'true' } });
        barra.style.width = `${Math.max(4, (x.aceiteProd / maxAceite) * 100)}%`;
        hijos.push(barra);
      }
      const partes = [x.sojaKg > 0 ? `${fmt.kg(x.sojaKg)} de soja` : '', x.aceiteProd > 0 ? `${fmt.litros(x.aceiteProd)} de aceite` : ''].filter(Boolean);
      const boton = el('button', {
        className: `cal-dia cal-n${nivel}${d === hoy ? ' cal-hoy' : ''}${huboAlgo(x) ? '' : ' cal-quieto'}`,
        attrs: { type: 'button', 'data-dia': d, 'aria-label': `${capitalizar(tituloDia(d))}: ${partes.length ? partes.join(', ') : 'sin soja ni aceite'}` },
      }, hijos);
      boton.addEventListener('click', () => verDia(d));
      celdas.push(boton);
    });
    $('#res-calendario').replaceChildren(...celdas);
  }

  /** Frase de arriba: lo más importante del mes contado en una línea. */
  function fraseMes(mes, t, enCurso) {
    const nombre = MESES[Number(mes.slice(5, 7)) - 1];
    if (!t.ingresos.length && !t.produccion.length && !t.despExp.length && !t.despAce.length) return `Todavía no hay movimientos cargados en ${nombre}.`;
    const partes = [];
    partes.push(t.camionesSoja ? `entraron ${junto(fmt.toneladas(t.sojaKg))} de soja en ${junto(camiones(t.camionesSoja))}` : 'no entró soja');
    partes.push(t.aceiteProd > 0 ? `se produjeron ${junto(fmt.litros(t.aceiteProd))} de aceite y ${junto(fmt.toneladas(t.expProd))} de expeller` : 'no hay producción cargada');
    return `${enCurso ? `En lo que va de ${nombre}` : `En ${nombre}`} ${partes.join(' y ')}.`;
  }

  function dibujarMes() {
    const mes = $('#resumen-mes').value;
    if (!mes) return;
    const hoy = isoDia(new Date());
    const enCurso = mes === hoy.slice(0, 7);
    const t = totales(mes);
    const dias = diasDelMes(mes);
    const porDia = dias.map((d) => totales(d));

    // Comparación: contra el mes anterior entero; si el mes está en curso, contra los mismos días del anterior.
    const anterior = mesAnterior(mes);
    const nombreAnterior = MESES[Number(anterior.slice(5, 7)) - 1];
    let prev = totales(anterior);
    let contra = nombreAnterior;
    if (enCurso) {
      const hasta = Number(hoy.slice(8, 10));
      const diasPrev = todosLosDias(anterior).slice(0, hasta);
      prev = sumarDias(diasPrev);
      contra = diasPrev.length > 1 ? `el 1 al ${diasPrev.length} de ${nombreAnterior}` : `el 1 de ${nombreAnterior}`;
    }

    $('#res-mes-titulo').textContent = capitalizar(nombreMes(mes));
    $('#res-mes-curso').hidden = !enCurso;
    $('#res-mes-frase').textContent = fraseMes(mes, t, enCurso);
    const hayComparacion = CAMPOS_SUMA.some((c) => prev[c] > 0);
    const kpis = $('#res-mes-kpis');
    kpis.replaceChildren(...[
      hayComparacion ? el('p', { className: 'col-span-full mb-1 text-xs text-slate-500', text: `Variación contra ${contra}` }) : null,
      total({ titulo: 'Soja ingresada', valor: fmt.toneladas(t.sojaKg), detalle: camiones(t.camionesSoja), delta: variacion(t.sojaKg, prev.sojaKg), contra, muestra: 'soja' }),
      total({ titulo: 'Aceite producido', valor: fmt.litros(t.aceiteProd), detalle: t.aceiteProd > 0 ? `≈ ${fmt.decimal1(t.aceiteProd / SoyaCore.config.litrosPorTanque)} tanques` : '', delta: variacion(t.aceiteProd, prev.aceiteProd), contra, muestra: 'producido' }),
      total({ titulo: 'Aceite retirado', valor: fmt.kg(t.aceiteDespKg), detalle: camiones(t.despAce.length), delta: variacion(t.aceiteDespKg, prev.aceiteDespKg), contra, muestra: 'despachado' }),
      total({ titulo: 'Expeller producido', valor: fmt.toneladas(t.expProd), delta: variacion(t.expProd, prev.expProd), contra, muestra: 'producido' }),
      total({ titulo: 'Expeller despachado', valor: fmt.toneladas(t.expDesp), detalle: camiones(t.despExp.length), delta: variacion(t.expDesp, prev.expDesp), contra, muestra: 'despachado' }),
      total({ titulo: 'Humedad de ingreso', valor: fmt.porcentaje(t.humedad), detalle: t.camionesConHumedad ? `promedio de ${camiones(t.camionesConHumedad)}` : t.humedad != null ? 'anotada en la secadora' : 'sin humedad cargada' }),
    ].filter(Boolean));

    dibujarCalendario(mes, dias, porDia);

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

    // Tabla (plegada): solo los días con algún movimiento, el más reciente arriba
    const filas = dias.map((d, i) => ({ d, x: porDia[i] }))
      .filter(({ x }) => huboAlgo(x))
      .reverse()
      .map(({ d, x }) => {
        const boton = el('button', { className: 'dia-btn', text: capitalizar(tituloDia(d).replace(/ de \d{4}$/, '')), attrs: { type: 'button' } });
        boton.addEventListener('click', () => verDia(d));
        const n = (v) => (v ? fmt.entero(v) : '-');
        return el('tr', null, [
          el('td', null, [boton]),
          el('td', { className: 'num', text: n(x.sojaKg) }),
          el('td', { className: 'num', text: n(x.aceiteProd) }),
          el('td', { className: 'num', text: n(x.aceiteDespKg) }),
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

  function fraseDia(dia, t) {
    const hoy = isoDia(new Date());
    const nada = !t.ingresos.length && !t.produccion.length && !t.despExp.length && !t.despAce.length;
    if (nada) return dia > hoy ? 'Este día todavía no llegó.' : dia === hoy ? 'Todavía no se cargó nada hoy.' : 'No hay movimientos cargados este día.';
    const oraciones = [];
    if (t.camionesSoja) {
      const n = t.camionesSoja;
      oraciones.push(`${n === 1 ? 'Entró 1 camión' : `Entraron ${n} camiones`} de soja con ${junto(fmt.toneladas(t.sojaKg))}${t.humedad != null ? ` (${fmt.porcentaje(t.humedad)} de humedad promedio)` : ''}`);
    } else oraciones.push('No entró soja');
    oraciones[0] += t.aceiteProd > 0 ? ` y se produjeron ${junto(fmt.litros(t.aceiteProd))} de aceite y ${junto(fmt.toneladas(t.expProd))} de expeller.` : '.';
    const salidas = [];
    if (t.despExp.length) salidas.push(`${camiones(t.despExp.length)} con expeller`);
    if (t.despAce.length) salidas.push(`${camiones(t.despAce.length)} con aceite`);
    if (salidas.length) {
      const total = t.despExp.length + t.despAce.length;
      oraciones.push(`${total === 1 ? 'Salió' : 'Salieron'} ${salidas.join(' y ')}.`);
    }
    return oraciones.join(' ');
  }

  /** Los 3 turnos del día, en orden, uno al lado del otro. */
  function dibujarTurnos(dia) {
    const porHora = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
    const control = T.control(store.todos('produccion'));
    const r = control.resumenDia(dia);
    const caja = $('#res-dia-turnos');
    if (!r.seEspera && !r.registros.length) {
      caja.replaceChildren(el('p', { className: 'col-span-full py-2 text-sm text-slate-500', text: 'No hubo producción este día.' }));
      return;
    }
    const AVISOS = { falta: ['Falta cargar', 'turno-falta'], enCurso: ['Todavía no terminó', 'turno-espera'], pendiente: ['Todavía no empezó', 'turno-espera'], noSeEspera: ['Sin producción', 'turno-espera'] };
    caja.replaceChildren(...r.turnos.map((x) => {
      const cabeza = el('div', { className: 'flex items-baseline justify-between gap-2' }, [
        el('span', { className: 'text-sm font-semibold text-slate-200', text: x.turno.nombre }),
        el('span', { className: 'text-xs text-slate-500 tabular-nums', text: x.turno.desde != null ? `${x.turno.desde} a ${x.turno.hasta} h` : '' }),
      ]);
      if (!x.registros.length) {
        const [texto, clase] = AVISOS[x.estado] || ['Sin datos', 'turno-espera'];
        return el('div', { className: `turno-resumen ${clase}` }, [cabeza, el('p', { className: 'mt-3 text-sm font-medium', text: texto })]);
      }
      const regs = x.registros.slice().sort(porHora);
      const trabajados = regs.filter((y) => !y.sinProduccion);
      const operadores = [...new Set(regs.map((y) => y.operador).filter(Boolean))].join(', ') || 'Sin operador';
      if (!trabajados.length) {
        return el('div', { className: 'turno-resumen turno-espera' }, [cabeza, el('p', { className: 'mt-3 text-sm font-medium', text: 'No se trabajó' }), el('p', { className: 'mt-1 truncate text-xs text-slate-500', text: operadores })]);
      }
      const aceite = trabajados.reduce((s, y) => s + (Number(y.aceite) || 0), 0);
      const expeller = trabajados.reduce((s, y) => s + (Number(y.expeller) || 0), 0);
      const tanques = T.textoTanques(aceite);
      return el('div', { className: 'turno-resumen turno-ok' }, [
        cabeza,
        el('p', { className: 'mt-1 truncate text-xs text-slate-400', text: operadores, attrs: { title: operadores } }),
        el('p', { className: 'mt-3 text-xl font-semibold text-white tabular-nums', text: fmt.litros(aceite) }),
        el('p', { className: 'text-xs text-slate-500', text: `de aceite${tanques ? ` (${tanques})` : ''}` }),
        el('p', { className: 'mt-2 text-sm font-medium text-slate-300 tabular-nums', text: `${fmt.kg(expeller)} de expeller` }),
        el('p', { className: 'mt-auto pt-2 text-xs text-slate-500', text: `Cargado a las ${horaDe(regs[regs.length - 1])}` }),
      ]);
    }));
  }

  /** Los camiones del día en orden de hora: los que entran y los que salen. */
  function dibujarCamiones(t) {
    const rec = SoyaCore.views.recepcion;
    const items = [
      ...t.ingresos.map((r) => {
        const soja = esSoja(r);
        const enPlanta = rec.enPlanta(r);
        return {
          fecha: r.fecha, clase: soja ? 'lt-entra' : 'lt-otra', que: soja ? 'Ingreso de soja' : `Ingreso de ${(r.carga || '').toLowerCase() || 'otra carga'}`, empresa: r.empresa,
          cuanto: enPlanta ? (rec.faltaBruto(r) ? 'falta el bruto' : 'falta la tara') : fmt.kg(r.neto), pendiente: enPlanta,
          extra: rec.tieneHumedad(r) ? `${fmt.porcentaje(r.humedad)} de humedad` : '',
        };
      }),
      ...t.despExp.map((r) => ({ fecha: r.fecha, clase: 'lt-sale', que: 'Despacho de expeller', empresa: r.empresa, cuanto: fmt.kg(r.neto) })),
      ...t.despAce.map((r) => ({ fecha: r.fecha, clase: 'lt-sale', que: 'Retiro de aceite', empresa: r.empresa, cuanto: fmt.kg(SoyaCore.views.despachoAceite.kgDe(r)) })),
    ].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const lista = items.map((x) => el('li', null, [
      el('span', { className: 'lt-hora', text: horaDe(x) }),
      el('div', { className: 'min-w-0' }, [
        el('p', { className: 'flex items-center gap-2 text-sm font-medium text-slate-200' }, [el('span', { className: `lt-punto ${x.clase}`, attrs: { 'aria-hidden': 'true' } }), el('span', { className: 'truncate', text: x.que })]),
        el('p', { className: 'mt-0.5 truncate pl-4 text-xs text-slate-500', text: x.empresa || 'Sin empresa' }),
      ]),
      el('div', { className: 'text-right' }, [
        el('p', { className: 'text-sm font-semibold tabular-nums ' + (x.pendiente ? 'text-amber-300' : 'text-slate-100'), text: x.cuanto }),
        x.extra ? el('p', { className: 'mt-0.5 text-xs text-slate-500 tabular-nums', text: x.extra }) : null,
      ]),
    ]));
    if (!lista.length) lista.push(el('li', { className: 'lt-vacio', text: 'No hubo camiones este día.' }));
    $('#res-dia-camiones').replaceChildren(...lista);
  }

  function dibujarDia() {
    const dia = $('#resumen-dia').value || isoDia(new Date());
    const t = totales(dia);
    $('#res-dia-titulo').textContent = capitalizar(tituloDia(dia));
    $('#res-dia-frase').textContent = fraseDia(dia, t);

    $('#res-dia-kpis').replaceChildren(
      total({ titulo: 'Soja ingresada', valor: fmt.kg(t.sojaKg), detalle: `${camiones(t.camionesSoja)} de soja`, muestra: 'soja' }),
      total({ titulo: 'Humedad de ingreso', valor: fmt.porcentaje(t.humedad), detalle: t.camionesConHumedad ? `promedio de ${camiones(t.camionesConHumedad)}` : t.humedad != null ? 'anotada en la secadora (datos anteriores)' : 'sin humedad cargada en Recepción' }),
      total({ titulo: 'Aceite producido', valor: fmt.litros(t.aceiteProd), detalle: `${t.produccion.length} cierre${t.produccion.length === 1 ? '' : 's'} de turno`, muestra: 'producido' }),
      total({ titulo: 'Aceite retirado', valor: fmt.kg(t.aceiteDespKg), detalle: camiones(t.despAce.length), muestra: 'despachado' }),
      total({ titulo: 'Expeller producido', valor: fmt.kg(t.expProd), detalle: 'según los cierres de turno', muestra: 'producido' }),
      total({ titulo: 'Expeller despachado', valor: fmt.kg(t.expDesp), detalle: camiones(t.despExp.length), muestra: 'despachado' }),
    );

    dibujarTurnos(dia);
    dibujarCamiones(t);

    const porHora = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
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
