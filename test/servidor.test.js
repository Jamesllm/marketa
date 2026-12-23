import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { motorFalso, guionBase, renderFalso } from './ayuda.js';
const { crearApp } = await import('../src/server.js');
const { reservar, generar } = await import('../src/agente.js');
const { db, recuperarTrasReinicio, leerPublicacion } = await import('../src/db.js');

let srv, base, enviados, publicar, comprobar, p, dia = 10;
const motor = motorFalso(guionBase());
const levantar = (o) => new Promise((ok) => { const s = crearApp({ motor, estaConectada: () => true, publicar: (...a) => publicar(...a), comprobar: (...a) => comprobar(...a), ...o }).listen(0, '127.0.0.1', () => ok(s)); });
const pedir = async (ruta, metodo = 'GET', cuerpo, headers = { 'Content-Type': 'application/json' }, b = base) => {
  const r = await fetch(b + ruta, { method: metodo, headers, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}) });
  return { s: r.status, j: await r.json().catch(() => null), r };
};
const actual = async () => (await pedir(`/api/publicaciones/${p.id}`)).j;
const confirmarTodo = async () => { for (const [i, v] of (await actual()).verificacion.entries()) if (v.resultado !== 'APROBADO') await pedir(`/api/publicaciones/${p.id}/verificacion/${i}`, 'POST', { confirmado: true }); };
const publicarPieza = async (n = 0, modo = 'red') => { const x = (await actual()).piezas[n]; return pedir(`/api/piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo }); };

before(async () => { srv = await levantar(); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => srv.close());
beforeEach(async () => {
  enviados = []; publicar = async (red, d) => { enviados.push([red, d]); return 'https://red/post'; };
  p = await generar(reservar({ fecha: `2030-03-${dia++}`, origen: 'manual', motor }), { motor, renderizar: renderFalso });
});

test('el menú cuenta lo que falta revisar, también de otros días', async () => {
  const antes = (await pedir('/api/pendientes')).j;
  assert.ok(antes.historial >= (await actual()).piezas.length); assert.equal(antes.hoy, 0);
  await confirmarTodo(); assert.equal((await publicarPieza()).s, 200);
  assert.equal((await pedir('/api/pendientes')).j.historial, antes.historial - 1);
  assert.equal((await pedir('/api/estado')).j.pendientes.historial, antes.historial - 1);
  db.prepare("INSERT INTO eventos (nombre, inicio, fin, lugar, tematica, enlace, estado, origen) VALUES ('Feria de prueba', '2099-01-10', '2099-01-11', 'Lima', 'x', '', 'por confirmar', 'manual')").run();
  assert.equal((await pedir('/api/pendientes')).j.eventos, antes.eventos + 1);
  db.exec("DELETE FROM eventos WHERE nombre = 'Feria de prueba'");
});
test('no publica mientras falte confirmar la verificación', async () => {
  const r = await publicarPieza();
  assert.equal(r.s, 409); assert.match(r.j.error, /Faltan confirmar/); assert.equal(enviados.length, 0);
});
test('tras confirmar publica exactamente el texto revisado, y una sola vez', async () => {
  await confirmarTodo();
  const x = (await actual()).piezas[0];
  const rs = await Promise.all([1, 2, 3].map(() => pedir(`/api/piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo: 'red' })));
  assert.deepEqual(rs.map((r) => r.s).sort(), [200, 409, 409]);
  assert.equal(enviados.length, 1); assert.equal(enviados[0][1].texto, x.texto);
  assert.equal((await actual()).piezas[0].estado, 'publicada');
  assert.equal((await publicarPieza()).s, 409);
});
test('si el texto cambió después de abrir la confirmación, no publica', async () => {
  await confirmarTodo();
  const x = (await actual()).piezas[0];
  await pedir(`/api/piezas/${x.id}`, 'PUT', { texto: 'Otro texto' });
  const r = await pedir(`/api/piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo: 'red' });
  assert.equal(r.s, 409); assert.match(r.j.error, /cambió/); assert.equal(enviados.length, 0);
});
test('un cliente nombrado a mano también bloquea', async () => {
  await confirmarTodo();
  const x = (await actual()).piezas[1];
  await pedir(`/api/piezas/${x.id}`, 'PUT', { texto: 'Trabajamos con CLIENTE UNO' });
  assert.match((await publicarPieza(1)).j.error, /CLIENTE UNO/);
});
test('un rechazo permite reintentar; una duda exige que la persona la resuelva', async () => {
  await confirmarTodo();
  publicar = async () => { throw Object.assign(new Error('token vencido'), { rechazada: true }); };
  assert.equal((await publicarPieza()).j.piezas[0].estado, 'error');
  publicar = async () => { throw new Error('tiempo agotado'); };
  const x = (await publicarPieza()).j.piezas[0];
  assert.equal(x.estado, 'incierta');
  assert.equal((await publicarPieza()).s, 409);
  assert.equal((await pedir(`/api/publicaciones/${p.id}/descartar`, 'POST')).s, 409);
  assert.equal((await pedir(`/api/piezas/${x.id}/resolver`, 'POST', { publicada: false })).j.piezas[0].estado, 'borrador');
});
test('modo manual: marca como publicada sin llamar a la red', async () => {
  await confirmarTodo();
  assert.equal((await publicarPieza(0, 'manual')).j.piezas[0].via, 'manual'); assert.equal(enviados.length, 0);
});
test('una publicación descartada ya no se puede publicar ni editar', async () => {
  await confirmarTodo();
  const x = (await actual()).piezas[0];
  await pedir(`/api/publicaciones/${p.id}/descartar`, 'POST');
  assert.equal((await pedir(`/api/piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo: 'red' })).s, 409);
  assert.equal((await pedir(`/api/piezas/${x.id}`, 'PUT', { texto: 'x' })).s, 409);
});
test('un corte durante la publicación queda como duda, no como borrador', async () => {
  db.prepare(`UPDATE piezas SET estado='publicando' WHERE id = ?`).run(p.piezas[0].id);
  recuperarTrasReinicio();
  assert.equal(leerPublicacion(p.id).piezas[0].estado, 'incierta');
});
test('rechaza formularios de otras webs y dominios ajenos', async () => {
  assert.equal((await pedir('/api/generar', 'POST', {}, { 'Content-Type': 'text/plain' })).s, 415);
  const s = await new Promise((ok) => http.get(`${base}/api/estado`, { headers: { Host: 'malo.example' } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(s, 403);
});
test('con clave: nada se ve sin sesión y la cookie falsa no sirve', async () => {
  const s = await levantar({ acceso: { activa: () => true, comprobar: (c) => c === 'una-clave-larga', red: () => ({}) } }), b = `http://127.0.0.1:${s.address().port}`, J = { 'Content-Type': 'application/json' };
  try {
    assert.equal((await pedir('/api/publicaciones', 'GET', null, {}, b)).s, 401);
    assert.equal((await pedir(`/imagen/${p.id}`, 'GET', null, {}, b)).s, 401);
    assert.equal((await pedir('/api/publicaciones', 'GET', null, { Cookie: `sesion=${Date.now() + 1e9}.abc` }, b)).s, 401);
    assert.equal((await pedir('/api/entrar', 'POST', { clave: 'mala' }, J, b)).s, 401);
    const { r } = await pedir('/api/entrar', 'POST', { clave: 'una-clave-larga' }, J, b);
    assert.equal((await pedir('/api/publicaciones', 'GET', null, { Cookie: r.headers.get('set-cookie').split(';')[0] }, b)).s, 200);
  } finally { s.close(); }
});
test('el logo se guarda, se sirve y al quitarlo vuelve la imagen de muestra', async () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]);
  const tipo = async () => (await fetch(`${base}/logo`)).headers.get('content-type');
  assert.match(await tipo(), /svg/);
  assert.equal((await pedir('/api/marca/logo', 'PUT', { datos: Buffer.from('<svg onload="x"/>'.repeat(3)).toString('base64') })).s, 400);
  assert.equal((await pedir('/api/marca/logo', 'PUT', { datos: png.toString('base64') })).j.logo, true);
  assert.deepEqual(Buffer.from(await (await fetch(`${base}/logo`)).arrayBuffer()), png);
  assert.equal((await pedir('/api/marca/logo', 'DELETE')).j.logo, false);
  assert.match(await tipo(), /svg/);
});
test('suma y quita una red de una publicación lista', async () => {
  const r = await pedir(`/api/publicaciones/${p.id}/piezas`, 'POST', { red: 'x' });
  const x = r.j.piezas.find((y) => y.red === 'x');
  assert.equal(r.s, 201); assert.equal(x.estado, 'borrador'); assert.match(x.texto, /Una bomba parada/); assert.ok(r.j.verificacion.some((v) => /Texto de X/.test(v.punto) && !v.confirmado)); assert.ok(!x.avisos.some((a) => a.nivel === 'bloquea')); assert.ok(!r.j.redesLibres.some((y) => ['x', 'youtube'].includes(y.id)));
  assert.equal((await pedir(`/api/publicaciones/${p.id}/piezas`, 'POST', { red: 'x' })).s, 409);
  assert.equal((await pedir(`/api/publicaciones/${p.id}/piezas`, 'POST', { red: 'youtube' })).s, 409);
  assert.equal((await pedir(`/api/piezas/${x.id}`, 'DELETE')).j.piezas.length, 3);
});
test('un texto copiado de otra red se avisa y la IA lo escribe de nuevo solo en esa red', async () => {
  const [li, fb] = (await actual()).piezas;
  await pedir(`/api/piezas/${fb.id}`, 'PUT', { texto: li.texto });
  let l = (await actual()).piezas;
  assert.ok(!l[0].avisos.some((a) => a.repetido)); assert.ok(l[1].avisos.some((a) => a.repetido && /LinkedIn/.test(a.texto)));
  await confirmarTodo();
  assert.equal((await pedir(`/api/piezas/${fb.id}/reescribir`, 'POST')).s, 200);
  l = (await actual()).piezas;
  assert.equal(l[0].texto, li.texto); assert.match(l[1].texto, /Una bomba parada/); assert.ok(!l[1].avisos.some((a) => a.repetido));
  assert.equal((await publicarPieza(1)).s, 409); // el texto nuevo pide su propia confirmación
});
test('al primer ingreso falta elegir las redes; después solo se ofrecen las elegidas', async () => {
  assert.equal((await pedir('/api/estado')).j.ajustes.redes_elegidas, false);
  assert.equal((await pedir('/api/ajustes', 'PUT', { redes: [] })).s, 400);
  assert.equal((await pedir('/api/ajustes', 'PUT', { hora: '08:00' })).j.ajustes.redes_elegidas, false);
  const r = await pedir('/api/ajustes', 'PUT', { redes: ['linkedin', 'x'] });
  assert.equal(r.j.ajustes.redes_elegidas, true); assert.deepEqual(r.j.ajustes.redes, ['linkedin', 'x']);
  assert.deepEqual((await pedir(`/api/publicaciones/${p.id}`)).j.redesLibres.map((x) => x.id), ['x']);
  await pedir('/api/ajustes', 'PUT', { redes: ['linkedin', 'facebook', 'instagram'] });
});
test('un envío pendiente se comprueba cuando la persona lo pide, no más de una vez cada medio minuto', async () => {
  await confirmarTodo();
  publicar = async () => { throw Object.assign(new Error('Buffer la recibió'), { envio: 'e1' }); };
  const x = (await actual()).piezas[0];
  const r = await pedir(`/api/piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo: 'red' });
  assert.equal(r.j.piezas[0].estado, 'incierta'); assert.equal(r.j.piezas[0].envio, 'e1');
  let n = 0; comprobar = async (id) => { n++; assert.equal(id, 'e1'); throw Object.assign(new Error('Se llegó al límite'), { rechazada: true }); };
  assert.equal((await pedir(`/api/piezas/${x.id}/comprobar`, 'POST')).s, 502); assert.equal((await actual()).piezas[0].estado, 'incierta');
  assert.equal((await pedir(`/api/piezas/${x.id}/comprobar`, 'POST')).s, 429); assert.equal(n, 1);
});
test('cada página tiene su dirección y las desconocidas dan 404', async () => {
  for (const r of ['/', '/hoy', '/plan', '/consultas/3', '/eventos', '/resultados', '/historial', '/marca', '/ajustes', '/publicaciones/1']) {
    const x = await fetch(base + r); assert.equal(x.status, 200, r); assert.match(await x.text(), /id="vista"/, r);
  }
  const x = await fetch(`${base}/no-existe`); assert.equal(x.status, 404); assert.match(await x.text(), /id="vista"/);
  assert.equal((await pedir('/api/no-existe')).s, 404);
});
