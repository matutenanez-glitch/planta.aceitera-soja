# Pruebas automáticas

Cada prueba abre la app en un Chromium de verdad (con [Playwright](https://playwright.dev/python/)),
la usa como lo haría una persona (hace clic, escribe, descarga el PDF) y comprueba lo que
se ve en pantalla y lo que queda guardado. Se corren **antes de cada versión**.

## Requisitos (una sola vez)

```bash
npm install                          # Node 20+ (para armar el CSS y los archivos)
pip install playwright               # Python 3.10+
python -m playwright install chromium
```

## Correrlas

```bash
npm test                     # arma todo (como para publicar) y corre todas las pruebas
npm test -- --sin-armar      # sin volver a armar dist/
npm test -- recepcion        # solo las que tienen "recepcion" en el nombre
python tests/test_recepcion.py   # una sola, directo
```

Al final dice cuántas comprobaciones pasaron (por ejemplo `296/296 comprobaciones OK`) y, si algo falló,
qué prueba y qué comprobación. Las capturas y los PDF que generan quedan en `tests/salida/`
(no se suben a GitHub).

Las pruebas fijan la fecha y la hora (y la zona horaria de Argentina), así que dan lo mismo
cualquier día que se corran.

## Qué prueba cada una

| Archivo | Qué prueba | Sobre |
|---|---|---|
| `test_almacenamiento.py` | Datos en IndexedDB: paso automático desde la 2.27 (localStorage), lo nuevo queda guardado, se suman datos que deje una versión vieja, 30.000 viajes (más de lo que entra en localStorage) abren rápido, colección dañada, sin IndexedDB sigue con localStorage | `app/` |
| `test_silo_inicio.py` | Silo 1 e Inicio: dónde descarga cada camión (Silo 1, Secadora o No descarga), capacidad y %, aviso de "ya se puede secar", directo a la secadora, el viaje nuevo sigue el destino, cambiarlo, vaciar y corregir, la app abre en Inicio y recuerda la pantalla | `app/` |
| `test_consejos.py` | 2.32: consejo de cada pantalla (aparece la primera vez, Entendido lo recuerda, la ✕ lo cierra por ahora, No mostrar más los apaga, el botón ? lo muestra igual, Escape), no aparecen solos en las pruebas automáticas, barra de abajo en el celular (botones, lleva a la pantalla, Más abre el menú, no tapa lo último) y no está en la PC | `app/` |
| `test_fotos_orden.py` | 2.31: equipos en el orden de la sala (partes de la línea, prensas en recuadros), fotos de los mantenimientos (se achican a 1024 px, hasta 3, se quitan, se guardan, visor, corregir), un archivo que no es foto, Estado de equipos plegado con sus partes, "Backup y nube" plegado, y las fotos en el archivo único | `app/` y `dist/` |
| `test_resumen.py` | Resumen (2.30.1): las tres columnas Entró / Se produjo / Salió del mes y del día, los días que cuenta, la variación en palabras contra los mismos días del mes anterior, los 2 gráficos, la tabla día por día con unidades y el total, tocar un día, las tablas del día (entraron, turnos con los que faltan, salieron), y la letra cargada en la app y en el archivo único | `app/` y `dist/` |
| `test_pantallas.py` | Que todo entre en la pantalla a 390, 820, 1024 y 1366 px (ningún texto afuera de su recuadro, sin barra de costado), el menú que se abre y cierra en pantallas angostas, y WhatsApp / Compartir mandando el PDF (o descargándolo si el equipo no deja) | `dist/web/` |
| `test_recepcion.py` | Fichas de camión: 3 camiones a la vez, viajes como escalones, completar con Enter, lo escrito no se pierde, Terminar y un solo PDF con todos los viajes, que no se mezclen camiones, Reabrir, al otro día, totales | `app/` |
| `test_mantenimiento.py` | El mantenimiento en curso con tildes por equipo (tildar, destildar, "Tildar todos"), "Qué se usó", historial, Estado de equipos, resumen y **Terminar mantenimiento** (parte, vuelta a cero, pendientes, Reabrir, deshacer, aviso si no se terminó) | `app/` |
| `test_mantenimiento_general.py` | Repuestos de **todo** el mantenimiento juntos: stock, resumen de la semana, sin tildar equipos, corregir, atajos | `app/` |
| `test_decantador.py` | El cambio de nombre de "Extrusora tanques" a Decantador (registros viejos, stock) | `app/` |
| `test_tema.py` | (2.31) Claro por defecto, menú con Claro / Exterior / Noche, Exterior con letras más grandes y oscuras, se recuerda, valor raro → Claro, paneles sólidos sin desenfoque. Antes: | Modo día / noche y estilos nítidos (sin desenfoques) | `app/` |
| `test_archivo_unico.py` | Recorrido general de la app en un solo archivo HTML: pantallas, pesada y PDF, stock, backup, sin internet | `dist/gestion-aceitera-v*.html` |
| `test_version_prueba.py` | Versión de prueba en un archivo: bienvenida, ejemplo, datos aparte de la final, sugerencias, empezar de cero | `dist/*-prueba.html` |
| `test_prueba_web.py` | Versión de prueba como página web (http): sin errores ni pedidos a internet, modo día | `dist/prueba-web/` |
| `test_sitio_vercel.py` | El sitio de Vercel: la app en `/`, la prueba en `/prueba/`, datos aparte | `dist/web/` |
| `test_descargas_claude.py` | La página de prueba dentro de Claude: el PDF y el backup salen por las descargas de Claude | `dist/prueba-claude/` |
| `test_graficos.py` | Los gráficos del Resumen del mes entran en su recuadro y las fechas no se pisan (1280, 1366 y 1920 px) | `dist/web/` |

`comun.py` tiene las rutas del proyecto y la versión (se lee de `package.json`).

## Datos en las pruebas

Desde la 2.28 la app guarda en IndexedDB. Para preparar datos, `comun.py` tiene `SEMBRAR` (borra todo y deja los datos de la prueba en localStorage; al recargar, la app los pasa a IndexedDB, como al actualizar desde la 2.27) y `BORRAR_DATOS`. Para leer lo guardado, `leer('camiones')` (usa `SoyaCore.store`). `recargar(page)` espera a que termine de guardarse lo pendiente antes de recargar.

## Agregar una prueba

Copiá una parecida, llamala `test_<algo>.py` (el runner toma solas las que empiezan con `test_`),
usá `check(nombre, condición)` para cada comprobación y terminá con `terminar(resultados)`.
