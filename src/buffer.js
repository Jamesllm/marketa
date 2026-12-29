import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { cred, interno } from './credenciales.js';
import { Rechazo, llamar, previo, esperar } from './http.js';

/**
 * Buffer publica en las cuentas que el equipo autoriza una vez con su propia sesión del navegador.
 * Aquí solo se guarda la clave de Buffer: nunca contraseñas ni cookies de las redes.
 * Cada consulta gasta el cupo del plan (el gratuito da 1000 al mes por cuenta), así que solo se consulta
 * cuando la persona hace algo: nada en segundo plano ni en bucle.
 */
const SERVICIOS = { linkedin: 'linkedin', facebook: 'facebook', instagram: 'instagram', twitter: 'x', threads: 'threads', tiktok: 'tiktok', youtube: 'youtube' };
const TIPOS = { page: 'página', profile: 'perfil', business: 'cuenta profesional', account: 'cuenta', channel: 'canal', group: 'grupo' };
/** Hasta dos cuentas de Buffer, cada una con su clave, su cupo y sus redes. */
const CUENTAS = { buffer: { clave: 'BUFFER_CLAVE', datos: 'BUFFER' }, buffer2: { clave: 'BUFFER_CLAVE_2', datos: 'BUFFER2' } };
const activas = () => Object.keys(CUENTAS).filter((g) => cred(CUENTAS[g].clave));
export const hayBuffer = () => activas().length > 0;
const guardados = (g, que) => interno.leer(`${CUENTAS[g].datos}_${que}`);
const cabeceras = (g, mas) => ({ Authorization: `Bearer ${cred(CUENTAS[g].clave)}`, ...mas });
// Con estos errores Buffer no llegó a hacer nada; ante cualquier otro queda la duda.
const SIN_EFECTO = ['UNAUTHENTICATED', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMIT_EXCEEDED', 'GRAPHQL_VALIDATION_FAILED', 'BAD_USER_INPUT'];

// Cupo que informó la última respuesta y pausa que pidió Buffer.
const pausas = {};
const leerCupo = (g, c) => {
  const v = (c?.get('ratelimit') ?? '').match(/"30d";\s*r=(\d+)/), q = (c?.get('ratelimit-policy') ?? '').match(/"30d";\s*q=(\d+)/);
  if (v) interno.guardar(`${CUENTAS[g].datos}_CUPO`, { quedan: Number(v[1]), total: q ? Number(q[1]) : null, visto: new Date().toISOString() });
};
async function pedir(g, url, opciones, limite) {
  const faltan = Math.ceil(((pausas[g] ?? 0) - Date.now()) / 60000);
  if (faltan > 0) throw new Rechazo(`Se llegó al límite de Buffer. Podrá intentarlo en ${faltan} min.`);
  try { const x = await llamar(url, opciones, limite); leerCupo(g, x.r.headers); return x; } catch (e) {
    leerCupo(g, e.cabeceras);
    if (e.status !== 429) throw e;
    pausas[g] = Date.now() + (Number(e.cabeceras.get('retry-after')) || 900) * 1000;
    throw new Rechazo(`Se llegó al límite de Buffer. Podrá intentarlo en ${Math.ceil((pausas[g] - Date.now()) / 60000)} min.`);
  }
}
async function consultar(g, query, variables = {}) {
  const { j } = await pedir(g, 'https://api.buffer.com', { method: 'POST', headers: cabeceras(g, { 'Content-Type': 'application/json' }), body: JSON.stringify({ query, variables }) });
  if (j.errors?.length) {
    const { message, extensions: { code } = {} } = j.errors[0];
    const m = ['UNAUTHENTICATED', 'UNAUTHORIZED'].includes(code) ? 'Buffer no aceptó la clave.' : code === 'RATE_LIMIT_EXCEEDED' ? 'Se llegó al límite de Buffer. Espere unos minutos.' : message;
    throw SIN_EFECTO.includes(code) ? new Rechazo(m) : new Error(m);
  }
  return j.data;
}

const SOLO_RECUERDA = 'Meta no deja publicar solo en grupos. Buffer puede recordárselo en su celular.';
const problema = (c) => {
  if (c.isDisconnected) return 'Buffer perdió el acceso: vuelva a conectarla allí.';
  if (c.isLocked) return 'Está bloqueada por el límite de su plan de Buffer.';
  if ((c.service === 'instagram' && c.type === 'profile') ) return 'Buffer no publica solo en este tipo de cuenta.';
  if (c.type === 'group') return SOLO_RECUERDA;
  return null;
};

/** Lee las cuentas conectadas en Buffer y las recuerda. No publica nada. */
export async function leerCanales(g = 'buffer') {
  const { account } = await consultar(g, 'query { account { organizations { id name } } }');
  const canales = [];
  for (const o of account.organizations) {
    const { channels } = await consultar(g, 'query C($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name displayName service type isDisconnected isLocked } }', { o: o.id });
    for (const c of channels) if (SERVICIOS[c.service]) canales.push({ id: c.id, org: o.id, red: SERVICIOS[c.service], nombre: c.displayName || c.name, tipo: c.type, detalle: TIPOS[c.type] ?? '', problema: problema(c) });
  }
  // Lo que ya salía por la otra cuenta de Buffer sigue igual hasta que la persona elija otra cosa.
  const fijos = Object.fromEntries(Object.values(SERVICIOS).map((r) => [r, destino(r)]).filter(([, c]) => c && c.cuenta !== g).map(([r, c]) => [r, c.id]));
  interno.guardar(`${CUENTAS[g].datos}_CANALES`, canales);
  if (Object.keys(fijos).length) interno.guardar('BUFFER_ELEGIDOS', { ...fijos, ...interno.leer('BUFFER_ELEGIDOS') });
  return canales;
}

const canalesDe = (red) => activas().flatMap((g) => (guardados(g, 'CANALES') ?? []).filter((c) => c.red === red && !c.problema).map((c) => ({ ...c, cuenta: g })));
/** La cuenta donde saldrá cada red. Si hay varias, o solo un perfil personal, la persona debe elegir. */
export function destino(red, id) {
  const l = canalesDe(red), elegido = id ?? interno.leer('BUFFER_ELEGIDOS')?.[red];
  if (elegido) return l.find((c) => c.id === elegido) ?? null;
  return l.length === 1 && !(['linkedin', 'facebook'].includes(red) && l[0].tipo === 'profile') ? l[0] : null;
}
/** Grupos donde Buffer solo puede enviar un recordatorio al celular. */
export const gruposDe = (red) => activas().flatMap((g) => (guardados(g, 'CANALES') ?? []).filter((c) => c.red === red && c.tipo === 'group' && c.problema === SOLO_RECUERDA).map((c) => ({ ...c, cuenta: g })));
const NOMBRES = { buffer: 'Buffer', buffer2: 'Buffer 2' };
/** Todas las cuentas donde podría salir una red, de las dos cuentas de Buffer. */
export const opcionesDe = (red) => canalesDe(red).map((c) => ({ id: c.id, nombre: c.nombre, detalle: c.detalle, buffer: NOMBRES[c.cuenta] }));
export const verBuffer = () => Object.fromEntries(Object.keys(CUENTAS).map((g) => [g, !activas().includes(g) ? { cupo: null, canales: [] } : {
  cupo: guardados(g, 'CUPO') ?? null, canales: (guardados(g, 'CANALES') ?? []).map(({ id, red, nombre, detalle, problema: p }) => ({ id, red, nombre, detalle, problema: p, elegido: destino(red)?.id === id })) }]));
export function elegirCanal(red, id) {
  if (!canalesDe(red).some((c) => c.id === id)) throw Object.assign(new Error('Esa cuenta no está disponible en Buffer.'), { status: 400 });
  interno.guardar('BUFFER_ELEGIDOS', { ...interno.leer('BUFFER_ELEGIDOS'), [red]: id });
}

export async function probarBuffer(g = 'buffer') {
  try {
    const l = await leerCanales(g);
    if (!l.length) return { ok: false, detalle: 'La clave funciona, pero todavía no hay redes conectadas en Buffer. Conéctelas allí y pulse Probar.' };
    return { ok: true, detalle: `Buffer respondió con ${l.length === 1 ? '1 cuenta' : `${l.length} cuentas`}.` };
  } catch (e) { return { ok: false, detalle: e.message }; }
}

/** Un archivo subido queda listo al instante y no gasta cupo. El mismo se reutiliza en las demás redes y reintentos. */
const subidos = new Map(), DIA = 864e5;
async function subir(g, archivo, nombre, org) {
  const b = await fs.readFile(archivo), b64 = (t) => Buffer.from(t).toString('base64');
  const llave = `${org} ${crypto.createHash('sha256').update(b).digest('hex')}`, ya = subidos.get(llave);
  if (ya && Date.now() - ya.en < 5 * DIA) return { id: ya.id, llave }; // Buffer borra a los 7 días lo que no se usó
  const { j } = await pedir(g, 'https://uploads.buffer.com/uploads', { method: 'POST', body: b, headers: cabeceras(g, { 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream',
    'Upload-Length': String(b.length), 'Upload-Metadata': `filename ${b64(nombre)},organizationId ${b64(org)}` }) }, 300000);
  if (!j.id || (j.status && j.status !== 'ready')) throw new Rechazo('Buffer no pudo procesar el archivo.');
  subidos.set(llave, { id: j.id, en: Date.now() });
  return { id: j.id, llave };
}

const POSTS = `query M($i: PostsInput!, $d: String) { posts(first: 100, after: $d, input: $i) {
  edges { node { text dueAt sentAt channelId externalLink assets { __typename } metrics { type value } } } pageInfo { hasNextPage endCursor } } }`;
/** Lo publicado en las redes conectadas a Buffer, también lo que no salió desde Marketa. Una consulta por organización y por cada 100 publicaciones. */
export async function leerPublicado({ desde, avisos = [] }) {
  const l = []; let leidas = 0, fallo;
  for (const g of activas()) {
    try {
      if (!guardados(g, 'CANALES')) await leerCanales(g);
      const canales = Object.fromEntries((guardados(g, 'CANALES') ?? []).map((c) => [c.id, c]));
      for (const o of new Set(Object.values(canales).map((c) => c.org))) {
        let d = null;
        for (let n = 0; n < 3; n++) {
          const { posts } = await consultar(g, POSTS, { d, i: { organizationId: o, filter: { status: ['sent'], dueAt: { start: `${desde}T05:00:00.000Z` } }, sort: [{ field: 'dueAt', direction: 'desc' }] } });
          for (const { node: p } of posts.edges) if (canales[p.channelId]) l.push(medida(p, canales[p.channelId]));
          if (!posts.pageInfo.hasNextPage) break;
          d = posts.pageInfo.endCursor;
          if (n === 2) avisos.push(`${NOMBRES[g]}: hay más de 300 publicaciones; se muestran las más recientes.`);
        }
      }
      leidas++;
    } catch (e) { fallo = e; avisos.push(`${NOMBRES[g]}: ${e.message}`); }
  }
  if (!leidas && fallo) throw fallo;
  return l;
}
/** Buffer pone 0 cuando la red no informa un dato: un alcance de 0 con vistas es un dato que falta. */
function medida(p, c) {
  const m = p.metrics?.length ? Object.fromEntries(p.metrics.map((x) => [x.type, x.value])) : null, vistas = m?.views || m?.impressions || (m ? 0 : null), tipo = p.assets?.[0]?.__typename ?? '';
  return { red: c.red, cuenta: c.nombre, texto: p.text ?? '', enlace: p.externalLink, fecha: enLima(p.sentAt ?? p.dueAt), publicada: new Date(p.sentAt ?? p.dueAt).toISOString(), formato: tipo.startsWith('Video') ? 'video' : tipo.startsWith('Image') ? (p.assets.length > 1 ? 'varias imágenes' : 'imagen') : tipo.startsWith('Document') ? 'documento' : 'texto',
    vistas, alcance: m?.reach || (vistas ? null : m && 'reach' in m ? 0 : null), interacciones: m && ['reactions', 'comments', 'shares', 'reposts', 'saves', 'quotes'].reduce((a, k) => a + (m[k] ?? 0), 0), clics: m?.clicks ?? null };
}
const enLima = (f) => new Date(Date.parse(f) - 5 * 36e5).toISOString().slice(0, 10);

const opciones = (red, { video, titulo }) => ({
  instagram: { instagram: { type: video ? 'reel' : 'post', shouldShareToFeed: true } },
  facebook: { facebook: { type: video ? 'reel' : 'post' } },
  youtube: { youtube: { title: titulo.replace(/[<>]/g, '').slice(0, 100), categoryId: '28', type: 'short', madeForKids: false } },
  tiktok: video ? undefined : { tiktok: { title: titulo.slice(0, 90) } },
})[red];

const ESTADO = 'query G($i: PostInput!) { post(input: $i) { id status externalLink error { message } } }';
/** Lo que dice Buffer de un envío: el enlace si salió, un rechazo si falló, o la duda con su número para comprobarlo después. */
function resultado(g, p) {
  if (p.status === 'sent') return /^https:\/\//.test(p.externalLink ?? '') ? p.externalLink : null;
  if (p.status === 'error') throw Object.assign(new Rechazo(p.error?.message ?? 'la red rechazó la publicación.'), { fallida: true });
  throw Object.assign(new Error('Buffer la recibió y la está enviando. Espere un minuto y pulse Comprobar.'), { envio: g === 'buffer' ? p.id : `${g}:${p.id}` });
}
/** Una sola consulta. */
export async function comprobarEnvio(envio) {
  const [id, g = 'buffer'] = envio.split(':').reverse();
  const { post } = await consultar(g, ESTADO, { i: { id } });
  return resultado(g, { ...post, id });
}

const CREAR = `mutation P($i: CreatePostInput!) { createPost(input: $i) { __typename ... on PostActionSuccess { post { id status externalLink error { message } } } ... on MutationError { message } } }`;
async function crear(c, red, { texto, alt, carpeta, imagen, formato, titulo }, salida) {
  const video = formato === 'video', archivo = video ? path.join(carpeta, 'video.mp4') : imagen ?? path.join(carpeta, 'imagen.png');
  const { id, llave } = await previo(subir(c.cuenta, archivo, path.basename(archivo), c.org));
  const { createPost: r } = await consultar(c.cuenta, CREAR,
    { i: { channelId: c.id, text: texto, ...salida, metadata: opciones(red, { video, titulo }), assets: [video ? { video: { id } } : { image: { id, metadata: { altText: alt } } }] } });
  if (r?.post) return r.post;
  subidos.delete(llave); // por si el archivo ya no existe en Buffer
  throw ['UnexpectedError', 'RestProxyError'].includes(r?.__typename) || !r ? new Error(r?.message ?? 'Buffer no respondió con claridad.') : new Rechazo(r.message);
}
/** A esa hora Buffer avisa en el celular con el texto y el archivo listos; una persona lo publica en el grupo. */
export async function recordarEnGrupo(red, canal, cuando, d) {
  const c = gruposDe(red).find((x) => x.id === canal);
  if (!c) throw new Rechazo('Ese grupo ya no está disponible en Buffer. Revíselo en Ajustes.');
  await crear(c, red, d, { schedulingType: 'notification', mode: 'customScheduled', dueAt: cuando });
  return c.nombre;
}

/** Publica en el momento. Gasta dos consultas: el envío y una comprobación. */
export async function publicarConBuffer(red, { canal, ...d }) {
  const c = destino(red, canal), g = c?.cuenta;
  if (!c) throw new Rechazo('La cuenta no está disponible en Buffer. Revísela en Ajustes.');
  const post = await crear(c, red, d, { mode: 'shareNow', schedulingType: 'automatic' });
  if (['sent', 'error'].includes(post.status)) return resultado(g, post);
  await esperar(d.formato === 'video' ? 45000 : 15000);
  // Ya está aceptada: un fallo al comprobar no significa que no saldrá.
  const p = await consultar(g, ESTADO, { i: { id: post.id } }).catch(() => null);
  return resultado(g, { ...(p?.post ?? post), id: post.id });
}
