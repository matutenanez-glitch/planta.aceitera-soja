"""Modos de color (2.31: Claro, Exterior y Noche; 2.32: Claro es el predeterminado y, si se cambia, queda el elegido) y estilos nítidos (sin desenfoque)."""
import asyncio
from playwright.async_api import async_playwright
from comun import APP, terminar
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
PANEL = "(()=>{const c=getComputedStyle(document.querySelector('.glass-panel'));return [c.backgroundColor, c.backdropFilter]})()"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1440, 'height': 1000})).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#recepcion')
        await page.evaluate("localStorage.clear()"); await page.reload(); await page.wait_for_timeout(300)
        tema = lambda: page.evaluate("document.documentElement.dataset.tema")
        check("arranca en modo Claro", await tema() == 'claro' and await page.inner_text('#btn-tema') == 'Claro')
        check("Claro: paneles blancos y sólidos, sin desenfoque", await page.evaluate(PANEL) == ['rgb(255, 255, 255)', 'none'], str(await page.evaluate(PANEL)))
        check("botón principal con texto oscuro", (await page.evaluate("getComputedStyle(document.querySelector('#in-enviar')).color")).startswith('rgb(15'))

        # Menú con los tres modos
        check("el menú empieza cerrado", not await page.is_visible('#tema-menu'))
        await page.click('#btn-tema'); await page.wait_for_timeout(100)
        opciones = await page.eval_on_selector_all('#tema-menu [data-tema-elegir]', 'bs => bs.map(b => [b.dataset.temaElegir, b.getAttribute("aria-checked")])')
        check("el menú ofrece Claro, Exterior y Noche, con el actual marcado", opciones == [['claro', 'true'], ['exterior', 'false'], ['oscuro', 'false']] and await page.get_attribute('#btn-tema', 'aria-expanded') == 'true', str(opciones))
        await page.keyboard.press('Escape'); await page.wait_for_timeout(100)
        check("Escape lo cierra", not await page.is_visible('#tema-menu') and await page.get_attribute('#btn-tema', 'aria-expanded') == 'false')

        # Exterior
        letra0 = await page.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
        await page.click('#btn-tema'); await page.click('[data-tema-elegir="exterior"]'); await page.wait_for_timeout(200)
        letra = await page.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
        check("Exterior: letras más grandes", await tema() == 'exterior' and letra > letra0, f'{letra0} → {letra}')
        etiqueta = await page.evaluate("(()=>{const c=getComputedStyle(document.querySelector('.field-label'));return [c.color, c.fontWeight]})()")
        oscuro = (etiqueta[0].startswith('oklch(') and float(etiqueta[0][6:].split()[0]) < 0.35) or etiqueta[0] in ('rgb(15, 23, 42)', 'rgb(2, 6, 23)', 'rgb(30, 41, 59)')
        check("Exterior: etiquetas casi negras y más gruesas", oscuro and int(etiqueta[1]) >= 600, str(etiqueta))
        check("Exterior: los paneles siguen blancos y con borde marcado", (await page.evaluate("getComputedStyle(document.querySelector('.glass-panel')).borderTopColor")) == 'rgb(100, 116, 139)')
        await page.reload(); await page.wait_for_timeout(200)
        check("al recargar sigue en el modo elegido", await tema() == 'exterior' and await page.inner_text('#btn-tema') == 'Exterior')
        otra = await page.context.new_page(); await otra.goto(APP + '#recepcion'); await otra.wait_for_timeout(300)
        check("al abrir la app de nuevo, queda el modo que se eligió", await otra.evaluate("document.documentElement.dataset.tema") == 'exterior')
        await otra.close()

        # Noche
        await page.click('#btn-tema'); await page.click('[data-tema-elegir="oscuro"]'); await page.wait_for_timeout(200)
        check("Noche: paneles oscuros y sólidos", await tema() == 'oscuro' and await page.evaluate(PANEL) == ['rgb(12, 19, 36)', 'none'], str(await page.evaluate(PANEL)))
        await page.click('#btn-informe-ingresos'); await page.wait_for_timeout(150)
        check("con un diálogo abierto, la página de atrás no se desenfoca", await page.evaluate("[...document.querySelectorAll('dialog[open]')].every(d=>getComputedStyle(d,'::backdrop').backdropFilter==='none')"))
        await page.keyboard.press('Escape')

        # Un valor viejo o raro vuelve a Claro
        await page.evaluate("localStorage.setItem('soya_tema', 'cualquiera')"); await page.reload(); await page.wait_for_timeout(200)
        check("un valor desconocido abre en Claro", await tema() == 'claro')
        check("sin errores", not errs, str(errs[:2]))
        await b.close()
    return res
terminar(asyncio.run(main()))
