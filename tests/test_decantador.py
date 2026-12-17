"""v2.24.1: la Extrusora tanques pasa a llamarse Decantador, con su historial."""
import asyncio
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, terminar, SEMBRAR, leer
AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
SEED = {
  'soya_mantenimiento': [{"id": "v1", "fecha": "2026-11-21 11:00", "lugar": "TQ", "equipoId": "TQ-EXTRUSORA", "equipo": "Extrusora tanques", "tipo": "Extrusor", "tarea": "Engrase", "usados": [{"itemId": "g1", "nombre": "Grasa litio", "unidad": "kg", "cantidad": 0.5}], "repuestos": "", "estado": "operativo", "rutina": False, "observaciones": ""}],
  'soya_stock_items': [{"id": "g1", "fecha": "2026-11-01 10:00", "nombre": "Grasa litio", "categoria": "Grasa", "unidad": "kg", "minimo": 1}],
  'soya_stock_movimientos': [{"id": "m1", "fecha": "2026-11-01 10:00", "itemId": "g1", "tipo": "alta", "cantidad": 5, "nota": ""}],
}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1440, 'height': 1000}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 11, 25, 15, 0, tzinfo=AR))
        await page.goto(APP + '#recepcion')
        await page.evaluate(SEMBRAR, SEED)
        await page.reload(); await page.wait_for_timeout(400)
        r = await page.evaluate(leer('mantenimiento') + '[0]')
        check("el registro viejo pasa a Decantador", r['equipo'] == 'Decantador' and r['tipo'] == 'Decantador' and r['equipoId'] == 'TQ-EXTRUSORA', str(r))
        await page.click('[data-view="mantenimiento"]'); await page.wait_for_timeout(300)
        hist = await page.inner_text('#view-mantenimiento')
        check("en Mantenimientos se llama Decantador", 'Decantador' in hist and 'Extrusora' not in hist)
        await page.click('[data-para="equipo"]')
        await page.select_option('#mant-lugar', 'TQ')
        ops = await page.eval_on_selector_all('#mant-equipo option', 'o=>o.map(x=>x.textContent)')
        check("se elige como Decantador en Tanques de aceite", 'Decantador' in ops, str(ops))
        await page.click('[data-view="equipos"]'); await page.wait_for_timeout(300); await page.evaluate("document.querySelectorAll('#eq-grupos details').forEach(d => d.open = true)"); await page.wait_for_timeout(100)
        fila = await page.inner_text('#eq-grupos tr[data-equipo="TQ-EXTRUSORA"]')
        check("Estado de equipos: Decantador con su historial", 'Decantador' in fila and '21/11' in fila, fila.replace('\n', ' | ').replace('\t', ' '))
        await page.click('#eq-grupos tr[data-equipo="TQ-EXTRUSORA"] button')
        sub = await page.inner_text('#eq-dialogo-sub')
        check("su historial dice Tanques de aceite · Decantadores", sub.startswith('Tanques de aceite · Decantadores'), sub)
        await page.keyboard.press('Escape')
        await page.click('[data-view="stock"]'); await page.wait_for_timeout(300)
        await page.click('#stock-agregar')
        ops = await page.eval_on_selector_all('#stock-categoria option', 'o=>o.map(x=>x.textContent)')
        check("en el stock hay repuestos para Decantadores", any('Decantadores' in o for o in ops), str(ops))
        check("sin errores", not errs, str(errs[:2]))
        await b.close()
    return res
terminar(asyncio.run(main()))
