import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { RAIZ, rutaNavegador, ARGS_NAVEGADOR } from './config.js';
import { fotos } from './marca.js';

const MEDIABUNNY = path.join(path.dirname(createRequire(import.meta.url).resolve('mediabunny')), 'mediabunny.min.cjs');

/** Dibuja y codifica dentro del navegador. Corre en la página, no en Node. */
async function grabarEnPagina({ escenas, foto }) {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource } = globalThis.Mediabunny;
  await Promise.all([400, 500, 650, 700].map((w) => document.fonts.load(`${w} 60px Geist`)));
  const c = document.getElementById('c'), x = c.getContext('2d'), W = 1080, H = 1920, M = 96, FPS = 30;
  const img = foto ? await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = foto; }) : null;
  const problemas = foto && !img ? ['La foto del video no cargó.'] : [];
  const partir = (t, fuente) => {
    x.font = fuente; const l = ['']; let ancho = 0;
    for (const p of t.split(/\s+/)) { const s = l.at(-1) ? `${l.at(-1)} ${p}` : p; if (x.measureText(s).width <= W - 2 * M) l[l.length - 1] = s; else if (l.at(-1)) l.push(p); else l[l.length - 1] = p; ancho = Math.max(ancho, x.measureText(l.at(-1)).width); }
    return { l, ancho };
  };
  const ajustar = (t, peso, max, min, lineas, donde) => {
    for (let n = max; ; n -= 4) { const r = partir(t, `${peso} ${n}px Geist`); if ((r.l.length <= lineas && r.ancho <= W - 2 * M) || n <= min) { if (r.l.length > lineas || r.ancho > W - 2 * M) problemas.push(`No entra el texto de ${donde}. Acórtelo.`); return { ...r, n, peso }; } }
  };
  const fin = { titulo: 'Conversemos sobre su operación', texto: 'drago.pe/contacto\nWhatsApp 980 547 955', cierre: true };
  const lista = [...escenas, fin].map((e, i) => ({ ...e, t: ajustar(e.titulo, 650, i === 0 ? (img ? 92 : 124) : 104, 64, i === 0 && img ? 4 : 5, `la escena ${i + 1}`),
    b: e.cierre ? { l: e.texto.split('\n'), n: 58, peso: 500 } : ajustar(e.texto, 400, 56, 42, 6, `la escena ${i + 1}`),
    dura: Math.min(6, Math.max(3.2, 1.4 + `${e.titulo} ${e.texto}`.split(/\s+/).length * 0.2)) }));
  const total = lista.reduce((a, e) => a + e.dura, 0), suave = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
  const pintar = (t) => {
    let i = 0, u = t; while (i < lista.length - 1 && u >= lista[i].dura) u -= lista[i++].dura;
    const e = lista[i], oscuro = i === 0 || e.cierre, sale = i < lista.length - 1 ? suave((u - e.dura + 0.3) / 0.3) : 0;
    x.globalAlpha = 1; x.fillStyle = oscuro ? '#0a1628' : '#f4f6f8'; x.fillRect(0, 0, W, H);
    if (i === 0 && img) {
      const z = Math.max(W / img.width, 1060 / img.height) * (1 + 0.05 * (u / e.dura)), w = W / z, h = 1060 / z;
      x.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, W, 1060);
    }
    x.textBaseline = 'alphabetic'; x.fillStyle = oscuro ? '#ffffff' : '#0a1628';
    const conFoto = i === 0 && img;
    if (conFoto) { x.fillStyle = '#0a1628'; x.fillRect(0, 0, W, 190); x.fillStyle = '#ffffff'; }
    x.font = '700 54px Geist'; x.letterSpacing = '4px'; x.fillText('DRAGO', M, 124); x.letterSpacing = '0px';
    const altoT = e.t.l.length * e.t.n * 1.08, altoB = e.b.l.length * e.b.n * 1.4;
    let y = conFoto ? 1160 : (H - altoT - 56 - altoB) / 2;
    if (y + altoT + 56 + altoB > H - 130) { const s = `La escena ${i + 1} tiene demasiado texto. Acórtela.`; if (!problemas.includes(s)) problemas.push(s); }
    const bloque = (b, inter, espera, color) => { const p = espera < 0 ? 1 : suave((u - espera) / 0.55); x.globalAlpha = p * (1 - sale); x.fillStyle = color; x.font = `${b.peso} ${b.n}px Geist`; if (b.peso === 650) x.letterSpacing = `${-b.n * 0.025}px`; for (const l of b.l) { y += b.n * inter; x.fillText(l, M, y - b.n * 0.2 + (1 - p) * 44); } x.letterSpacing = '0px'; };
    bloque(e.t, 1.08, i === 0 ? -1 : 0.05, /* el primer cuadro suele ser la portada */ oscuro ? '#ffffff' : '#0a1628'); y += 56; bloque(e.b, 1.4, 0.3, e.cierre ? '#00b8c4' : oscuro ? '#d3dae1' : '#3d4a5c');
    x.globalAlpha = 1; x.fillStyle = oscuro ? '#22334c' : '#d3dae1'; x.fillRect(0, H - 12, W, 12); x.fillStyle = '#00b8c4'; x.fillRect(0, H - 12, W * (t / total), 12);
  };
  // Hoja con todas las escenas, para revisarlas de un vistazo.
  const hoja = document.getElementById('hoja'), n = lista.length; hoja.width = 360 * n; hoja.height = 640;
  let ini = 0; for (let i = 0; i < n; i++) { pintar(ini + lista[i].dura * 0.7); hoja.getContext('2d').drawImage(c, 360 * i, 0, 360, 640); ini += lista[i].dura; }
  if (problemas.length) return { problemas, hoja: hoja.toDataURL('image/png').split(',')[1] };
  const salida = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const fuente = new CanvasSource(c, { codec: 'avc', bitrate: 5e6, keyFrameInterval: 2 });
  salida.addVideoTrack(fuente, { frameRate: FPS }); await salida.start();
  for (let f = 0; f < Math.round(total * FPS); f++) { pintar(f / FPS); await fuente.add(f / FPS, 1 / FPS); }
  await salida.finalize();
  const b = new Uint8Array(salida.target.buffer); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return { problemas, hoja: hoja.toDataURL('image/png').split(',')[1], video: btoa(s), segundos: total };
}

/** Crea video.mp4 vertical (1080 x 1920, H.264, sin sonido) y escenas.png. */
export async function grabar(contenido, carpeta) {
  const f = fotos().find((x) => x.id === contenido.foto);
  let foto = null;
  if (f) {
    const r = await fetch(f.url, { signal: AbortSignal.timeout(30000) }).catch(() => null);
    foto = r?.ok ? `data:${r.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}` : 'data:,';
  }
  const html = path.join(carpeta, 'video.html');
  await fs.writeFile(html, (await fs.readFile(path.join(RAIZ, 'plantillas/video.html'), 'utf8')).replace('{{fuente}}', pathToFileURL(path.join(RAIZ, 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).href), 'utf8');
  const nav = await puppeteer.launch({ executablePath: rutaNavegador(), args: ARGS_NAVEGADOR, headless: true, protocolTimeout: 300000 });
  try {
    const pag = await nav.newPage();
    await pag.goto(pathToFileURL(html).href);
    const codigo = await fs.readFile(MEDIABUNNY, 'utf8');
    await pag.evaluate((c) => { const m = { exports: {} }; new Function('module', 'exports', 'require', c)(m, m.exports, () => ({})); globalThis.Mediabunny = m.exports; }, codigo);
    const r = await pag.evaluate(grabarEnPagina, { escenas: contenido.escenas, foto });
    await fs.writeFile(path.join(carpeta, 'escenas.png'), Buffer.from(r.hoja, 'base64'));
    if (r.video) await fs.writeFile(path.join(carpeta, 'video.mp4'), Buffer.from(r.video, 'base64'));
    return { problemas: r.problemas, segundos: r.segundos ?? 0 };
  } finally {
    await nav.close();
    await fs.rm(html, { force: true });
  }
}
