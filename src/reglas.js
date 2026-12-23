import { REDES } from './config.js';

export const LIMITES = {
  linkedin: { palabras: [90, 160], hashtags: 4, emojis: 0, cierre: 'drago.pe/contacto' },
  facebook: { palabras: [50, 90], hashtags: 4, emojis: 1, cierre: '980 547 955', pregunta: true },
  instagram: { palabras: [50, 100], hashtags: 5, emojis: 1, cierre: '980 547 955' },
  x: { palabras: [15, 45], hashtags: 2, emojis: 0, cierre: 'drago.pe/contacto', caracteres: 280 },
  threads: { palabras: [30, 75], hashtags: 1, emojis: 1, cierre: '980 547 955', caracteres: 500 },
  tiktok: { palabras: [20, 60], hashtags: 5, emojis: 1, cierre: '980 547 955', caracteres: 2200 },
  youtube: { palabras: [40, 120], hashtags: 3, emojis: 0, cierre: 'drago.pe/contacto', caracteres: 5000 },
  directus: { palabras: [150, 350], hashtags: 0, emojis: 0, cierre: 'drago.pe/contacto' },
};
const DIRECCION = /(?:https?:\/\/|\b)[\w-]+(?:\.[\w-]+)*\.(?:pe|com|org|net|gob)(?:\/[^\s]*)?/giu;
/** X cuenta cada enlace como 23 caracteres y cada emoji como 2. */
export const contarCaracteres = (red, t) => (red === 'x' ? [...t.replace(DIRECCION, 'x'.repeat(23)).replace(EMOJI, 'xx')].length : [...t].length);
const MARCAS = /^[ \t]*(?:✅|✔️?|☑️?|👉|▪️?|•|➡️?)/gmu;
const EMOJI = /\p{Extended_Pictographic}/gu;
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const contarPalabras = (t) =>
  (t.replace(/#[\p{L}\p{N}_]+/gu, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}.,/'%-]*/gu) || []).length;

/** Reglas comprobables sin IA. `bloquea` impide publicar; `aviso` solo se muestra. */
export function revisarTexto(red, texto, reservados = []) {
  const l = LIMITES[red], p = [];
  const n = contarPalabras(texto), h = (texto.match(/#[\p{L}\p{N}_]+/gu) || []).length;
  const e = (texto.replace(MARCAS, '').match(EMOJI) || []).length;
  const add = (nivel, t) => p.push({ nivel, texto: t });
  if (!texto.trim()) add('bloquea', 'El texto está vacío.');
  const c = contarCaracteres(red, texto);
  if (c > l.caracteres) add('bloquea', `Tiene ${c} caracteres; ${REDES[red].nombre} admite ${l.caracteres}.`);
  if (red === 'youtube' && /[<>]/.test(texto)) add('bloquea', 'YouTube no admite los signos < ni >.');
  if (n < l.palabras[0] || n > l.palabras[1]) add('aviso', `Tiene ${n} palabras; lo previsto es de ${l.palabras[0]} a ${l.palabras[1]}.`);
  if (h > l.hashtags) add('aviso', `Tiene ${h} hashtags; el máximo es ${l.hashtags}.`);
  if (e > l.emojis) add('aviso', l.emojis ? `Tiene ${e} emojis además de las marcas de lista; el máximo es ${l.emojis}.` : 'No debe llevar emojis.');
  if (!texto.includes(l.cierre)) add('aviso', `Falta el cierre con ${l.cierre}.`);
  if (l.pregunta && !texto.includes('?')) add('aviso', 'Falta una pregunta para comentar.');
  const plano = ` ${norm(texto).replace(/[^\p{L}\p{N}&]+/gu, ' ')} `;
  for (const c of reservados) if (plano.includes(` ${norm(c)} `)) add('bloquea', `Nombra a un cliente: ${c}.`);
  if (/(?<!\p{L})(tú|tus|tu|contigo|contáctanos|escríbenos|descubre|vos)(?!\p{L})/iu.test(texto)) add('aviso', 'Parece tutear; el trato es de "usted".');
  return p;
}

/** Grupos de 3 palabras que dos textos comparten, sobre el más corto: 0 nada en común, 1 el mismo texto. */
export function parecido(a, b) {
  const g = (t) => { const w = norm(t.replace(/#[\p{L}\p{N}_]+/gu, ' ')).match(/[\p{L}\p{N}]+/gu) ?? []; return new Set(w.slice(2).map((_, i) => w.slice(i, i + 3).join(' '))); };
  const x = g(a), y = g(b), n = Math.min(x.size, y.size);
  return n ? [...x].filter((t) => y.has(t)).length / n : 0;
}
/** Las redes cuyo texto casi repite otro de la misma publicación: cada red debe tener su propia voz. */
export const repetidos = (textos) => { const l = Object.entries(textos); return l.flatMap(([a, x], i) => l.slice(0, i).filter(([, y]) => parecido(x, y) > 0.5).slice(0, 1).map(([b]) => ({ red: a, de: b }))); };

export function revisarImagen(i, fotos) {
  const p = [], n = contarPalabras(i.titulo);
  if (!n || n > 10) p.push(`El título de la imagen tiene ${n} palabras; el máximo es 10.`);
  if (i.plantilla === 'lista' && (i.puntos.length < 3 || i.puntos.length > 5)) p.push('La plantilla lista necesita de 3 a 5 puntos.');
  if (i.plantilla === 'foto' && !fotos.some((f) => f.id === i.foto)) p.push(`La foto "${i.foto}" no existe. Use: ${fotos.map((f) => f.id).join(', ')}.`);
  return p;
}

export function revisarVideo(v, fotos) {
  const p = [];
  if (v.escenas.length < 3 || v.escenas.length > 5) p.push('El video necesita de 3 a 5 escenas.');
  v.escenas.forEach((e, i) => {
    if (!e.titulo.trim() || contarPalabras(e.titulo) > 9) p.push(`Escena ${i + 1} del video: el título debe tener de 1 a 9 palabras.`);
    if (contarPalabras(e.texto) > 16) p.push(`Escena ${i + 1} del video: el texto supera las 16 palabras.`);
  });
  if (v.foto && !fotos.some((f) => f.id === v.foto)) p.push(`La foto "${v.foto}" no existe. Use una de la lista o déjela vacía.`);
  return p;
}

export function revisarRedaccion(r, { fotos, reservados }) {
  const p = Object.keys(r.textos).flatMap((red) => revisarTexto(red, r.textos[red], reservados).map((x) => `${REDES[red].nombre}: ${x.texto}`));
  p.push(...repetidos(r.textos).map((x) => `${REDES[x.red].nombre}: repite casi igual el texto de ${REDES[x.de].nombre}. Escríbalo de nuevo con el tono, la apertura y el orden de su red.`));
  p.push(...revisarImagen(r.imagen, fotos));
  if (r.video) p.push(...revisarVideo(r.video, fotos));
  const deImagen = [r.imagen.titulo, r.imagen.bajada, ...r.imagen.puntos, ...(r.video?.escenas.flatMap((e) => [e.titulo, e.texto]) ?? []), r.alt].join(' ');
  p.push(...revisarTexto('linkedin', deImagen, reservados).filter((x) => x.texto.startsWith('Nombra')).map((x) => `Imagen: ${x.texto}`));
  if (!r.alt.trim() || r.alt.length > 200) p.push('El texto alternativo debe tener entre 1 y 200 caracteres.');
  return p;
}
