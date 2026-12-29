import { tmp } from './ayuda.js';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
for (const k of ['FACEBOOK_PAGINA_TOKEN', 'LINKEDIN_TOKEN', 'BUFFER_CLAVE', 'BUFFER_CLAVE_2']) delete process.env[k];
const { guardarGrupo, quitarGrupo, describir } = await import('../src/credenciales.js');
const { probarBuffer, destino, elegirCanal, verBuffer, comprobarEnvio } = await import('../src/buffer.js');
const { publicarEnRed, viaDe, cuentasDe } = await import('../src/redes.js');
const { revisarTexto, contarCaracteres } = await import('../src/reglas.js');
for (const f of ['imagen.png', 'video.mp4']) fs.writeFileSync(path.join(tmp, f), 'x');
globalThis.setTimeout = ((real) => (f, ms, ...a) => real(f, Math.min(ms, 1), ...a))(setTimeout); // sin esperas reales
const datos = { texto: 'Hola #IoT', alt: 'alt', carpeta: tmp, formato: 'imagen', titulo: 'Bombas <1>' };
const canal = (service, id, mas = {}) => ({ id, name: id, displayName: `Cuenta ${id}`, service, type: 'page', isDisconnected: false, isLocked: false, ...mas });
let posts, pedidosPosts, canales2, claves, canales, creado, estados, envios, subidas, consultas, limite = false;
beforeEach(async () => {
  pedidosPosts = []; claves = []; canales2 = [canal('linkedin', 'li2'), canal('tiktok', 'tk', { type: 'business' })];
  canales = [canal('linkedin', 'li'), canal('twitter', 'x1', { type: 'profile' }), canal('youtube', 'yt', { type: 'channel' }), canal('instagram', 'ig', { type: 'business' })];
  creado = { __typename: 'PostActionSuccess', post: { id: 'p1', status: 'sending' } }; estados = [{ status: 'sent', externalLink: 'https://red/p1' }]; envios = []; subidas = 0;
  const json = (j, s = 200, headers = {}) => new Response(JSON.stringify(j), { status: s, headers });
  globalThis.fetch = async (url, o) => {
    const segunda = o.headers.Authorization === 'Bearer segunda-clave-de-buffer-0002'; claves.push(segunda ? 2 : 1);
    if (!segunda) assert.equal(o.headers.Authorization, 'Bearer clave-de-buffer-de-prueba-0001');
    if (url.includes('uploads')) { subidas++; assert.equal(o.headers['Upload-Length'], '1'); return json({ id: 'a1', status: 'ready' }, 201); }
    consultas++;
    if (limite) return json({}, 429, { 'Retry-After': '600' });
    const { query, variables } = JSON.parse(o.body);
    if (query.includes('organizations')) return json({ data: { account: { organizations: [{ id: 'o1', name: 'Org' }] } } });
    if (query.includes('channels(')) return json({ data: { channels: segunda ? canales2 : canales } });
    if (query.startsWith('mutation')) { envios.push(variables.i); if (creado instanceof Error) throw creado; return json(creado.errors ? creado : { data: { createPost: creado } }); }
    if (query.includes('posts(')) { pedidosPosts.push(variables); return posts instanceof Error ? json({}, 500) : json({ data: { posts: segunda ? { edges: [], pageInfo: { hasNextPage: false } } : posts } }); }
    const e = estados.length > 1 ? estados.shift() : estados[0];
    if (e instanceof Error) throw e;
    return json({ data: { post: { id: 'p1', ...e } } }, 200, { RateLimit: '"15m"; r=98; t=897, "30d"; r=969; t=6969', 'RateLimit-Policy': '"15m"; q=150; w=900, "30d"; q=1000; w=2592000' });
  };
  quitarGrupo('buffer2'); quitarGrupo('buffer'); guardarGrupo('buffer', { BUFFER_CLAVE: 'clave-de-buffer-de-prueba-0001' });
  assert.equal((await probarBuffer()).ok, true); consultas = 0;
});

test('publica al momento en la cuenta conectada y devuelve el enlace real', async () => {
  assert.deepEqual(viaDe('x'), { via: 'buffer', cuenta: 'Cuenta x1', canal: 'x1' });
  assert.equal(await publicarEnRed('x', datos), 'https://red/p1');
  assert.equal(envios.length, 1); assert.equal(subidas, 1); assert.equal(consultas, 2);
  const { visto, ...cupo } = verBuffer().buffer.cupo; assert.deepEqual(cupo, { quedan: 969, total: 1000 }); assert.ok(Date.parse(visto));
  assert.deepEqual([envios[0].channelId, envios[0].mode, envios[0].schedulingType, envios[0].text], ['x1', 'shareNow', 'automatic', 'Hola #IoT']);
  assert.deepEqual(envios[0].assets, [{ image: { id: 'a1', metadata: { altText: 'alt' } } }]);
});
test('Instagram y YouTube llevan los datos que exige cada red', async () => {
  await publicarEnRed('instagram', datos); assert.deepEqual(envios[0].metadata, { instagram: { type: 'post', shouldShareToFeed: true } });
  await publicarEnRed('youtube', { ...datos, formato: 'video' }); assert.equal(envios[1].metadata.youtube.title, 'Bombas 1'); assert.deepEqual(envios[1].assets, [{ video: { id: 'a1' } }]);
});
test('un perfil personal o varias cuentas exigen que la persona elija', async () => {
  canales = [canal('linkedin', 'yo', { type: 'profile' })]; await probarBuffer(); assert.equal(destino('linkedin'), null);
  canales.push(canal('linkedin', 'empresa')); await probarBuffer(); assert.equal(destino('linkedin'), null);
  elegirCanal('linkedin', 'empresa'); assert.equal(destino('linkedin').id, 'empresa');
  assert.throws(() => elegirCanal('linkedin', 'otra'), /no está disponible/);
  assert.equal(verBuffer().buffer.canales.find((c) => c.id === 'empresa').elegido, true);
});
test('una cuenta sin acceso no se usa, y no gasta consultas', async () => {
  canales[1].isDisconnected = true; await probarBuffer(); consultas = 0;
  await assert.rejects(publicarEnRed('x', datos), (e) => e.rechazada); assert.equal(consultas, 0); assert.equal(subidas, 0);
});
test('la misma imagen no se vuelve a subir para otra red', async () => {
  await publicarEnRed('x', datos); await publicarEnRed('instagram', datos); assert.equal(subidas, 0); assert.equal(consultas, 4);
});
test('un rechazo claro se puede reintentar; una respuesta dudosa no', async () => {
  creado = { __typename: 'InvalidInputError', message: 'texto largo' }; await assert.rejects(publicarEnRed('x', datos), (e) => e.rechazada && /texto largo/.test(e.message));
  creado = { __typename: 'UnexpectedError', message: 'algo falló' }; await assert.rejects(publicarEnRed('x', datos), (e) => !e.rechazada);
  creado = new Error('corte'); await assert.rejects(publicarEnRed('x', datos), (e) => !e.rechazada);
  creado = { errors: [{ message: 'x', extensions: { code: 'UNAUTHENTICATED' } }] }; await assert.rejects(publicarEnRed('x', datos), (e) => e.rechazada && /no aceptó la clave/.test(e.message));
});
test('después de aceptada pregunta una sola vez y deja el resto a la persona', async () => {
  estados = [{ status: 'sending' }]; await assert.rejects(publicarEnRed('x', datos), (e) => !e.rechazada && e.envio === 'p1' && /Comprobar/.test(e.message)); assert.equal(consultas, 2);
  estados = [new Error('corte')]; await assert.rejects(publicarEnRed('x', datos), (e) => !e.rechazada && e.envio === 'p1');
  estados = [{ status: 'error', error: { message: 'contenido duplicado' } }]; await assert.rejects(publicarEnRed('x', datos), (e) => e.rechazada && /duplicado/.test(e.message));
  consultas = 0; estados = [{ status: 'sent', externalLink: 'https://red/p1' }]; assert.equal(await comprobarEnvio('p1'), 'https://red/p1'); assert.equal(consultas, 1);
});
test('la clave no se muestra y al cambiarla se olvidan las cuentas', () => {
  assert.equal(describir().buffer.BUFFER_CLAVE.valor, ''); assert.equal(describir().buffer.BUFFER_CLAVE.final, '0001');
  guardarGrupo('buffer', { BUFFER_CLAVE: 'otra-clave-de-buffer-000002' }); assert.equal(destino('x'), null);
});
test('una segunda cuenta suma sus redes sin mover las que ya funcionan', async () => {
  assert.throws(() => guardarGrupo('buffer2', { BUFFER_CLAVE_2: 'clave-de-buffer-de-prueba-0001' }), /ya está en la otra/);
  guardarGrupo('buffer2', { BUFFER_CLAVE_2: 'segunda-clave-de-buffer-0002' }); assert.equal((await probarBuffer('buffer2')).ok, true);
  assert.equal(destino('linkedin').id, 'li'); assert.equal(destino('tiktok').id, 'tk');
  assert.deepEqual(cuentasDe('linkedin').map((c) => [c.id, c.buffer]), [['li', 'Buffer'], ['li2', 'Buffer 2']]); assert.deepEqual(cuentasDe('tiktok'), []);
  claves = []; await publicarEnRed('linkedin', { ...datos, canal: 'li2' }); assert.equal(envios.at(-1).channelId, 'li2'); assert.ok(claves.every((c) => c === 2));
  claves = []; await publicarEnRed('linkedin', datos); assert.equal(envios.at(-1).channelId, 'li'); assert.ok(claves.every((c) => c === 1));
  estados = [{ status: 'sending' }]; let envio; await publicarEnRed('tiktok', datos).catch((e) => { envio = e.envio; }); assert.equal(envio, 'buffer2:p1');
  claves = []; estados = [{ status: 'sent', externalLink: 'https://red/p1' }]; await comprobarEnvio(envio); assert.deepEqual(claves, [2]);
  elegirCanal('linkedin', 'li2'); quitarGrupo('buffer2'); assert.equal(destino('tiktok'), null); assert.equal(destino('linkedin').id, 'li');
});
test('X cuenta los enlaces como 23 y bloquea lo que no entra', () => {
  assert.equal(contarCaracteres('x', 'a drago.pe/contacto'), 25);
  assert.ok(revisarTexto('x', 'palabra '.repeat(40)).some((a) => a.nivel === 'bloquea'));
  assert.ok(!revisarTexto('linkedin', 'palabra '.repeat(120)).some((a) => a.nivel === 'bloquea'));
});
test('los resultados se leen una vez al día, con una consulta, y sin inventar lo que la red no informa', async () => {
  const { refrescar, mediciones, hechos, actualizarFuente } = await import('../src/analitica.js');
  const m = (o) => Object.entries(o).map(([type, value]) => ({ type, value })), en = new Date().toISOString();
  const nodo = (channelId, metrics, mas) => ({ node: { channelId, text: `Texto ${channelId}`, sentAt: en, externalLink: 'https://red/1', assets: [], metrics, ...mas } });
  posts = { pageInfo: { hasNextPage: false }, edges: [nodo('li', m({ reactions: 8, comments: 1, shares: 2, impressions: 317, reach: 125 })), nodo('ig', m({ reactions: 5, saves: 1, views: 128, reach: 0 }), { assets: [{ __typename: 'VideoAsset' }] }), nodo('x1', null), nodo('ajeno', m({ views: 9 }))] };
  await refrescar(0); assert.equal(consultas, 0); // la tarea de cada 6 horas no toca Buffer
  await refrescar(24, ['buffer']); assert.equal(consultas, 1); await refrescar(24, ['buffer']); assert.equal(consultas, 1);
  const l = mediciones().find((x) => x.id === 'buffer').datos.publicaciones;
  assert.deepEqual(l.map((p) => [p.red, p.vistas, p.alcance, p.interacciones, p.formato]), [['linkedin', 317, 125, 11, 'texto'], ['instagram', 128, null, 6, 'video'], ['x', null, null, null, 'texto']]);
  assert.deepEqual(pedidosPosts[0].i.filter.status, ['sent']);
  const h = hechos().filter((x) => x.id.startsWith('BF')).map((x) => x.texto).join('\n'); assert.match(h, /LinkedIn\. Cuenta: 317 vistas, 11 interacciones/); assert.doesNotMatch(h, /^X\./m);
  posts = new Error('caída'); assert.equal((await actualizarFuente('buffer')).ok, false); assert.equal(mediciones().find((x) => x.id === 'buffer').datos.publicaciones.length, 3);
});
test('un grupo de Facebook solo recibe un recordatorio, nunca una publicación', async () => {
  canales.push(canal('facebook', 'g1', { type: 'group' }));
  await probarBuffer(); envios = [];
  const { gruposDe, recordarEnGrupo } = await import('../src/buffer.js');
  assert.equal(destino('facebook'), null); assert.equal(destino('facebook', 'g1'), null); assert.deepEqual(gruposDe('facebook').map((g) => g.id), ['g1']);
  assert.equal(await recordarEnGrupo('facebook', 'g1', '2030-01-01T15:00:00.000Z', datos), 'Cuenta g1');
  assert.equal(envios.length, 1); assert.equal(envios[0].schedulingType, 'notification'); assert.equal(envios[0].mode, 'customScheduled'); assert.equal(envios[0].dueAt, '2030-01-01T15:00:00.000Z');
  await assert.rejects(recordarEnGrupo('facebook', 'otro', '2030-01-01T15:00:00.000Z', datos), { rechazada: true });
});
test('al llegar al límite deja de consultar hasta que Buffer lo permita', async () => {
  limite = true; await assert.rejects(publicarEnRed('x', datos), (e) => e.rechazada && /10 min/.test(e.message)); assert.equal(consultas, 1);
  await assert.rejects(publicarEnRed('x', datos), /límite de Buffer/); assert.equal(consultas, 1);
});
