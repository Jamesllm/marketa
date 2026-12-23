import { tmp } from './ayuda.js';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
for (const k of ['DIRECTUS_URL', 'DIRECTUS_TOKEN']) delete process.env[k];
const { guardarGrupo, quitarGrupo, describir, cred } = await import('../src/credenciales.js');
const { probarDirectus, elegirDestino, verDirectus, viaDirectus, enHtml, slugDe } = await import('../src/directus.js');
const { publicarEnRed } = await import('../src/redes.js');
fs.writeFileSync(path.join(tmp, 'imagen.jpg'), 'x');
const TOKEN = 'token-estatico-de-prueba-0001', datos = { texto: 'Uno <b>.\n\nMás en drago.pe/contacto', alt: 'Alt', carpeta: tmp, titulo: '¿Cuántas PCs quedan sin soporte?', resumen: 'Bajada', fecha: '2026-12-23' };
const campo = (field, type, meta = {}, schema = {}) => ({ field, type, meta, schema: { is_nullable: true, default_value: null, ...schema } });
const CAMPOS = () => [campo('id', 'integer', {}, { is_primary_key: true, is_nullable: false, has_auto_increment: true }), campo('status', 'string', { required: true, options: { choices: [{ text: 'Publicado', value: 'published' }, { text: 'Borrador', value: 'draft' }] } }, { default_value: 'draft' }),
  campo('title', 'string', { required: true }), campo('content', 'text', { interface: 'input-rich-text-html' }), campo('image', 'uuid', { special: ['file'] }), campo('date_created', 'timestamp', { special: ['date-created'] }), campo('slug', 'string'), campo('autor', 'string', { required: true })];
let srv, base, pedidos, fallo, campos, previos;
before(async () => {
  srv = http.createServer((req, res) => {
    let b = ''; req.setEncoding('latin1').on('data', (d) => { b += d; }).on('end', () => {
      pedidos.push([req.method, req.url, b]);
      const j = (x, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(x === null ? '' : JSON.stringify(x)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return j({ errors: [{ message: 'Invalid user credentials.', extensions: { code: 'INVALID_CREDENTIALS' } }] }, 401);
      if (req.url.startsWith('/users/me')) return j({ data: { id: 'u1', first_name: 'Marketa' } });
      if (req.url === '/collections') return j({ data: [{ collection: 'novedades', schema: {}, meta: { translations: [{ language: 'en-US', translation: 'News' }, { language: 'es-419', translation: 'Blog y eventos' }] } }, { collection: 'directus_users', schema: {}, meta: {} }, { collection: 'carpeta', schema: null, meta: {} }, { collection: 'portada', schema: {}, meta: { singleton: true } }] });
      if (req.url === '/fields/novedades') return j({ data: campos });
      if (req.method === 'POST' && req.url === '/files') return j({ data: { id: 'f1' } });
      if (req.method === 'DELETE') return j(null, 204);
      if (req.method === 'GET' && req.url.startsWith('/items/novedades?')) return previos ? j({ data: previos }) : j({ errors: [{ message: 'no', extensions: { code: 'FORBIDDEN' } }] }, 403);
      if (req.url === '/items/novedades') return fallo ? j({ errors: [{ message: fallo[1], extensions: { code: 'X' } }] }, fallo[0]) : j({ data: { id: 7 } });
      return j({}, 404);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
beforeEach(async () => { pedidos = []; previos = []; fallo = null; campos = CAMPOS(); quitarGrupo('directus'); guardarGrupo('directus', { DIRECTUS_URL: `${base}/admin/login`, DIRECTUS_TOKEN: TOKEN }); });
const listo = async () => { assert.equal((await probarDirectus()).ok, true); await elegirDestino({ coleccion: 'novedades' }); pedidos = []; };

test('se conecta, muestra solo colecciones utilizables y no devuelve el token', async () => {
  assert.equal(cred('DIRECTUS_URL'), base);
  const r = await probarDirectus(); assert.equal(r.ok, true); assert.match(r.detalle, /Marketa/);
  assert.deepEqual(verDirectus().colecciones, [{ valor: 'novedades', texto: 'Blog y eventos (novedades)' }]); assert.equal(viaDirectus(), null);
  assert.equal(describir().directus.DIRECTUS_TOKEN.valor, '');
});
test('propone los campos, crea como borrador y avisa lo que Directus exige', async () => {
  await listo(); const { destino: d } = verDirectus();
  assert.deepEqual([d.campos.titulo, d.campos.texto, d.campos.imagen, d.campos.slug, d.campos.fecha, d.estado], ['title', 'content', 'image', 'slug', '', 'draft']);
  assert.deepEqual(d.faltan, ['autor']); assert.equal(viaDirectus().estado, 'Borrador'); assert.equal(viaDirectus().cuenta, 'Blog y eventos');
  await assert.rejects(elegirDestino({ coleccion: 'novedades', campos: { ...d.campos, titulo: 'image' } }), /no sirve/);
  await assert.rejects(elegirDestino({ coleccion: 'directus_users' }), /no está disponible/);
});
test('los campos exigidos llevan el valor por defecto de Directus o el que elija la persona', async () => {
  campos.push(campo('type', 'string', { required: true, options: { choices: ['Artículo', 'Noticia'] } }, { default_value: 'Artículo' }), campo('minutos', 'integer', { required: true }), campo('lugar', 'json', { required: true }));
  await listo(); let { destino: d } = verDirectus();
  assert.deepEqual(d.fijos.map((f) => [f.campo, f.valor]), [['autor', ''], ['type', 'Artículo'], ['minutos', '']]); assert.deepEqual(d.faltan, ['autor', 'minutos', 'lugar']);
  await assert.rejects(elegirDestino({ coleccion: 'novedades', campos: d.campos, fijos: { type: 'Otro' } }), /no es una opción/);
  await assert.rejects(elegirDestino({ coleccion: 'novedades', campos: d.campos, fijos: { minutos: 'x' } }), /número/);
  await elegirDestino({ coleccion: 'novedades', campos: d.campos, fijos: { autor: 'DRAGO', type: 'Noticia', minutos: '3' } });
  ({ destino: d } = verDirectus()); assert.deepEqual(d.faltan, ['lugar']);
  pedidos = []; await publicarEnRed('directus', datos); const i = JSON.parse(Buffer.from(pedidos.at(-1)[2], 'latin1').toString());
  assert.deepEqual([i.autor, i.type, i.minutos], ['DRAGO', 'Noticia', 3]);
});
test('sin borrador, propone el estado por aprobar y no el publicado', async () => {
  campos[1].meta.options.choices = [{ text: 'Publicado', value: 'publicado' }, { text: 'Por aprobar', value: 'pendiente' }]; campos[1].schema.default_value = 'publicado';
  await listo(); assert.equal(viaDirectus().estado, 'Por aprobar');
});
test('sube la imagen y crea el artículo; devuelve su dirección en Directus', async () => {
  await listo();
  assert.equal(await publicarEnRed('directus', datos), `${base}/admin/content/novedades/7`);
  assert.deepEqual(pedidos.map((x) => `${x[0]} ${x[1].split('?')[0]}`), ['GET /items/novedades', 'POST /files', 'POST /items/novedades']);
  assert.ok(pedidos[1][2].indexOf('name="title"') < pedidos[1][2].indexOf('name="file"'));
  const i = JSON.parse(Buffer.from(pedidos[2][2], 'latin1').toString());
  assert.deepEqual(i, { title: datos.titulo, content: '<p>Uno &lt;b&gt;.</p>\n<p>Más en <a href="https://drago.pe/contacto">drago.pe/contacto</a></p>', slug: 'cuantas-pcs-quedan-sin-soporte', status: 'draft', image: 'f1' });
});
test('la imagen va a la carpeta de los demás artículos y lleva su descripción', async () => {
  campos.push(campo('img_caption', 'string')); await listo();
  previos = ['web', 'web', 'otra'].map((folder) => ({ image: { folder } }));
  await publicarEnRed('directus', datos);
  const [, subida, alta] = pedidos; assert.match(subida[2], /name="folder"\r\n\r\nweb\r\n/); assert.ok(subida[2].indexOf('name="folder"') < subida[2].indexOf('name="file"'));
  assert.equal(JSON.parse(alta[2]).img_caption, 'Alt');
  previos = null; pedidos = []; await publicarEnRed('directus', datos); assert.doesNotMatch(pedidos[1][2], /name="folder"/); // sin permiso, igual se publica
});
test('un rechazo se puede reintentar y no deja la imagen suelta; un corte deja la duda', async () => {
  await listo(); fallo = [400, 'Value for field "autor" is required.'];
  await assert.rejects(publicarEnRed('directus', datos), (e) => e.rechazada && /autor/.test(e.message)); assert.equal(pedidos.at(-1)[1], '/files/f1');
  fallo = [500, 'algo']; await assert.rejects(publicarEnRed('directus', datos), (e) => !e.rechazada); assert.notEqual(pedidos.at(-1)[0], 'DELETE');
});
test('token malo, servidor apagado y cambio de dirección', async () => {
  guardarGrupo('directus', { DIRECTUS_TOKEN: 'otro-token-que-no-es-valido' }); assert.match((await probarDirectus()).detalle, /no aceptó el token/);
  assert.throws(() => guardarGrupo('directus', { DIRECTUS_URL: 'http://127.0.0.1:9' }), /escriba también el token/); assert.equal(cred('DIRECTUS_URL'), base);
  guardarGrupo('directus', { DIRECTUS_URL: 'http://127.0.0.1:9', DIRECTUS_TOKEN: TOKEN }); assert.match((await probarDirectus()).detalle, /No hubo respuesta/);
  assert.throws(() => guardarGrupo('directus', { DIRECTUS_URL: 'directus.drago.pe' }));
});
test('utilidades', () => { assert.equal(enHtml('a\nb'), '<p>a<br>b</p>'); assert.equal(slugDe('Año Ñandú: 100%'), 'ano-nandu-100'); });
