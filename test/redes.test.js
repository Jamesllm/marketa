import './ayuda.js';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
Object.assign(process.env, { FACEBOOK_PAGINA_ID: '1', FACEBOOK_PAGINA_TOKEN: 'fb', INSTAGRAM_CUENTA_ID: '2', LINKEDIN_ORGANIZACION_ID: '3', LINKEDIN_TOKEN: 'li' });
const { publicarEnRed, escaparLinkedIn, probarRed } = await import('../src/redes.js');
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'marketa-'));
for (const f of ['imagen.png', 'imagen.jpg']) fs.writeFileSync(path.join(carpeta, f), 'x');
const datos = { texto: 'Hola (a todos) #IoT', alt: 'alt', carpeta };
let llamadas;
const red = (tabla) => { globalThis.fetch = async (url, o = {}) => {
  llamadas.push({ url: String(url), ...o });
  const [, r] = Object.entries(tabla).find(([k]) => String(url).includes(k)) ?? assert.fail(`sin respuesta para ${url}`);
  if (r instanceof Error) throw r;
  return new Response(JSON.stringify(r.j ?? {}), { status: r.s ?? 200, headers: r.h });
}; };
beforeEach(() => { llamadas = []; });

test('LinkedIn: sube la imagen y publica como la organización, con el texto escapado', async () => {
  red({ initializeUpload: { j: { value: { uploadUrl: 'https://subir/x', image: 'urn:li:image:9' } } }, 'subir/x': { s: 201 }, 'rest/posts': { s: 201, h: { 'x-restli-id': 'urn:li:share:7' } } });
  assert.equal(await publicarEnRed('linkedin', datos), 'https://www.linkedin.com/feed/update/urn:li:share:7/');
  const b = JSON.parse(llamadas.at(-1).body);
  assert.equal(b.author, 'urn:li:organization:3'); assert.equal(b.commentary, 'Hola \\(a todos\\) #IoT'); assert.equal(b.content.media.id, 'urn:li:image:9');
});
test('LinkedIn: escapa los caracteres reservados y conserva los hashtags', () => {
  assert.equal(escaparLinkedIn('a_b* [c] # #IoT @x'), 'a\\_b\\* \\[c\\] \\# #IoT \\@x');
});
test('Facebook: publica la foto y no expone el token en la URL', async () => {
  red({ '1/photos': { j: { id: '5', post_id: '1_5' } } });
  assert.equal(await publicarEnRed('facebook', datos), 'https://www.facebook.com/1_5');
  assert.ok(!llamadas[0].url.includes('fb')); assert.equal(llamadas[0].body.get('caption'), datos.texto);
});
test('Instagram: usa la URL de una foto sin publicar y recién al final publica', async () => {
  red({ '1/photos': { j: { id: '5' } }, '/5?': { j: { images: [{ width: 100, source: 'https://cdn/s' }, { width: 1080, source: 'https://cdn/g' }] } },
    '2/media_publish': { j: { id: '8' } }, '2/media': { j: { id: '7' } }, '/7?': { j: { status_code: 'FINISHED' } }, '/8?': { j: { permalink: 'https://ig/p' } } });
  assert.equal(await publicarEnRed('instagram', datos), 'https://ig/p');
  assert.equal(llamadas[0].body.get('published'), 'false');
  assert.equal(llamadas.find((l) => l.url.endsWith('2/media')).body.get('image_url'), 'https://cdn/g');
});
test('un 4xx es rechazo; un corte al publicar deja la duda; un corte antes, no', async () => {
  red({ '1/photos': { s: 400, j: { error: { message: 'token vencido' } } } });
  await assert.rejects(publicarEnRed('facebook', datos), (e) => e.rechazada && /token vencido/.test(e.message));
  red({ '1/photos': new Error('corte') });
  await assert.rejects(publicarEnRed('facebook', datos), (e) => !e.rechazada);
  red({ initializeUpload: new Error('corte') });
  await assert.rejects(publicarEnRed('linkedin', datos), (e) => e.rechazada);
});

test('probar Facebook detecta un token que no es de la página', async () => {
  red({ '/me?': { j: { id: '99', name: 'Juan' } } });
  assert.match((await probarRed('facebook')).detalle, /token es de "Juan"/);
  red({ '/me?': { j: { id: '1', name: 'DRAGO' } } });
  assert.equal((await probarRed('facebook')).ok, true);
});
test('probar LinkedIn no crea ninguna publicación', async () => {
  red({ initializeUpload: { j: { value: { uploadUrl: 'https://subir/x', image: 'i' } } } });
  assert.equal((await probarRed('linkedin')).ok, true);
  assert.equal(llamadas.length, 1);
});
