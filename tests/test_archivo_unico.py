"""Recorrido general del HTML de un solo archivo (versión normal, vacía)."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
from comun import ARCHIVO, arg, terminar, BORRAR_DATOS
ARCH = arg(1, ARCHIVO)
async def main():
    ok = []
    def check(n, c, x=''):
        ok.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
        page = await ctx.new_page()
        errs, csp, reqs = [], [], []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text or 'Refused' in m.text else None)
        page.on('request', lambda r: reqs.append(r.url))
        await page.goto(Path(ARCH).resolve().as_uri() + '#recepcion')
        await page.evaluate(BORRAR_DATOS); await page.reload(); await page.wait_for_timeout(400)
        ver = 'v' + Path(ARCH).name.rsplit('-v', 1)[1].removesuffix('.html')
        check("abre y muestra la versión", await page.inner_text('#app-version') == ver, ver)
        check("estilos aplicados (paneles sólidos, sin desenfoque)", await page.evaluate("(()=>{const c=getComputedStyle(document.querySelector('.glass-panel'));return c.backgroundColor==='rgb(255, 255, 255)'&&c.backdropFilter==='none'})()"))
        check("íconos dibujados", await page.locator('#nav svg').count() >= 10)
        for v in ['inicio','recepcion','despacho','despachoAceite','silo','produccion','aceite','equipos','mantenimiento','stock','resumen']:
            await page.click(f'#nav [data-view={v}]'); await page.wait_for_timeout(120)
        check("recorre todas las pantallas", await page.is_visible('#view-resumen'))
        # Recepción en dos pasos + comprobante
        await page.click('#nav [data-view=recepcion]')
        await page.fill('#in-empresa', 'Agro Prueba'); await page.fill('#in-conductor', 'Luis'); await page.fill('#in-carga', 'Soja')
        await page.fill('#in-bruto', '40000')
        await page.click('#form-ingreso button[type=submit]'); await page.wait_for_timeout(200)
        check("camión queda en planta esperando la tara", await page.is_visible('#rec-en-planta'))
        await page.fill('#rec-en-planta-lista [data-completar]', '12000'); await page.fill('#rec-en-planta-lista [data-clave$=":hum"]', '14')
        await page.press('#rec-en-planta-lista [data-completar]', 'Enter'); await page.wait_for_timeout(200)
        cam = await page.evaluate("SoyaCore.store.todos('ingresos')[0]")
        check("al cargar la tara calcula el neto", cam['neto'] == 28000, str(cam.get('neto')))
        await page.click('#tbody-ingresos tr:first-child [data-accion=comprobante]'); await page.wait_for_timeout(200)
        async with page.expect_download() as d:
            await page.click('#comp-descargar')
        check("genera el PDF del comprobante", open(await (await d.value).path(), 'rb').read(5) == b'%PDF-')
        await page.click('#comp-cerrar')
        await page.click('#rec-en-planta-lista [data-terminar]'); await page.click('#rec-en-planta-lista [data-terminar]'); await page.wait_for_timeout(200)
        check("Terminar cierra la ficha y saca el comprobante", await page.is_visible('#comp-dialogo') and await page.locator('#rec-en-planta-lista > li').count() == 0)
        await page.click('#comp-cerrar')
        # Silo 1 (2.29): el camión de soja descargó en el silo
        await page.click('#nav [data-view=silo]'); await page.wait_for_timeout(150)
        check("silo: el camión sumó al Silo 1", await page.inner_text('#silo-kg') == '28,0 tn', await page.inner_text('#silo-kg'))
        # Producción
        await page.click('#nav [data-view=produccion]'); await page.wait_for_timeout(150)
        check("producción abre el cierre de turno", await page.is_visible('#prod-operador'))
        # Stock + mantenimiento
        await page.click('#nav [data-view=stock]'); await page.click('#stock-agregar')
        await page.fill('#stock-nombre', 'Aceite ISO VG 220'); await page.select_option('#stock-categoria', 'Aceite'); await page.dispatch_event('#stock-categoria', 'change')
        await page.fill('#stock-cantidad', '20'); await page.fill('#stock-minimo', '5')
        await page.click('#form-stock button[type=submit]'); await page.wait_for_timeout(150)
        await page.click('#nav [data-view=mantenimiento]')
        await page.click('[data-tilde="L1-PRENSA-1"]'); await page.wait_for_timeout(100)
        await page.click('[data-agregar-uso=aceite]')
        await page.select_option('#mant-usados li select', index=1)
        await page.fill('#mant-usados li input', '2')
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(150)
        hay = await page.evaluate("SoyaCore.views.stock.cantidad(SoyaCore.store.todos('stock')[0].id)")
        check("mantenimiento: tilde y aceite descontado del stock", hay == 18 and await page.is_checked('[data-tilde="L1-PRENSA-1"]'), str(hay))
        await page.click('#nav [data-view=equipos]'); await page.wait_for_timeout(150); await page.evaluate("document.querySelectorAll('#eq-grupos details').forEach(d => d.open = true)"); await page.wait_for_timeout(100)
        check("estado de equipos refleja la semana", 'Hecho' in await page.inner_text('#eq-grupos tr[data-equipo="L1-PRENSA-1"]'))
        await page.click('#nav [data-view=resumen]'); await page.wait_for_timeout(150)
        async with page.expect_download() as d:
            await page.evaluate("document.getElementById('datos-mas').open = true")  # 2.31: dentro de 'Backup y nube'
            await page.click('#btn-backup-exportar')
        dl = await d.value
        check("exporta el backup", dl.suggested_filename.startswith('gestion_aceitera_backup_'))
        check("no pide nada a internet", all(u.startswith(('file://', 'data:', 'blob:')) for u in reqs), str([u for u in reqs if not u.startswith(('file://','data:','blob:'))][:3]))
        check("sin bloqueos de seguridad (CSP)", not csp, str(csp[:3]))
        check("sin errores de JavaScript", not errs, str(errs[:3]))
        await b.close()
    return ok
terminar(asyncio.run(main()))
