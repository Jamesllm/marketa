import './ayuda.js';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
Object.assign(process.env, { LINKEDIN_ORGANIZACION_ID: '5', LINKEDIN_TOKEN: 'tok', FACEBOOK_PAGINA_ID: '1', FACEBOOK_PAGINA_TOKEN: 'fb', INSTAGRAM_CUENTA_ID: '7', META_ADS_CUENTA_ID: '9', META_ADS_TOKEN: 'ads' });
const { guardarGrupo, describir } = await import('../src/credenciales.js');
const { actualizarFuente, mediciones, hechos, refrescar } = await import('../src/analitica.js');
const { publicarEnRed } = await import('../src/redes.js');
const { db } = await import('../src/db.js');
let llamadas = [];
const red = (rutas) => { llamadas = []; globalThis.fetch = async (url, o = {}) => { url = String(url); llamadas.push({ url, o }); const k = Object.keys(rutas).find((x) => url.includes(x)); if (!k) return new Response('{"error":{"message":"métrica no válida"}}', { status: 400 }); const r = typeof rutas[k] === 'function' ? rutas[k](o, url) : rutas[k]; return r instanceof Response ? r : new Response(JSON.stringify(r)); }; };
beforeEach(() => db.exec('DELETE FROM mediciones'));
const f = (d, ...m) => ({ dimensionValues: d.map((value) => ({ value })), metricValues: m.map((value) => ({ value: String(value) })) });

test('Google: valida el JSON, firma el pedido y convierte los reportes en hechos', async () => {
  assert.throws(() => guardarGrupo('google', { GOOGLE_CUENTA_SERVICIO: '{"client_email":"a@b.com"}' }));
  guardarGrupo('google', { GA_PROPIEDAD_ID: '456', SEARCH_CONSOLE_SITIO: 'sc-domain:drago.pe', GOOGLE_CUENTA_SERVICIO: JSON.stringify({ client_email: 'x@p.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://malo.example' }) });
  assert.equal(describir().google.GOOGLE_CUENTA_SERVICIO.final, 'x@p.iam.gserviceaccount.com');
  red({ 'oauth2.googleapis.com/token': (o) => { const [a, b, c] = o.body.get('assertion').split('.'); assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${a}.${b}`), publicKey, Buffer.from(c, 'base64url'))); return { access_token: 'g', expires_in: 3600 }; },
    batchRunReports: { reports: [{ rows: [f(['actual'], 200, 300, 0.5, 4), f(['anterior'], 100, 150, 0.4, 2)] }, { rows: [f(['/casos'], 90, 60, 1200)] }, { rows: [f(['linkedin / social'], 40, 0.7, 3)] }, {}, {}] },
    runRealtimeReport: { rows: [{ metricValues: [{ value: '3' }] }] }, 'searchAnalytics/query': { rows: [{ keys: ['monitoreo de bombas'], clicks: 5, impressions: 80, position: 7.2 }] } });
  assert.deepEqual((await actualizarFuente('google')).ok, true); assert.equal((await actualizarFuente('busquedas')).ok, true);
  const t = hechos().map((h) => `${h.id} ${h.texto}`).join('\n');
  assert.match(t, /GA1 Usuarios activos en la web: 200 \(\+100 %/); assert.match(t, /linkedin \/ social: 40 sesiones/); assert.match(t, /BQ1 .*monitoreo de bombas.*80 apariciones/);
  assert.equal(llamadas.filter((x) => x.url.includes('/token')).length, 1); assert.ok(!llamadas.some((x) => x.url.includes('malo')));
});
test('Facebook: una métrica retirada por Meta no tumba el resto y el token no va en la dirección', async () => {
  red({ 'metric=page_post_engagements': { data: [{ values: [{ value: 4 }, { value: 6 }] }] }, published_posts: { data: [{ id: '1_2', message: 'Bombas', created_time: '2026-12-20T10:00:00+0000', reactions: { summary: { total_count: 8 } }, comments: { summary: { total_count: 1 } }, shares: { count: 1 }, attachments: { data: [{ media_type: 'photo' }] } }] } });
  const r = await actualizarFuente('facebook'); assert.equal(r.ok, true); assert.ok(r.avisos.length);
  assert.match(hechos().map((h) => h.texto).join(), /10 interacciones/); assert.ok(!llamadas.some((x) => x.url.includes('fb')));
});
test('LinkedIn: suma los días y une cada publicación con su estadística', async () => {
  const s = (n) => ({ impressionCount: n, clickCount: 1, likeCount: 2, commentCount: 0, shareCount: 0 }), id = 'urn:li:share:11';
  red({ timeIntervals: { elements: [{ totalShareStatistics: s(100) }, { totalShareStatistics: s(50) }] }, '/posts?': { elements: [{ id, commentary: 'IoT', publishedAt: Date.now(), content: { media: { id: 'urn:li:video:1' } } }] }, 'shares=List': { elements: [{ share: id, totalShareStatistics: s(77) }] } });
  await actualizarFuente('linkedin');
  const d = mediciones().find((m) => m.id === 'linkedin').datos; assert.equal(d.totales.vistas, 150); assert.deepEqual([d.publicaciones[0].vistas, d.publicaciones[0].formato], [77, 'video']);
});
test('si una lectura falla se conserva la anterior y se ve el error', async () => {
  red({ '/insights': { data: [{ campaign_name: 'Agro', objective: 'OUTCOME_LEADS', account_currency: 'PEN', impressions: '10', reach: '9', inline_link_clicks: '3', inline_link_click_ctr: '1.5', spend: '20.5', actions: [{ action_type: 'lead', value: '2' }] }] } });
  await actualizarFuente('meta_ads'); red({}); await actualizarFuente('meta_ads');
  const m = mediciones().find((x) => x.id === 'meta_ads'); assert.equal(m.datos.campanas[0].contactos, 2); assert.match(m.error, /no válida/);
  llamadas = []; await refrescar(6); assert.ok(!llamadas.some((x) => x.url.includes('act_'))); // no insiste antes de tiempo
});

const c = fs.mkdtempSync(path.join(os.tmpdir(), 'v-')); fs.writeFileSync(path.join(c, 'video.mp4'), Buffer.alloc(10, 1));
const datos = { texto: 'Hola', titulo: 'T', alt: 'a', carpeta: c, formato: 'video' };
test('video en LinkedIn: sube por partes, espera y publica una vez', async () => {
  red({ initializeUpload: { value: { video: 'urn:li:video:1', uploadToken: '', uploadInstructions: [{ uploadUrl: 'https://sube/1', firstByte: 0, lastByte: 5 }, { uploadUrl: 'https://sube/2', firstByte: 6, lastByte: 9 }] } }, 'sube/': (o, u) => new Response('', { headers: { etag: u.at(-1) } }), finalizeUpload: {}, 'videos/urn': { status: 'AVAILABLE' }, 'rest/posts': new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:9' } }) });
  assert.match(await publicarEnRed('linkedin', datos), /share:9/);
  assert.deepEqual(llamadas.filter((x) => x.url.includes('sube/')).map((x) => x.o.body.length), [6, 4]);
  assert.deepEqual(JSON.parse(llamadas.find((x) => x.url.includes('finalize')).o.body).finalizeUploadRequest.uploadedPartIds, ['1', '2']);
  assert.equal(llamadas.filter((x) => x.url.endsWith('rest/posts')).length, 1);
});
test('video en Instagram y Facebook; un fallo al subir se puede reintentar', async () => {
  red({ 'upload_type=resumable': { id: 'c1' }, rupload: { success: true }, 'c1?': { status_code: 'FINISHED' }, media_publish: { id: 'm1' }, 'm1?': { permalink: 'https://ig/reel' } });
  assert.equal(await publicarEnRed('instagram', datos), 'https://ig/reel'); assert.equal(llamadas.find((x) => x.url.includes('rupload')).o.headers.file_size, '10');
  red({ 'upload_type=resumable': { id: 'c1' } }); await assert.rejects(publicarEnRed('instagram', datos), (e) => e.rechazada === true);
  red({ 'graph-video': { id: '55' } }); assert.match(await publicarEnRed('facebook', datos), /videos\/55/);
});
