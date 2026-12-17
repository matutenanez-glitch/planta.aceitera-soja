"""v2.31: fotos en los mantenimientos, equipos en el orden de la sala y listas plegadas ("Ver más").

- Mantenimiento en curso: cada línea en el orden en que pasa la soja (Extrusor → Alimentación de
  prensas → Prensas → Expeller → Aceite) y las prensas en recuadros.
- Fotos: se achican (1024 px, JPEG), hasta 3, se quitan, se guardan con el registro, se ven en el
  historial con su visor y se corrigen al editar. Un archivo que no es foto avisa.
- Estado de equipos: la lista de cada lugar plegada ("Ver los N equipos"), con las partes de la línea.
- Barra lateral: el backup y la nube detrás de "Backup y nube".
- Archivo único: las fotos se ven con su CSP.
"""
import asyncio, struct, zlib
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import APP, ARCHIVO, esperar_listo, terminar

AR = timezone(timedelta(hours=-3))
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

def png(ancho, alto, color):
    """Una PNG lisa, sin librerías."""
    crudo = b''.join(b'\x00' + bytes(color) * ancho for _ in range(alto))
    def bloque(tipo, dato):
        return struct.pack('>I', len(dato)) + tipo + dato + struct.pack('>I', zlib.crc32(tipo + dato) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + bloque(b'IHDR', struct.pack('>IIBBBBB', ancho, alto, 8, 2, 0, 0, 0)) + bloque(b'IDAT', zlib.compress(crudo, 9)) + bloque(b'IEND', b'')

FOTO = lambda n, w=2000, h=1500, c=(200, 120, 40): {'name': f'foto{n}.png', 'mimeType': 'image/png', 'buffer': png(w, h, c)}
GRUPOS = ['Extrusor', 'Alimentación de prensas', 'Prensas', 'Expeller', 'Aceite']


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await (await b.new_context(viewport={'width': 1366, 'height': 900}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.set_fixed_time(datetime(2026, 12, 17, 10, 0, tzinfo=AR))
        await page.goto(APP + '#mantenimiento'); await esperar_listo(page)

        # ---------- Orden de la sala ----------
        grupos = await page.eval_on_selector_all('#semana-lugares [data-lugar="L1"] .mant-grupo', 'gs => gs.map(g => g.dataset.grupo)')
        check("Línea 1 en el orden en que pasa la soja", grupos == GRUPOS, str(grupos))
        tildes = await page.eval_on_selector_all('#semana-lugares [data-lugar="L2"] [data-tilde]', 'cs => cs.map(c => c.dataset.tilde)')
        check("Línea 2: empieza por el extrusor y termina en la bomba batea", tildes[:2] == ['L2-EXTRUSOR', 'L2-CR-EXTRUSOR'] and tildes[4:8] == ['L2-PRENSA-5', 'L2-PRENSA-6', 'L2-PRENSA-7', 'L2-PRENSA-8'] and tildes[-1] == 'L2-BOMBA-BATEA', str(tildes))
        check("las prensas van en recuadros (4 por línea)", await page.locator('#semana-lugares [data-lugar="L1"] .prensa-recuadro').count() == 4)
        await page.check('#semana-lugares [data-tilde="L1-PRENSA-3"]'); await page.wait_for_timeout(150)
        check("tildar una prensa la marca como hecha", 'hecho' in await page.get_attribute('#semana-lugares [data-tilde="L1-PRENSA-3"] >> xpath=ancestor::label', 'class'))
        check("la sala en curso se cuenta igual que antes", (await page.inner_text('#semana-total')) == '1 de 34 equipos')

        # ---------- Fotos ----------
        await page.click('[data-para="equipo"]')
        await page.select_option('#mant-lugar', 'L1'); await page.select_option('#mant-equipo', 'L1-PRENSA-1')
        await page.fill('#mant-tarea', 'Cambio de crapodinas')
        await page.set_input_files('#mant-fotos-input', [FOTO(1), FOTO(2, 1200, 1600, (30, 90, 160))]); await page.wait_for_timeout(500)
        check("dos fotos agregadas, con su miniatura", await page.locator('#mant-fotos li').count() == 2 and 'Agregar otra foto' in await page.inner_text('#mant-fotos-agregar'))
        tam = await page.evaluate("""Promise.all([...document.querySelectorAll('#mant-fotos img')].map(i => i.decode().then(() => [i.naturalWidth, i.naturalHeight, i.src.slice(0, 15)])))""")
        check("se achican: lado más largo 1024 px, en JPEG", tam == [[1024, 768, 'data:image/jpeg'], [768, 1024, 'data:image/jpeg']], str(tam))
        await page.set_input_files('#mant-fotos-input', [FOTO(3), FOTO(4)]); await page.wait_for_timeout(500)
        check("hasta 3 fotos: avisa y agrega solo una", await page.locator('#mant-fotos li').count() == 3 and 'hasta 3 fotos' in await page.inner_text('#toast-container') and await page.is_disabled('#mant-fotos-agregar'))
        await page.click('#mant-fotos [data-quitar-foto] >> nth=2'); await page.wait_for_timeout(100)
        check("se puede quitar una", await page.locator('#mant-fotos li').count() == 2 and not await page.is_disabled('#mant-fotos-agregar'))
        await page.set_input_files('#mant-fotos-input', [{'name': 'nota.txt', 'mimeType': 'text/plain', 'buffer': b'hola'}]); await page.wait_for_timeout(300)
        check("un archivo que no es foto avisa y no se agrega", 'Elegí una foto' in await page.inner_text('#toast-container') and await page.locator('#mant-fotos li').count() == 2)
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(300)
        regs = await page.evaluate("SoyaCore.store.todos('mantenimiento').filter(r => r.fotos && r.fotos.length)")
        r = regs[0] if regs else {}
        check("se guardan con el mantenimiento", len(regs) == 1 and len(r['fotos']) == 2 and all(f['dato'].startswith('data:image/jpeg;base64,') for f in r['fotos']), str(len(regs)))
        check("y ocupan poco (menos de 200 KB cada una)", r and all(len(f['dato']) < 200_000 for f in r['fotos']), str([len(f['dato']) for f in r.get('fotos', [])]))
        check("el formulario queda sin fotos para el próximo", await page.locator('#mant-fotos li').count() == 0)

        # Historial y visor
        boton = page.locator(f'#tbody-mantenimiento [data-ver-fotos="{r.get("id")}"]')
        check("el historial muestra la cámara con la cantidad", await boton.count() == 1 and (await boton.inner_text()).strip() == '2')
        await boton.click(); await page.wait_for_timeout(200)
        abierto = await page.evaluate("document.getElementById('foto-dialogo').open")
        ancho = await page.evaluate("document.getElementById('foto-grande').decode().then(() => document.getElementById('foto-grande').naturalWidth)")
        check("el visor abre la foto grande", abierto and ancho == 1024 and await page.inner_text('#foto-cuenta') == 'Foto 1 de 2' and 'Línea 1 · Prensa 1' in await page.inner_text('#foto-titulo'))
        await page.click('[data-foto-mover="1"]'); await page.wait_for_timeout(100)
        check("con la flecha pasa a la siguiente", await page.inner_text('#foto-cuenta') == 'Foto 2 de 2')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(100)
        check("y se cierra", not await page.evaluate("document.getElementById('foto-dialogo').open"))

        # Corregir: las fotos vuelven al formulario
        await page.click(f'#tbody-mantenimiento tr[data-id="{r.get("id")}"] [data-accion="editar"]'); await page.wait_for_timeout(200)
        check("al corregir, las fotos vuelven al formulario", await page.locator('#mant-fotos li').count() == 2)
        await page.click('#mant-fotos [data-quitar-foto] >> nth=0')
        await page.click('#form-mantenimiento button[type=submit]'); await page.wait_for_timeout(300)
        quedan = await page.evaluate(f"SoyaCore.store.buscar('mantenimiento', '{r.get('id')}').fotos.length")
        check("quitar una y guardar la saca del registro", quedan == 1 and (await page.inner_text(f'#tbody-mantenimiento [data-ver-fotos="{r.get("id")}"]')).strip() == '1', str(quedan))

        # ---------- Estado de equipos ----------
        await page.click('#nav [data-view=equipos]'); await page.wait_for_timeout(250)
        det = page.locator('#eq-grupos details[data-detalle="L1"]')
        texto = await det.evaluate("d => getComputedStyle(d.querySelector('summary .ver-mas-texto'), '::after').content")
        check("la lista de cada lugar queda plegada ('Ver los 13 equipos')", not await det.evaluate('d => d.open') and texto == '"Ver los 13 equipos"', texto)
        await det.locator('summary').click(); await page.wait_for_timeout(150)
        partes = await page.eval_on_selector_all('#eq-grupos [data-lugar="L1"] tr.fila-grupo', 'ts => ts.map(t => t.innerText.trim())')
        filas = await page.eval_on_selector_all('#eq-grupos [data-lugar="L1"] tbody tr[data-equipo]', 'ts => ts.map(t => t.dataset.equipo)')
        check("al abrirla, en el orden de la sala con el nombre de cada parte", partes == GRUPOS and filas[0] == 'L1-EXTRUSOR' and filas[-1] == 'L1-BOMBA-BATEA', f'{partes} {filas[:2]}')
        await page.click('#eq-filtros [data-filtro="sin"]'); await page.wait_for_timeout(150)
        check("con un filtro elegido, la lista se ve directo", await page.locator('#eq-grupos details[data-detalle="L2"]').evaluate('d => d.open'))

        # ---------- Barra lateral ----------
        check("Exportar e Importar quedan dentro de 'Backup y nube'", not await page.is_visible('#btn-backup-exportar') and await page.is_visible('#datos-backup'))
        await page.click('#datos-mas summary'); await page.wait_for_timeout(100)
        check("y se ven al abrirlo", await page.is_visible('#btn-backup-exportar') and await page.is_visible('#btn-cuenta'))
        check("sin errores", not errs, str(errs[:2]))
        await page.close()

        # ---------- Archivo único: las fotos se ven con su CSP ----------
        page = await (await b.new_context(viewport={'width': 1366, 'height': 900})).new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        await page.goto(ARCHIVO.as_uri() + '#mantenimiento'); await esperar_listo(page)
        await page.set_input_files('#mant-fotos-input', [FOTO(1, 800, 600)]); await page.wait_for_timeout(500)
        w = await page.evaluate("document.querySelector('#mant-fotos img').decode().then(() => document.querySelector('#mant-fotos img').naturalWidth)")
        check("archivo único: la foto se ve (CSP con imágenes data:)", w == 800 and not errs, f'{w} {errs[:2]}')
        await b.close()
    terminar(res)

asyncio.run(main())
