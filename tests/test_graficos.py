"""Resumen del mes: los gráficos entran en su recuadro y las fechas no se pisan (1280, 1366, 1920, modo día)."""
import asyncio, subprocess, sys, time
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from comun import DIST, arg, terminar
AR = timezone(timedelta(hours=-3))
DIR = arg(1, DIST / 'web')
res = []
def check(n, c, x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'), n, x)
MEDIR = """() => { const fuera = []; let graficos = 0; document.querySelectorAll('#res-mes .glass-panel').forEach(panel => { const P = panel.getBoundingClientRect(); panel.querySelectorAll('svg').forEach(() => graficos++); panel.querySelectorAll('svg, svg path, svg text, svg rect').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > P.right - 1 || r.left < P.left + 1)) fuera.push(e.tagName + ' ' + (e.textContent || '').slice(0, 10)); }); });
  const t = [...document.querySelectorAll('#res-mes svg text.viz-eje')].map(x => x.getBoundingClientRect()); let pisadas = 0;
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const a = t[i], b = t[j]; if (Math.abs(a.top - b.top) < 2 && a.left < b.right - 0.5 && b.left < a.right - 0.5) pisadas++; }
  return { fuera, pisadas, graficos }; }"""
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8775', '-d', DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            for w, h, tema in [(1280, 720, 'oscuro'), (1366, 768, 'oscuro'), (1920, 1080, 'oscuro'), (1366, 768, 'claro')]:
                page = await (await b.new_context(viewport={'width': w, 'height': h}, timezone_id='America/Argentina/Buenos_Aires')).new_page()
                errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
                await page.clock.set_fixed_time(datetime(2026, 11, 26, 16, 0, tzinfo=AR))
                await page.goto('http://localhost:8775/prueba/'); await page.wait_for_timeout(700)
                await page.evaluate(f"localStorage.setItem('soya_tema', '{tema}')"); await page.reload(); await page.wait_for_timeout(600)
                if await page.is_visible('#prueba-bienvenida'): await page.click('#prueba-bienvenida button:has-text("Empezar a probar")')
                await page.click('#nav [data-view=resumen]'); await page.wait_for_timeout(400)
                m = await page.evaluate(MEDIR)
                check(f"{w}px {tema}: los 3 gráficos dentro de su recuadro", m['graficos'] == 3 and not m['fuera'], str(m['fuera'][:3]))
                check(f"{w}px {tema}: las fechas no se pisan", m['pisadas'] == 0, str(m['pisadas']))
                # Cambiar el tamaño de la ventana: se redibujan y siguen entrando
                await page.set_viewport_size({'width': w - 120, 'height': h}); await page.wait_for_timeout(400)
                m = await page.evaluate(MEDIR)
                check(f"{w - 120}px (achicando la ventana): siguen adentro", not m['fuera'] and m['pisadas'] == 0, str(m)[:120])
                check(f"{w}px {tema}: sin errores", not errs, str(errs[:2]))
                await page.close()
            await b.close()
    finally:
        srv.terminate()
    return res
terminar(asyncio.run(main()))
