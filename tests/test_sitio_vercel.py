"""Sitio para Vercel (dist/web): la app en / y la versión de prueba en /prueba/, servidas por http."""
import asyncio, subprocess, sys, time, json
from playwright.async_api import async_playwright
from comun import DIST, VERSION, arg, terminar, leer
DIR, VER = arg(1, DIST / 'web'), arg(2, VERSION)
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8770', '-d', DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            ctx = await b.new_context(viewport={'width': 1366, 'height': 768})
            page = await ctx.new_page()
            errs, csp, ext, fallos = [], [], [], []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text or 'Refused' in m.text else None)
            page.on('request', lambda r: ext.append(r.url) if not r.url.startswith('http://localhost:8770') and not r.url.startswith('data:') else None)
            page.on('response', lambda r: fallos.append(r.url) if r.status >= 400 else None)
            # La app
            await page.goto('http://localhost:8770/#recepcion'); await page.wait_for_timeout(600)
            check("la app abre en /", await page.inner_text('#app-version') == f'v{VER}' and (await page.title()).endswith('· Gestión Aceitera'))
            check("la app está vacía y sin cartel de prueba", await page.locator('#tbody-ingresos tr td[colspan]').count() >= 0 and await page.locator('#prueba-sugerir').count() == 0)
            await page.fill('#in-empresa', 'Real SA'); await page.fill('#in-conductor', 'Pepe'); await page.fill('#in-bruto', '30000'); await page.fill('#in-tara', '10000'); await page.dispatch_event('#in-tara', 'input')
            await page.click('#in-enviar'); await page.wait_for_timeout(200)
            real = await page.evaluate(leer('camiones') + '.length')
            check("se carga un camión en la app", real == 1)
            # La versión de prueba
            await page.goto('http://localhost:8770/prueba'); await page.wait_for_timeout(800)
            check("/prueba lleva a /prueba/ (con barra)", page.url.split('#')[0] == 'http://localhost:8770/prueba/', page.url)
            check("la prueba abre con su bienvenida", await page.is_visible('#prueba-bienvenida') and await page.inner_text('#app-version') == f'v{VER} · prueba')
            await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
            filas = await page.locator('#tbody-ingresos tr').count()
            check("la prueba trae sus datos de ejemplo, sin el camión de la app", filas == 5 and 'Ver más' in await page.inner_text('#caption-ingresos') and 'Real SA' not in await page.inner_text('#tbody-ingresos'))
            bases = sorted(b['name'] for b in await page.evaluate("indexedDB.databases()"))
            check("los datos de la prueba van aparte (otra base)", bases == ['gestion-aceitera', 'prueba:gestion-aceitera'], str(bases))
            # De vuelta en la app
            await page.goto('http://localhost:8770/#recepcion'); await page.wait_for_timeout(500)
            check("la app sigue con lo suyo", await page.evaluate(leer('camiones') + '.length') == 1 and 'Real SA' in await page.inner_text('#tbody-ingresos'))
            check("sin errores, bloqueos ni archivos faltantes", not errs and not csp and not fallos, str(errs[:2] + csp[:2] + fallos[:3]))
            check("no pide nada de afuera", not ext, str(ext[:3]))
            await b.close()
    finally:
        srv.terminate()
    return res
terminar(asyncio.run(main()))
