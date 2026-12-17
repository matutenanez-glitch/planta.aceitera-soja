"""v2.29: Silo 1 (adónde descarga cada camión y cuánto se va llenando) y la pantalla de Inicio."""
import asyncio
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, BORRAR_DATOS, SEMBRAR, esperar_listo, leer, recargar, terminar

AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

camiones = leer('camiones')
silo_kg = "SoyaCore.views.silo.estado().kg"
toasts = lambda page: page.inner_text('#toast-container')


async def camion(page, empresa, bruto='', tara='', destino=None, carga=None):
    await page.click('#nav [data-view=recepcion]')
    await page.fill('#in-empresa', empresa); await page.fill('#in-conductor', 'Pepe')
    if carga: await page.fill('#in-carga', carga); await page.dispatch_event('#in-carga', 'input')
    if destino: await page.click(f'#form-ingreso [data-destino="{destino}"]')
    await page.fill('#in-bruto', bruto); await page.fill('#in-tara', tara); await page.dispatch_event('#in-tara', 'input')
    await page.click('#in-enviar'); await page.wait_for_timeout(200)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1440, 'height': 1000}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 10, 0, tzinfo=AR))
        await page.goto(APP); await esperar_listo(page)
        # Un camión de antes de la 2.29 (sin destino): no cuenta para el silo
        await page.evaluate(SEMBRAR, {'soya_camiones': [{"id": "viejo", "fecha": "2026-12-10 08:00", "empresa": "Antes SA", "conductor": "X", "carga": "Soja", "bruto": 40000, "tara": 10000, "neto": 30000}]})
        await page.goto(APP); await esperar_listo(page); await page.wait_for_timeout(200)

        # ---------- Inicio ----------
        check("la app abre en Inicio", await page.is_visible('#view-inicio') and await page.get_attribute('#nav [data-view=inicio]', 'aria-current') == 'page' and page.url.endswith('#inicio'), page.url)
        check("la Secadora ya no está en el menú (está el Silo 1)", await page.locator('#nav [data-view=secadora]').count() == 0 and await page.is_visible('#nav [data-view=silo]'))
        txt = await page.inner_text('#view-inicio')
        check("Inicio: silo, camiones, aceite, mantenimiento y repuestos", all(t in txt for t in ['Silo 1', 'Camiones', 'Aceite de hoy', 'Mantenimiento', 'Repuestos']), txt[:200])
        check("Inicio: el silo arranca vacío (lo de antes no cuenta)", await page.evaluate(silo_kg) == 0 and 'sin soja cargada' in (await page.inner_text('#ini-silo')).lower() and 'null' not in await page.inner_text('#ini-silo'))
        await page.click('#ini-camiones [data-ir=recepcion]'); await page.wait_for_timeout(150)
        check("desde Inicio se va a cada pantalla, y la dirección dice cuál", await page.is_visible('#view-recepcion') and page.url.endswith('#recepcion'), page.url)
        await page.reload(); await esperar_listo(page)
        check("al recargar se queda en la misma pantalla", await page.is_visible('#view-recepcion'))

        # ---------- Dónde descarga ----------
        check("Nuevo camión: 'Dónde descarga' con Silo 1 elegido", await page.is_visible('#in-destino-campo') and await page.get_attribute('#form-ingreso [data-destino=silo1]', 'aria-pressed') == 'true')
        await page.fill('#in-carga', 'Insumos'); await page.dispatch_event('#in-carga', 'input')
        check("otra carga: se elige sola 'No descarga'", await page.get_attribute('#form-ingreso [data-destino=ninguno]', 'aria-pressed') == 'true')
        await page.fill('#in-carga', 'Soja'); await page.dispatch_event('#in-carga', 'input')
        check("al volver a Soja vuelve al Silo 1", await page.get_attribute('#form-ingreso [data-destino=silo1]', 'aria-pressed') == 'true')
        await camion(page, 'Agro Uno', '40000', '10000')
        r = (await page.evaluate(camiones))[-1]
        check("el camión de soja guarda que descargó en el Silo 1", r['destino'] == 'silo1' and r['neto'] == 30000, str(r.get('destino')))
        check("Recepción muestra el silo", '30,0 tn' in await page.inner_text('#rec-silo') and 'falta cargar la capacidad' in (await page.inner_text('#rec-silo')).lower(), await page.inner_text('#rec-silo'))
        check("el escalón del viaje dice adónde fue", await page.inner_text(f'[data-destino-viaje="{r["id"]}"]') == 'Silo 1')
        await camion(page, 'Insumos SA', '9000', '5000', carga='Insumos')
        check("un camión con otra carga queda 'No descarga' y no suma al silo", (await page.evaluate(camiones))[-1]['destino'] == 'ninguno' and await page.evaluate(silo_kg) == 30000)
        await camion(page, 'De paso SA', '41000', '11000', destino='ninguno')
        ult = (await page.evaluate(camiones))[-1]
        check("soja que no se descarga en la planta: no suma al silo ni a la soja de hoy", ult['destino'] == 'ninguno' and ult['carga'] == 'Soja' and await page.evaluate(silo_kg) == 30000 and await page.inner_text('#rec-hoy-kg') == '30.000 kg', await page.inner_text('#rec-hoy-kg'))
        check("su escalón dice 'No descarga'", await page.inner_text(f'[data-destino-viaje="{ult["id"]}"]') == 'No descarga')
        await page.click('#form-ingreso [data-destino=silo1]')

        # ---------- Capacidad y aviso ----------
        await page.click('[data-ir=silo]'); await page.wait_for_timeout(150)
        check("pantalla del silo sin capacidad: muestra las toneladas y pide la capacidad", await page.inner_text('#silo-kg') == '30,0 tn' and await page.is_visible('#silo-sin-capacidad'))
        await page.click('#silo-cargar-capacidad'); await page.wait_for_timeout(100)
        check("capacidad: el aviso para secar viene en 60%", await page.is_visible('#silo-dialogo') and await page.input_value('#silo-dialogo-umbral') == '60')
        await page.fill('#silo-dialogo-valor', '100'); await page.click('#silo-dialogo-guardar'); await page.wait_for_timeout(150)
        check("con la capacidad muestra el porcentaje", await page.inner_text('#silo-porcentaje') == '30%' and await page.inner_text('#silo-capacidad') == 'de 100,0 tn' and await page.is_hidden('#silo-sin-capacidad'))
        check("el dibujo del silo se llena", await page.locator('#silo-dibujo [data-silo-lleno]').count() == 1)

        # ---------- Directo a la secadora ----------
        await camion(page, 'Secando SA', '35000', '10000', destino='secadora')
        check("descargado en la secadora: no suma al silo", await page.evaluate(silo_kg) == 30000 and (await page.evaluate(camiones))[-1]['destino'] == 'secadora')
        await page.click('#nav [data-view=silo]'); await page.wait_for_timeout(100)
        check("el silo muestra lo que fue directo a la secadora hoy", await page.inner_text('#silo-secadora') == '25,0 tn en 1 descarga', await page.inner_text('#silo-secadora'))

        # ---------- Camión con un solo peso: suma recién al completarlo; aviso del 60% ----------
        await camion(page, 'Lleno SA', '45000', '', destino='silo1')
        check("con un solo peso todavía no suma", await page.evaluate(silo_kg) == 30000)
        ficha = (await page.evaluate(camiones))[-1]
        await page.fill(f'#rec-en-planta [data-completar="{ficha["id"]}"]', '10000')
        await page.press(f'#rec-en-planta [data-completar="{ficha["id"]}"]', 'Enter'); await page.wait_for_timeout(200)
        t = await toasts(page)
        check("al completarlo suma y el aviso dice cómo quedó el silo", await page.evaluate(silo_kg) == 65000 and 'Silo 1: 65,0 tn (65%).' in t, t[-300:])
        check("y avisa que ya se puede empezar a secar", 'Silo 1 llegó al 65%: ya se puede empezar a secar.' in t)
        check("Recepción: 'Listo para secar'", 'listo para secar' in (await page.inner_text('#rec-silo [data-silo-estado]')).lower())

        # ---------- Otro viaje del mismo camión sigue el destino; se puede cambiar ----------
        await page.click(f'[data-agregar-viaje="{ficha["ficha"]}"]')
        await page.fill(f'[data-nuevo="{ficha["ficha"]}"]', '44000')
        await page.press(f'[data-nuevo="{ficha["ficha"]}"]', 'Enter'); await page.wait_for_timeout(150)
        v2 = (await page.evaluate(camiones))[-1]
        check("el viaje nuevo de la ficha va al mismo lugar", v2['destino'] == 'silo1' and v2['ficha'] == ficha['ficha'])
        await page.click(f'[data-destino-viaje="{ficha["id"]}"]'); await page.wait_for_timeout(150)
        check("tocando el destino del escalón se cambia a la secadora (y deja de sumar)", await page.evaluate(f"SoyaCore.store.buscar('ingresos', '{ficha['id']}').destino") == 'secadora' and await page.evaluate(silo_kg) == 30000)
        await page.click(f'[data-destino-viaje="{ficha["id"]}"]'); await page.wait_for_timeout(150)
        check("el siguiente toque: 'No descarga'", await page.evaluate(f"SoyaCore.store.buscar('ingresos', '{ficha['id']}').destino") == 'ninguno' and await page.evaluate(silo_kg) == 30000)
        await page.click(f'[data-destino-viaje="{ficha["id"]}"]'); await page.wait_for_timeout(150)
        check("y se vuelve al silo", await page.evaluate(silo_kg) == 65000)

        # ---------- Vaciar y corregir ----------
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 11, 0, tzinfo=AR))
        await page.click('#nav [data-view=silo]'); await page.wait_for_timeout(100)
        await page.click('#silo-vaciar'); await page.wait_for_timeout(100)
        check("vaciar: pregunta cuánto quedó (vacío = todo)", await page.inner_text('#silo-dialogo-titulo') == 'Se vació en la secadora' and await page.input_value('#silo-dialogo-valor') == '')
        await page.click('#silo-dialogo-guardar'); await page.wait_for_timeout(150)
        check("vaciado: el silo queda en 0", await page.inner_text('#silo-kg') == '0,0 tn' and await page.inner_text('#silo-porcentaje') == '0%' and 'Desde que se vació' in await page.inner_text('#silo-desde'))
        await page.click('#toast-container .toast:last-child .toast-accion'); await page.wait_for_timeout(150)
        check("vaciar se puede deshacer", await page.evaluate(silo_kg) == 65000)
        await page.click('#silo-corregir'); await page.wait_for_timeout(100)
        check("corregir propone lo que hay", await page.input_value('#silo-dialogo-valor') == '65')
        await page.fill('#silo-dialogo-valor', '50'); await page.click('#silo-dialogo-guardar'); await page.wait_for_timeout(150)
        check("corregido a 50 tn", await page.evaluate(silo_kg) == 50000 and await page.inner_text('#silo-porcentaje') == '50%')
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 12, 0, tzinfo=AR))
        await page.click('#silo-vaciar'); await page.fill('#silo-dialogo-valor', '5'); await page.click('#silo-dialogo-guardar'); await page.wait_for_timeout(150)
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 12, 30, tzinfo=AR))
        await camion(page, 'Después SA', '30000', '10000')
        check("después de vaciar vuelve a sumar con cada camión", await page.evaluate(silo_kg) == 25000)
        await page.click('#nav [data-view=silo]'); await page.wait_for_timeout(100)
        lista = await page.inner_text('#silo-entradas')
        check("lista lo que entró desde que se vació", 'Después SA' in lista and 'Agro Uno' not in lista and 'quedaban 5,0 tn' in await page.inner_text('#silo-desde'), lista)

        # ---------- Queda guardado ----------
        await recargar(page)
        check("todo queda guardado al recargar", await page.evaluate(silo_kg) == 25000 and await page.inner_text('#silo-porcentaje') == '25%')
        await page.click('#nav [data-view=inicio]'); await page.wait_for_timeout(150)
        check("Inicio muestra el silo y lo último que descargó", '25%' in await page.inner_text('#ini-silo') and 'Después SA' in await page.inner_text('#ini-silo'))
        check("Inicio: camiones en planta (fichas sin Terminar)", (await page.inner_text('#ini-camiones [data-numero]')) == '6 en planta' and 'Agro Uno' in await page.inner_text('#ini-camiones'), await page.inner_text('#ini-camiones [data-numero]'))
        check("sin errores", not errs, str(errs[:3]))
        await b.close()
    return res
terminar(asyncio.run(main()))
