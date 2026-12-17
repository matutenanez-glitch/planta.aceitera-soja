"""v2.30: Resumen rediseñado (frase, totales en lista, calendario del mes, turnos y camiones del día) y la letra.

- Por mes: la frase de arriba, los totales con la variación contra los mismos días del mes
  anterior (si el mes está en curso), el calendario (un recuadro por día, tocándolo se abre
  el día) y la tabla plegada.
- Por día: la frase, los 3 turnos y los camiones en orden de hora.
- La letra IBM Plex Sans se carga en la app, en el archivo único (con la CSP del archivo) y
  los litros se escriben "L".
"""
import asyncio
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, ARCHIVO, SEMBRAR, esperar_listo, terminar

AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

def camion(i, fecha, neto, humedad=None):
    c = {"id": f"c{i}", "fecha": fecha, "fechaTara": fecha, "empresa": f"Empresa {i}", "conductor": "Pepe", "carga": "Soja", "destino": "silo1", "bruto": neto + 10000, "tara": 10000, "neto": neto}
    if humedad is not None: c["humedad"] = humedad
    return c

DATOS = {
    'soya_camiones': [
        camion(1, '2026-11-03 08:00', 30000), camion(2, '2026-11-20 08:00', 50000),
        camion(3, '2026-12-03 07:40', 45000, 14.0), camion(4, '2026-12-10 09:00', 15000),
    ],
    'soya_produccion': [
        {"id": "p1", "fecha": "2026-12-03 07:58", "dia": "2026-12-03", "turno": "Turno 1 (00:00 - 08:00)", "operador": "Ana Gómez", "aceite": 3050, "expeller": 12000},
    ],
    'soya_expeller': [
        {"id": "e1", "fecha": "2026-12-03 16:30", "empresa": "Tambo Sur", "conductor": "Luis", "bruto": 40000, "tara": 12000, "neto": 28000},
    ],
}
FUENTE = """async () => { await document.fonts.ready; await new Promise(r => setTimeout(r, 300));
  const caras = [...document.fonts].filter(f => f.family.replace(/"/g, '') === 'IBM Plex Sans');
  return { cargadas: caras.filter(f => f.status === 'loaded').length, error: caras.filter(f => f.status === 'error').length,
           usada: getComputedStyle(document.body).fontFamily }; }"""
texto = lambda page, sel: page.evaluate(f"document.querySelector('{sel}').innerText.replace(/\\u00a0/g, ' ')")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1366, 'height': 900}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 10, 0, tzinfo=AR))
        await page.goto(APP); await esperar_listo(page)
        await page.evaluate(SEMBRAR, DATOS)
        # (cambiar solo el #… no recarga la página: por eso el reload)
        await page.evaluate("location.hash = '#resumen'"); await page.reload(); await esperar_listo(page); await page.wait_for_timeout(300)

        # ---------- Por mes (en curso) ----------
        check("abre en el mes actual, marcado 'Mes en curso'", await page.inner_text('#res-mes-titulo') == 'Diciembre 2026' and await page.is_visible('#res-mes-curso'))
        frase = await texto(page, '#res-mes-frase')
        check("la frase cuenta lo principal del mes", frase == 'En lo que va de diciembre entraron 60,0 tn de soja en 2 camiones y se produjeron 3.050 L de aceite y 12,0 tn de expeller.', frase)
        kpis = await texto(page, '#res-mes-kpis')
        check("compara contra los mismos días del mes anterior", 'Variación contra el 1 al 17 de noviembre' in kpis, kpis[:80])
        check("soja: el doble que del 1 al 17 de noviembre (el camión del 20 no cuenta)", '60,0 tn' in kpis and '+100 %' in kpis, kpis.replace('\n', ' | ')[:200])
        check("6 totales en lista y ningún 'null'", await page.locator('#res-mes-kpis > div').count() == 6 and 'null' not in await page.inner_text('#res-mes'))
        check("la variación explica contra qué compara", await page.get_attribute('#res-mes-kpis .variacion.sube', 'title') == '100 % más que el 1 al 17 de noviembre')

        # Calendario
        celdas = await page.locator('#res-calendario .cal-dia').count()
        botones = await page.locator('#res-calendario button.cal-dia').count()
        check("calendario: un recuadro por día (31) y se pueden tocar los que ya pasaron (17)", celdas == 31 and botones == 17, f'{celdas} / {botones}')
        corrimiento = await page.evaluate("[...document.querySelector('#res-calendario').children].findIndex(e => e.classList.contains('cal-dia')) - 7")
        check("la semana empieza el lunes (el 1 de diciembre de 2026 es martes)", corrimiento == 1, str(corrimiento))
        d3 = await page.get_attribute('#res-calendario [data-dia="2026-12-03"]', 'class'); d10 = await page.get_attribute('#res-calendario [data-dia="2026-12-10"]', 'class')
        check("el fondo depende de la soja del día (más soja, más claro)", 'cal-n5' in d3 and 'cal-n2' in d10, f'{d3} | {d10}')
        check("el día con aceite tiene su barra, y hoy está marcado", await page.locator('#res-calendario [data-dia="2026-12-03"] .barra').count() == 1 and await page.locator('#res-calendario [data-dia="2026-12-10"] .barra').count() == 0 and 'cal-hoy' in await page.get_attribute('#res-calendario [data-dia="2026-12-17"]', 'class'))
        etiqueta = await page.get_attribute('#res-calendario [data-dia="2026-12-03"]', 'aria-label')
        check("cada día se lee entero con lector de pantalla", etiqueta == 'Jueves 3 de diciembre de 2026: 45.000 kg de soja, 3.050 L de aceite', etiqueta)
        check("la tabla queda plegada", not await page.is_visible('#tbody-resumen') and await page.locator('#tbody-resumen tr').count() == 2)
        await page.click('#res-tabla summary'); await page.wait_for_timeout(150)
        check("al abrirla muestra los días con movimiento", await page.is_visible('#tbody-resumen') and 'Jueves 3 de diciembre' in await page.inner_text('#tbody-resumen'))

        # ---------- Tocar un día del calendario ----------
        await page.click('#res-calendario [data-dia="2026-12-03"]'); await page.wait_for_timeout(300)
        check("tocando el día se abre su resumen", await page.is_visible('#res-dia') and await page.inner_text('#res-dia-titulo') == 'Jueves 3 de diciembre de 2026')
        frase = await texto(page, '#res-dia-frase')
        check("la frase del día", frase == 'Entró 1 camión de soja con 45,0 tn (14,0% de humedad promedio) y se produjeron 3.050 L de aceite y 12,0 tn de expeller. Salió 1 camión con expeller.', frase)
        turnos = await page.inner_text('#res-dia-turnos')
        check("los 3 turnos, con el cargado y los que faltan", await page.locator('#res-dia-turnos .turno-resumen').count() == 3 and 'Ana Gómez' in turnos and '3.050 L' in turnos and turnos.count('Falta cargar') == 2, turnos.replace('\n', ' | '))
        items = await page.eval_on_selector_all('#res-dia-camiones > li', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))')
        check("los camiones en orden de hora (entra la soja, sale el expeller)", len(items) == 2 and items[0].startswith('07:40') and 'Ingreso de soja' in items[0] and '45.000 kg' in items[0] and items[1].startswith('16:30') and 'Despacho de expeller' in items[1], str(items))
        check("totales del día en lista", await page.locator('#res-dia-kpis > div').count() == 6 and '45.000 kg' in await page.inner_text('#res-dia-kpis'))

        # Un día sin nada
        await page.click('[data-mover-dia="1"]'); await page.wait_for_timeout(200)
        check("un día sin movimientos lo dice", await texto(page, '#res-dia-frase') == 'No hay movimientos cargados este día.' and 'No hubo camiones este día.' in await page.inner_text('#res-dia-camiones'))

        # ---------- Un mes que ya terminó ----------
        await page.click('#res-tab-mes'); await page.click('[data-mover-mes="-1"]'); await page.wait_for_timeout(300)
        frase = await texto(page, '#res-mes-frase')
        check("noviembre: sin 'Mes en curso' y la frase en pasado", await page.inner_text('#res-mes-titulo') == 'Noviembre 2026' and not await page.is_visible('#res-mes-curso') and frase == 'En noviembre entraron 80,0 tn de soja en 2 camiones y no hay producción cargada.', frase)
        check("noviembre: los 30 días se pueden tocar", await page.locator('#res-calendario button.cal-dia').count() == 30)

        # ---------- Letra y litros ----------
        f = await page.evaluate(FUENTE)
        check("la letra IBM Plex Sans se carga en la app", f['cargadas'] >= 2 and not f['error'] and f['usada'].startswith('"IBM Plex Sans"'), str(f))
        check("los litros se escriben 'L'", await page.evaluate("SoyaCore.ui.fmt.litros(1525)") == '1.525 L')
        check("sin errores", not errs, str(errs[:2]))
        await page.close()

        # Archivo único: la letra va adentro (la CSP del archivo solo deja letras data:)
        page = await (await b.new_context(viewport={'width': 1366, 'height': 900})).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        await page.goto(ARCHIVO.as_uri()); await esperar_listo(page)
        f = await page.evaluate(FUENTE)
        check("archivo único: la letra se carga sin internet y sin archivos al lado", f['cargadas'] >= 1 and not f['error'], str(f))
        check("archivo único: sin errores (ni de la CSP)", not errs, str(errs[:2]))
        await b.close()
    terminar(res)

asyncio.run(main())
