"""Cosas comunes de las pruebas: rutas del proyecto, versión y el resultado final.

Cada prueba se puede correr sola (`python tests/test_recepcion.py`) o todas juntas
con `npm test` (ver tests/README.md).
"""
import asyncio
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
APP = (RAIZ / 'app' / 'index.html').as_uri()          # la app tal cual, sin armar
DIST = RAIZ / 'dist'                                    # lo que arman los scripts/
VERSION = json.loads((RAIZ / 'package.json').read_text(encoding='utf-8'))['version']
ARCHIVO = DIST / f'gestion-aceitera-v{VERSION}.html'                  # un solo archivo
ARCHIVO_PRUEBA = DIST / f'gestion-aceitera-v{VERSION}-prueba.html'    # versión de prueba
SALIDA = RAIZ / 'tests' / 'salida'                      # capturas y PDF para mirar (no se suben)
SALIDA.mkdir(exist_ok=True)


def arg(i, defecto):
    """El argumento i de la línea de comandos, o el valor por defecto."""
    return sys.argv[i] if len(sys.argv) > i else str(defecto)


def terminar(resultados):
    """Muestra 'N/M OK' y sale con error si alguna comprobación falló."""
    print(f"\n{sum(resultados)}/{len(resultados)} OK")
    sys.exit(0 if resultados and all(resultados) else 1)


# ---------- Datos de la app (desde la 2.28 están en IndexedDB, no en localStorage) ----------
# Para page.evaluate(...): borran la base y localStorage; SEMBRAR además deja los datos
# de la prueba en localStorage, y al recargar la app los pasa a IndexedDB (como al
# actualizar desde la 2.27). Después de cualquiera de los dos hay que recargar la página.
BORRAR_DATOS = "async () => { await SoyaCore.store.borrarBase(); localStorage.clear(); }"
SEMBRAR = ("async (d) => { await SoyaCore.store.borrarBase(); localStorage.clear();"
           " for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v)); }")

# clave guardada → nombre de la colección en el código
COLECCION = {'camiones': 'ingresos', 'expeller': 'despachos', 'secadora': 'secadora', 'produccion': 'produccion',
             'mantenimiento': 'mantenimiento', 'aceite_despachos': 'despachosAceite',
             'stock_items': 'stock', 'stock_movimientos': 'stockMovimientos'}


def leer(clave):
    """JavaScript que devuelve los registros guardados de una colección (por su clave: 'camiones'…)."""
    return f"SoyaCore.store.todos('{COLECCION.get(clave, clave)}')"


async def esperar_listo(page, limite=20):
    """Espera a que la app termine de leer los datos y arranque (<html data-listo="1">).
    Se pregunta con evaluate porque wait_for_function choca con la CSP de la app."""
    for _ in range(int(limite / 0.05)):
        if await page.evaluate("document.documentElement.dataset.listo === '1'"):
            return
        await asyncio.sleep(0.05)
    raise TimeoutError('la app no terminó de arrancar')


async def recargar(page, espera=300):
    """Espera a que termine de guardarse lo pendiente, recarga y espera a que la app arranque."""
    await page.evaluate("SoyaCore.store.guardado()")
    await page.reload()
    await esperar_listo(page)
    await page.wait_for_timeout(espera)
