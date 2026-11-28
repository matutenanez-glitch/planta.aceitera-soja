"""Cosas comunes de las pruebas: rutas del proyecto, versión y el resultado final.

Cada prueba se puede correr sola (`python tests/test_recepcion.py`) o todas juntas
con `npm test` (ver tests/README.md).
"""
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
