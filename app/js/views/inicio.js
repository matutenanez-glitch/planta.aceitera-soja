/*
 * Vista: Inicio (2.29). Lo primero que se ve al abrir la app: cómo está todo hoy,
 * de un vistazo, con un botón para ir a cada pantalla.
 *   - Silo 1: cuánto tiene y si ya se puede secar.
 *   - Camiones: los que están en planta y la soja que entró hoy.
 *   - Turnos: el aceite de hoy y los turnos que faltan cargar.
 *   - Mantenimiento: cómo va el que está en curso y lo que quedó pendiente.
 *   - Stock: los repuestos para reponer.
 * No guarda nada: solo lee lo que cargan las otras pantallas.
 */
(function (SoyaCore) {
  'use strict';

  const { $, el, fmt, hoy } = SoyaCore.ui;
  const { store, turnos: T } = SoyaCore;
  const v = () => SoyaCore.views;
  const icono = (nombre, clase) => el('i', { attrs: { 'data-lucide': nombre }, className: clase || 'h-4 w-4' });
  const plural = (n, uno, varios) => `${fmt.entero(n)} ${n === 1 ? uno : varios}`;

  /** Encabezado de una tarjeta, su número grande, el detalle y el botón para ir a la pantalla. */
  function tarjeta({ icon, color, titulo, numero, sub, alerta, detalle, ir, irTexto }) {
    return [
      el('div', { className: 'flex flex-wrap items-start justify-between gap-2' }, [
        el('h3', { className: 'flex items-center gap-2 font-semibold text-slate-200' }, [icono(icon, `h-4 w-4 ${color}`), el('span', { text: titulo })]),
        alerta ? el('span', { className: 'chip ' + alerta.clase, text: alerta.texto }) : null,
      ]),
      el('p', { className: 'mt-3 text-3xl font-black text-white tabular-nums', attrs: { 'data-numero': '' }, text: numero }),
      el('p', { className: 'text-xs text-slate-400', text: sub }),
      detalle && detalle.length ? el('ul', { className: 'mt-3 space-y-1 text-xs text-slate-300' }, detalle.map((d) => el('li', { className: 'flex items-start gap-1.5' }, [el('span', { className: 'mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-500' }), el('span', { text: d })]))) : null,
      el('button', { className: 'btn-sm mt-4', attrs: { type: 'button', 'data-ir': ir } }, [el('span', { text: irTexto }), icono('arrow-right', 'h-3.5 w-3.5')]),
    ].filter(Boolean);
  }

  function silo() {
    const s = v().silo;
    const est = s.estado();
    const caja = $('#ini-silo');
    caja.replaceChildren(...[
      el('div', { className: 'flex items-start justify-between gap-3' }, [
        el('h3', { className: 'flex items-center gap-2 font-semibold text-slate-200' }, [icono('cylinder', 'h-4 w-4 text-brand-400'), el('span', { text: SoyaCore.config.silo.nombre })]),
        el('span', { className: 'chip ' + est.clase, attrs: { 'data-silo-estado': '' }, text: est.texto }),
      ]),
      el('div', { className: 'mt-4 flex items-center gap-5' }, [
        s.dibujo(est, 'h-48 w-auto shrink-0'),
        el('div', { className: 'space-y-2' }, [
          el('p', { className: 'text-4xl font-black text-white tabular-nums', attrs: { 'data-numero': '' }, text: est.porcentaje == null ? fmt.toneladas(est.kg) : `${fmt.entero(est.porcentaje)}%` }),
          el('p', { className: 'text-sm text-slate-300 tabular-nums', text: est.capacidad ? `${fmt.toneladas(est.kg)} de ${fmt.toneladas(est.capacidad)}` : 'Falta cargar la capacidad' }),
          el('p', { className: 'text-xs text-slate-400', text: `Se puede secar desde el ${fmt.entero(est.umbral)}%` }),
          est.secadoraHoy.descargas ? el('p', { className: 'text-xs text-orange-300', text: `Directo a la secadora hoy: ${fmt.toneladas(est.secadoraHoy.kg)}` }) : null,
        ]),
      ]),
      est.entradas.length ? el('div', { className: 'mt-5' }, [
        el('p', { className: 'mb-1.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase', text: 'Últimas descargas en el silo' }),
        el('ul', { className: 'divide-y divide-slate-800 rounded-xl border border-slate-800' }, est.entradas.slice(0, 4).map((c) => el('li', { className: 'flex items-center justify-between gap-3 px-3 py-1.5 text-xs' }, [
          el('span', { className: 'min-w-0 truncate text-slate-300', text: `${s.momentoDe(c).slice(11, 16)} · ${c.empresa || '-'}` }),
          el('b', { className: 'shrink-0 text-brand-300 tabular-nums', text: fmt.kg(c.neto) }),
        ]))),
      ]) : null,
      el('button', { className: 'btn-sm mt-4', attrs: { type: 'button', 'data-ir': 'silo' } }, [el('span', { text: 'Ver el silo' }), icono('arrow-right', 'h-3.5 w-3.5')]),
    ].filter(Boolean));
  }

  function camiones() {
    const rec = v().recepcion;
    const ingresos = store.todos('ingresos');
    const deHoy = ingresos.filter((c) => String(c.fecha).startsWith(hoy()) && rec.esSoja(c) && !rec.enPlanta(c));
    const kgHoy = deHoy.reduce((s, c) => s + (Number(c.neto) || 0), 0);
    // Camiones en planta: fichas abiertas (con algún viaje sin un peso, o sin "Terminar").
    const fichas = new Map();
    ingresos.forEach((c) => { const f = rec.fichaDe(c); if (!fichas.has(f)) fichas.set(f, []); fichas.get(f).push(c); });
    const abiertas = [...fichas.values()].map((vs) => vs.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))))
      .filter((vs) => (vs.some((x) => x.ficha) ? !vs[vs.length - 1].terminado : vs.some(rec.enPlanta)));
    $('#ini-camiones').replaceChildren(...tarjeta({
      icon: 'truck', color: 'text-sky-400', titulo: 'Camiones',
      numero: plural(abiertas.length, 'en planta', 'en planta'),
      sub: `Hoy entraron ${fmt.toneladas(kgHoy)} de soja en ${plural(deHoy.length, 'viaje', 'viajes')}.`,
      alerta: abiertas.length ? { clase: 'chip-sin border-sky-400/50 text-sky-300', texto: 'en balanza' } : null,
      detalle: abiertas.slice(0, 4).map((vs) => {
        const ult = vs[vs.length - 1];
        const falta = vs.find(rec.enPlanta);
        return `${ult.empresa || '-'}${ult.patente ? ` · ${ult.patente}` : ''} · ${falta ? (rec.faltaBruto(falta) ? 'falta el bruto' : 'falta la tara') : `${plural(vs.length, 'viaje', 'viajes')}, falta terminar`}`;
      }),
      ir: 'recepcion', irTexto: 'Ir a Recepción',
    }));
  }

  function turnosHoy() {
    const control = T.control(store.todos('produccion'));
    const dia = control.resumenDia(control.hoy);
    const atras = control.diasConFaltantes(T.sumarDias(control.hoy, -6), control.hoy);
    const faltan = atras.reduce((n, d) => n + d.faltan.length, 0);
    $('#ini-turnos').replaceChildren(...tarjeta({
      icon: 'droplet', color: 'text-amber-300', titulo: 'Aceite de hoy',
      numero: `${fmt.entero(dia.total)} L`,
      sub: dia.seEspera ? `${plural(dia.cargados, 'turno cargado', 'turnos cargados')} de ${dia.turnos.length}${dia.porVenir ? ` · ${plural(dia.porVenir, 'por venir', 'por venir')}` : ''}` : 'Hoy no hay producción.',
      alerta: faltan ? { clase: 'chip-observaciones', texto: faltan === 1 ? 'falta 1 turno' : `faltan ${faltan} turnos` } : null,
      detalle: atras.slice(0, 3).map((d) => `${d.dia === control.hoy ? 'Hoy' : `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}`}: sin cargar ${d.faltan.map((x) => T.corto(x.turno.etiqueta)).join(', ')}`),
      ir: 'produccion', irTexto: 'Cargar un turno',
    }));
  }

  function mantenimiento() {
    const m = v().mantenimiento;
    const c = m.curso();
    const hechos = new Set(c.registros.map((r) => SoyaCore.planta.de(r)).filter(Boolean).map((e) => e.id));
    const total = SoyaCore.planta.lugares().reduce((s, l) => s + l.equipos.length, 0);
    const pendientes = [...c.pendientesAntes].filter((id) => !hechos.has(id));
    const ult = c.ultimo;
    const d = ult ? String(ult.fecha) : '';
    $('#ini-mantenimiento').replaceChildren(...tarjeta({
      icon: 'wrench', color: 'text-emerald-400', titulo: 'Mantenimiento',
      numero: `${fmt.entero(hechos.size)} de ${fmt.entero(total)}`,
      sub: c.registros.length ? 'equipos hechos en el mantenimiento en curso' : 'Todavía no se tildó nada en este mantenimiento.',
      alerta: pendientes.length ? { clase: 'chip-observaciones', texto: `${pendientes.length} pendiente${pendientes.length === 1 ? '' : 's'}` } : null,
      detalle: [
        ult ? `Último terminado: ${d.slice(8, 10)}/${d.slice(5, 7)} · ${(ult.hechos || []).length} de ${ult.total || total}` : 'Todavía no se terminó ningún mantenimiento.',
        ...pendientes.slice(0, 3).map((id) => { const e = SoyaCore.planta.buscar(id); return e ? `Pendiente: ${e.nombre} (${e.lugarNombre})` : null; }).filter(Boolean),
      ],
      ir: 'mantenimiento', irTexto: 'Ir a Mantenimientos',
    }));
  }

  function stock() {
    const st = v().stock;
    const hay = st.existencias();
    const reponer = store.todos('stock').map((i) => ({ i, h: hay.get(i.id) || 0 })).filter(({ i, h }) => st.estado(i, h) !== 'ok')
      .sort((a, b) => a.h - b.h);
    $('#ini-stock').replaceChildren(...tarjeta({
      icon: 'package', color: 'text-brand-400', titulo: 'Repuestos',
      numero: reponer.length ? plural(reponer.length, 'para reponer', 'para reponer') : 'Todo bien',
      sub: reponer.length ? 'Llegaron al mínimo o se terminaron.' : 'Ningún repuesto está por debajo del mínimo.',
      alerta: reponer.some(({ i, h }) => st.estado(i, h) === 'sin') ? { clase: 'chip-fuera', texto: 'sin stock' } : null,
      detalle: reponer.slice(0, 4).map(({ i, h }) => `${i.nombre}: ${st.cantidadTexto(h, i.unidad)}`),
      ir: 'stock', irTexto: 'Ir a Stock',
    }));
  }

  function dibujar() {
    silo();
    camiones();
    turnosHoy();
    mantenimiento();
    stock();
    SoyaCore.icons.render($('#view-inicio'));
  }

  SoyaCore.views = SoyaCore.views || {};
  SoyaCore.views.inicio = {
    init() {
      store.alCambiar(() => { if (!$('#view-inicio').hidden) dibujar(); });
    },
    refresh: dibujar,
  };
})(window.SoyaCore = window.SoyaCore || {});
