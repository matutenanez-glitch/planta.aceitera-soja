"""Versión de prueba (un solo archivo) y versión normal: aisladas, ejemplo, sugerencias, reinicio."""
import asyncio, sys, shutil, tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from comun import ARCHIVO, ARCHIVO_PRUEBA, SALIDA, arg, terminar

PRUEBA, NORMAL = arg(1, ARCHIVO_PRUEBA), arg(2, ARCHIVO)
NUM = sys.argv[3] if len(sys.argv) > 3 else ''
CORREO = sys.argv[4] if len(sys.argv) > 4 else ''
results = []


def check(name, cond, extra=''):
    results.append(bool(cond))
    print(("PASS" if cond else "FAIL"), name, extra)


async def main():
    # Las dos en la misma carpeta, como las tendría el cliente (mismo origen file://).
    d = Path(tempfile.mkdtemp(prefix='descarga_prueba_'))
    fp, fn = d / Path(PRUEBA).name, d / Path(NORMAL).name
    shutil.copy(PRUEBA, fp); shutil.copy(NORMAL, fn)
    version = Path(NORMAL).name.split('-v')[1].removesuffix('.html')
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
        page = await ctx.new_page()
        errs, csp = [], []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text or 'Refused' in m.text else None)
        await page.goto(fp.as_uri() + '#recepcion')
        await page.wait_for_timeout(500)

        check("abre con la bienvenida", await page.is_visible('#prueba-bienvenida'))
        await page.screenshot(path=str(SALIDA / 'prueba_bienvenida.png'))
        await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
        check("encabezado: versión de prueba", await page.inner_text('#app-version') == f'v{version} · prueba' and 'VERSIÓN DE PRUEBA' in (await page.inner_text('main > header')).upper())
        check("título de la pestaña", await page.title() == 'Gestión Aceitera (prueba)')
        n_mant = await page.evaluate("SoyaCore.store.todos('mantenimiento').length")
        n_cam = await page.evaluate("SoyaCore.store.todos('ingresos').length")
        check("trae datos de ejemplo", n_mant > 20 and n_cam > 10, f'{n_mant} {n_cam}')
        crudas = await page.evaluate("Object.keys(localStorage)")
        check("guarda todo con 'prueba:' adelante", crudas and all(k.startswith('prueba:') for k in crudas), str(crudas[:5]))

        # Recorre todo
        for v in ['inicio', 'recepcion', 'despacho', 'despachoAceite', 'silo', 'produccion', 'aceite', 'equipos', 'mantenimiento', 'stock', 'resumen']:
            await page.click(f'#nav [data-view={v}]'); await page.wait_for_timeout(120)
        check("recorre todas las pantallas", await page.is_visible('#view-resumen'))
        await page.click('#nav [data-view=mantenimiento]')
        await page.wait_for_timeout(200)
        check("el ejemplo trae tildes de la semana", await page.locator('#semana-lugares [data-tilde]:checked').count() >= 1)
        await page.screenshot(path=str(SALIDA / 'prueba_mant.png'))

        # Sugerencia
        await page.evaluate("""window.__urls = []; HTMLAnchorElement.prototype.click = function () { window.__urls.push(this.href || ('SIN:' + this.outerHTML.slice(0, 160) + ' ' + new Error().stack.split('\\n').slice(1, 4).join(' | '))); }; null;""")
        await page.click('#prueba-sugerir')
        check("sugerencia: abre con la pantalla actual", await page.is_visible('#prueba-sug-dialogo') and 'Pantalla: Mantenimientos' in await page.inner_text('#prueba-sug-dialogo'))
        await page.click('#prueba-whatsapp')
        await page.wait_for_timeout(100)
        check("sin texto no manda nada", await page.evaluate("window.__urls.length") == 0 and 'Escribí primero' in await page.inner_text('#toast-container'))
        await page.fill('#prueba-sugerencia', 'Agregar la patente en la lista de camiones')
        await page.click('#prueba-whatsapp')
        url = (await page.evaluate("window.__urls"))[-1]
        check("WhatsApp con el número y el mensaje", url.startswith(f'https://wa.me/{NUM}?text=') and 'patente' in url and 'Mantenimientos' in url.replace('%20', ' '), url[:120])
        await page.click('#prueba-sugerir')
        await page.click('#prueba-correo')
        url = (await page.evaluate("window.__urls"))[-1]
        check("correo con la dirección y el asunto", url.startswith(f'mailto:{CORREO}?subject=') and 'patente' in url, url[:120])
        await page.keyboard.press('Escape')

        # Aislamiento: la versión normal, en el mismo navegador, no ve los datos de prueba
        normal = await ctx.new_page()
        normal.on('pageerror', lambda e: errs.append(str(e)))
        await normal.goto(fn.as_uri() + '#recepcion')
        await normal.wait_for_timeout(400)
        check("la versión normal no ve los datos de prueba", await normal.evaluate("SoyaCore.store.todos('mantenimiento').length + SoyaCore.store.todos('ingresos').length") == 0)
        check("la versión normal no tiene cartel de prueba", await normal.is_hidden('#prueba-sugerir') if await normal.locator('#prueba-sugerir').count() else True)
        await normal.click('#nav [data-view=mantenimiento]')
        await normal.click('[data-tilde="L1-PRENSA-1"]')
        await normal.wait_for_timeout(150)
        await normal.close()
        await page.reload(); await page.wait_for_timeout(400)
        check("y lo de la versión normal no aparece en la de prueba", await page.evaluate("SoyaCore.store.todos('mantenimiento').length") == n_mant)

        # Empezar de cero
        await page.click('#prueba-datos')
        await page.click('#prueba-cero')
        check("pide confirmar", 'Tocá de nuevo' in await page.inner_text('#prueba-cero'))
        await page.click('#prueba-cero')
        await page.wait_for_timeout(600)
        check("empezar de cero: sin datos y sin bienvenida", await page.evaluate("SoyaCore.store.todos('mantenimiento').length + SoyaCore.store.todos('ingresos').length + SoyaCore.store.todos('stock').length") == 0 and await page.is_hidden('#prueba-bienvenida'))
        await page.reload(); await page.wait_for_timeout(400)
        check("sigue vacía al volver a abrir", await page.evaluate("SoyaCore.store.todos('ingresos').length") == 0)
        await page.click('#prueba-datos')
        await page.click('#prueba-ejemplo'); await page.click('#prueba-ejemplo')
        await page.wait_for_timeout(600)
        check("volver a cargar el ejemplo", await page.evaluate("SoyaCore.store.todos('ingresos').length") == n_cam)
        normal = await ctx.new_page()
        await normal.goto(fn.as_uri() + '#recepcion'); await normal.wait_for_timeout(300)
        check("reiniciar la prueba no toca la versión normal", await normal.evaluate("SoyaCore.store.todos('mantenimiento').length") == 1)
        check("sin bloqueos de seguridad (CSP)", not csp, str(csp[:2]))
        check("sin errores de JavaScript", not errs, str(errs[:3]))
        await b.close()
    return results

terminar(asyncio.run(main()))
