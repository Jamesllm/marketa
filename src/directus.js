import fs from 'node:fs/promises';
import path from 'node:path';
import { cred, interno } from './credenciales.js';
import { Rechazo, llamar, previo } from './http.js';

/**
 * Directus instalado por el equipo. Se entra con el token de un usuario de Directus y solo se crean elementos
 * en la colección elegida: nunca se modifica ni se borra lo que ya existe.
 */
const url = () => cred('DIRECTUS_URL');
const hay = () => !!(url() && cred('DIRECTUS_TOKEN'));
async function pedir(ruta, opciones = {}, limite = 30000) {
  try {
    // Sin seguir redirecciones: el token no debe viajar a otra dirección.
    return (await llamar(`${url()}${ruta}`, { redirect: 'error', ...opciones, headers: { Authorization: `Bearer ${cred('DIRECTUS_TOKEN')}`, ...opciones.headers } }, limite)).j;
  } catch (e) {
    if (e.status === 401 || e.codigo === 'INVALID_TOKEN') e.message = 'Directus no aceptó el token.';
    else if (e.status === 403) e.message = 'El usuario de ese token no tiene permiso para esto en Directus, o la colección ya no existe.';
    else if (!e.status) e.message = 'No hubo respuesta de Directus. Revise que la dirección sea la definitiva, sin redirecciones, y que el servidor esté encendido.';
    throw e;
  }
}

// --- Colecciones y campos ---
const TEXTO = ['string', 'text'], FECHA = ['date', 'dateTime', 'timestamp'];
/** Qué se envía, en qué tipo de campo cabe y con qué nombres suele llamarse. */
const DATOS = {
  titulo: { cabe: (c) => TEXTO.includes(c.tipo), nombres: ['title', 'titulo', 'headline', 'name', 'nombre'] },
  texto: { cabe: (c) => TEXTO.includes(c.tipo), nombres: ['content', 'contenido', 'body', 'cuerpo', 'texto', 'text', 'article', 'description', 'descripcion'] },
  resumen: { cabe: (c) => TEXTO.includes(c.tipo), nombres: ['summary', 'resumen', 'excerpt', 'extracto', 'bajada', 'subtitle', 'description', 'descripcion'] },
  imagen: { cabe: (c) => c.archivo, nombres: ['image', 'imagen', 'cover', 'portada', 'featured_image', 'cover_image', 'thumbnail', 'foto'] },
  fecha: { cabe: (c) => FECHA.includes(c.tipo), nombres: ['published_at', 'date_published', 'publish_date', 'fecha_publicacion', 'fecha', 'date'] },
  slug: { cabe: (c) => TEXTO.includes(c.tipo), nombres: ['slug', 'permalink', 'url'] },
  alt: { cabe: (c) => TEXTO.includes(c.tipo), nombres: ['image_alt', 'img_alt', 'imagen_alt', 'alt_text', 'alt', 'texto_alternativo', 'image_caption', 'img_caption'] },
};
const AUTOMATICOS = ['date-created', 'date-updated', 'user-created', 'user-updated', 'role-created', 'role-updated', 'uuid', 'alias', 'no-data', 'group'];
const lista = (x) => (Array.isArray(x) ? x : typeof x === 'string' && x ? x.split(',') : []);

/** El nombre que se ve en el panel de Directus, si se definió uno; el interno puede ser distinto. */
const visible = (meta) => { const l = Array.isArray(meta?.translations) ? meta.translations : []; return (l.find((t) => t.language?.startsWith('es')) ?? l[0])?.translation || ''; };
const rotulo = (id, nombre) => (nombre && nombre.toLowerCase() !== id.toLowerCase() ? `${nombre} (${id})` : id);
const nombreDe = (id) => interno.leer('DIRECTUS_NOMBRES')?.[id] || id;

async function leerColecciones() {
  const { data } = await pedir('/collections');
  // Sin esquema es una carpeta; con el prefijo directus_ es interna.
  const l = data.filter((c) => !c.collection.startsWith('directus_') && c.schema !== null && !c.meta?.singleton).map((c) => c.collection).sort();
  interno.guardar('DIRECTUS_COLECCIONES', l);
  interno.guardar('DIRECTUS_NOMBRES', Object.fromEntries(data.filter((c) => l.includes(c.collection)).map((c) => [c.collection, visible(c.meta)]).filter(([, n]) => n)));
  return l;
}
async function leerCampos(coleccion) {
  const { data } = await pedir(`/fields/${encodeURIComponent(coleccion)}`);
  return data.map((f) => {
    const m = f.meta ?? f, especial = lista(m.special);
    return { campo: f.field, nombre: visible(m), tipo: f.type, archivo: especial.includes('file'), clave: !!f.schema?.is_primary_key,
      html: /rich-text-html|wysiwyg/.test(m.interface ?? ''), opciones: (m.options?.choices ?? []).map((o) => (typeof o === 'object' ? { valor: o.value, texto: String(o.text ?? o.value) } : { valor: o, texto: String(o) })).filter((o) => typeof o.valor === 'string'),
      defecto: f.schema?.default_value ?? null, automatico: especial.some((e) => AUTOMATICOS.includes(e)),
      exigido: !!m.required || (f.schema?.is_nullable === false && f.schema.default_value == null && !f.schema.has_auto_increment) };
  }).filter((c) => c.tipo !== 'alias');
}
const proponer = (campos) => {
  const usados = new Set(), r = {};
  for (const [k, d] of Object.entries(DATOS)) {
    const c = d.nombres.map((n) => campos.find((x) => x.campo.toLowerCase() === n)).find((x) => x && !x.clave && !x.automatico && !usados.has(x.campo) && d.cabe(x));
    r[k] = c?.campo ?? ''; if (c) usados.add(c.campo);
  }
  return r;
};
const deEstado = (campos) => campos.find((c) => ['status', 'estado'].includes(c.campo) && c.opciones.length);

const mal = (m) => Object.assign(new Error(m), { status: 400 });
/** Elige la colección y a qué campo va cada dato. Sin `campos`, propone según los nombres habituales. */
export async function elegirDestino({ coleccion, campos, estado, fijos = {} }) {
  if (!(interno.leer('DIRECTUS_COLECCIONES') ?? []).includes(coleccion)) throw mal('Esa colección no está disponible en Directus.');
  let l;
  try { l = await leerCampos(coleccion); } catch (e) { throw mal(e.message); }
  const est = deEstado(l), nuevo = campos ?? proponer(l), usados = Object.values(nuevo).filter(Boolean);
  for (const [k, v] of Object.entries(nuevo)) if (v && !l.some((c) => c.campo === v && DATOS[k]?.cabe(c))) throw mal(`El campo "${v}" no sirve para ese dato.`);
  if (new Set(usados).size !== usados.length) throw mal('Cada dato debe ir en un campo distinto.');
  if (campos && !(campos.titulo && campos.texto)) throw mal('Elija al menos el campo del título y el del texto.');
  const valor = est && (est.opciones.find((o) => o.valor === estado) ?? est.opciones.find((o) => ['draft', 'borrador'].includes(o.valor.toLowerCase())) ?? est.opciones.find((o) => /pendiente|por.?aprobar|revisi[oó]n|review|pending/i.test(`${o.valor} ${o.texto}`)) ?? est.opciones.find((o) => o.valor === est.defecto))?.valor;
  if (est && !valor) throw mal('Elija con qué estado se crea.');
  const d = { coleccion, lista: l, campos: nuevo, estado: est ? { campo: est.campo, valor } : null, fijos: {} };
  for (const c of exigidos(d).filter(seLlena)) {
    const v = fijos[c.campo]?.trim();
    if (!v) continue;
    if (c.opciones.length && !c.opciones.some((o) => o.valor === v)) throw mal(`"${v}" no es una opción de ${c.campo}.`);
    if (NUMERO.includes(c.tipo) && !Number.isFinite(Number(v))) throw mal(`${c.campo} debe ser un número.`);
    d.fijos[c.campo] = v;
  }
  interno.guardar('DIRECTUS_DESTINO', d);
}
const destinoActual = () => {
  const d = hay() ? interno.leer('DIRECTUS_DESTINO') : null;
  if (d && d.campos.alt === undefined) { const { alt } = proponer(d.lista); d.campos.alt = Object.values(d.campos).includes(alt) ? '' : alt; } // guardado antes de que se enviara la descripción
  return d;
};
/** La carpeta donde están las imágenes de los demás artículos. Muchas webs solo pueden leer esa: fuera de ella, la imagen no se ve. */
async function carpetaDeImagenes(d) {
  const filtro = encodeURIComponent(JSON.stringify({ [d.campos.imagen]: { folder: { _nnull: true } } })), clave = d.lista.find((c) => c.clave)?.campo ?? 'id';
  try {
    const { data } = await pedir(`/items/${encodeURIComponent(d.coleccion)}?limit=20&sort=-${encodeURIComponent(clave)}&fields=${encodeURIComponent(`${d.campos.imagen}.folder`)}&filter=${filtro}`), veces = new Map();
    for (const x of data ?? []) { const f = x[d.campos.imagen]?.folder; if (typeof f === 'string') veces.set(f, (veces.get(f) ?? 0) + 1); }
    return [...veces].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  } catch { return null; } // sin permiso para verla, la imagen va a la carpeta general
}
/** Campos obligatorios que no salen de la publicación: llevan siempre el mismo valor, al inicio el que Directus trae por defecto. */
const NUMERO = ['integer', 'bigInteger', 'float', 'decimal'];
const exigidos = (d) => d.lista.filter((c) => c.exigido && !c.clave && !c.automatico && c.campo !== d.estado?.campo && !Object.values(d.campos).includes(c.campo));
const seLlena = (c) => TEXTO.includes(c.tipo) || NUMERO.includes(c.tipo);
const fijo = (d, c) => String(d.fijos?.[c.campo] || (c.defecto ?? ''));
const faltan = (d) => exigidos(d).filter((c) => (seLlena(c) ? !fijo(d, c) : c.defecto == null)).map((c) => rotulo(c.campo, c.nombre));

/** Por dónde sale un texto para Directus, o null si todavía falta configurarlo. */
export function viaDirectus() {
  const d = destinoActual();
  if (!d?.campos.titulo || !d.campos.texto) return null;
  return { via: 'directus', cuenta: nombreDe(d.coleccion), estado: d.estado && (d.lista.find((c) => c.campo === d.estado.campo).opciones.find((o) => o.valor === d.estado.valor)?.texto ?? d.estado.valor) };
}
export function verDirectus() {
  const d = destinoActual();
  return { colecciones: hay() ? (interno.leer('DIRECTUS_COLECCIONES') ?? []).map((c) => ({ valor: c, texto: rotulo(c, interno.leer('DIRECTUS_NOMBRES')?.[c]) })) : [],
    destino: d && { coleccion: d.coleccion, campos: d.campos, estado: d.estado?.valor ?? null, estados: d.estado ? d.lista.find((c) => c.campo === d.estado.campo).opciones : [], faltan: faltan(d),
      fijos: exigidos(d).filter(seLlena).map((c) => ({ campo: c.campo, texto: rotulo(c.campo, c.nombre), valor: fijo(d, c), opciones: c.opciones })),
      caben: Object.fromEntries(Object.entries(DATOS).map(([k, x]) => [k, d.lista.filter((c) => !c.clave && !c.automatico && c.campo !== d.estado?.campo && x.cabe(c)).map((c) => ({ valor: c.campo, texto: rotulo(c.campo, c.nombre) }))])) } };
}

export async function probarDirectus() {
  if (!hay()) return { ok: false, detalle: 'Faltan la dirección o el token.' };
  try {
    const { data: yo } = await pedir('/users/me?fields=id,first_name,last_name,email');
    if (!yo?.id) return { ok: false, detalle: 'Esa dirección respondió, pero no parece ser Directus.' };
    const l = await leerColecciones(), quien = [yo.first_name, yo.last_name].filter(Boolean).join(' ') || yo.email || 'el usuario del token';
    if (!l.length) return { ok: false, detalle: `Directus reconoció a ${quien}, pero no le muestra ninguna colección. Dele permiso de lectura y creación en la que quiera usar.` };
    const d = destinoActual();
    if (d && !l.includes(d.coleccion)) return { ok: false, detalle: `La colección "${d.coleccion}" ya no está disponible. Elija otra.` };
    return { ok: true, detalle: `Directus reconoció a ${quien}. Colecciones disponibles: ${l.length}.${viaDirectus() ? '' : ' Elija dónde se guardan las publicaciones.'}` };
  } catch (e) { return { ok: false, detalle: e.message }; }
}

// --- Envío ---
const escapar = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const enHtml = (t) => t.trim().split(/\n\s*\n/).map((p) => `<p>${escapar(p.trim()).replace(/\n/g, '<br>').replace(/(^|[\s(])(drago\.pe(?:\/[\w/-]*)?)/g, '$1<a href="https://$2">$2</a>')}</p>`).join('\n');
export const slugDe = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '');

export async function publicarEnDirectus({ texto, alt, carpeta, imagen, titulo, resumen, fecha }) {
  const d = destinoActual();
  if (!viaDirectus()) throw new Rechazo('Falta elegir la colección de Directus en Ajustes.');
  const de = (k) => d.lista.find((c) => c.campo === d.campos[k]), item = {};
  const poner = (k, v) => { if (d.campos[k] && v) item[d.campos[k]] = v; };
  poner('titulo', titulo); poner('texto', de('texto').html ? enHtml(texto) : texto); poner('resumen', resumen); poner('slug', slugDe(titulo));
  if (de('fecha')) poner('fecha', de('fecha').tipo === 'date' ? fecha : `${fecha}T12:00:00${de('fecha').tipo === 'timestamp' ? '-05:00' : ''}`);
  if (d.estado) item[d.estado.campo] = d.estado.valor;
  for (const c of exigidos(d).filter(seLlena)) { const v = fijo(d, c); if (v) item[c.campo] = NUMERO.includes(c.tipo) ? Number(v) : v; }
  let archivo;
  if (d.campos.imagen) {
    const f = new FormData();
    const sitio = await carpetaDeImagenes(d);
    if (sitio) f.append('folder', sitio);
    f.append('title', titulo); f.append('description', alt); // el archivo va al final, como pide Directus
    f.append('file', new File([await fs.readFile(imagen ?? path.join(carpeta, 'imagen.jpg'))], `drago-${fecha}.jpg`, { type: 'image/jpeg' }));
    const { data } = await previo(pedir('/files', { method: 'POST', body: f }, 120000));
    if (!data?.id) throw new Rechazo('Directus guardó la imagen, pero no devolvió su código. Dé al usuario del token permiso para leer archivos.');
    archivo = data.id; item[d.campos.imagen] = archivo; poner('alt', alt);
  }
  try {
    const { data } = await pedir(`/items/${encodeURIComponent(d.coleccion)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) });
    const id = data?.[d.lista.find((c) => c.clave)?.campo ?? 'id'];
    return `${url()}/admin/content/${encodeURIComponent(d.coleccion)}${id == null ? '' : `/${encodeURIComponent(id)}`}`;
  } catch (e) {
    if (e.rechazada && archivo) await pedir(`/files/${archivo}`, { method: 'DELETE' }).catch(() => {}); // solo la imagen que se acaba de subir
    throw e;
  }
}
