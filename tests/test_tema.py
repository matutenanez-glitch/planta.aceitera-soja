"""Modo día / noche y estilos nítidos (sin desenfoque)."""
import asyncio
from playwright.async_api import async_playwright
from comun import APP, terminar
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1440, 'height': 1000})).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#recepcion')
        await page.evaluate("localStorage.clear()"); await page.reload(); await page.wait_for_timeout(300)
        check("arranca en modo noche", await page.evaluate("document.documentElement.dataset.tema") == 'oscuro' and await page.inner_text('#btn-tema') == 'Modo día')
        check("paneles sólidos, sin desenfoque", await page.evaluate("(()=>{const c=getComputedStyle(document.querySelector('.glass-panel'));return c.backgroundColor==='rgb(12, 19, 36)'&&c.backdropFilter==='none'})()"))
        await page.click('#btn-tema')
        check("modo día: panel blanco", await page.evaluate("document.documentElement.dataset.tema") == 'claro' and await page.evaluate("getComputedStyle(document.querySelector('.glass-panel')).backgroundColor") == 'rgb(255, 255, 255)' and await page.inner_text('#btn-tema') == 'Modo noche')
        await page.reload(); await page.wait_for_timeout(200)
        check("se recuerda al volver a abrir", await page.evaluate("document.documentElement.dataset.tema") == 'claro' and await page.get_attribute('#btn-tema', 'aria-pressed') == 'true')
        check("botón principal con texto oscuro", (await page.evaluate("getComputedStyle(document.querySelector('#in-enviar')).color")).startswith('rgb(15'))
        await page.click('#btn-informe-ingresos'); await page.wait_for_timeout(150)
        check("con un diálogo abierto, la página de atrás no se desenfoca", await page.evaluate("[...document.querySelectorAll('dialog[open]')].every(d=>getComputedStyle(d,'::backdrop').backdropFilter==='none')"))
        await page.keyboard.press('Escape')
        await page.click('#btn-tema')
        check("vuelve a modo noche", await page.evaluate("document.documentElement.dataset.tema") == 'oscuro')
        check("sin errores", not errs, str(errs[:2]))
        await b.close()
    return res
terminar(asyncio.run(main()))
