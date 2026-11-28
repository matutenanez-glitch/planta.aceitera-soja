"""v2.26: Recepción con una ficha por camión (viajes = escalones), cada viaje con su bruto y su tara, "+ Agregar viaje", "Terminar" y un solo PDF."""
import asyncio
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, SALIDA, terminar
AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
leer = "JSON.parse(localStorage.getItem('soya_camiones'))"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1100}, timezone_id='America/Argentina/Buenos_Aires', accept_downloads=True)
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 11, 26, 8, 0, tzinfo=AR))
        await page.goto(APP)
        await page.evaluate("localStorage.clear()"); await page.reload(); await page.wait_for_timeout(300)
        async def hora(h, m):
            await page.clock.set_fixed_time(datetime(2026, 11, 26, h, m, tzinfo=AR))
        todos = lambda: page.evaluate(leer)
        toasts = lambda: page.inner_text('#toast-container')
        ficha = lambda f: f'#rec-en-planta-lista li[data-ficha="{f}"]'
        async def nuevo_camion(empresa, chofer, patente, bruto='', tara=''):
            await page.fill('#in-empresa', empresa); await page.fill('#in-conductor', chofer); await page.fill('#in-patente', patente)
            await page.fill('#in-bruto', bruto); await page.fill('#in-tara', tara); await page.dispatch_event('#in-tara', 'input')
            await page.click('#in-enviar'); await page.wait_for_timeout(150)
            return (await todos())[-1]

        check("ya no hay ventanas de tara ni de otro viaje", await page.locator('#tara-dialogo').count() == 0 and await page.locator('#viaje-dialogo').count() == 0)

        # ---- 1. Llegan 3 camiones distintos ----
        await page.fill('#in-bruto', '40000'); await page.dispatch_event('#in-bruto', 'input')
        check("botón 'Registrar camión (falta la tara)'", await page.inner_text('#in-enviar') == 'Registrar camión (falta la tara)')
        a = await nuevo_camion('Agro Norte SA', 'Luis Ferreyra', 'ac123bd', bruto='40000')
        check("camión A: ficha nueva, falta la tara", a['ficha'] and a['bruto'] == 40000 and a['tara'] is None, str(a))
        await hora(8, 10)
        bb = await nuevo_camion('Don Julio', 'Raúl Benítez', '', tara='11000')
        await hora(8, 20)
        c = await nuevo_camion('Agro Norte SA', 'Luis Ferreyra', 'AD999ZZ', bruto='38000')
        check("cada camión con su propia ficha", len({a['ficha'], bb['ficha'], c['ficha']}) == 3)
        titulos = await page.eval_on_selector_all('#rec-en-planta-lista > li', 'e=>e.map(x=>x.querySelector("p").innerText.replace(/\\n/g," "))')
        check("3 fichas numeradas, en orden de llegada", await page.inner_text('#rec-en-planta-titulo') == 'Camiones en planta: 3' and [t.upper().split(' ')[0:2] for t in titulos] == [['CAMIÓN', '1'], ['CAMIÓN', '2'], ['CAMIÓN', '3']], str(titulos))
        check("A: viaje 1 'falta la tara' con su casillero", 'falta la tara' in await page.inner_text(ficha(a['ficha'])) and await page.locator(f'{ficha(a["ficha"])} [data-completar="{a["id"]}"]').count() == 1)
        check("B (vacío primero): 'falta el bruto'", 'falta el bruto' in await page.inner_text(ficha(bb['ficha'])))

        # ---- 2. A vuelve vacío: la tara en su escalón ----
        await hora(9, 0)
        await page.fill(f'{ficha(a["ficha"])} [data-completar="{a["id"]}"]', '12000')
        await page.press(f'{ficha(a["ficha"])} [data-completar="{a["id"]}"]', 'Enter'); await page.wait_for_timeout(150)
        a1 = await page.evaluate(f"{leer}.find(r=>r.id==='{a['id']}')")
        check("viaje 1 completo con Enter", a1['neto'] == 28000 and a1['fechaTara'] == '2026-11-26 09:00', str(a1))
        check("aviso con el total del camión", 'Viaje 1 completo: neto 28.000 kg. Total del camión: 28.000 kg.' in await toasts(), await toasts())
        txt = await page.inner_text(ficha(a['ficha']))
        check("la ficha sigue abierta, con el total", 'Total 1 viaje: 28.000 kg' in txt and not await page.is_disabled(f'{ficha(a["ficha"])} [data-agregar-viaje]'), txt.replace('\n', ' | '))

        # ---- 3. + Agregar viaje: otro escalón con su bruto y su tara ----
        await page.click(f'{ficha(a["ficha"])} [data-agregar-viaje]')
        nuevo = f'{ficha(a["ficha"])} [data-nuevo]'
        check("aparece 'Viaje 2 nuevo' con bruto y tara vacíos, foco en el bruto", await page.locator(nuevo).count() == 1 and 'Viaje 2' in await page.inner_text(ficha(a['ficha'])) and await page.evaluate("document.activeElement.dataset.nuevo") == a['ficha'] and await page.input_value(f'{ficha(a["ficha"])} [data-clave$=":nuevo:tara"]') == '')
        check("mientras tanto no se puede agregar otro", await page.is_disabled(f'{ficha(a["ficha"])} [data-agregar-viaje]'))
        await page.click(f'{ficha(a["ficha"])} [data-quitar]')
        check("la X quita el escalón sin guardar", await page.locator(nuevo).count() == 0 and len(await todos()) == 3)
        await hora(11, 30)
        await page.click(f'{ficha(a["ficha"])} [data-agregar-viaje]')
        await page.fill(nuevo, '41000')
        await page.click(f'{ficha(a["ficha"])} [data-guardar$=":nuevo"]'); await page.wait_for_timeout(150)
        a2 = (await todos())[-1]
        check("viaje 2 guardado solo con el bruto, en la misma ficha", a2['ficha'] == a['ficha'] and a2['bruto'] == 41000 and a2['tara'] is None and a2['fecha'] == '2026-11-26 11:30' and a2['patente'] == 'AC123BD', str(a2))
        check("'Agregar viaje' espera a que se complete", await page.is_disabled(f'{ficha(a["ficha"])} [data-agregar-viaje]'))

        # ---- 4. Lo que se escribe no se pierde si se carga otro camión ----
        await page.fill(f'{ficha(a["ficha"])} [data-completar="{a2["id"]}"]', '12100')
        await page.fill(f'{ficha(bb["ficha"])} [data-completar="{bb["id"]}"]', '30000')
        await page.press(f'{ficha(bb["ficha"])} [data-completar="{bb["id"]}"]', 'Enter'); await page.wait_for_timeout(150)
        check("B completo (bruto después de la tara)", (await page.evaluate(f"{leer}.find(r=>r.id==='{bb['id']}')"))['neto'] == 19000)
        check("la tara escrita en A sigue ahí", await page.input_value(f'{ficha(a["ficha"])} [data-completar="{a2["id"]}"]') == '12100')
        await hora(12, 15)
        await page.press(f'{ficha(a["ficha"])} [data-completar="{a2["id"]}"]', 'Enter'); await page.wait_for_timeout(150)
        check("viaje 2 de A completo con su propia tara", (await page.evaluate(f"{leer}.find(r=>r.id==='{a2['id']}')"))['neto'] == 28900 and 'Total del camión: 56.900 kg' in await toasts())

        # ---- 5. Errores ----
        await page.fill(f'{ficha(c["ficha"])} [data-completar="{c["id"]}"]', '50000')
        await page.press(f'{ficha(c["ficha"])} [data-completar="{c["id"]}"]', 'Enter'); await page.wait_for_timeout(150)
        check("tara mayor que el bruto: no se guarda", (await page.evaluate(f"{leer}.find(r=>r.id==='{c['id']}')"))['tara'] is None and 'menor que el bruto' in await toasts())
        await page.click(f'{ficha(c["ficha"])} [data-terminar]'); await page.click(f'{ficha(c["ficha"])} [data-terminar]'); await page.wait_for_timeout(150)
        check("no se termina con un viaje sin completar", await page.locator(ficha(c['ficha'])).count() == 1 and 'le falta la tara' in await toasts())

        # ---- 6. Terminar: un solo PDF con todos los viajes ----
        boton = f'{ficha(a["ficha"])} [data-terminar]'
        await page.click(boton)
        check("Terminar pide un segundo toque", await page.inner_text(boton) == 'Tocá de nuevo para terminar' and not await page.is_visible('#comp-dialogo'))
        await page.click(boton); await page.wait_for_timeout(250)
        check("sale el comprobante de los 2 viajes", await page.is_visible('#comp-dialogo') and await page.inner_text('#comp-titulo-texto') == 'Comprobante de 2 viajes')
        async with page.expect_download() as d:
            await page.click('#comp-descargar')
        nombre = (await d.value).suggested_filename
        await (await d.value).save_as(SALIDA / nombre)
        pdf = open(SALIDA / nombre, 'rb').read()
        check("PDF único con los 2 viajes y el total", b'2 VIAJES' in pdf and b'56.900 kg' in pdf and nombre.endswith('_AC123BD_2026-11-26.pdf'), nombre)
        await page.click('#comp-cerrar')
        check("A pasa a 'Terminados hoy'", await page.locator(ficha(a['ficha'])).count() == 0 and '2 viajes · neto 56.900 kg' in await page.inner_text('#rec-pesados-lista'))
        check("quedan 2 en planta, renumerados", await page.inner_text('#rec-en-planta-titulo') == 'Camiones en planta: 2')

        # ---- 7. No se mezclan: el C es de la misma empresa y chofer, pero otro camión ----
        texto_c = await page.evaluate(f"SoyaCore.views.recepcion.viajesDe({leer}.find(r=>r.id==='{c['id']}')).length")
        check("C no se junta con A (misma empresa y chofer)", texto_c == 1)
        filas = await page.eval_on_selector_all('#tbody-ingresos tr', 'rs=>rs.map(r=>r.innerText)')
        check("en la tabla, 'viaje N de 2' solo en los de A", sum('de 2' in f for f in filas) == 2, str([f[:60] for f in filas]))

        # ---- 8. Reabrir y sumar un 3.er viaje ----
        await page.click(f'#rec-pesados-lista [data-reabrir="{a["ficha"]}"]'); await page.wait_for_timeout(150)
        check("Reabrir vuelve a poner la ficha en planta", await page.locator(ficha(a['ficha'])).count() == 1)
        await hora(14, 0)
        await page.click(f'{ficha(a["ficha"])} [data-agregar-viaje]')
        await page.fill(nuevo, '39500'); await page.fill(f'{ficha(a["ficha"])} [data-clave$=":nuevo:tara"]', '12000'); await page.fill(f'{ficha(a["ficha"])} [data-clave$=":nuevo:hum"]', '14')
        await page.press(nuevo, 'Enter'); await page.wait_for_timeout(150)
        a3 = (await todos())[-1]
        check("viaje 3 con bruto, tara y humedad de una", a3['ficha'] == a['ficha'] and a3['neto'] == 27500 and a3['humedad'] == 14, str(a3))
        await page.click(boton); await page.click(boton); await page.wait_for_timeout(250)
        check("al terminar: comprobante de 3 viajes", await page.inner_text('#comp-titulo-texto') == 'Comprobante de 3 viajes')
        resumen = await page.inner_text('#comp-resumen')
        check("con cada viaje y el total", all(x in resumen for x in ['Viaje 1 · 08:00', 'Viaje 2 · 11:30', 'Viaje 3 · 14:00', '84.400 kg']), resumen.replace('\n', ' | '))
        await page.click('#comp-cerrar')

        # ---- 9. El mismo camión registrado de nuevo es otra ficha ----
        await hora(15, 0)
        a4 = await nuevo_camion('Agro Norte SA', 'Luis Ferreyra', 'AC123BD', bruto='40100')
        check("otra ficha, no se suma a la terminada", a4['ficha'] != a['ficha'] and await page.evaluate(f"SoyaCore.views.recepcion.viajesDe({leer}.find(r=>r.id==='{a4['id']}')).length") == 1)

        # ---- 10. Desde la tabla, 'cargar el peso que falta' lleva a su casillero ----
        await page.click(f'#tbody-ingresos tr[data-id="{c["id"]}"] [data-accion=tara]'); await page.wait_for_timeout(300)
        check("el foco va al casillero de la tara de C", await page.evaluate("document.activeElement.dataset.completar") == c['id'])

        # ---- 11. Un registro viejo (sin ficha) que esperaba la tara ----
        await page.evaluate("""() => SoyaCore.store.agregar('ingresos', { fecha: '2026-11-26 07:00', empresa: 'Viejo SA', conductor: 'X', patente: 'OLD1', carga: 'Soja', bruto: 30000, tara: null, neto: null, humedad: null })""")
        await page.wait_for_timeout(150)
        viejo = (await todos())[-1]
        check("aparece como ficha", await page.locator(ficha(viejo['id'])).count() == 1)
        await page.fill(f'{ficha(viejo["id"])} [data-completar="{viejo["id"]}"]', '10000'); await page.press(f'{ficha(viejo["id"])} [data-completar="{viejo["id"]}"]', 'Enter'); await page.wait_for_timeout(150)
        check("al completarlo se cierra solo, con su comprobante", await page.locator(ficha(viejo['id'])).count() == 0 and 'Pesada completa: neto 20.000 kg.' in await toasts())

        # ---- 12. Al otro día ----
        await page.clock.set_fixed_time(datetime(2026, 11, 27, 8, 0, tzinfo=AR))
        await page.reload(); await page.wait_for_timeout(300)
        txt = await page.inner_text('#rec-en-planta')
        check("las fichas sin terminar de ayer siguen (B, C y el nuevo A, con fecha); las terminadas no", await page.locator('#rec-en-planta-lista > li').count() == 3 and 'desde las 26/11' in txt and await page.is_hidden('#rec-pesados'), txt[:200].replace('\n', ' | '))

        # ---- 13. Totales y despacho ----
        await page.clock.set_fixed_time(datetime(2026, 11, 26, 16, 0, tzinfo=AR))
        await page.reload(); await page.wait_for_timeout(300)
        check("los totales del día suman cada viaje completo", await page.inner_text('#rec-hoy-kg') == fmt_kg(28000 + 28900 + 27500 + 19000 + 20000), await page.inner_text('#rec-hoy-kg'))
        await page.click('[data-view="despacho"]'); await page.wait_for_timeout(200)
        await page.fill('#out-empresa', 'Feedlot'); await page.fill('#out-conductor', 'Ana'); await page.fill('#out-bruto', '40000'); await page.fill('#out-tara', '13000')
        await page.click('#form-despacho button[type=submit]'); await page.wait_for_timeout(150)
        check("despacho de expeller sigue igual", await page.evaluate("JSON.parse(localStorage.getItem('soya_expeller')).length") == 1)
        check("sin errores de JavaScript", not errs, str(errs[:3]))
        await b.close()
    return res


def fmt_kg(n):
    return f"{n:,}".replace(',', '.') + ' kg'


terminar(asyncio.run(main()))
