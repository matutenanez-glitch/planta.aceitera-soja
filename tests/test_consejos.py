"""v2.32: consejos (mini tutorial por pantalla) y barra de abajo en el celular.

- La primera vez que se abre cada pantalla aparece su consejo; "Entendido" no lo vuelve a mostrar,
  la ✕ lo cierra por ahora, "No mostrar más consejos" los apaga; el botón "?" lo muestra siempre.
- Cambiar de pantalla cierra el consejo que estaba abierto.
- En las pruebas automáticas no aparecen solos (salvo que la prueba los pida).
- Celular: barra de abajo con Inicio, Recepción, Mantenimiento, Resumen y Más (abre el menú);
  en la PC no está.
"""
import asyncio, json
from playwright.async_api import async_playwright
from comun import APP, esperar_listo, terminar

res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

PEDIR = "window.__soyaConsejos = true;"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1366, 'height': 900})
        await ctx.add_init_script(PEDIR)
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#recepcion'); await esperar_listo(page)
        await page.evaluate("localStorage.removeItem('soya_consejos')"); await page.reload(); await esperar_listo(page)
        await page.wait_for_timeout(700)
        visible = lambda: page.is_visible('#consejo')
        titulo = lambda: page.inner_text('#consejo-titulo')
        check("al abrir una pantalla por primera vez aparece su consejo", await visible() and await titulo() == 'Recepción de camiones' and await page.locator('#consejo-lista li').count() == 3)
        check("dice que es un consejo y tiene Entendido y No mostrar más", 'Consejo' in await page.inner_text('#consejo') and await page.is_visible('#consejo-ok') and await page.is_visible('#consejo-apagar'))

        await page.click('#consejo-ok'); await page.wait_for_timeout(150)
        estado = json.loads(await page.evaluate("localStorage.getItem('soya_consejos')") or '{}')
        check("Entendido lo cierra y lo recuerda", not await visible() and estado.get('vistos') == ['recepcion'], str(estado))
        await page.reload(); await esperar_listo(page); await page.wait_for_timeout(700)
        check("al volver a esa pantalla ya no aparece", not await visible())

        await page.click('#nav [data-view=inicio]'); await page.wait_for_timeout(700)
        check("otra pantalla tiene su propio consejo", await visible() and await titulo() == 'Hoy en la planta')
        await page.click('#consejo-cerrar'); await page.wait_for_timeout(100)
        check("la ✕ lo cierra por ahora", not await visible())
        await page.click('#nav [data-view=stock]'); await page.wait_for_timeout(700)
        check("cambiar de pantalla muestra el de la nueva", await visible() and await titulo() == 'Stock de repuestos')
        await page.click('#nav [data-view=inicio]'); await page.wait_for_timeout(100)
        check("y cierra el que estaba abierto", await titulo() != 'Stock de repuestos' or not await visible())
        await page.wait_for_timeout(600)
        check("el cerrado con ✕ vuelve a aparecer la próxima vez", await visible() and await titulo() == 'Hoy en la planta')

        await page.click('#consejo-apagar'); await page.wait_for_timeout(150)
        check("No mostrar más consejos los apaga y avisa cómo verlos", not await visible() and '"?"' in await page.inner_text('#toast-container'))
        await page.click('#nav [data-view=mantenimiento]'); await page.wait_for_timeout(700)
        check("apagados, no aparecen solos", not await visible())
        await page.click('#btn-ayuda'); await page.wait_for_timeout(150)
        check("el botón ? muestra el de la pantalla igual", await visible() and await titulo() == 'Mantenimientos' and await page.evaluate("document.activeElement.id") == 'consejo-ok')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(100)
        check("Escape lo cierra", not await visible())
        check("sin errores", not errs, str(errs[:2]))
        await ctx.close()

        # Sin pedirlos (como en las demás pruebas automáticas) no aparecen solos
        page = await (await b.new_context(viewport={'width': 1366, 'height': 900})).new_page()
        await page.goto(APP + '#recepcion'); await esperar_listo(page); await page.wait_for_timeout(700)
        check("en las pruebas automáticas no tapan nada", not await page.is_visible('#consejo'))
        check("en la PC no está la barra de abajo", not await page.is_visible('#barra-abajo'))
        await page.close()

        # ---------- Celular: barra de abajo ----------
        page = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#inicio'); await esperar_listo(page)
        botones = await page.eval_on_selector_all('#barra-abajo button', 'bs => bs.map(b => b.innerText.trim())')
        check("celular: barra de abajo con lo más usado y Más", await page.is_visible('#barra-abajo') and botones == ['Inicio', 'Recepción', 'Mantenimiento', 'Resumen', 'Más'], str(botones))
        alto = await page.evaluate("Math.round(document.getElementById('barra-abajo').getBoundingClientRect().bottom)")
        check("pegada abajo de la pantalla", alto == 844, str(alto))
        await page.click('#barra-abajo [data-ir-abajo="mantenimiento"]'); await page.wait_for_timeout(200)
        check("lleva a la pantalla y la marca", await page.is_visible('#view-mantenimiento') and await page.get_attribute('#barra-abajo [data-ir-abajo="mantenimiento"]', 'aria-current') == 'page')
        await page.click('#barra-mas'); await page.wait_for_timeout(350)
        lado = await page.evaluate("document.querySelector('#menu-lateral').getBoundingClientRect().right")
        check("Más abre el menú con todas las pantallas", lado > 200 and await page.is_visible('#nav [data-view=stock]'))
        await page.click('#nav [data-view=stock]'); await page.wait_for_timeout(350)
        check("y al elegir se cierra", await page.is_visible('#view-stock') and await page.evaluate("document.querySelector('#menu-lateral').getBoundingClientRect().right") <= 0)
        # Lo último de la pantalla no queda tapado por la barra
        await page.evaluate("document.querySelector('main').scrollTop = 1e6"); await page.wait_for_timeout(100)
        tapa = await page.evaluate("""(() => { const v = document.querySelector('.view:not([hidden])'); const hijos = [...v.querySelectorAll('.glass-panel')]; const ultimo = hijos[hijos.length - 1].getBoundingClientRect().bottom; return ultimo <= document.getElementById('barra-abajo').getBoundingClientRect().top + 1; })()""")
        check("lo último de la pantalla queda arriba de la barra", tapa)
        check("sin errores en el celular", not errs, str(errs[:2]))
        await b.close()
    terminar(res)

asyncio.run(main())
