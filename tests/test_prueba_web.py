"""Versión de prueba web (dist/prueba-web) servida por http, como la vería el cliente con el link."""
import asyncio, subprocess, sys, time
from playwright.async_api import async_playwright
from comun import DIST, SALIDA, VERSION, arg, terminar
DIR = arg(1, DIST / 'prueba-web')
VER = arg(2, VERSION)
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '-d', DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            ctx = await b.new_context(viewport={'width': 1366, 'height': 768})
            page = await ctx.new_page()
            errs, csp, ext, fallos = [], [], [], []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text or 'Refused' in m.text else None)
            page.on('request', lambda r: ext.append(r.url) if not r.url.startswith('http://localhost:8765') and not r.url.startswith('data:') else None)
            page.on('response', lambda r: fallos.append(r.url) if r.status >= 400 else None)
            await page.goto('http://localhost:8765/index.html#recepcion'); await page.wait_for_timeout(700)
            check("abre sin errores ni bloqueos", not errs and not csp and not fallos, str(errs[:2] + csp[:2] + fallos[:2]))
            check("no pide nada de afuera", not ext, str(ext[:3]))
            check("bienvenida la primera vez", await page.is_visible('#prueba-bienvenida'))
            await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
            check("cartel y versión de prueba", await page.inner_text('#app-version') == f'v{VER} · prueba' and await page.title() == 'Gestión Aceitera (prueba)')
            claves = await page.evaluate("Object.keys(localStorage)")
            check("todo guardado aparte (prueba:)", claves and all(k.startswith('prueba:') for k in claves), str(sorted(claves)[:4]))
            check("trae los datos de ejemplo (se ven los últimos 5; el resto con 'Ver más')", await page.locator('#tbody-ingresos tr').count() == 5 and 'Ver más' in await page.inner_text('#caption-ingresos'))
            check("el ejemplo trae 3 camiones en planta, cada uno con su ficha", await page.locator('#rec-en-planta-lista > li[data-ficha]').count() == 3 and await page.locator('#rec-en-planta-lista [data-agregar-viaje]').count() == 3)
            check("uno con 3 viajes y uno terminado", 'Total 2 viajes' in await page.inner_text('#rec-en-planta-lista') and await page.locator('#rec-pesados-lista [data-reabrir]').count() == 1)
            await page.click('#btn-tema'); await page.click('[data-tema-elegir="oscuro"]'); await page.wait_for_timeout(150)
            check("modo noche (guardado aparte)", await page.evaluate("document.documentElement.dataset.tema") == 'oscuro' and await page.evaluate("Object.keys(localStorage).includes('prueba:soya_tema') && localStorage.getItem('soya_tema') === 'oscuro'"))
            await page.screenshot(path=str(SALIDA / 'prueba_web_dia.png'))
            await page.click('#btn-tema'); await page.click('[data-tema-elegir="claro"]')
            await page.click('#prueba-sugerir')
            check("sugerencia abre", await page.is_visible('#prueba-sug-dialogo'))
            await page.keyboard.press('Escape')
            for v in ['inicio', 'silo', 'mantenimiento', 'equipos', 'stock', 'resumen']:
                await page.click(f'[data-view="{v}"]'); await page.wait_for_timeout(250)
            check("recorre las pantallas sin errores", not errs, str(errs[:2]))
            await page.reload(); await page.wait_for_timeout(500)
            check("al volver a abrir no repite la bienvenida", await page.is_hidden('#prueba-bienvenida'))
            await b.close()
    finally:
        srv.terminate()
    return res
terminar(asyncio.run(main()))
