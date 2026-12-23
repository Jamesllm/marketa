import crypto from 'node:crypto';
import { ahoraLima } from './config.js';
import { db } from './db.js';
import { cred } from './credenciales.js';
import { hayBuffer, leerPublicado } from './buffer.js';
import { conectada, leerMeta, llamar, cabecerasLinkedIn } from './redes.js';

const DIAS = 28, DIAS_ADS = 90;
const sumar = (f, n) => new Date(Date.parse(f) + n * 864e5).toISOString().slice(0, 10);
const num = (n, d = 0) => Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: d });
const pct = (n) => `${num(n * 100, 1)} %`;
const corto = (t, n = 130) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const cambio = (a, b) => (b ? `${a >= b ? '+' : ''}${num((a / b - 1) * 100)} % frente al periodo anterior` : 'sin periodo anterior para comparar');

// --- Google ---
let ficha = {};
async function tokenGoogle() {
  const cruda = cred('GOOGLE_CUENTA_SERVICIO');
  if (ficha.cruda === cruda && ficha.vence > Date.now()) return ficha.token;
  const c = JSON.parse(cruda), url = 'https://oauth2.googleapis.com/token', iat = Math.floor(Date.now() / 1000);
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const cuerpo = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: c.client_email, aud: url, iat, exp: iat + 3600,
    scope: 'https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly' })}`;
  const assertion = `${cuerpo}.${crypto.sign('RSA-SHA256', Buffer.from(cuerpo), c.private_key).toString('base64url')}`;
  const { j } = await llamar(url, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  ficha = { cruda, token: j.access_token, vence: Date.now() + (j.expires_in - 120) * 1000 };
  return ficha.token;
}
const google = async (url, cuerpo) => (await llamar(url, { method: 'POST', headers: { Authorization: `Bearer ${await tokenGoogle()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).j;
const filas = (r) => (r?.rows ?? []).map((f) => ({ d: (f.dimensionValues ?? []).map((x) => x.value), m: f.metricValues.map((x) => Number(x.value)) }));

/** Lee una parte sin que su fallo tumbe las demás; el motivo queda a la vista. */
const parte = async (avisos, nombre, f, vacio) => { try { return await f(); } catch (e) { avisos.push(`${nombre}: ${e.message}`); return vacio; } };
async function porLotes(l, n, f) { const r = []; for (let i = 0; i < l.length; i += n) r.push(...await Promise.all(l.slice(i, i + n).map(f))); return r; }
const total = (serie) => (serie?.values ?? []).reduce((a, v) => a + (Number(v.value) || 0), 0);

const NOMBRE_RED = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube' };
export const FUENTES = {
  // `aPedido`: no se lee cada 6 horas como las demás, porque cada consulta gasta la cuota de Buffer.
  buffer: { nombre: 'Redes sociales con Buffer', sigla: 'BF', grupo: 'buffer', aPedido: true, activa: hayBuffer,
    leer: async (o) => ({ publicaciones: (await leerPublicado(o)).map((p) => ({ ...p, texto: corto(p.texto) })) }),
    // Lo que ya llega por una conexión directa no se repite: la IA lo contaría dos veces.
    hechos: (d) => Object.keys(NOMBRE_RED).filter((r) => !conectada[r]?.()).flatMap((r) => {
      const l = d.publicaciones.filter((p) => p.red === r && p.vistas != null);
      return l.length ? hechosRed({ totales: { vistas: l.reduce((a, p) => a + p.vistas, 0), interacciones: l.reduce((a, p) => a + p.interacciones, 0) }, publicaciones: l }, 8).filter(Boolean).map((t) => `${NOMBRE_RED[r]}. ${t}`) : [];
    }) },

  google: { nombre: 'Google Analytics', sigla: 'GA', grupo: 'google', activa: () => !!(cred('GA_PROPIEDAD_ID') && cred('GOOGLE_CUENTA_SERVICIO')),
    async leer({ desde, hasta, avisos }) {
      const base = `https://analyticsdata.googleapis.com/v1beta/properties/${cred('GA_PROPIEDAD_ID')}`;
      const dateRanges = [{ startDate: desde, endDate: hasta }];
      const tabla = (dimension, metricas, limit) => ({ dateRanges, dimensions: [{ name: dimension }], metrics: metricas.map((name) => ({ name })), limit, orderBys: [{ metric: { metricName: metricas[0] }, desc: true }] });
      const { reports: r } = await google(`${base}:batchRunReports`, { requests: [
        { metrics: ['activeUsers', 'sessions', 'engagementRate', 'keyEvents'].map((name) => ({ name })), dateRanges: [{ ...dateRanges[0], name: 'actual' }, { startDate: sumar(desde, -DIAS), endDate: sumar(desde, -1), name: 'anterior' }] },
        tabla('pagePath', ['screenPageViews', 'activeUsers', 'userEngagementDuration'], 15),
        tabla('sessionSourceMedium', ['sessions', 'engagementRate', 'keyEvents'], 12),
        tabla('city', ['activeUsers'], 8),
        { dateRanges, dimensions: [{ name: 'date' }], metrics: [{ name: 'sessions' }], orderBys: [{ dimension: { dimensionName: 'date' } }] },
      ] });
      const t = Object.fromEntries(filas(r[0]).map((f) => [f.d[0], f.m]));
      const ahora = await parte(avisos, 'Tiempo real', async () => filas(await google(`${base}:runRealtimeReport`, { metrics: [{ name: 'activeUsers' }] }))[0]?.m[0] ?? 0, null);
      return { actual: t.actual ?? [0, 0, 0, 0], anterior: t.anterior ?? [0, 0, 0, 0], ahora, paginas: filas(r[1]), origenes: filas(r[2]), ciudades: filas(r[3]), dias: filas(r[4]).map((f) => [f.d[0], f.m[0]]) };
    },
    hechos: (d) => [
      `Usuarios activos en la web: ${num(d.actual[0])} (${cambio(d.actual[0], d.anterior[0])}); sesiones: ${num(d.actual[1])}; sesiones con interacción: ${pct(d.actual[2])}; eventos clave: ${num(d.actual[3])}.`,
      ...d.paginas.map((f) => `Página ${f.d[0]}: ${num(f.m[0])} vistas de ${num(f.m[1])} usuarios, ${num(f.m[1] ? f.m[2] / f.m[1] : 0)} s de atención por usuario.`),
      ...d.origenes.map((f) => `Visitas desde ${f.d[0]}: ${num(f.m[0])} sesiones, ${pct(f.m[1])} con interacción, ${num(f.m[2])} eventos clave.`),
      d.ciudades.length && `Ciudades con más usuarios: ${d.ciudades.map((f) => `${f.d[0]} (${num(f.m[0])})`).join(', ')}.`,
    ] },

  busquedas: { nombre: 'Google Search Console', sigla: 'BQ', grupo: 'google', activa: () => !!(cred('SEARCH_CONSOLE_SITIO') && cred('GOOGLE_CUENTA_SERVICIO')),
    async leer({ desde, hasta }) {
      const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cred('SEARCH_CONSOLE_SITIO'))}/searchAnalytics/query`;
      const pedir = (a, b) => google(url, { startDate: a, endDate: b, dimensions: ['query'], rowLimit: 250 });
      const [x, y] = await Promise.all([pedir(desde, hasta), pedir(sumar(desde, -DIAS), sumar(desde, -1))]);
      const antes = Object.fromEntries((y.rows ?? []).map((f) => [f.keys[0], f.impressions]));
      return { consultas: (x.rows ?? []).sort((a, b) => b.impressions - a.impressions).slice(0, 25).map((f) => ({ q: f.keys[0], clics: f.clicks, impresiones: f.impressions, posicion: f.position, antes: antes[f.keys[0]] ?? 0 })) };
    },
    hechos: (d) => d.consultas.map((c) => `Búsqueda en Google "${corto(c.q, 80)}": ${num(c.impresiones)} apariciones de drago.pe (${cambio(c.impresiones, c.antes)}), ${num(c.clics)} clics, posición media ${num(c.posicion, 1)}.`) },

  facebook: { nombre: 'Facebook', sigla: 'FB', grupo: 'facebook', activa: () => conectada.facebook(),
    async leer({ desde, hasta, avisos }) {
      const pagina = cred('FACEBOOK_PAGINA_ID'), totales = {};
      await Promise.all([['page_media_view', 'vistas'], ['page_post_engagements', 'interacciones'], ['page_daily_follows_unique', 'seguidores_nuevos']].map(([m, k]) =>
        parte(avisos, m, async () => { totales[k] = total((await leerMeta(`${pagina}/insights`, { metric: m, period: 'day', since: desde, until: sumar(hasta, 1) })).data[0]); })));
      const { data } = await leerMeta(`${pagina}/published_posts`, { limit: 25, since: desde, fields: 'id,message,created_time,permalink_url,attachments{media_type},shares,reactions.limit(0).summary(total_count),comments.limit(0).summary(total_count)' });
      const publicaciones = await porLotes(data, 5, async (p) => ({ texto: corto(p.message), fecha: p.created_time.slice(0, 10), enlace: p.permalink_url, formato: p.attachments?.data?.[0]?.media_type ?? 'texto',
        interacciones: (p.reactions?.summary.total_count ?? 0) + (p.comments?.summary.total_count ?? 0) + (p.shares?.count ?? 0),
        vistas: await leerMeta(`${p.id}/insights`, { metric: 'post_media_view' }).then((x) => total(x.data[0]), () => null) }));
      return { totales, publicaciones };
    } },

  instagram: { nombre: 'Instagram', sigla: 'IG', grupo: 'instagram', activa: () => conectada.instagram(),
    async leer({ desde, avisos }) {
      const cuenta = cred('INSTAGRAM_CUENTA_ID');
      const p = await leerMeta(cuenta, { fields: 'username,followers_count' });
      const { data } = await leerMeta(`${cuenta}/media`, { limit: 25, fields: 'id,caption,timestamp,media_type,media_product_type,permalink,like_count,comments_count' });
      let fallo;
      const publicaciones = await porLotes(data.filter((m) => m.timestamp.slice(0, 10) >= desde), 5, async (m) => {
        const x = await leerMeta(`${m.id}/insights`, { metric: 'reach,views,saved,shares,total_interactions' }).then((r) => Object.fromEntries(r.data.map((i) => [i.name, total(i)])), (e) => { fallo = e.message; return {}; });
        return { texto: corto(m.caption), fecha: m.timestamp.slice(0, 10), enlace: m.permalink, formato: m.media_product_type === 'REELS' ? 'reel' : m.media_type.toLowerCase(),
          interacciones: x.total_interactions ?? (m.like_count ?? 0) + (m.comments_count ?? 0), vistas: x.views ?? null, alcance: x.reach, guardados: x.saved };
      });
      if (fallo) avisos.push(`Métricas por publicación: ${fallo}`);
      return { totales: { seguidores: p.followers_count }, publicaciones };
    } },

  linkedin: { nombre: 'LinkedIn', sigla: 'LI', grupo: 'linkedin', activa: () => conectada.linkedin(),
    async leer({ desde, hasta, avisos }) {
      const org = encodeURIComponent(`urn:li:organization:${cred('LINKEDIN_ORGANIZACION_ID')}`), base = 'https://api.linkedin.com/rest';
      const est = `${base}/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${org}`;
      const pedir = async (u, extra) => (await llamar(u, { headers: { ...cabecerasLinkedIn(), ...extra } })).j.elements ?? [];
      const dias = await pedir(`${est}&timeIntervals=(timeRange:(start:${Date.parse(desde)},end:${Date.parse(sumar(hasta, 1))}),timeGranularityType:DAY)`);
      const totales = { vistas: 0, interacciones: 0, clics: 0 };
      const medir = (s) => ({ vistas: s.impressionCount ?? 0, clics: s.clickCount ?? 0, interacciones: (s.likeCount ?? 0) + (s.commentCount ?? 0) + (s.shareCount ?? 0) });
      for (const e of dias) for (const [k, v] of Object.entries(medir(e.totalShareStatistics))) totales[k] += v;
      const publicaciones = await parte(avisos, 'Publicaciones', async () => {
        const l = (await pedir(`${base}/posts?q=author&author=${org}&count=30&sortBy=CREATED`, { 'X-RestLi-Method': 'FINDER' })).filter((p) => p.publishedAt >= Date.parse(desde));
        const [sh, ug] = ['share', 'ugcPost'].map((t) => l.filter((p) => p.id.startsWith(`urn:li:${t}:`)).map((p) => encodeURIComponent(p.id)));
        const s = [...(sh.length ? await pedir(`${est}&shares=List(${sh.join(',')})`) : []), ...(ug.length ? await pedir(`${est}&${ug.map((u, i) => `ugcPosts%5B${i}%5D=${u}`).join('&')}`) : [])];
        const m = Object.fromEntries(s.map((e) => [e.share ?? e.ugcPost, medir(e.totalShareStatistics)]));
        return l.map((p) => ({ texto: corto(p.commentary), fecha: new Date(p.publishedAt).toISOString().slice(0, 10), enlace: `https://www.linkedin.com/feed/update/${p.id}/`,
          formato: p.content?.media?.id?.includes(':video:') ? 'video' : p.content?.media ? 'imagen' : p.content?.article ? 'enlace' : 'texto', ...(m[p.id] ?? medir({})) }));
      }, []);
      return { totales, publicaciones };
    } },

  meta_ads: { nombre: 'Anuncios de Meta', sigla: 'AD', grupo: 'meta_ads', dias: DIAS_ADS, activa: () => !!(cred('META_ADS_CUENTA_ID') && cred('META_ADS_TOKEN')),
    async leer({ desde, hasta }) {
      const { data } = await leerMeta(`act_${cred('META_ADS_CUENTA_ID')}/insights`, { level: 'campaign', limit: 50, time_range: JSON.stringify({ since: desde, until: hasta }),
        fields: 'campaign_name,objective,account_currency,impressions,reach,inline_link_clicks,inline_link_click_ctr,spend,actions' }, cred('META_ADS_TOKEN'));
      const accion = (l, ...t) => Number((l ?? []).find((a) => t.includes(a.action_type))?.value ?? 0);
      return { campanas: data.map((c) => ({ nombre: c.campaign_name, objetivo: c.objective, moneda: c.account_currency, impresiones: Number(c.impressions), alcance: Number(c.reach), clics: Number(c.inline_link_clicks ?? 0), ctr: Number(c.inline_link_click_ctr ?? 0), gasto: Number(c.spend),
        contactos: accion(c.actions, 'lead'), conversaciones: accion(c.actions, 'onsite_conversion.messaging_conversation_started_7d') })).sort((a, b) => b.gasto - a.gasto) };
    },
    hechos: (d) => d.campanas.slice(0, 15).map((c) => `Campaña "${corto(c.nombre, 80)}" (${c.objetivo}): gasto ${c.moneda} ${num(c.gasto, 2)}, alcance ${num(c.alcance)}, ${num(c.clics)} clics al enlace (${num(c.ctr, 2)} %), ${num(c.contactos)} contactos, ${num(c.conversaciones)} conversaciones.`) },
};
const ROTULO = { vistas: 'vistas', interacciones: 'interacciones', clics: 'clics', seguidores: 'seguidores hoy', seguidores_nuevos: 'seguidores nuevos' };
const hechosRed = (d, n = 15) => {
  const f = {};
  for (const p of d.publicaciones) { const x = f[p.formato] ??= { n: 0, i: 0 }; x.n++; x.i += p.interacciones; }
  const t = Object.entries(d.totales).map(([k, v]) => `${num(v)} ${ROTULO[k]}`).join(', ');
  return [t && `Cuenta: ${t}.`,
    d.publicaciones.length && `Interacciones promedio por formato: ${Object.entries(f).map(([k, v]) => `${k} ${num(v.i / v.n, 1)} (${v.n} ${v.n === 1 ? 'publicación' : 'publicaciones'})`).join('; ')}.`,
    ...[...d.publicaciones].sort((a, b) => b.interacciones - a.interacciones).slice(0, n).map((p) => `Publicación del ${p.fecha} (${p.formato}) "${p.texto || 'sin texto'}": ${num(p.interacciones)} interacciones${p.vistas == null ? '' : `, ${num(p.vistas)} vistas`}.`)];
};

const enCurso = new Map();
/** Lee una fuente y guarda el resultado. Dos pedidos a la vez comparten la misma lectura. */
export function actualizarFuente(id) {
  if (!enCurso.has(id)) enCurso.set(id, leerFuente(id).finally(() => enCurso.delete(id)));
  return enCurso.get(id);
}
async function leerFuente(id) {
  const f = FUENTES[id], hasta = ahoraLima().fecha, desde = sumar(hasta, 1 - (f.dias ?? DIAS)), avisos = [];
  try {
    const datos = await f.leer({ desde, hasta, avisos });
    db.prepare(`INSERT INTO mediciones VALUES (?, ?, ?, datetime('now'), ?, ?, NULL, datetime('now')) ON CONFLICT(fuente) DO UPDATE SET
      desde=excluded.desde, hasta=excluded.hasta, tomada_en=excluded.tomada_en, datos=excluded.datos, avisos=excluded.avisos, error=NULL, intento_en=excluded.intento_en`).run(id, desde, hasta, JSON.stringify(datos), JSON.stringify(avisos));
    return { ok: true, avisos };
  } catch (e) {
    db.prepare(`INSERT INTO mediciones (fuente, error, intento_en) VALUES (?, ?, datetime('now')) ON CONFLICT(fuente) DO UPDATE SET error=excluded.error, intento_en=excluded.intento_en`).run(id, e.message);
    return { ok: false, error: e.message };
  }
}
export const actualizarTodo = () => Promise.all(Object.keys(FUENTES).filter((k) => FUENTES[k].activa()).map(actualizarFuente));

/** Vuelve a leer lo que tiene más de `horas`, también si el último intento falló. */
export async function refrescar(horas = 6, ids = Object.keys(FUENTES).filter((k) => !FUENTES[k].aPedido)) {
  const visto = Object.fromEntries(db.prepare('SELECT fuente, intento_en FROM mediciones').all().map((x) => [x.fuente, Date.parse(`${x.intento_en.replace(' ', 'T')}Z`)]));
  await Promise.all(ids.filter((k) => FUENTES[k].activa() && !(Date.now() - visto[k] < horas * 36e5)).map(actualizarFuente));
}

export function mediciones() {
  const q = Object.fromEntries(db.prepare('SELECT * FROM mediciones').all().map((x) => [x.fuente, x]));
  return Object.entries(FUENTES).map(([id, f]) => {
    const m = f.activa() ? q[id] : null;
    return { id, nombre: f.nombre, grupo: f.grupo, activa: f.activa(), desde: m?.desde ?? null, hasta: m?.hasta ?? null, tomada_en: m?.tomada_en ?? null, error: m?.error ?? null, avisos: m ? JSON.parse(m.avisos) : [], datos: m?.datos ? JSON.parse(m.datos) : null };
  });
}

/** Los datos propios como hechos numerados. La IA cita el número y la web muestra el hecho original, no su versión. */
export const hechos = () => mediciones().filter((m) => m.datos).flatMap((m) =>
  (FUENTES[m.id].hechos ?? hechosRed)(m.datos).filter(Boolean).map((texto, i) => ({ id: `${FUENTES[m.id].sigla}${i + 1}`, fuente: m.nombre, desde: m.desde, hasta: m.hasta, texto })));

export async function probarFuente(grupo) {
  const r = [];
  for (const k of Object.keys(FUENTES).filter((x) => FUENTES[x].grupo === grupo && FUENTES[x].activa())) r.push([FUENTES[k].nombre, await actualizarFuente(k)]);
  if (!r.length) return { ok: false, detalle: 'Faltan datos.' };
  return { ok: r.every(([, x]) => x.ok), detalle: r.map(([n, x]) => (x.ok ? `${n}: datos leídos.${x.avisos.length ? ` ${x.avisos.join(' ')}` : ''}` : `${n}: ${x.error}`)).join(' ') };
}
