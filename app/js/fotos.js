/*
 * Fotos (2.31): para los mantenimientos ("cómo estaba", "cómo quedó").
 *
 * Cada foto se achica al cargarla (lado más largo 1024 px, JPEG al 70 %: unos 100 KB)
 * y se guarda adentro del registro como texto (data:image/jpeg;base64,...). Así va en el
 * backup y, cuando haya nube, entra en el documento de Firestore sin pagar almacenamiento
 * aparte (hasta 3 fotos por registro: queda lejos del límite de 1 MB por documento).
 * La CSP deja mostrar imágenes "data:"; no se usan URLs "blob:".
 *
 * SoyaCore.fotos.achicar(archivo) → Promise<{ id, dato, ancho, alto }>
 * SoyaCore.fotos.ver(fotos, indice, titulo)  abre el visor (#foto-dialogo)
 * SoyaCore.fotos.MAXIMO  fotos por registro
 */
(function (SoyaCore) {
  'use strict';
  const LADO = 1024;
  const CALIDAD = 0.7;
  const MAXIMO = 3;

  function leerComoDato(archivo) {
    return new Promise((resolver, rechazar) => {
      const lector = new FileReader();
      lector.onload = () => resolver(lector.result);
      lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
      lector.readAsDataURL(archivo);
    });
  }

  function cargarImagen(dato) {
    return new Promise((resolver, rechazar) => {
      const img = new Image();
      img.onload = () => resolver(img);
      img.onerror = () => rechazar(new Error('El archivo no es una foto que se pueda abrir.'));
      img.src = dato;
    });
  }

  /** Dibuja la foto achicada y la devuelve como JPEG. Respeta la orientación de la cámara. */
  async function achicar(archivo) {
    if (!archivo || !/^image\//.test(archivo.type || '')) throw new Error('Elegí una foto (JPG, PNG…).');
    let fuente;
    try {
      fuente = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    } catch (_) {
      fuente = await cargarImagen(await leerComoDato(archivo));
    }
    const ancho0 = fuente.width; const alto0 = fuente.height;
    if (!ancho0 || !alto0) throw new Error('La foto está vacía.');
    const escala = Math.min(1, LADO / Math.max(ancho0, alto0));
    const ancho = Math.max(1, Math.round(ancho0 * escala));
    const alto = Math.max(1, Math.round(alto0 * escala));
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho; lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff'; // las PNG con transparencia quedan sobre blanco
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(fuente, 0, 0, ancho, alto);
    if (fuente.close) fuente.close();
    const dato = lienzo.toDataURL('image/jpeg', CALIDAD);
    return { id: 'foto-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), dato, ancho, alto };
  }

  // ---------- Visor ----------
  let lista = [];
  let actual = 0;
  let titulo = '';

  function dibujarVisor() {
    const d = document.getElementById('foto-dialogo');
    const f = lista[actual];
    if (!d || !f) return;
    const img = d.querySelector('#foto-grande');
    img.src = f.dato;
    img.alt = `${titulo}: foto ${actual + 1} de ${lista.length}`;
    d.querySelector('#foto-titulo').textContent = titulo;
    d.querySelector('#foto-cuenta').textContent = lista.length > 1 ? `Foto ${actual + 1} de ${lista.length}` : '';
    d.querySelectorAll('[data-foto-mover]').forEach((b) => { b.hidden = lista.length < 2; });
  }

  function ver(fotos, indice, tituloVisor) {
    const d = document.getElementById('foto-dialogo');
    lista = (fotos || []).filter((f) => f && f.dato);
    if (!d || !lista.length) return;
    actual = Math.min(Math.max(0, indice || 0), lista.length - 1);
    titulo = tituloVisor || 'Foto';
    dibujarVisor();
    if (!d.open) d.showModal();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const d = document.getElementById('foto-dialogo');
    if (!d) return;
    d.querySelector('#foto-cerrar').addEventListener('click', () => d.close());
    d.querySelectorAll('[data-foto-mover]').forEach((b) => b.addEventListener('click', () => {
      actual = (actual + Number(b.dataset.fotoMover) + lista.length) % lista.length;
      dibujarVisor();
    }));
    d.addEventListener('keydown', (e) => {
      if (lista.length < 2) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        actual = (actual + (e.key === 'ArrowRight' ? 1 : -1) + lista.length) % lista.length;
        dibujarVisor();
      }
    });
    // Tocar afuera de la foto cierra
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  SoyaCore.fotos = { achicar, ver, MAXIMO };
})(window.SoyaCore = window.SoyaCore || {});
