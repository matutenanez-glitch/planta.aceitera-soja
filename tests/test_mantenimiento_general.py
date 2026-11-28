"""v2.27: en Mantenimientos, los repuestos de TODO el mantenimiento se cargan juntos (sin elegir equipo)."""
import asyncio, json
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, terminar
AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

I = lambda id, nombre, cat, unidad, minimo: {"id": id, "fecha": "2026-11-01 08:00", "nombre": nombre, "codigo": "", "categoria": cat, "unidad": unidad, "minimo": minimo, "ubicacion": ""}
M = lambda id, item, cant: {"id": id, "fecha": "2026-11-01 08:00", "itemId": item, "tipo": "alta", "cantidad": cant, "nota": ""}
SEED = {
    'soya_stock_items': [I('ac', 'Aceite ISO VG 220', 'Aceite', 'litros', 20), I('gr', 'Grasa EP2', 'Grasa', 'kg', 2), I('cr', 'Crapodina de prensa', 'Prensa', 'unidades', 2),
                         I('ro', 'Rodamiento 6205', 'Bomba', 'unidades', 1), I('ll', 'Llave 46', 'General', 'unidades', 1)],
    'soya_stock_movimientos': [M('m1', 'ac', 60), M('m2', 'gr', 5), M('m3', 'cr', 6), M('m4', 'ro', 4), M('m5', 'll', 1)],
}
leer = "JSON.parse(localStorage.getItem('soya_mantenimiento') || '[]')"
hay = lambda id: f"SoyaCore.views.stock.existencias().get('{id}')"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1440, 'height': 1100}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 11, 28, 14, 0, tzinfo=AR))
        await page.goto(APP)
        await page.evaluate("(d)=>{localStorage.clear(); for (const [k,v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v));}", SEED)
        await page.reload(); await page.wait_for_timeout(300)
        await page.click('#nav [data-view=mantenimiento]'); await page.wait_for_timeout(200)
        toasts = lambda: page.inner_text('#toast-container')

        # ---- Por defecto: todo el mantenimiento ----
        check("por defecto 'Todo el mantenimiento'", await page.get_attribute('[data-para="general"]', 'aria-pressed') == 'true' and await page.get_attribute('[data-para="equipo"]', 'aria-pressed') == 'false')
        check("sin elegir lugar ni equipo, ni 'cómo quedó'", await page.is_hidden('#mant-equipo-campos') and await page.is_hidden('#mant-estado-campo'))
        check("la ayuda lo explica", 'sin elegir equipo por equipo' in await page.inner_text('#mant-para-ayuda'))
        check("resumen de la semana vacío", await page.inner_text('#semana-usados') == 'Todavía no se anotaron repuestos en esta semana.')

        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(150)
        check("sin nada usado no se guarda", await page.evaluate(f"{leer}.length") == 0 and 'Agregá lo que se usó' in await toasts())

        # ---- Cargar todo junto ----
        await page.click('[data-agregar-uso="aceite"]')
        await page.select_option('#mant-usados li:nth-child(1) select', 'ac'); await page.fill('#mant-usados li:nth-child(1) input', '12'); await page.dispatch_event('#mant-usados li:nth-child(1) input', 'input')
        await page.click('[data-agregar-uso="grasa"]')
        await page.select_option('#mant-usados li:nth-child(2) select', 'gr'); await page.fill('#mant-usados li:nth-child(2) input', '1.5'); await page.dispatch_event('#mant-usados li:nth-child(2) input', 'input')
        await page.click('[data-agregar-uso="repuesto"]')
        grupos = await page.eval_on_selector_all('#mant-usados li:nth-child(3) select optgroup', 'g=>g.map(x=>x.label)')
        check("los repuestos agrupados por para qué son, los generales al final", [g.lower() for g in grupos] == ['para bombas', 'para prensas', 'generales'], str(grupos))
        await page.select_option('#mant-usados li:nth-child(3) select', 'cr'); await page.fill('#mant-usados li:nth-child(3) input', '2'); await page.dispatch_event('#mant-usados li:nth-child(3) input', 'input')
        await page.fill('#mant-piezas', 'Trapos'); await page.fill('#mant-tarea', 'Mantenimiento del sábado')
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(200)
        r = (await page.evaluate(leer))[-1]
        check("se guarda uno solo, de todo el mantenimiento", r['general'] is True and r['equipoId'] == '' and r['equipo'] == 'Todo el mantenimiento' and r['estado'] == '' and len(r['usados']) == 3 and r['repuestos'] == 'Trapos' and r['tarea'] == 'Mantenimiento del sábado', json.dumps(r, ensure_ascii=False)[:300])
        check("aviso", 'Guardado lo que se usó en el mantenimiento: se descontó del stock.' in await toasts())
        check("se descontó del stock", await page.evaluate(hay('ac')) == 48 and await page.evaluate(hay('gr')) == 3.5 and await page.evaluate(hay('cr')) == 4)
        usados = await page.inner_text('#semana-usados')
        check("el resumen de la semana lo muestra", 'Aceite ISO VG 220 12 litros' in usados and 'Grasa EP2 1,5 kg' in usados and 'Crapodina de prensa 2 unidades' in usados, usados)
        check("no tildó ningún equipo", (await page.inner_text('#semana-total')).startswith('0 de'), await page.inner_text('#semana-total'))
        fila = await page.inner_text('#tbody-mantenimiento tr:first-child')
        check("en el historial: 'Todo el mantenimiento', sin 'cómo quedó'", 'Todo el mantenimiento' in fila and 'No es de un equipo' in fila and 'Operativo' not in fila, fila.replace('\n', ' | ').replace('\t', ' '))
        check("el formulario sigue en 'Todo el mantenimiento' y vacío", await page.get_attribute('[data-para="general"]', 'aria-pressed') == 'true' and await page.locator('#mant-usados li').count() == 0)

        # ---- Corregir ----
        await page.click('#tbody-mantenimiento tr:first-child [data-accion=editar]'); await page.wait_for_timeout(150)
        check("al corregir vuelve con todo puesto", await page.get_attribute('[data-para="general"]', 'aria-pressed') == 'true' and await page.locator('#mant-usados li').count() == 3 and await page.input_value('#mant-usados li:nth-child(1) input') == '12')
        await page.fill('#mant-usados li:nth-child(1) input', '10'); await page.dispatch_event('#mant-usados li:nth-child(1) input', 'input')
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(200)
        check("corregido: el stock se acomoda", await page.evaluate(hay('ac')) == 50 and (await page.evaluate(leer))[-1]['general'] is True)

        # ---- Estado de equipos y stock no lo toman como un equipo ----
        await page.click('#nav [data-view=equipos]'); await page.wait_for_timeout(200)
        grupos = await page.eval_on_selector_all('#eq-grupos [data-lugar]', 'g=>g.map(x=>x.dataset.lugar)')
        check("Estado de equipos: no aparece como equipo ni en 'Otros'", 'Todo el mantenimiento' not in await page.inner_text('#eq-grupos') and all(g != '_otros' for g in grupos), str(grupos))

        # ---- Un equipo ----
        await page.click('#nav [data-view=mantenimiento]'); await page.wait_for_timeout(200)
        await page.click('[data-para="equipo"]')
        check("'Un equipo' muestra lugar, equipo y cómo quedó", await page.is_visible('#mant-equipo-campos') and await page.is_visible('#mant-estado-campo'))
        await page.select_option('#mant-lugar', 'L1'); await page.dispatch_event('#mant-lugar', 'change')
        await page.select_option('#mant-equipo', 'L1-PRENSA-3'); await page.dispatch_event('#mant-equipo', 'change')
        await page.click('[data-agregar-uso="repuesto"]')
        grupos = await page.eval_on_selector_all('#mant-usados li select optgroup', 'g=>g.map(x=>x.label)')
        check("para un equipo, primero los de su tipo", grupos[0].lower() == 'para prensas', str(grupos))
        await page.select_option('#mant-usados li select', 'cr'); await page.fill('#mant-usados li input', '1'); await page.dispatch_event('#mant-usados li input', 'input')
        await page.fill('#mant-tarea', 'Cambio de crapodina')
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(200)
        r = (await page.evaluate(leer))[-1]
        check("se guarda para la prensa y la tilda", r['general'] is False and r['equipoId'] == 'L1-PRENSA-3' and await page.is_checked('[data-tilde="L1-PRENSA-3"]'), str(r)[:200])
        check("el resumen de la semana suma todo", 'Crapodina de prensa 3 unidades' in await page.inner_text('#semana-usados'), await page.inner_text('#semana-usados'))

        # ---- Atajos ----
        await page.click('#semana-anotar'); await page.wait_for_timeout(200)
        check("'Anotar repuestos del mantenimiento' pasa a 'Todo el mantenimiento'", await page.get_attribute('[data-para="general"]', 'aria-pressed') == 'true' and await page.evaluate("document.activeElement.dataset.agregarUso") == 'aceite')
        await page.evaluate("SoyaCore.views.mantenimiento.nuevoPara('L2-PRENSA-6')"); await page.wait_for_timeout(100)
        check("desde Estado de equipos va a 'Un equipo' con ese equipo", await page.get_attribute('[data-para="equipo"]', 'aria-pressed') == 'true' and await page.input_value('#mant-equipo') == 'L2-PRENSA-6')
        check("sin errores", not errs, str(errs[:2]))
        await b.close()
    return res
terminar(asyncio.run(main()))
