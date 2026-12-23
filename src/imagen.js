import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { RAIZ, rutaNavegador, ARGS_NAVEGADOR } from './config.js';
import { fotos } from './marca.js';
import { MEDIDAS } from './medio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function construirHtml(i, prefijo = '') {
  const foto = fotos().find((f) => f.id === i.foto);
  const v = {
    fuente: pathToFileURL(path.join(RAIZ, 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).href,
    titulo: esc(i.titulo),
    bajada: esc(i.bajada),
    puntos: i.puntos.map((p) => `<li><span>${esc(p)}</span></li>`).join(''),
    foto: esc(foto?.url ?? ''),
    encuadre: esc(foto?.encuadre ?? 'center'),
    dato: i.dato ? `<p class="dato"><strong>${esc(i.dato)}</strong><span>${esc(i.dato_etiqueta)}</span></p>` : '',
  };
  const base = await fs.readFile(path.join(RAIZ, 'plantillas', `${prefijo}${i.plantilla === 'foto' ? 'foto' : 'lista'}.html`), 'utf8');
  return base.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? '');
}

const PREFIJO = { normal: '', horizontal: 'web-', alta: '' };
const abrir = async (hacer) => { const nav = await puppeteer.launch({ executablePath: rutaNavegador(), args: ARGS_NAVEGADOR, headless: true }); try { return await hacer(await nav.newPage()); } finally { await nav.close(); } };

/** Dibuja el contenido en una medida y dice si algo se corta o no cargó. En horizontal achica la letra hasta que entre. */
async function dibujar(pag, contenido, carpeta, medida, nombre) {
  const { ancho, alto } = MEDIDAS[medida], html = path.join(carpeta, `${nombre}.html`);
  await fs.writeFile(html, await construirHtml(contenido, PREFIJO[medida]), 'utf8');
  await pag.setViewport({ width: ancho, height: alto, deviceScaleFactor: 1 });
  await pag.goto(pathToFileURL(html).href, { waitUntil: 'networkidle0', timeout: 45000 });
  return pag.evaluate(async ({ ancho, alto, achicar }) => {
    await document.fonts.ready;
    const medir = () => {
      const p = [];
      for (const img of document.images) if (!img.naturalWidth) p.push('La foto no cargó.');
      if (document.documentElement.scrollHeight > alto || document.documentElement.scrollWidth > ancho) p.push(`El contenido no entra en ${ancho} x ${alto}.`);
      for (const e of document.querySelectorAll('[data-caja]')) {
        const r = e.getBoundingClientRect();
        if (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2 || r.bottom > alto + 1 || r.right > ancho + 1) p.push(`Hay texto cortado en: ${e.dataset.caja}. Acorte ese texto.`);
      }
      return p;
    };
    let p = medir();
    for (let e = 0.95; achicar && p.length && e >= 0.65; e -= 0.05) { document.documentElement.style.setProperty('--e', e); p = medir(); }
    return p;
  }, { ancho, alto, achicar: medida === 'horizontal' });
}
const guardar = async (pag, carpeta) => {
  await pag.screenshot({ path: path.join(carpeta, 'imagen.png') });
  await pag.screenshot({ path: path.join(carpeta, 'imagen.jpg'), type: 'jpeg', quality: 92 });
};

/**
 * Genera imagen.html, imagen.png e imagen.jpg y devuelve lo que se ve mal.
 * Sin `medida` es la imagen general: sale vertical y, además, en horizontal (web.jpg) para la web y X.
 */
export const renderizar = (contenido, carpeta, medida) => abrir(async (pag) => {
  const problemas = await dibujar(pag, contenido, carpeta, medida ?? 'normal', 'imagen');
  await guardar(pag, carpeta);
  if (!medida) {
    const web = path.join(carpeta, 'web.jpg');
    await fs.rm(web, { force: true });
    // Si la horizontal no sale, esas redes usan la vertical: no vale la pena gastar IA por esto.
    try { if (!problemas.length && !(await dibujar(pag, contenido, carpeta, 'horizontal', 'web')).length) await pag.screenshot({ path: web, type: 'jpeg', quality: 92 }); }
    catch (e) { console.error('[imagen horizontal]', e.message); } finally { await fs.rm(path.join(carpeta, 'web.html'), { force: true }); }
  }
  return problemas;
});
