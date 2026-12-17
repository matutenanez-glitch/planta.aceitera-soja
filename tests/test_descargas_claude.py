"""Descargas dentro de Claude (claude.ai/artifact): con window.claude simulado, el PDF va por claude.use('downloads')."""
import asyncio, subprocess, sys, time
from playwright.async_api import async_playwright
from comun import DIST, arg, terminar
DIR = arg(1, DIST / 'prueba-claude')
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
SIMULADO = """
window.__guardados = []; window.__modo = 'ok';
window.claude = { use: (n) => new Promise((r) => setTimeout(() => r(n === 'downloads' ? { save: async ({ filename, data }) => {
  if (window.__modo === 'no') throw { code: 'declined', message: 'no' };
  if (window.__modo === 'mal') throw { code: 'unavailable', message: 'x' };
  window.__guardados.push({ filename, size: data.size, tipo: Object.prototype.toString.call(data) }); return { status: 'saved' }; } } : null), 50)) };
"""
async def abrir_pdf(page):
    await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
    await page.click('#rec-en-planta [data-comprobante]'); await page.wait_for_timeout(200)
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8772', '-d', DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            # Dentro de Claude
            ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
            await ctx.add_init_script(SIMULADO)
            page = await ctx.new_page()
            errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
            descargas = []; page.on('download', lambda d: descargas.append(d.suggested_filename))
            await page.goto('http://localhost:8772/index.html#recepcion'); await page.wait_for_timeout(800)
            await abrir_pdf(page)
            await page.click('#comp-descargar'); await page.wait_for_timeout(300)
            g = await page.evaluate('window.__guardados')
            check("dentro de Claude, 'Descargar PDF' pasa por las descargas de Claude", len(g) == 1 and g[0]['filename'].startswith('pesadas_') and g[0]['filename'].endswith('.pdf') and g[0]['size'] > 1000 and 'Blob' in g[0]['tipo'], str(g))
            check("y no intenta la descarga directa (la que Claude bloquea)", not descargas, str(descargas))
            await page.evaluate("window.__modo = 'no'"); await page.click('#comp-descargar'); await page.wait_for_timeout(300)
            check("si el usuario dice que no, no muestra error", 'No se pudo descargar' not in await page.inner_text('#toast-container'))
            await page.evaluate("window.__modo = 'mal'"); await page.click('#comp-descargar'); await page.wait_for_timeout(300)
            check("si Claude no puede, avisa y sugiere Vercel", 'plantaaceitera-soja.vercel.app' in await page.inner_text('#toast-container'))
            await page.evaluate("window.__modo = 'ok'"); await page.click('#comp-cerrar')
            await page.evaluate("document.getElementById('datos-mas').open = true")  # 2.31: dentro de 'Backup y nube'
            await page.click('#btn-backup-exportar'); await page.wait_for_timeout(300)
            g = await page.evaluate('window.__guardados')
            check("el backup (Exportar) también", any(x['filename'].endswith('.json') for x in g), str(g))
            check("sin errores", not errs, str(errs[:2]))
            await ctx.close()
            # Fuera de Claude (Vercel / PC): descarga normal
            ctx = await b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
            page = await ctx.new_page()
            await page.goto('http://localhost:8772/index.html#recepcion'); await page.wait_for_timeout(800)
            await abrir_pdf(page)
            async with page.expect_download() as d:
                await page.click('#comp-descargar')
            check("fuera de Claude descarga como siempre", (await d.value).suggested_filename.startswith('pesadas_'))
            await b.close()
    finally:
        srv.terminate()
    return res
terminar(asyncio.run(main()))
