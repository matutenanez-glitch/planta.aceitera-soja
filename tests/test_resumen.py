"""v2.31: Resumen simple (qué entró, qué se produjo, qué salió) y la letra.

- Por mes: los días que cuenta, las tres columnas (con la variación en palabras contra los
  mismos días del mes anterior, si el mes está en curso), dos gráficos y la tabla día por
  día con el total (tocando un día se abre).
- Por día: las mismas tres columnas y una tabla por cosa (entraron, turnos, salieron).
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

        # ---------- Por mes (en curso): qué entró, qué se produjo, qué salió ----------
        check("abre en el mes actual, marcado 'Mes en curso'", await page.inner_text('#res-mes-titulo') == 'Diciembre 2026' and await page.is_visible('#res-mes-curso'))
        check("dice qué días cuenta", await page.inner_text('#res-mes-periodo') == 'Del 1 al 17 de diciembre (hasta hoy).')
        cols = await page.eval_on_selector_all('#res-mes-kpis .flujo-col', 'els => els.map(e => e.innerText.replace(/\\n+/g, " | "))')
        check("tres partes en el orden de la soja: entró, se produjo, salió (numeradas)", len(cols) == 3 and cols[0].startswith('1 | Entró a la planta') and cols[1].startswith('2 | Se produjo') and cols[2].startswith('3 | Salió de la planta'), str(cols))
        check("entró: soja con camiones, humedad y la variación en palabras", cols and all(x in cols[0] for x in ['60,0 tn de soja', 'En 2 camiones', 'Humedad promedio: 14,0%', '100 % más que del 1 al 17 de noviembre']), cols[0] if cols else '')
        check("se produjo: aceite (con tanques) y expeller", len(cols) > 1 and all(x in cols[1] for x in ['3.050 L de aceite', '2 tanques', '12,0 tn de expeller']), cols[1] if len(cols) > 1 else '')
        check("salió: expeller y aceite, con sus camiones", len(cols) > 2 and all(x in cols[2] for x in ['28,0 tn de expeller', 'En 1 camión', '0 kg de aceite', 'No salieron camiones con aceite']), cols[2] if len(cols) > 2 else '')
        check("cada parte con su gráfico al lado (3) y nada de 'null'", await page.locator('#res-mes-kpis .res-fila .res-fila-grafico svg[role=img]').count() == 3 and 'null' not in await page.inner_text('#res-mes'))
        prom = await page.eval_on_selector_all('#res-mes-kpis .viz-promedio-texto', 'ts => ts.map(t => t.textContent)')
        check("soja y aceite con la línea del promedio de los días trabajados", prom == ['Promedio 30,0 tn', 'Promedio 3.050 L'], str(prom))
        check("la tabla día por día queda plegada (Ver más)", not await page.is_visible('#tbody-resumen'))
        await page.click('#res-tabla summary'); await page.wait_for_timeout(150)
        filas = await page.eval_on_selector_all('#tbody-resumen tr', 'els => els.map(e => [...e.children].map(c => c.innerText))')
        check("al abrirla: día por día, el más reciente arriba, con la unidad en cada número", await page.is_visible('#tbody-resumen') and filas == [['Jueves 10', '15,0 tn', '-', '-', '-', '-', '-'], ['Jueves 3', '45,0 tn', '3.050 L', '12,0 tn', '28,0 tn', '-', '14,0%']], str(filas))
        total = await page.eval_on_selector_all('#res-mes-total tr', 'els => els.map(e => [...e.children].map(c => c.innerText))')
        check("con el total del mes al pie", total == [['Total del mes', '60,0 tn', '3.050 L', '12,0 tn', '28,0 tn', '-', '14,0%']], str(total))

        # ---------- Tocar un día de la tabla ----------
        await page.click('#tbody-resumen button:has-text("Jueves 3")'); await page.wait_for_timeout(300)
        check("tocando el día se abre su resumen", await page.is_visible('#res-dia') and await page.inner_text('#res-dia-titulo') == 'Jueves 3 de diciembre de 2026')
        cols = await page.eval_on_selector_all('#res-dia-kpis .flujo-col', 'els => els.map(e => e.innerText.replace(/\\n+/g, " | "))')
        check("el día tiene las mismas tres partes en columnas (en kg)", len(cols) == 3 and '45.000 kg de soja' in cols[0] and '3.050 L de aceite' in cols[1] and '28.000 kg de expeller' in cols[2], str(cols))
        tabla = lambda sel: page.eval_on_selector_all(sel + ' tr', 'els => els.map(e => [...e.children].map(c => c.innerText))')
        entraron = await tabla('#res-dia-entraron')
        check("camiones que entraron", entraron == [['07:40', 'Empresa 3', 'Soja', '45.000 kg', '14,0%']], str(entraron))
        turnos = await tabla('#res-dia-turnos')
        check("producción por turno, con los que faltan cargar", len(turnos) == 3 and turnos[0] == ['Turno 1 (00 a 08 h)', 'Ana Gómez', '3.050 L', '12.000 kg'] and turnos[1][1] == 'Falta cargar' and turnos[2][1] == 'Falta cargar', str(turnos))
        salieron = await tabla('#res-dia-salieron')
        check("camiones que salieron", salieron == [['16:30', 'Expeller', 'Tambo Sur', '28.000 kg']], str(salieron))

        # Un día sin nada
        await page.click('[data-mover-dia="1"]'); await page.wait_for_timeout(200)
        check("un día sin camiones lo dice", 'No entraron camiones este día.' in await page.inner_text('#res-dia-entraron') and 'No salieron camiones este día.' in await page.inner_text('#res-dia-salieron'))

        # ---------- Un mes que ya terminó ----------
        await page.click('#res-tab-mes'); await page.click('[data-mover-mes="-1"]'); await page.wait_for_timeout(300)
        texto_mes = await page.inner_text('#res-mes-kpis')
        check("noviembre: sin 'Mes en curso', el mes entero y sin producción", await page.inner_text('#res-mes-titulo') == 'Noviembre 2026' and not await page.is_visible('#res-mes-curso') and await page.inner_text('#res-mes-periodo') == 'Del 1 al 30 de noviembre.' and '80,0 tn' in texto_mes and 'No hay turnos cargados' in texto_mes, texto_mes.replace('\n', ' | '))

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
