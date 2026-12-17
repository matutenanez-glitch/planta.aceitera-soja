"""v2.29.1: la app entra en cualquier pantalla (celular, el panel de Claude, notebook) y
WhatsApp manda el comprobante como PDF.

- En cada pantalla y a 390, 820, 1024 y 1366 px, ningún texto se sale de su recuadro
  ni de la pantalla, y no aparece barra de desplazamiento de costado.
- Debajo de 1024 px el menú se esconde y se abre con "Menú"; se cierra al elegir.
- WhatsApp y Compartir mandan el PDF por el menú de compartir del sistema; si el equipo
  no lo permite, se descarga el PDF (y WhatsApp se abre para adjuntarlo).
"""
import asyncio, subprocess, sys, time
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import DIST, esperar_listo, terminar

AR = timezone(timedelta(hours=-3))
PUERTO = 8779
VISTAS = ['inicio', 'recepcion', 'despacho', 'despachoAceite', 'silo', 'produccion', 'aceite', 'equipos', 'mantenimiento', 'stock', 'resumen']
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)

# Textos que se salen de su recuadro (fuera de lo que tiene barra propia) o de la pantalla.
MEDIR = r"""() => {
  const fuera = [];
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const conBarra = (e) => { for (let p = e.parentElement; p && !p.matches('main'); p = p.parentElement) { const ox = getComputedStyle(p).overflowX; if (ox !== 'visible') return true; } return false; };
  const vista = document.querySelector('.view:not([hidden])');
  for (const raiz of [vista, document.querySelector('main > header')]) for (const e of raiz.querySelectorAll('*')) {
    if (!vis(e) || e.closest('dialog:not([open])')) continue;
    const texto = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!texto || conBarra(e)) continue;
    const r = e.getBoundingClientRect();
    const P = (e.closest('.glass-panel') || raiz).getBoundingClientRect();
    if (r.right > P.right + 1 || r.left < P.left - 1 || r.right > innerWidth + 1) fuera.push(e.textContent.trim().slice(0, 30));
    const cs = getComputedStyle(e);
    // (lo que recorta a propósito, como los rótulos solo para lectores de pantalla, no cuenta)
    if (e.scrollWidth > e.clientWidth + 1 && cs.display !== 'inline' && cs.overflowX === 'visible' && cs.textOverflow !== 'ellipsis') fuera.push('(apretado) ' + e.textContent.trim().slice(0, 30));
  }
  const main = document.querySelector('main');
  return { fuera: [...new Set(fuera)], costado: main.scrollWidth - main.clientWidth };
}"""

# Menú de compartir simulado: guarda lo que se compartió.
COMPARTIR_OK = """
  Object.defineProperty(navigator, 'canShare', { value: (d) => !!(d && d.files && d.files.length), configurable: true });
  Object.defineProperty(navigator, 'share', { value: async (d) => { window.__compartido = (d.files || []).map((f) => `${f.name}|${f.type}|${f.size}`); }, configurable: true });
"""
COMPARTIR_NO = """
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('no', 'NotAllowedError'); }, configurable: true });
"""


async def abrir(b, ancho, alto=900, init=None):
    ctx = await b.new_context(viewport={'width': ancho, 'height': alto}, timezone_id='America/Argentina/Buenos_Aires', accept_downloads=True)
    if init: await ctx.add_init_script(init)
    page = await ctx.new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    await page.clock.set_fixed_time(datetime(2026, 12, 17, 10, 30, tzinfo=AR))
    await page.goto(f'http://localhost:{PUERTO}/prueba/'); await esperar_listo(page); await page.wait_for_timeout(300)
    if await page.is_visible('#prueba-bienvenida'): await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
    return ctx, page, errs


async def pdf_de_la_ficha(page):
    await page.evaluate("SoyaCore.navegar('recepcion')"); await page.wait_for_timeout(200)
    await page.click('#rec-en-planta-lista li:first-child [data-comprobante]'); await page.wait_for_timeout(200)


async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PUERTO), '-d', str(DIST / 'web')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()

            # ---------- Nada se sale, en cada pantalla y tamaño ----------
            # 2.31: también en Exterior (letras más grandes) y en Noche
            for tema, ancho in [('claro', 390), ('claro', 820), ('claro', 1024), ('claro', 1366), ('exterior', 390), ('exterior', 820), ('exterior', 1024), ('exterior', 1366), ('oscuro', 1366)]:
                ctx, page, errs = await abrir(b, ancho)
                await page.evaluate(f"SoyaCore.tema.poner('{tema}')"); await page.wait_for_timeout(100)
                malos = {}
                for v in VISTAS:
                    await page.evaluate(f"SoyaCore.navegar('{v}')"); await page.wait_for_timeout(200)
                    m = await page.evaluate(MEDIR)
                    if m['fuera'] or m['costado'] > 0: malos[v] = (m['costado'], m['fuera'][:3])
                check(f"{tema} {ancho} px: ningún texto se sale y no hay barra de costado", not malos, str(malos)[:300])
                check(f"{tema} {ancho} px: sin errores", not errs, str(errs[:2]))
                await ctx.close()

            # ---------- Menú en pantallas angostas ----------
            ctx, page, errs = await abrir(b, 820)
            lado = lambda: page.evaluate("document.querySelector('#menu-lateral').getBoundingClientRect().right")
            check("820 px: el menú está escondido y aparece el botón Menú", await lado() <= 0 and await page.is_visible('#btn-menu'))
            await page.click('#btn-menu'); await page.wait_for_timeout(350)
            check("Menú lo abre (con fondo oscuro)", await lado() > 200 and await page.is_visible('#menu-fondo') and await page.get_attribute('#btn-menu', 'aria-expanded') == 'true')
            await page.click('#nav [data-view=silo]'); await page.wait_for_timeout(350)
            check("al elegir una pantalla se cierra y la muestra", await lado() <= 0 and await page.is_visible('#view-silo') and await page.is_hidden('#menu-fondo'))
            await page.click('#btn-menu'); await page.wait_for_timeout(350)
            await page.keyboard.press('Escape'); await page.wait_for_timeout(350)
            check("Escape lo cierra", await lado() <= 0)
            await page.click('#btn-menu'); await page.wait_for_timeout(350)
            await page.mouse.click(800, 500); await page.wait_for_timeout(350)
            check("tocar afuera lo cierra", await lado() <= 0)
            await ctx.close()
            ctx, page, errs = await abrir(b, 1366)
            check("1366 px: el menú está siempre y no hay botón Menú", await lado() > 200 and await page.is_hidden('#btn-menu'))
            await ctx.close()

            # ---------- WhatsApp manda el PDF ----------
            ctx, page, errs = await abrir(b, 1366, init=COMPARTIR_OK)
            await pdf_de_la_ficha(page)
            await page.click('#comp-whatsapp'); await page.wait_for_timeout(300)
            compartido = await page.evaluate("window.__compartido || []")
            check("WhatsApp: abre el menú de compartir con el PDF (no solo texto)", len(compartido) == 1 and compartido[0].endswith('.pdf|application/pdf|' + compartido[0].split('|')[-1]) and int(compartido[0].split('|')[-1]) > 1000, str(compartido))
            check("y dice que se elija WhatsApp", 'Elegí WhatsApp en el menú para mandar el PDF.' in await page.inner_text('#toast-container'))
            await page.evaluate("window.__compartido = null")
            await page.click('#comp-compartir'); await page.wait_for_timeout(300)
            check("Compartir también manda el PDF", len(await page.evaluate("window.__compartido || []")) == 1)
            check("la ayuda lo explica", 'WhatsApp y Compartir mandan el PDF' in await page.inner_text('#comp-ayuda'))
            await ctx.close()

            # Si el equipo no deja compartir archivos: se descarga el PDF
            ctx, page, errs = await abrir(b, 1366, init=COMPARTIR_NO)
            await pdf_de_la_ficha(page)
            async with page.expect_download() as d:
                await page.click('#comp-whatsapp')
            descarga = await d.value
            await page.wait_for_timeout(200)
            check("sin poder compartir: WhatsApp descarga el PDF para adjuntarlo", descarga.suggested_filename.endswith('.pdf') and 'adjuntalo en el chat de WhatsApp' in await page.inner_text('#toast-container'), descarga.suggested_filename)
            async with page.expect_download() as d:
                await page.click('#comp-compartir')
            check("y Compartir también lo descarga", (await d.value).suggested_filename.endswith('.pdf'))
            check("sin errores", not errs, str(errs[:2]))
            await ctx.close()
            await b.close()
    finally:
        srv.terminate()
    return res
terminar(asyncio.run(main()))
