"""v2.28: los datos se guardan en IndexedDB (entra mucho más que en localStorage).

- Al abrir la 2.28 sobre datos de la 2.27, pasan solos de localStorage a IndexedDB.
- Si una versión vieja vuelve a dejar datos en localStorage, se suman (gana el más nuevo).
- Entra el volumen de varios años (más de lo que entra en localStorage) y abre rápido.
- Una colección dañada no frena la app.
- Sin IndexedDB, sigue todo en localStorage como antes.
"""
import asyncio, json, time
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, SEMBRAR, esperar_listo, leer, recargar, terminar

AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

# Lo que dejaba la 2.27 en localStorage
CAMION = lambda id, empresa, mod=0, **k: dict({"id": id, "fecha": "2026-11-26 08:00", "producto": "Soja", "empresa": empresa, "conductor": "Luis", "patente": "AC123BD",
                                               "bruto": 30000, "tara": 10000, "neto": 20000, "humedad": None, "ficha": id, "modificado": mod}, **k)
SEED_227 = {
    'soya_camiones': [CAMION('c1', 'Agro Norte', 100), CAMION('c2', 'La Unión', 100, fecha='2026-11-26 09:00')],
    'soya_mantenimiento': [{"id": "m1", "fecha": "2026-11-21 12:00", "lugar": "L1", "equipoId": "L1-PRENSA-1", "equipo": "Prensa 1", "tipo": "Prensa",
                            "tarea": "Mantenimiento hecho", "rutina": True, "estado": "", "usados": [], "repuestos": "", "observaciones": "", "modificado": 100}],
    'soya_meta': {"schema": 2, "ultimoBackup": "2026-11-20T10:00:00.000Z"},
    'soya_planta': {"nombre": "Planta Demo"},
}

# Leer la base de IndexedDB directamente, sin pasar por la app
CLAVES_BASE = """async () => { const db = await new Promise((ok, mal) => { const r = indexedDB.open('gestion-aceitera'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  const claves = await new Promise((ok) => { const q = db.transaction('colecciones').objectStore('colecciones').getAllKeys(); q.onsuccess = () => ok(q.result); }); db.close(); return claves; }"""
VALOR_BASE = """async (clave) => { const db = await new Promise((ok, mal) => { const r = indexedDB.open('gestion-aceitera'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  const v = await new Promise((ok) => { const q = db.transaction('colecciones').objectStore('colecciones').get(clave); q.onsuccess = () => ok(q.result); }); db.close(); return v; }"""
PONER_BASE = """async ([clave, valor]) => { const db = await new Promise((ok, mal) => { const r = indexedDB.open('gestion-aceitera'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  await new Promise((ok) => { const tx = db.transaction('colecciones', 'readwrite'); tx.objectStore('colecciones').put(valor, clave); tx.oncomplete = ok; }); db.close(); }"""


async def cargar_camion(page, empresa, bruto='30000', tara='10000'):
    await page.click('#nav [data-view=recepcion]')
    await page.fill('#in-empresa', empresa); await page.fill('#in-conductor', 'Pepe')
    await page.fill('#in-bruto', bruto); await page.fill('#in-tara', tara); await page.dispatch_event('#in-tara', 'input')
    await page.click('#in-enviar'); await page.wait_for_timeout(200)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()

        # ---------- 1. Pasar de la 2.27 (localStorage) a IndexedDB ----------
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, timezone_id='America/Argentina/Buenos_Aires')
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 11, 26, 16, 0, tzinfo=AR))
        await page.goto(APP + '#recepcion'); await page.wait_for_timeout(300)
        await page.evaluate(SEMBRAR, SEED_227)
        await recargar(page)
        check("guarda en IndexedDB", await page.evaluate("SoyaCore.store.dondeGuarda()") == 'indexeddb')
        cam = await page.evaluate(leer('camiones'))
        check("los camiones de la 2.27 están", [c['id'] for c in cam] == ['c1', 'c2'] and 'Agro Norte' in await page.inner_text('#tbody-ingresos'), str([c['id'] for c in cam]))
        check("el mantenimiento de la 2.27 está", len(await page.evaluate(leer('mantenimiento'))) == 1)
        claves = sorted(await page.evaluate(CLAVES_BASE))
        check("en la base quedan las colecciones", claves == ['camiones', 'mantenimiento'], str(claves))
        ls = await page.evaluate("Object.keys(localStorage)")
        check("se liberó localStorage (los registros ya no están ahí)", 'soya_camiones' not in ls and 'soya_mantenimiento' not in ls, str(ls))
        check("lo chico sigue en localStorage (backup, datos de la planta)", 'soya_meta' in ls and 'soya_planta' in ls and 'Último backup: 20/11/2026' in await page.inner_text('#datos-backup'), str(ls))

        # ---------- 2. Lo nuevo queda guardado ----------
        await cargar_camion(page, 'Nuevo SA')
        await recargar(page)
        cam = await page.evaluate(leer('camiones'))
        en_base = await page.evaluate(VALOR_BASE, 'camiones')
        check("un camión nuevo sigue después de recargar", len(cam) == 3 and cam[-1]['empresa'] == 'Nuevo SA' and 'Nuevo SA' in await page.inner_text('#tbody-ingresos'))
        check("y está en la base", len(en_base) == 3 and en_base[-1]['empresa'] == 'Nuevo SA')

        # ---------- 3. Una versión vieja deja datos en localStorage: se suman ----------
        await page.evaluate("(d) => localStorage.setItem('soya_camiones', JSON.stringify(d))",
                            [CAMION('c2', 'La Unión (corregido)', 999, fecha='2026-11-26 09:00'), CAMION('c9', 'Desde la 2.27', 5, fecha='2026-11-26 10:00'), CAMION('c1', 'viejo, no debe ganar', 1)])
        await recargar(page)
        cam = {c['id']: c for c in await page.evaluate(leer('camiones'))}
        check("se suman los de localStorage", len(cam) == 4 and 'c9' in cam, str(list(cam)))
        check("gana el más nuevo de cada registro", cam['c2']['empresa'] == 'La Unión (corregido)' and cam['c1']['empresa'] == 'Agro Norte', f"{cam['c2']['empresa']} / {cam['c1']['empresa']}")
        check("y localStorage vuelve a quedar libre", await page.evaluate("localStorage.getItem('soya_camiones')") is None)

        # ---------- 4. Varios años de datos ----------
        # ~30.000 viajes terminados (unos 6 millones de caracteres): más de lo que entra en
        # localStorage (~5 millones). Son unos 8 años de una planta con 15 viajes por día.
        n = 30000
        await page.evaluate("""(n) => { const base = SoyaCore.store.todos('ingresos')[0]; const lista = [];
            for (let i = 0; i < n; i++) { const d = new Date(2024, 0, 1 + Math.floor(i / 30), 8, i % 60);
              lista.push(Object.assign({}, base, { id: 'h' + i, ficha: 'h' + i, terminado: true, empresa: 'Proveedor ' + (i % 40), fecha: d.toISOString().slice(0, 16).replace('T', ' '), modificado: 1 })); }
            return SoyaCore.store.importarBackup({ datos: { ingresos: lista } }); }""", n)
        tam = await page.evaluate("JSON.stringify(SoyaCore.store.todos('ingresos')).length")
        cabe_ls = await page.evaluate("""() => { const s = 'x'.repeat(500000); let i = 0; try { for (; i < 40; i++) localStorage.setItem('__t' + i, s); } catch (e) {} for (let j = 0; j < i; j++) localStorage.removeItem('__t' + j); return i * 500000; }""")
        check("son más datos de los que entran en localStorage", tam > cabe_ls, f"{tam / 1e6:.1f} M caracteres; localStorage ~{cabe_ls / 1e6:.1f} M")
        t0 = time.time()
        await recargar(page, 0)
        abrir = time.time() - t0
        check("después de recargar están todos", await page.evaluate(leer('camiones') + '.length') == n)
        check("y la app abre rápido igual", abrir < 5, f"{abrir:.2f} s")
        t0 = time.time()
        await cargar_camion(page, 'Uno más')
        await page.evaluate("SoyaCore.store.guardado()")
        guardar = time.time() - t0
        check("cargar un camión con todo eso sigue siendo ágil", guardar < 3, f"{guardar:.2f} s")
        await recargar(page, 0)
        check("y queda guardado", await page.evaluate(leer('camiones') + '.at(-1).empresa') == 'Uno más')
        check("sin errores", not errs, str(errs[:2]))
        await ctx.close()

        # ---------- 5. Una colección dañada no frena la app ----------
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000})
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#recepcion'); await page.wait_for_timeout(300)
        await page.evaluate(SEMBRAR, {'soya_mantenimiento': SEED_227['soya_mantenimiento']})
        await recargar(page)
        await page.evaluate(PONER_BASE, ['camiones', {'esto': 'no es una lista'}])
        await page.reload(); await esperar_listo(page); await page.wait_for_timeout(200)
        alerta = await page.inner_text('body')
        check("avisa que Recepción está dañada y dónde quedó la copia", 'Recepción de camiones' in alerta and 'camiones_dañado_' in alerta)
        check("lo demás funciona", len(await page.evaluate(leer('mantenimiento'))) == 1)
        claves = await page.evaluate(CLAVES_BASE)
        check("la copia del contenido dañado quedó en la base", any(k.startswith('camiones_dañado_') for k in claves), str(claves))
        check("sin errores de JavaScript", not errs, str(errs[:2]))
        await ctx.close()

        # ---------- 6. Sin IndexedDB: localStorage, como antes ----------
        ctx = await b.new_context(viewport={'width': 1440, 'height': 1000})
        await ctx.add_init_script("Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true })")
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(APP + '#recepcion'); await esperar_listo(page)
        check("sin IndexedDB guarda en localStorage", await page.evaluate("SoyaCore.store.dondeGuarda()") == 'localStorage')
        await cargar_camion(page, 'Sin base SA')
        await page.reload(); await esperar_listo(page); await page.wait_for_timeout(200)
        ls = json.loads(await page.evaluate("localStorage.getItem('soya_camiones')") or '[]')
        check("el camión queda en localStorage y sigue después de recargar", len(ls) == 1 and ls[0]['empresa'] == 'Sin base SA' and 'Sin base SA' in await page.inner_text('#tbody-ingresos'))
        check("sin errores", not errs, str(errs[:2]))
        await b.close()
    return res
terminar(asyncio.run(main()))
