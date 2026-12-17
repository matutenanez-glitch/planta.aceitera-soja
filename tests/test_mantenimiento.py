"""v2.23: tilde semanal de mantenimiento, "Qué se usó" con aceite/grasa/repuesto."""
import asyncio
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, SALIDA, terminar, SEMBRAR, leer, recargar

AR = timezone(timedelta(hours=-3))
results = []


def check(name, cond, extra=''):
    results.append(bool(cond))
    print(("PASS" if cond else "FAIL"), name, extra)


I = lambda id, nombre, cat, unidad, minimo: {"id": id, "fecha": "2026-11-01 08:00", "nombre": nombre, "codigo": "", "categoria": cat, "unidad": unidad, "minimo": minimo, "ubicacion": ""}
A = lambda id, item, cant: {"id": id, "fecha": "2026-11-01 08:00", "itemId": item, "tipo": "alta", "cantidad": cant, "nota": ""}
SEED = {
    'soya_stock_items': [I('s1', 'Aceite ISO VG 220', 'General', 'litros', 20), I('s2', 'Grasa EP2', 'General', 'kg', 1), I('s3', 'Grasera manual', 'General', 'unidades', 1), I('s4', 'Crapodina de prensa', 'Prensa', 'unidades', 1), I('s5', 'Retén 50x72', 'Reductor', 'unidades', 1)],
    'soya_stock_movimientos': [A('m1', 's1', 60), A('m2', 's2', 5), A('m3', 's3', 2), A('m4', 's4', 4), A('m5', 's5', 3)],
    'soya_mantenimiento': [{"id": "f1", "fecha": "2026-11-14 11:00", "lugar": "TQ", "equipoId": "TQ-BOMBA-ACEITE", "equipo": "Bomba aceite", "tipo": "Bomba", "tarea": "Sello roto", "usados": [], "repuestos": "", "estado": "fuera", "observaciones": "Esperando sello"}],
}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, timezone_id='America/Argentina/Buenos_Aires')
        page = await ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 11, 25, 10, 0, tzinfo=AR))  # miércoles
        await page.goto(APP + '#recepcion')
        await page.evaluate(SEMBRAR, SEED)
        await page.reload()
        await page.wait_for_timeout(300)
        mant = lambda: page.evaluate(leer('mantenimiento'))

        # ---- Aceites y grasas pasan a su categoría ----
        cats = {i['nombre']: i['categoria'] for i in await page.evaluate(leer('stock_items'))}
        check("aceites y grasas que estaban en General pasan a su categoría", cats['Aceite ISO VG 220'] == 'Aceite' and cats['Grasa EP2'] == 'Grasa' and cats['Grasera manual'] == 'General', str(cats))

        # ---- Mantenimiento en curso ----
        await page.click('#nav [data-view=mantenimiento]')
        await page.wait_for_timeout(150)
        check("arranca sin nada tildado y sin poder terminar", await page.inner_text('#semana-rango') == 'Todavía no se tildó nada.' and await page.is_disabled('#mant-terminar'), await page.inner_text('#semana-rango'))
        check("arranca en 0 de 34", await page.inner_text('#semana-total') == '0 de 34 equipos')
        lugares = await page.eval_on_selector_all('#semana-lugares [data-lugar]', 'els=>els.map(e=>[e.dataset.lugar, e.querySelectorAll("[data-tilde]").length])')
        check("un recuadro por lugar con un tilde por equipo", lugares == [['L1', 13], ['L2', 13], ['TP', 1], ['TQ', 5], ['EX', 2]], str(lugares))

        await page.click('[data-tilde="L1-PRENSA-1"]')
        await page.wait_for_timeout(100)
        r = (await mant())[-1]
        check("tildar guarda 'Mantenimiento hecho' con la fecha de hoy", r['equipoId'] == 'L1-PRENSA-1' and r['rutina'] is True and r['tarea'] == 'Mantenimiento hecho' and r['fecha'].startswith('2026-11-25'), str(r))
        check("cuenta del lugar y total", await page.inner_text('#semana-lugares [data-lugar=L1] [data-cuenta]') == '1 de 13' and await page.inner_text('#semana-total') == '1 de 34 equipos')
        check("el tilde queda marcado y con foco (teclado)", await page.is_checked('[data-tilde="L1-PRENSA-1"]') and await page.evaluate("document.activeElement.dataset.tilde") == 'L1-PRENSA-1')
        check("muestra el día en que se hizo", 'mié 25/11' in await page.inner_text('#semana-lugares [data-lugar=L1] li:has([data-tilde="L1-PRENSA-1"])'))
        await page.keyboard.press('Space')
        await page.wait_for_timeout(100)
        check("destildar (con la barra espaciadora) lo borra", not any(x.get('rutina') for x in await mant()) and not await page.is_checked('[data-tilde="L1-PRENSA-1"]'))

        await page.click('#semana-lugares [data-tildar-todos="TQ"]')
        await page.wait_for_timeout(100)
        check("'Tildar todos' tilda el lugar entero", await page.inner_text('#semana-lugares [data-lugar=TQ] [data-cuenta]') == '5 de 5' and len([x for x in await mant() if x.get('rutina')]) == 5)
        check("con todo hecho, el botón se oculta", await page.is_hidden('#semana-lugares [data-tildar-todos="TQ"]'))
        await page.click('#toast-container .toast:last-child .toast-accion')
        await page.wait_for_timeout(100)
        check("se puede deshacer", len([x for x in await mant() if x.get('rutina')]) == 0)
        await page.click('[data-tilde="TQ-BOMBA-ACEITE"]')
        await page.click('[data-tilde="L1-PRENSA-1"]')
        await page.wait_for_timeout(100)

        check("con algo tildado dice cuándo empezó y se puede terminar", (await page.inner_text('#semana-rango')).startswith('Empezó el mié 25/11') and await page.is_enabled('#mant-terminar'), await page.inner_text('#semana-rango'))

        # ---- Qué se usó ----
        await page.click('[data-para="equipo"]')
        await page.select_option('#mant-lugar', 'L1')
        await page.dispatch_event('#mant-lugar', 'change')
        await page.select_option('#mant-equipo', 'L1-CR-BORRERO')
        await page.dispatch_event('#mant-equipo', 'change')
        check("sin nada agregado muestra la ayuda", await page.is_visible('#mant-usados-vacio'))
        await page.click('[data-agregar-uso=aceite]')
        ops = await page.eval_on_selector_all('#mant-usados li:nth-child(1) select option', 'els=>els.map(e=>e.textContent)')
        check("+ Aceite: solo aceites", ops == ['Elegí el aceite…', 'Aceite ISO VG 220 · hay 60 litros'], str(ops))
        await page.select_option('#mant-usados li:nth-child(1) select', 's1')
        await page.fill('#mant-usados li:nth-child(1) input', '4')
        await page.dispatch_event('#mant-usados li:nth-child(1) input', 'input')
        check("dice cuánto va a quedar", await page.inner_text('#mant-usados li:nth-child(1) [data-aviso]') == 'Va a quedar 56 litros en stock.')
        await page.click('[data-agregar-uso=grasa]')
        ops = await page.eval_on_selector_all('#mant-usados li:nth-child(2) select option', 'els=>els.map(e=>e.textContent)')
        check("+ Grasa: solo grasas", ops == ['Elegí la grasa…', 'Grasa EP2 · hay 5 kg'], str(ops))
        await page.select_option('#mant-usados li:nth-child(2) select', 's2')
        await page.fill('#mant-usados li:nth-child(2) input', '0.5')
        await page.click('[data-agregar-uso=repuesto]')
        grupos = await page.eval_on_selector_all('#mant-usados li:nth-child(3) select optgroup', 'els=>els.map(e=>[e.label, [...e.children].map(o=>o.textContent.split(" · ")[0])])')
        check("+ Repuesto: sin aceites ni grasas, primero los del tipo del equipo", grupos == [['Para Cajas reductoras', ['Retén 50x72']], ['Generales', ['Grasera manual']], ['De otros sectores', ['Crapodina de prensa']]], str(grupos))
        await page.click('#mant-usados li:nth-child(3) button[aria-label=Quitar]')
        await page.click('#form-mantenimiento button[type=submit]')
        await page.wait_for_timeout(150)
        r = (await mant())[-1]
        check("guarda lo que se usó; 'qué se hizo' es opcional", r['equipoId'] == 'L1-CR-BORRERO' and r['tarea'] == 'Mantenimiento' and r['rutina'] is False and [(u['nombre'], u['cantidad']) for u in r['usados']] == [('Aceite ISO VG 220', 4), ('Grasa EP2', 0.5)], str(r))
        hay = await page.evaluate("[SoyaCore.views.stock.cantidad('s1'), SoyaCore.views.stock.cantidad('s2')]")
        check("se descontó del stock", hay == [56, 4.5], str(hay))
        check("el equipo queda tildado en el mantenimiento en curso, con el ícono de repuestos", await page.is_checked('[data-tilde="L1-CR-BORRERO"]') and await page.locator('#semana-lugares [data-lugar=L1] li:has([data-tilde="L1-CR-BORRERO"]) svg').count() >= 1)
        await page.click('[data-tilde="L1-CR-BORRERO"]')
        await page.wait_for_timeout(100)
        check("no se puede destildar si tiene cosas cargadas (avisa)", await page.is_checked('[data-tilde="L1-CR-BORRERO"]') and 'borralo ahí' in await page.inner_text('#toast-container'), await page.inner_text('#toast-container .toast:last-child'))

        fila = await page.eval_on_selector_all('#tbody-mantenimiento tr', 'els=>els.map(e=>[...e.children].slice(0,5).map(c=>c.innerText.replace(/\\n+/g," / ")))')
        check("historial: lo que se usó", fila[0][2:5] == ['Mantenimiento', 'Aceite ISO VG 220 (4 litros) · Grasa EP2 (0,5 kg)', 'Operativo'], str(fila[0]))
        check("historial: los tildes no aparecen si no se piden", not any('Prensa 1' in f[1] for f in fila), str([f[1] for f in fila]))
        await page.check('#mant-ver-tildes')
        fila = await page.eval_on_selector_all('#tbody-mantenimiento tr', 'els=>els.map(e=>[...e.children].slice(0,5).map(c=>c.innerText.replace(/\\n+/g," / ")))')
        tilde = [f for f in fila if 'Prensa 1' in f[1]][0]
        check("historial: el tilde dice 'Mantenimiento hecho' y no dice cómo quedó", tilde[2] == 'Mantenimiento hecho' and tilde[3] == '-' and tilde[4] == '-', str(tilde))

        # ---- Sin aceites en el stock ----
        await page.evaluate("SoyaCore.store.todos('stock').filter(i => i.categoria === 'Aceite').forEach(i => SoyaCore.store.borrar('stock', i.id))")
        await recargar(page, 0)
        await page.wait_for_timeout(200)
        await page.click('#nav [data-view=mantenimiento]')
        await page.click('[data-agregar-uso=aceite]')
        check("+ Aceite sin aceites en el stock: lo dice y ofrece cargarlo", 'No hay aceites cargados en el stock.' in await page.inner_text('#mant-usados'))
        await page.click('#mant-usados .link-btn')
        await page.wait_for_timeout(200)
        check("'Cargarlo en Stock' abre el alta con Para: Aceites y en litros", await page.is_visible('#stock-item-dialogo') and await page.input_value('#stock-categoria') == 'Aceite' and await page.input_value('#stock-unidad') == 'litros')
        await page.click('#stock-item-cerrar')

        # ---- Estado de equipos ----
        await page.click('#nav [data-view=equipos]')
        await page.wait_for_timeout(150)
        await page.evaluate("document.querySelectorAll('#eq-grupos details').forEach(d => d.open = true)")
        await page.wait_for_timeout(100)
        await page.wait_for_timeout(150)
        fila = await page.eval_on_selector('#eq-grupos tr[data-equipo="L1-PRENSA-1"]', 'e=>[...e.children].map(c=>c.innerText)')
        check("estado de equipos: columna 'En curso'", fila[4] == 'Hecho · mié 25/11', str(fila))
        check("chip del mantenimiento en curso por línea", (await page.inner_text('#eq-grupos [data-lugar=L1] [data-chip-semana]')).upper() == 'MANTENIMIENTO EN CURSO: 2 DE 13', await page.inner_text('#eq-grupos [data-lugar=L1] [data-chip-semana]'))
        bomba = await page.eval_on_selector('#eq-grupos tr[data-equipo="TQ-BOMBA-ACEITE"]', 'e=>[...e.children].map(c=>c.innerText)')
        check("tildar no cambia cómo quedó un equipo fuera de servicio", bomba[1].upper() == 'FUERA DE SERVICIO' and bomba[4].startswith('Hecho'), str(bomba))
        check("el panel del sábado sigue mostrando por qué está fuera", 'Esperando sello' in await page.inner_text('#eq-pendientes'))
        pend = await page.eval_on_selector('#eq-grupos tr[data-equipo="L1-PRENSA-2"]', 'e=>e.children[4].innerText')
        check("los que faltan dicen Pendiente", pend == 'Pendiente')
        await page.click('#eq-grupos button[data-equipo="L1-PRENSA-1"]')
        await page.wait_for_timeout(150)
        check("historial del equipo: el tilde aparece como Hecho", 'HECHO' in (await page.inner_text('#eq-dialogo-historial')).upper())
        await page.click('#eq-dialogo-registrar')
        await page.wait_for_timeout(150)
        check("'Registrar mantenimiento' lleva a Qué se usó con el equipo elegido", await page.input_value('#mant-equipo') == 'L1-PRENSA-1' and await page.evaluate("document.activeElement.dataset.agregarUso") == 'aceite')

        # ---- Resumen del día ----
        await page.click('#nav [data-view=resumen]')
        await page.click('#res-tab-dia')
        await page.wait_for_timeout(150)
        filas = await page.eval_on_selector_all('#res-dia-mant tr', 'els=>els.map(e=>[...e.children].map(c=>c.innerText))')
        check("resumen del día: los tildes sin 'cómo quedó'", any(f[2] == 'Mantenimiento hecho' and f[3] == '-' for f in filas), str(filas))
        # ---- Terminar mantenimiento (2.29) ----
        await page.click('#nav [data-view=mantenimiento]')
        await page.wait_for_timeout(150)
        await page.click('#mant-terminar')
        await page.wait_for_timeout(150)
        check("Terminar muestra cuántos se hicieron", await page.is_visible('#mant-terminar-dialogo') and await page.inner_text('#mant-terminar-hechos') == 'Se hicieron 3 de 34 equipos.', await page.inner_text('#mant-terminar-hechos'))
        faltan = await page.inner_text('#mant-terminar-faltan')
        check("y lo que queda sin hacer, por lugar", 'Línea 1:' in faltan and 'Prensa 2' in faltan and 'Prensa 1,' not in faltan and 'Exteriores:' in faltan, faltan[:200])
        check("y lo que se usó", 'Aceite ISO VG 220 4 litros' in await page.inner_text('#mant-terminar-usados'), await page.inner_text('#mant-terminar-usados'))
        await page.click('#mant-terminar-cancelar')
        check("'Seguir con el mantenimiento' no guarda nada", not any(x.get('parte') for x in await mant()) and await page.inner_text('#semana-total') == '3 de 34 equipos')
        await page.click('#mant-terminar'); await page.wait_for_timeout(100)
        await page.click('#mant-terminar-ok'); await page.wait_for_timeout(200)
        partes = [x for x in await mant() if x.get('parte')]
        check("al terminar se guarda el parte con lo hecho y lo que faltó", len(partes) == 1 and sorted(partes[0]['hechos']) == ['L1-CR-BORRERO', 'L1-PRENSA-1', 'TQ-BOMBA-ACEITE'] and len(partes[0]['faltaron']) == 31 and partes[0]['total'] == 34 and partes[0]['usadosTexto'] == ['Aceite ISO VG 220 4 litros', 'Grasa EP2 0,5 kg'], str({k: partes[0].get(k) for k in ('hechos', 'total', 'usadosTexto')}) if partes else 'sin parte')
        check("y los tildes vuelven a cero", await page.inner_text('#semana-total') == '0 de 34 equipos' and not await page.is_checked('[data-tilde="L1-PRENSA-1"]') and await page.is_disabled('#mant-terminar'))
        check("aviso", 'Mantenimiento terminado: 3 de 34 equipos (faltaron 31). Los tildes quedaron en cero para el próximo.' in await page.inner_text('#toast-container'))
        check("lo que faltó figura como pendiente", await page.locator('#semana-lugares [data-pendiente]').count() == 31 and await page.locator('[data-pendiente="L1-PRENSA-1"]').count() == 0)
        check("en 'Mantenimientos terminados'", 'mié 25/11 · 3 de 34 equipos' in await page.inner_text('#mant-partes') and 'faltaron 31' in (await page.inner_text('#mant-partes')).lower())
        check("los registros siguen en el historial, y el parte no aparece ahí", 'Aceite ISO VG 220 (4 litros)' in await page.inner_text('#tbody-mantenimiento') and 'Mantenimiento terminado' not in await page.inner_text('#tbody-mantenimiento'))
        check("el stock no cambia al terminar", await page.evaluate("SoyaCore.views.stock.cantidad('s2')") == 4.5)
        await page.click('[data-tilde="L1-PRENSA-2"]'); await page.wait_for_timeout(100)
        check("se puede tildar enseguida para el próximo (aunque sea el mismo minuto)", await page.is_checked('[data-tilde="L1-PRENSA-2"]') and await page.inner_text('#semana-total') == '1 de 34 equipos' and await page.locator('[data-pendiente="L1-PRENSA-2"]').count() == 0)
        await page.click('[data-tilde="L1-PRENSA-2"]'); await page.wait_for_timeout(100)
        await page.click('[data-reabrir-parte]'); await page.wait_for_timeout(150)
        check("Reabrir vuelve al mantenimiento anterior con sus tildes", await page.inner_text('#semana-total') == '3 de 34 equipos' and await page.is_checked('[data-tilde="L1-PRENSA-1"]') and not any(x.get('parte') for x in await mant()))
        await page.click('#mant-terminar'); await page.wait_for_timeout(100)
        await page.click('#mant-terminar-ok'); await page.wait_for_timeout(150)
        await page.click('#toast-container .toast:last-child .toast-accion'); await page.wait_for_timeout(150)
        check("Terminar se puede deshacer", await page.inner_text('#semana-total') == '3 de 34 equipos' and not any(x.get('parte') for x in await mant()))
        # Si se olvidan de terminar, una semana después avisa
        await page.click('#mant-terminar'); await page.wait_for_timeout(100)
        await page.click('#mant-terminar-ok'); await page.wait_for_timeout(150)
        await page.click('[data-tilde="L1-PRENSA-2"]'); await page.wait_for_timeout(100)
        check("sin pasar una semana no avisa", await page.is_hidden('#mant-sin-terminar'))
        await page.clock.set_fixed_time(datetime(2026, 12, 3, 10, 0, tzinfo=AR))
        await recargar(page, 200)
        await page.click('#nav [data-view=mantenimiento]'); await page.wait_for_timeout(150)
        check("si no se terminó, avisa a la semana", await page.is_visible('#mant-sin-terminar') and 'empezó el mié 25/11 y no se terminó' in await page.inner_text('#mant-sin-terminar'), await page.inner_text('#mant-sin-terminar'))
        await page.screenshot(path=str(SALIDA / 'mantenimiento.png'), full_page=True)
        check("sin errores de JavaScript", not errs, str(errs[:3]))
        await b.close()
    return results

terminar(asyncio.run(main()))
