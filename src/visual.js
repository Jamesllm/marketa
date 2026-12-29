import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { z } from 'zod';
import { REDES, rutaNavegador, ARGS_NAVEGADOR } from './config.js';
import { MEDIDAS, medidaDe, visualDe } from './medio.js';
import { fotos } from './marca.js';
import { ContenidoImagen, ContenidoVideo, RevisionImagen } from './esquemas.js';
import { revisarImagen, revisarVideo } from './reglas.js';
import { renderizar as renderizarReal } from './imagen.js';
import { grabar as grabarReal } from './video.js';
import { sistema } from './agente.js';
import { seguir } from './trabajos.js';

const malo = (m) => Object.assign(new Error(m), { status: 400 });
export const PUNTOS_VISUALES = ['Imagen 1080 x 1350', 'Video 1080 x 1920', 'Imagen propia', 'Video propio', 'Imagen nueva', 'Video nuevo'];

/** Prepara los archivos en una carpeta aparte; los de la publicación no se tocan hasta que todo salió bien. */
export function carpetaTemporal(carpeta) {
  const t = path.join(carpeta, `.nuevo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(t, { recursive: true });
  return t;
}
/** Pone los archivos nuevos en su lugar. Los anteriores se guardan en `anteriores`. Sin esperas: nada lee la carpeta a medias. */
export function colocar(temporal, carpeta) {
  const marca = new Date().toISOString().replace(/[:.]/g, '-');
  fs.mkdirSync(carpeta, { recursive: true });
  for (const f of fs.readdirSync(temporal)) {
    const destino = path.join(carpeta, f);
    if (fs.existsSync(destino)) {
      fs.mkdirSync(path.join(carpeta, 'anteriores'), { recursive: true });
      fs.renameSync(destino, path.join(carpeta, 'anteriores', `${marca}-${f}`));
    }
    fs.renameSync(path.join(temporal, f), destino);
  }
}

const TIPOS = [
  ['png', (b) => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'], ['jpg', (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff'],
  ['webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  ['mp4', (b) => b.toString('latin1', 4, 8) === 'ftyp' && b.toString('latin1', 8, 12) !== 'qt  '],
];
/** Convierte el archivo del equipo a lo que piden las redes: imagen.png e imagen.jpg, o video.mp4 con su portada. */
export async function prepararArchivo(bytes, carpeta) {
  const tipo = bytes.length > 24 && TIPOS.find(([, es]) => es(bytes))?.[0], video = tipo === 'mp4';
  if (!tipo) throw malo('Suba una imagen PNG, JPG o WebP, o un video MP4.');
  if (!video && bytes.length > 25e6) throw malo('La imagen pesa más de 25 MB.');
  const archivo = video ? 'video.mp4' : `original.${tipo}`, html = path.join(carpeta, 'archivo.html');
  fs.writeFileSync(path.join(carpeta, archivo), bytes);
  fs.writeFileSync(html, `<!doctype html><style>html,body{margin:0;background:#fff;overflow:hidden}img,video{display:block;width:100%}</style>${video ? `<video muted preload="auto" src="${archivo}"></video>` : `<img src="${archivo}">`}`);
  const nav = await puppeteer.launch({ executablePath: rutaNavegador(), args: ARGS_NAVEGADOR, headless: true });
  try {
    const pag = await nav.newPage();
    await pag.goto(pathToFileURL(html).href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const m = await pag.evaluate(async () => {
      const e = document.querySelector('img,video');
      if (e.tagName === 'IMG') { await e.decode().catch(() => {}); return { ancho: e.naturalWidth, alto: e.naturalHeight, segundos: 0 }; }
      const espera = (ev, listo) => listo() || new Promise((ok) => { e.addEventListener(ev, ok, { once: true }); e.addEventListener('error', ok, { once: true }); setTimeout(ok, 20000); });
      await espera('loadeddata', () => e.readyState >= 2 || e.error);
      if (e.error || !e.videoWidth || !Number.isFinite(e.duration)) return { ancho: 0, alto: 0, segundos: 0 };
      e.currentTime = Math.min(1, e.duration / 2); await espera('seeked', () => !e.seeking);
      return { ancho: e.videoWidth, alto: e.videoHeight, segundos: e.duration };
    });
    if (!m.ancho || !m.alto) throw malo(video ? 'No se pudo leer el video. Guárdelo como MP4 con códec H.264 y vuelva a subirlo.' : 'No se pudo leer la imagen. Puede estar dañada.');
    if (Math.min(m.ancho, m.alto) < 200) throw malo(`El archivo mide ${m.ancho} x ${m.alto}. Es muy pequeño: el lado menor debe tener 200 píxeles o más.`);
    if (Math.max(m.ancho, m.alto) / Math.min(m.ancho, m.alto) > 4) throw malo(`El archivo mide ${m.ancho} x ${m.alto}. Es demasiado alargado para las redes.`);
    const width = Math.min(m.ancho, 1440), height = Math.max(1, Math.round(width * m.alto / m.ancho));
    await pag.setViewport({ width, height, deviceScaleFactor: 1 });
    await pag.screenshot({ path: path.join(carpeta, 'imagen.png') });
    await pag.screenshot({ path: path.join(carpeta, 'imagen.jpg'), type: 'jpeg', quality: 92 });
    return { formato: video ? 'video' : 'imagen', ...m };
  } finally {
    await nav.close();
    fs.rmSync(html, { force: true });
  }
}
export function puntoPropio({ formato, ancho, alto, segundos }, redes) {
  const video = formato === 'video', r = ancho / alto, notas = [];
  if (redes.includes('instagram') && !video && (r < 0.8 || r > 1.91)) notas.push('Instagram recorta o rechaza imágenes con esta proporción; allí conviene 1080 x 1350 o 1080 x 1080.');
  if (video && r > 0.7 && redes.some((x) => ['instagram', 'facebook', 'tiktok', 'youtube'].includes(x))) notas.push('No es vertical: los videos cortos se ven mejor en 1080 x 1920.');
  if (video && segundos > 90) notas.push('Dura más de 90 segundos: algunas redes pueden rechazarlo.');
  return { punto: video ? 'Video propio' : 'Imagen propia', resultado: 'POR CONFIRMAR', confirmado: false,
    sustento: `Mide ${ancho} x ${alto}${video ? ` y dura ${Math.round(segundos)} segundos` : ''}. ${notas.map((n) => `${n} `).join('')}La IA no lo revisó: confirme que se lee bien, que sus datos coinciden con los textos y que tiene permiso para usarlo.` };
}

/** Lo que se le pide a la IA para rehacer la imagen o el video de una red. */
function pedidoVisual(p, { red, formato, instruccion }) {
  const video = formato === 'video', lista = fotos(), medida = medidaDe(red), pieza = p.piezas.find((x) => x.red === red), antes = visualDe(p, pieza);
  const actual = antes.formato === formato ? antes.contenido : null, donde = red === 'directus' ? 'el artículo del blog de drago.pe' : REDES[red].nombre;
  const esquema = z.object({ contenido: video ? ContenidoVideo : ContenidoImagen, alt: z.string().describe(`Texto alternativo ${video ? 'del video' : 'de la imagen'}, máximo 120 caracteres`) });
  return { video, lista, medida, esquema, base: `Prepare ${video ? 'un video vertical de unos 20 segundos, sin locución: de 3 a 5 escenas de texto animado que cuenten una sola idea en orden' : `la imagen de ${MEDIDAS[medida].texto}: plantilla "foto" cuando una foto real corresponda al tema, "lista" para consejos`} para ${donde}. Adecúe el titular, el tono y la cantidad de texto a cómo se mira ${red === 'directus' ? 'un artículo' : 'esa red'}.

Tema: ${p.tema}

Texto que la acompaña en ${donde}:
${pieza.texto}

Todos los textos de la publicación, ya revisados:
${JSON.stringify(Object.fromEntries(p.piezas.map((x) => [x.red, x.texto])), null, 1)}

Use solo datos que figuren en esos textos, sin cambiar su sentido ni sus condiciones. Español de Perú, de "usted". Sin emojis.
Fotos disponibles:
${lista.map((f) => `- ${f.id}: ${f.descripcion}`).join('\n')}
${actual && !actual.propio ? `\nContenido actual, que el equipo quiere cambiar:\n${JSON.stringify(actual)}\n` : ''}
${instruccion ? `El equipo pide este cambio, que debe notarse:\n${instruccion}` : 'Proponga una alternativa claramente distinta: otro titular, otro orden u otra plantilla.'}` };
}
/** Tamaño de ese pedido, para estimar su costo antes de hacerlo. */
export const letrasVisual = (p, d) => sistema().length + pedidoVisual(p, d).base.length;

/** Rehace solo la imagen o el video de una red, a su medida, con los datos de los textos ya revisados. No investiga: gasta poco. */
export async function rehacer(p, { red, formato, instruccion, motor, carpeta, renderizar = renderizarReal, grabar = grabarReal }) {
  const { video, lista, medida, esquema, base } = pedidoVisual(p, { red, formato, instruccion });
  const pedir = async (o) => { seguir(); return (await motor.pedir({ sistema: sistema(), esfuerzo: 'low', ...o })).datos; };
  const revisar = (c) => (video ? revisarVideo(c, lista) : revisarImagen(c, lista));
  let r, problemas = [], segundos = 0, dibujado = false;
  for (let i = 0; i < 3; i++) {
    r = await pedir({ paso: 'visual', esquema, mensaje: problemas.length ? `${base}\n\nSu versión anterior:\n${JSON.stringify(r)}\n\nCorrija:\n- ${problemas.join('\n- ')}` : base });
    problemas = revisar(r.contenido); dibujado = false;
    if (problemas.length) continue;
    seguir();
    if (video) ({ problemas, segundos } = await grabar(r.contenido, carpeta)); else problemas = await renderizar(r.contenido, carpeta, medida);
    dibujado = !video || segundos > 0;
    if (problemas.length) continue;
    const rev = await pedir({ paso: 'imagen', esquema: RevisionImagen, imagenPng: fs.readFileSync(path.join(carpeta, video ? 'escenas.png' : 'imagen.png')),
      mensaje: `${video ? 'Estas son las escenas de un video vertical, de izquierda a derecha.' : 'Esta imagen se publicará en redes.'} Diga si algo está cortado, encimado, ilegible o mal escrito, o si la foto no cargó. No opine sobre gustos de diseño.` });
    problemas = rev.correcta ? [] : rev.problemas;
    if (!problemas.length) break;
  }
  seguir();
  if (!dibujado) throw new Error(`No se pudo ${video ? 'producir el video' : 'hacer la imagen'}. ${problemas.join(' ')}`);
  return { contenido: video ? { ...r.contenido, segundos } : r.contenido, alt: r.alt,
    problemas, punto: { punto: video ? 'Video nuevo' : 'Imagen nueva', resultado: 'POR CONFIRMAR', confirmado: false,
      sustento: `Se hizo después de la verificación, con los datos de los textos. Compare cifras, fechas y nombres.${problemas.length ? ` Revise también: ${problemas.join(' ')}` : ''}` } };
}
