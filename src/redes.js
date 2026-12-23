import fs from 'node:fs/promises';
import path from 'node:path';
import { cred } from './credenciales.js';
import { Rechazo, llamar, previo, esperar } from './http.js';
import { destino, opcionesDe, probarBuffer, publicarConBuffer } from './buffer.js';
import { viaDirectus, probarDirectus, publicarEnDirectus } from './directus.js';
export { llamar };

const META = 'https://graph.facebook.com/v26.0';

/** Conexión directa con cada red, con su propio token. */
export const conectada = {
  facebook: () => !!(cred('FACEBOOK_PAGINA_ID') && cred('FACEBOOK_PAGINA_TOKEN')),
  instagram: () => !!(cred('INSTAGRAM_CUENTA_ID') && conectada.facebook()),
  linkedin: () => !!(cred('LINKEDIN_ORGANIZACION_ID') && cred('LINKEDIN_TOKEN')),
};

/** Lectura en Meta. El token va en la cabecera para que nunca aparezca en una dirección. */
export const leerMeta = async (ruta, campos, token = cred('FACEBOOK_PAGINA_TOKEN')) => (await llamar(`${META}/${ruta}?${new URLSearchParams(campos)}`, { headers: { Authorization: `Bearer ${token}` } })).j;
export const cabecerasLinkedIn = () => ({ Authorization: `Bearer ${cred('LINKEDIN_TOKEN')}`, 'Linkedin-Version': cred('LINKEDIN_VERSION'), 'X-Restli-Protocol-Version': '2.0.0', 'Content-Type': 'application/json' });

const meta = (ruta, campos, metodo = 'POST') => {
  if (metodo === 'GET') return leerMeta(ruta, campos).then((j) => ({ j }));
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  return llamar(`${META}/${ruta}`, { method: 'POST', body: f, headers: { Authorization: `Bearer ${cred('FACEBOOK_PAGINA_TOKEN')}` } });
};
const jpg = async (carpeta) => new File([await fs.readFile(path.join(carpeta, 'imagen.jpg'))], 'imagen.jpg', { type: 'image/jpeg' });

/** LinkedIn reserva estos caracteres; el # queda libre solo cuando inicia un hashtag. */
export const escaparLinkedIn = (t) => t.replace(/[\\|{}@[\]()<>*_~]/g, '\\$&').replace(/#(?![\p{L}\p{N}])/gu, '\\#');

/** Reserva una subida en LinkedIn. No publica nada, así que también sirve para probar la conexión. */
async function abrirSubida() {
  const owner = `urn:li:organization:${cred('LINKEDIN_ORGANIZACION_ID')}`;
  const headers = cabecerasLinkedIn();
  const { value } = (await previo(llamar('https://api.linkedin.com/rest/images?action=initializeUpload', { method: 'POST', headers, body: JSON.stringify({ initializeUploadRequest: { owner } }) }))).j;
  return { owner, headers, value };
}

/** Comprueba credenciales sin dejar nada visible. Devuelve qué cuenta respondió. */
const pruebas = {
  async facebook() {
    const { j } = await meta('me', { fields: 'id,name' }, 'GET');
    if (j.id !== cred('FACEBOOK_PAGINA_ID')) throw new Error(`El token es de "${j.name}", no de la página indicada. Use un token de página.`);
    return `Responde la página "${j.name}". El permiso para publicar se comprueba con la primera publicación.`;
  },
  async instagram() {
    const { j } = await meta(cred('INSTAGRAM_CUENTA_ID'), { fields: 'username' }, 'GET');
    return `Responde la cuenta @${j.username}. El permiso para publicar se comprueba con la primera publicación.`;
  },
  async linkedin() {
    await abrirSubida();
    return 'LinkedIn aceptó el token para esta página.';
  },
};
/** Por dónde saldrá cada red: su conexión directa o, si no la tiene, Buffer. */
export const viaDe = (red, canal) => {
  if (red === 'directus') return viaDirectus();
  if (conectada[red]?.()) return { via: 'directa' };
  const c = destino(red, canal);
  return c && { via: 'buffer', cuenta: c.nombre, canal: c.id };
};
/** Las cuentas entre las que se puede elegir al publicar; vacío si no hay nada que elegir. */
export const cuentasDe = (red) => { if (red === 'directus' || conectada[red]?.()) return []; const l = opcionesDe(red); return l.length > 1 ? l : []; };

export async function probarRed(red) {
  if (red.startsWith('buffer')) return probarBuffer(red);
  if (red === 'directus') return probarDirectus();
  if (!conectada[red]()) return { ok: false, detalle: red === 'instagram' ? 'Primero conecte Facebook: Instagram usa ese token.' : 'Faltan datos.' };
  try { return { ok: true, detalle: await pruebas[red]() }; } catch (e) { return { ok: false, detalle: e.message }; }
}

const mp4 = (carpeta) => fs.readFile(path.join(carpeta, 'video.mp4'));

/** Instagram procesa el archivo antes de poder publicarlo. */
async function publicarContenedor(id, cada) {
  for (let i = 0; ; i++) {
    const { status_code } = (await previo(meta(id, { fields: 'status_code' }, 'GET'))).j;
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED' || i >= 40) throw new Rechazo('Instagram no pudo procesar el archivo.');
    await esperar(cada);
  }
  const { j } = await meta(`${cred('INSTAGRAM_CUENTA_ID')}/media_publish`, { creation_id: id });
  // La publicación ya salió: no obtener el enlace no es un error.
  return meta(j.id, { fields: 'permalink' }, 'GET').then((x) => x.j.permalink, () => null);
}

async function publicarEnLinkedIn({ owner, headers, texto, media }) {
  const { r } = await llamar('https://api.linkedin.com/rest/posts', {
    method: 'POST', headers,
    body: JSON.stringify({
      author: owner, commentary: escaparLinkedIn(texto), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      content: { media }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    }),
  });
  const urn = r.headers.get('x-restli-id');
  return urn ? `https://www.linkedin.com/feed/update/${urn}/` : null;
}

const videos = {
  async facebook({ texto, titulo, carpeta }) {
    const f = new FormData();
    f.append('description', texto); f.append('title', titulo);
    f.append('source', new File([await mp4(carpeta)], 'video.mp4', { type: 'video/mp4' }));
    const { j } = await llamar(`${META.replace('graph.', 'graph-video.')}/${cred('FACEBOOK_PAGINA_ID')}/videos`, { method: 'POST', body: f, headers: { Authorization: `Bearer ${cred('FACEBOOK_PAGINA_TOKEN')}` } }, 300000);
    return `https://www.facebook.com/${cred('FACEBOOK_PAGINA_ID')}/videos/${j.id}`;
  },
  async instagram({ texto, carpeta }) {
    const archivo = await mp4(carpeta);
    const { j } = await previo(meta(`${cred('INSTAGRAM_CUENTA_ID')}/media?upload_type=resumable`, { media_type: 'REELS', caption: texto }));
    const subida = `${META.replace('graph.facebook.com', 'rupload.facebook.com/ig-api-upload')}/${j.id}`;
    await previo(llamar(subida, { method: 'POST', body: archivo, headers: { Authorization: `OAuth ${cred('FACEBOOK_PAGINA_TOKEN')}`, offset: '0', file_size: String(archivo.length) } }, 300000));
    return publicarContenedor(j.id, 5000);
  },
  async linkedin({ texto, titulo, carpeta }) {
    const archivo = await mp4(carpeta), headers = cabecerasLinkedIn(), owner = `urn:li:organization:${cred('LINKEDIN_ORGANIZACION_ID')}`;
    const base = 'https://api.linkedin.com/rest/videos';
    const { value: v } = (await previo(llamar(`${base}?action=initializeUpload`, { method: 'POST', headers,
      body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: archivo.length, uploadCaptions: false, uploadThumbnail: false } }) }))).j;
    const partes = [];
    for (const p of v.uploadInstructions) {
      const { r } = await previo(llamar(p.uploadUrl, { method: 'PUT', body: archivo.subarray(p.firstByte, p.lastByte + 1), headers: { 'Content-Type': 'application/octet-stream' } }, 300000));
      partes.push(r.headers.get('etag'));
    }
    await previo(llamar(`${base}?action=finalizeUpload`, { method: 'POST', headers, body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? '', uploadedPartIds: partes } }) }));
    for (let i = 0; ; i++) {
      const { status } = (await previo(llamar(`${base}/${encodeURIComponent(v.video)}`, { headers }))).j;
      if (status === 'AVAILABLE') break;
      if (status === 'PROCESSING_FAILED' || i >= 40) throw new Rechazo('LinkedIn no pudo procesar el video.');
      await esperar(5000);
    }
    return publicarEnLinkedIn({ owner, headers, texto, media: { title: titulo, id: v.video } });
  },
};

const publicadores = {
  async facebook({ texto, alt, carpeta }) {
    const { j } = await meta(`${cred('FACEBOOK_PAGINA_ID')}/photos`, { source: await jpg(carpeta), caption: texto, alt_text_custom: alt });
    return `https://www.facebook.com/${j.post_id ?? j.id}`;
  },

  async instagram({ texto, alt, carpeta }) {
    // Instagram solo acepta imágenes con URL pública: se sube a la página sin publicarla y se usa esa URL.
    const foto = (await previo(meta(`${cred('FACEBOOK_PAGINA_ID')}/photos`, { source: await jpg(carpeta), published: 'false', temporary: 'true' }))).j;
    const { images } = (await previo(meta(foto.id, { fields: 'images' }, 'GET'))).j;
    const url = images.sort((a, b) => b.width - a.width)[0].source;
    const cont = (await previo(meta(`${cred('INSTAGRAM_CUENTA_ID')}/media`, { image_url: url, caption: texto, alt_text: alt }))).j;
    return publicarContenedor(cont.id, 3000);
  },

  async linkedin({ texto, alt, carpeta }) {
    const { owner, headers, value } = await abrirSubida();
    await previo(llamar(value.uploadUrl, { method: 'PUT', headers: { Authorization: headers.Authorization, 'Content-Type': 'image/png' }, body: await fs.readFile(path.join(carpeta, 'imagen.png')) }));
    return publicarEnLinkedIn({ owner, headers, texto, media: { altText: alt, id: value.image } });
  },
};
export const publicarEnRed = (red, datos) => (red === 'directus' ? publicarEnDirectus(datos) : conectada[red]?.() ? (datos.formato === 'video' ? videos : publicadores)[red](datos) : publicarConBuffer(red, datos));
