/*
 * Vista: Silo 1 (2.29). Cuánto se va llenando con cada camión de soja.
 *
 * Cómo anda la soja en la planta (lo explicó el dueño el 16/12): los camiones
 * descargan casi siempre en el Silo 1; si llegan mientras la secadora está secando,
 * descargan directo en la secadora (por la fosa). Cuando el Silo 1 llega a más o
 * menos el 60%, se empieza a secar: el silo se vacía en la secadora, de ahí la soja
 * pasa al Silo 2 (se ventila y enfría) y después al Silo 3, que alimenta la producción.
 * Acá se sigue el Silo 1 y lo que va directo a la secadora.
 *
 * - Cada viaje de soja guarda `destino`: 'silo1' o 'secadora' (lo elige Recepción).
 *   Los viajes de antes de la 2.29 no tienen destino y no cuentan.
 * - Colección `silo`:
 *     { tipo: 'config', capacidad (kg), umbral (%) }  → vale el último
 *     { tipo: 'nivel', quedan (kg), motivo: 'vaciado' | 'ajuste', nota }
 *   Nivel del silo = lo que quedó en el último "nivel" + lo que entró después.
 *   Sin ninguno, cuenta todo lo que entró desde que se usa la 2.29.
 */
(function (SoyaCore) {
  'use strict';

  const { $, el, fmt, hoy, ahora, toast } = SoyaCore.ui;
  const store = SoyaCore.store;
  const cfg = SoyaCore.config.silo;
  const rec = () => SoyaCore.views.recepcion;

  const porFecha = (a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.id).localeCompare(String(b.id));
  /** Cuándo quedó completo el viaje (la última pesada). */
  const momentoDe = (c) => [c.fecha, c.fechaTara, c.fechaBruto].filter(Boolean).map(String).sort().pop() || '';
  const completo = (c) => !rec().enPlanta(c);
  const alSilo = (c) => c.destino === 'silo1' && rec().esSoja(c) && completo(c);
  const aSecadora = (c) => c.destino === 'secadora' && rec().esSoja(c) && completo(c);
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const cuando = (f) => {
    const s = String(f);
    if (s.slice(0, 10) === hoy()) return `hoy ${s.slice(11, 16)}`;
    const d = new Date(`${s.slice(0, 10)}T12:00:00`);
    return `${DIAS[d.getDay()]} ${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;
  };
  const toneladas = (kg) => fmt.toneladas(kg);

  // ---------- Cálculo ----------
  function config() {
    const c = store.todos('silo').filter((r) => r.tipo === 'config').sort(porFecha).pop();
    const capacidad = c && Number(c.capacidad) > 0 ? Number(c.capacidad) : null;
    const umbral = c && Number(c.umbral) > 0 && Number(c.umbral) <= 100 ? Number(c.umbral) : cfg.umbralSecar;
    return { capacidad, umbral };
  }
  const ultimoNivel = () => store.todos('silo').filter((r) => r.tipo === 'nivel').sort(porFecha).pop() || null;

  /** Cómo está el silo ahora. */
  function estado() {
    const { capacidad, umbral } = config();
    const nivel = ultimoNivel();
    const desde = nivel ? String(nivel.fecha) : '';
    // Después del vaciado o la corrección; en el mismo minuto, si se completó después (ms).
    const despues = (c) => momentoDe(c) > desde || (nivel && momentoDe(c) === desde && (Number(c.modificado) || 0) > (Number(nivel.modificado) || 0));
    const ingresos = store.todos('ingresos');
    const entradas = ingresos.filter((c) => alSilo(c) && despues(c))
      .sort((a, b) => momentoDe(b).localeCompare(momentoDe(a)));
    const kg = Math.max(0, (nivel ? Number(nivel.quedan) || 0 : 0) + entradas.reduce((s, c) => s + (Number(c.neto) || 0), 0));
    const porcentaje = capacidad ? (kg / capacidad) * 100 : null;
    const secHoy = ingresos.filter((c) => aSecadora(c) && momentoDe(c).startsWith(hoy()));
    let texto;
    let clase;
    if (porcentaje == null) { texto = kg ? 'Falta cargar la capacidad del silo' : 'Sin soja cargada'; clase = 'chip-sin'; }
    else if (porcentaje >= 95) { texto = 'Lleno'; clase = 'chip-fuera'; }
    else if (porcentaje >= umbral) { texto = `Listo para secar (pasó el ${fmt.entero(umbral)}%)`; clase = 'chip-observaciones'; }
    else if (kg > 0) { texto = 'Llenándose'; clase = 'chip-operativo'; }
    else { texto = 'Vacío'; clase = 'chip-sin'; }
    return {
      kg, capacidad, umbral, porcentaje, nivel, entradas, texto, clase,
      paraSecar: porcentaje != null && porcentaje >= umbral,
      lleno: porcentaje != null && porcentaje >= 95,
      secadoraHoy: { kg: secHoy.reduce((s, c) => s + (Number(c.neto) || 0), 0), descargas: secHoy.length },
    };
  }

  // ---------- Dibujos ----------
  const SVG = 'http://www.w3.org/2000/svg';
  let clips = 0;
  function svg(tag, attrs) {
    const n = document.createElementNS(SVG, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
    return n;
  }

  /** El silo dibujado: techo, cuerpo y tolva, lleno hasta su porcentaje, con la marca de "secar". */
  /**
   * Dibujo del silo (2.31, como los de la planta): techo cónico, cuerpo de chapa
   * ondulada, tolva abajo y patas con riostras. Se llena desde la boca de la tolva
   * hasta arriba del cuerpo; la línea celeste punteada es el % para empezar a secar.
   */
  function dibujo(est, clase) {
    const id = `silo-forma-${++clips}`;
    // Lo que se puede llenar: cuerpo + tolva
    const interior = 'M18 56 L122 56 L122 150 L77 184 L63 184 L18 150 Z';
    const ARRIBA = 56; const ABAJO = 184; // alto que se llena: de la boca de la tolva al techo
    const s = svg('svg', { viewBox: '0 0 140 230', class: clase || 'h-56 w-auto', role: 'img', 'aria-label': `${cfg.nombre}: ${est.porcentaje != null ? fmt.entero(est.porcentaje) + '%' : toneladas(est.kg)}` });
    const defs = svg('defs');
    const cp = svg('clipPath', { id });
    cp.appendChild(svg('path', { d: interior }));
    defs.appendChild(cp);
    s.appendChild(defs);
    const linea = (x1, y1, x2, y2, clase2, ancho) => svg('line', { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2), class: clase2, 'stroke-width': String(ancho || 1.5) });

    // Patas y riostras (detrás de la tolva)
    [linea(22, 150, 22, 222, 'stroke-slate-500', 3), linea(118, 150, 118, 222, 'stroke-slate-500', 3),
      linea(46, 168, 46, 222, 'stroke-slate-600', 2), linea(94, 168, 94, 222, 'stroke-slate-600', 2),
      linea(22, 196, 46, 220, 'stroke-slate-600', 1.2), linea(46, 196, 22, 220, 'stroke-slate-600', 1.2),
      linea(94, 196, 118, 220, 'stroke-slate-600', 1.2), linea(118, 196, 94, 220, 'stroke-slate-600', 1.2),
      linea(22, 196, 118, 196, 'stroke-slate-600', 1.2), linea(8, 223, 132, 223, 'stroke-slate-500', 1.5)].forEach((l) => s.appendChild(l));

    // Fondo, lleno y chapa ondulada (todo recortado por la forma del silo)
    s.appendChild(svg('path', { d: interior, class: 'fill-slate-900' }));
    const pct = est.porcentaje == null ? 0 : Math.min(100, Math.max(0, est.porcentaje));
    const y = ABAJO - ((ABAJO - ARRIBA) * pct) / 100;
    s.appendChild(svg('rect', { x: '0', y: String(y), width: '140', height: String(230 - y), 'clip-path': `url(#${id})`, class: est.lleno ? 'fill-red-500/70' : est.paraSecar ? 'fill-emerald-500/80' : 'fill-brand-500/80', 'data-silo-lleno': '' }));
    const chapa = svg('g', { 'clip-path': `url(#${id})`, class: 'stroke-slate-500/40', 'aria-hidden': 'true' });
    for (let yy = ARRIBA + 7; yy < 150; yy += 7) chapa.appendChild(linea(18, yy, 122, yy, '', 1));
    [44, 70, 96].forEach((x) => chapa.appendChild(linea(x, ARRIBA, x, 150, '', 0.8)));
    s.appendChild(chapa);
    // Marca del % para empezar a secar
    const yu = ABAJO - ((ABAJO - ARRIBA) * est.umbral) / 100;
    s.appendChild(linea(10, yu, 130, yu, 'stroke-sky-400', 1.5)).setAttribute('stroke-dasharray', '4 3');

    // Contornos: cuerpo y tolva, techo cónico con su tapa y la boca de descarga
    s.appendChild(svg('path', { d: interior, fill: 'none', class: 'stroke-slate-400', 'stroke-width': '2.5', 'stroke-linejoin': 'round' }));
    s.appendChild(linea(18, 150, 122, 150, 'stroke-slate-400', 1.5));
    s.appendChild(svg('path', { d: 'M12 57 L70 24 L128 57 Z', class: 'fill-slate-800 stroke-slate-400', 'stroke-width': '2.5', 'stroke-linejoin': 'round' }));
    [[70, 24, 34, 57], [70, 24, 52, 57], [70, 24, 88, 57], [70, 24, 106, 57]].forEach(([a, b, c, d]) => s.appendChild(linea(a, b, c, d, 'stroke-slate-500/70', 0.8)));
    s.appendChild(svg('rect', { x: '64', y: '16', width: '12', height: '9', rx: '1.5', class: 'fill-slate-800 stroke-slate-400', 'stroke-width': '2' }));
    s.appendChild(svg('rect', { x: '64', y: '184', width: '12', height: '8', class: 'fill-slate-800 stroke-slate-400', 'stroke-width': '2' }));
    return s;
  }

  /** Barra chica (Recepción): cuánto tiene el silo y la marca de "secar". */
  function barra(est) {
    const pct = est.porcentaje == null ? 0 : Math.min(100, est.porcentaje);
    const relleno = el('div', { className: 'h-full rounded-full ' + (est.lleno ? 'bg-red-500' : est.paraSecar ? 'bg-emerald-500' : 'bg-brand-500') });
    relleno.style.width = `${pct}%`;
    const marca = el('div', { className: 'absolute top-0 h-full w-0.5 bg-sky-300', attrs: { title: `${fmt.entero(est.umbral)}%: se puede empezar a secar` } });
    marca.style.left = `${est.umbral}%`;
    return el('div', { className: 'relative h-3 overflow-hidden rounded-full bg-slate-800', attrs: { 'aria-hidden': 'true' } }, [relleno, marca]);
  }

  const textoNivel = (est) => (est.capacidad
    ? `${toneladas(est.kg)} de ${toneladas(est.capacidad)} · ${fmt.entero(est.porcentaje)}%`
    : toneladas(est.kg));

  /** Resumen chico del silo, para Recepción y para Inicio. */
  function resumen(est) {
    return el('div', { className: 'space-y-1.5', attrs: { 'data-silo-resumen': '' } }, [
      el('div', { className: 'flex flex-wrap items-baseline justify-between gap-x-3 text-sm' }, [
        el('span', { className: 'flex items-center gap-1.5 font-semibold text-slate-200' }, [
          el('i', { attrs: { 'data-lucide': 'cylinder' }, className: 'h-4 w-4 text-brand-400' }),
          el('span', { text: cfg.nombre }),
        ]),
        el('span', { className: 'font-bold text-slate-100 tabular-nums', attrs: { 'data-silo-nivel': '' }, text: textoNivel(est) }),
      ]),
      barra(est),
      el('p', { className: 'flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400' }, [
        el('span', { className: 'chip ' + est.clase, attrs: { 'data-silo-estado': '' }, text: est.texto }),
        est.secadoraHoy.descargas ? el('span', { text: `Directo a la secadora hoy: ${toneladas(est.secadoraHoy.kg)}` }) : null,
      ]),
    ]);
  }

  // ---------- Pantalla ----------
  function dibujar() {
    const est = estado();
    $('#silo-dibujo').replaceChildren(dibujo(est, 'h-64 w-auto'));
    $('#silo-kg').textContent = toneladas(est.kg);
    $('#silo-porcentaje').textContent = est.porcentaje == null ? '-' : `${fmt.entero(est.porcentaje)}%`;
    $('#silo-capacidad').textContent = est.capacidad ? `de ${toneladas(est.capacidad)}` : 'capacidad sin cargar';
    $('#silo-estado').className = 'chip ' + est.clase;
    $('#silo-estado').textContent = est.texto;
    $('#silo-umbral').textContent = `${fmt.entero(est.umbral)}%`;
    $('#silo-sin-capacidad').hidden = !!est.capacidad;

    const n = est.nivel;
    $('#silo-desde').textContent = n
      ? `${n.motivo === 'vaciado' ? 'Desde que se vació' : 'Desde la corrección'} (${cuando(n.fecha)}${Number(n.quedan) > 0 ? `, quedaban ${toneladas(n.quedan)}` : ''})`
      : 'Desde que se empezó a usar';
    const total = est.entradas.reduce((s, c) => s + (Number(c.neto) || 0), 0);
    $('#silo-entradas-total').textContent = est.entradas.length
      ? `${est.entradas.length === 1 ? '1 descarga' : `${est.entradas.length} descargas`} · ${toneladas(total)}`
      : 'Todavía no descargó ningún camión';
    $('#silo-entradas').replaceChildren(...est.entradas.slice(0, 12).map((c) => el('li', { className: 'flex items-center justify-between gap-3 px-3 py-2 text-sm' }, [
      el('span', { className: 'min-w-0' }, [
        el('span', { className: 'block truncate text-slate-100', text: c.empresa || '-' }),
        el('span', { className: 'block truncate text-[11px] text-slate-500', text: [cuando(momentoDe(c)), c.patente, c.conductor].filter(Boolean).join(' · ') }),
      ]),
      el('b', { className: 'shrink-0 text-brand-300 tabular-nums', text: fmt.kg(c.neto) }),
    ])));
    $('#silo-entradas-mas').hidden = est.entradas.length <= 12;
    $('#silo-entradas-mas').textContent = `y ${est.entradas.length - 12} descargas más`;
    $('#silo-secadora').textContent = est.secadoraHoy.descargas
      ? `${toneladas(est.secadoraHoy.kg)} en ${est.secadoraHoy.descargas === 1 ? '1 descarga' : `${est.secadoraHoy.descargas} descargas`}`
      : 'Ningún camión descargó directo en la secadora hoy.';
  }

  /** El resumen chico en Recepción. */
  function dibujarEnRecepcion() {
    const caja = $('#rec-silo');
    if (!caja) return;
    caja.replaceChildren(resumen(estado()));
    SoyaCore.icons.render(caja);
  }

  // ---------- Vaciar, corregir y capacidad ----------
  let modo = 'vaciado';
  const TEXTOS = {
    vaciado: { titulo: 'Se vació en la secadora', ayuda: 'Cuando el silo se pasa a la secadora para secar. Si quedó algo adentro, anotá cuánto.', label: 'Cuánto quedó en el silo (tn)', boton: 'Guardar: silo vaciado' },
    ajuste: { titulo: 'Corregir el nivel', ayuda: 'Si se midió o se calculó cuánto hay de verdad, anotalo: desde ahí se vuelve a sumar con cada camión.', label: 'Cuánto hay ahora en el silo (tn)', boton: 'Guardar el nivel' },
    config: { titulo: 'Capacidad y aviso para secar', ayuda: 'Con la capacidad, la app muestra qué tan lleno está y avisa cuando se puede empezar a secar.', label: 'Capacidad del silo (tn)', boton: 'Guardar' },
  };

  function abrir(m) {
    modo = m;
    const t = TEXTOS[m];
    const est = estado();
    $('#silo-dialogo-titulo').textContent = t.titulo;
    $('#silo-dialogo-ayuda').textContent = t.ayuda;
    $('#silo-dialogo-label').textContent = t.label;
    $('#silo-dialogo-guardar').textContent = t.boton;
    $('#silo-dialogo-umbral-campo').hidden = m !== 'config';
    const valor = $('#silo-dialogo-valor');
    valor.required = m !== 'vaciado';
    valor.value = m === 'config' ? (est.capacidad ? est.capacidad / 1000 : '') : m === 'ajuste' ? Math.round(est.kg / 100) / 10 : '';
    valor.placeholder = m === 'vaciado' ? '0 (se vació todo)' : '';
    $('#silo-dialogo-umbral').value = est.umbral;
    $('#silo-dialogo').showModal();
    valor.focus();
  }

  function guardar(e) {
    e.preventDefault();
    const v = $('#silo-dialogo-valor').value === '' ? null : Number($('#silo-dialogo-valor').value);
    if (v != null && (isNaN(v) || v < 0)) { toast('Escribí un número de toneladas (0 o más).', 'error'); return; }
    let ok;
    if (modo === 'config') {
      const u = Number($('#silo-dialogo-umbral').value);
      if (!(v > 0)) { toast('Escribí la capacidad del silo en toneladas.', 'error'); $('#silo-dialogo-valor').focus(); return; }
      if (!(u > 0 && u <= 100)) { toast('El aviso para secar va entre 1 y 100%.', 'error'); $('#silo-dialogo-umbral').focus(); return; }
      ok = store.agregar('silo', { fecha: ahora(), tipo: 'config', capacidad: Math.round(v * 1000), umbral: u });
      if (ok) toast(`Capacidad guardada: ${toneladas(v * 1000)}. Aviso para secar al ${fmt.entero(u)}%.`, 'ok');
    } else {
      if (modo === 'ajuste' && v == null) { toast('Escribí cuánto hay ahora en el silo.', 'error'); $('#silo-dialogo-valor').focus(); return; }
      ok = store.agregar('silo', { fecha: ahora(), tipo: 'nivel', motivo: modo, quedan: Math.round((v || 0) * 1000), nota: '' });
      if (ok) {
        toast(modo === 'vaciado'
          ? `Silo vaciado${v ? `: quedaron ${toneladas(v * 1000)}` : ''}. Desde ahora vuelve a sumar con cada camión.`
          : `Nivel corregido: ${toneladas((v || 0) * 1000)}.`, 'ok', { texto: 'Deshacer', fn: () => store.borrar('silo', ok.id) });
      }
    }
    if (ok) $('#silo-dialogo').close();
  }

  // Aviso cuando el silo pasa el % para secar o se llena (con un camión que descarga).
  let antes = null;
  function avisarSiCruza() {
    const est = estado();
    if (antes && est.porcentaje != null && antes.porcentaje != null && est.kg > antes.kg) {
      if (antes.porcentaje < 95 && est.porcentaje >= 95) toast(`${cfg.nombre} lleno (${fmt.entero(est.porcentaje)}%): mandá los camiones a la secadora.`, 'aviso');
      else if (antes.porcentaje < est.umbral && est.porcentaje >= est.umbral) toast(`${cfg.nombre} llegó al ${fmt.entero(est.porcentaje)}%: ya se puede empezar a secar.`, 'aviso');
    }
    antes = est;
  }

  SoyaCore.views = SoyaCore.views || {};
  SoyaCore.views.silo = {
    init() {
      $('#silo-vaciar').addEventListener('click', () => abrir('vaciado'));
      $('#silo-corregir').addEventListener('click', () => abrir('ajuste'));
      $('#silo-config').addEventListener('click', () => abrir('config'));
      $('#silo-cargar-capacidad').addEventListener('click', () => abrir('config'));
      $('#silo-dialogo-cerrar').addEventListener('click', () => $('#silo-dialogo').close());
      $('#silo-dialogo-cancelar').addEventListener('click', () => $('#silo-dialogo').close());
      $('#silo-form').addEventListener('submit', guardar);
      store.alCambiar((c) => {
        if (!['ingresos', 'silo', '*'].includes(c)) return;
        if (c === 'ingresos') avisarSiCruza(); else antes = estado();
        dibujarEnRecepcion();
        if (!$('#view-silo').hidden) dibujar();
      });
      antes = estado();
      dibujarEnRecepcion();
    },
    refresh: dibujar,
    estado,
    resumen,
    dibujo,
    momentoDe,
    dibujarEnRecepcion,
  };
})(window.SoyaCore = window.SoyaCore || {});
