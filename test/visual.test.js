import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { tmp, motorFalso, guionBase, renderFalso, redaccion, verificacion } from './ayuda.js';
const { crearApp } = await import('../src/server.js');
const { reservar, generar } = await import('../src/agente.js');
const { rutaNavegador, ahoraLima, ARGS_NAVEGADOR } = await import('../src/config.js');
const { grabar } = await import('../src/video.js');
const { db, leerPublicacion } = await import('../src/db.js');
const { toca } = await import('../src/programador.js');

let srv, base, p, motor, png, chico, dia = 10, enviados = [], render = renderFalso;
const pedir = async (ruta, cuerpo, metodo = 'POST') => { const r = await fetch(base + ruta, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const nueva = async (guion = {}) => { motor.guion(guion); return generar(reservar({ fecha: `2030-05-${dia++}`, origen: 'manual', motor }), { motor, renderizar: renderFalso }); };
before(async () => {
  let m = motorFalso(guionBase());
  motor = { nombre: 'falso', comprobar: async () => ({ listo: true }), pedir: (o) => m.pedir(o), guion: (g) => { m = motorFalso({ ...guionBase(), ...g }); }, get pedidos() { return m.pedidos; } };
  srv = await new Promise((ok) => { const s = crearApp({ motor, estaConectada: () => true, publicar: async (...a) => { enviados.push(a); return 'https://red/post'; }, opcionesGenerar: { renderizar: (...a) => render(...a) } }).listen(0, '127.0.0.1', () => ok(s)); });
  base = `http://127.0.0.1:${srv.address().port}`;
  const nav = await puppeteer.launch({ executablePath: rutaNavegador(), headless: true, args: ARGS_NAVEGADOR }), pag = await nav.newPage();
  await pag.setViewport({ width: 800, height: 600 }); png = Buffer.from(await pag.screenshot()).toString('base64');
  await pag.setViewport({ width: 120, height: 120 }); chico = Buffer.from(await pag.screenshot()).toString('base64');
  await nav.close();
});
after(() => srv.close());
beforeEach(async () => { render = renderFalso; enviados = []; p = await nueva(); });
const leer = () => leerPublicacion(p.id);

test('una corrección no vuelve a pagar otra investigación web', async () => {
  await nueva({ verificacion: [verificacion('FALLA', 'POR CONFIRMAR'), verificacion('APROBADO')] });
  const v = motor.pedidos.filter((x) => x.paso === 'verificacion');
  assert.deepEqual(v.map((x) => !!x.web), [true, false]); assert.ok(v[0].cupo.busquedas <= 1);
});
test('si el repaso no responde nada, la falla sigue a la vista', async () => {
  const q = await nueva({ verificacion: [verificacion('FALLA'), { puntos: [] }] });
  assert.ok(q.verificacion.some((v) => v.resultado === 'FALLA'));
});
test('rehace la imagen con la indicación, sin investigar, y exige confirmarla', async () => {
  motor.guion({});
  const antes = leer(), r = await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'linkedin', formato: 'imagen', instruccion: 'titular más corto' });
  assert.equal(r.s, 200);
  assert.deepEqual(motor.pedidos.map((x) => [x.paso, !!x.web]), [['visual', false], ['imagen', false]]);
  assert.match(motor.pedidos[0].mensaje, /titular más corto/);
  const q = leer();
  const x = q.piezas.find((y) => y.red === 'linkedin'); assert.equal(x.visual.contenido.titulo, 'Otro titular'); assert.equal(x.visual.alt, 'Otra lista'); assert.equal(q.imagen.titulo, antes.imagen.titulo); assert.deepEqual(q.piezas.map((x) => x.texto), antes.piezas.map((x) => x.texto));
  const punto = q.verificacion.find((v) => v.punto === 'Imagen nueva de LinkedIn');
  assert.equal(punto.resultado, 'POR CONFIRMAR'); assert.equal(punto.red, 'linkedin');
  await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'linkedin', formato: 'imagen' });
  assert.ok(fs.readdirSync(path.join(q.carpeta, 'redes/linkedin/anteriores')).some((f) => f.endsWith('imagen.png'))); assert.equal(leer().verificacion.filter((v) => v.red === 'linkedin').length, 1);
  assert.ok(!fs.readdirSync(q.carpeta).some((f) => f.startsWith('.nuevo')));
});
test('si no se logra la imagen, la publicación queda como estaba', async () => {
  render = async () => { throw new Error('sin navegador'); };
  const antes = leer(), r = await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'linkedin', formato: 'imagen' });
  assert.equal(r.s, 502); assert.deepEqual(leer(), antes); assert.ok(!fs.readdirSync(antes.carpeta).some((f) => f.startsWith('.nuevo')));
});
test('no cambia la imagen de la red donde ya salió, pero sí la de las demás', async () => {
  db.prepare("UPDATE piezas SET estado = 'publicada' WHERE publicacion_id = ? AND red = 'linkedin'").run(p.id);
  assert.equal((await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'linkedin', formato: 'imagen' })).s, 409);
  assert.equal((await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'linkedin', datos: png, alt: 'abc' })).s, 409);
  const r = await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'facebook', todas: true, datos: png, alt: 'Foto de planta' });
  assert.equal(r.s, 200, r.j.error); assert.deepEqual(leer().piezas.map((x) => [x.red, x.visual?.alt ?? null]), [['linkedin', null], ['facebook', 'Foto de planta'], ['instagram', 'Foto de planta']]);
});
test('cada red recibe su medida; las demás se dibujan sin volver a usar la IA', async () => {
  const medidas = []; render = async (c, carpeta, m) => { medidas.push([path.basename(carpeta), m]); return renderFalso(c, carpeta); };
  for (const red of ['x', 'directus']) db.prepare('INSERT INTO piezas (publicacion_id, red, texto) VALUES (?, ?, ?)').run(p.id, red, 't');
  motor.guion({}); const r = await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'directus', formato: 'imagen', todas: true });
  assert.equal(r.s, 200, r.j.error); assert.match(motor.pedidos[0].mensaje, /1600 x 900, horizontal.*blog de drago\.pe/); assert.equal(motor.pedidos.length, 2);
  assert.deepEqual(medidas, [['directus', 'horizontal'], ['linkedin', 'normal'], ['facebook', 'normal'], ['instagram', 'normal']]); assert.ok(leer().piezas.every((x) => x.visual));
  assert.match((await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'directus', formato: 'video' })).j.error, /solo lleva imagen/);
});
test('publica con la imagen propia de la red y solo exige confirmar lo que le toca', async () => {
  const r = await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'facebook', datos: png, alt: 'Foto de planta' }), de = (j, red) => j.piezas.find((x) => x.red === red);
  assert.equal(de(r.j, 'facebook').pendientes, de(r.j, 'linkedin').pendientes + 1);
  let j = r.j; for (const [i, v] of r.j.verificacion.entries()) if (!v.red && v.resultado !== 'APROBADO') j = (await pedir(`/api/publicaciones/${p.id}/verificacion/${i}`, { confirmado: true })).j;
  const publicar = (red) => pedir(`/api/piezas/${de(j, red).id}/publicar`, { huella: de(j, red).huella, modo: 'red' });
  const no = await publicar('facebook'), si = await publicar('linkedin'); assert.equal(no.s, 409); assert.equal(si.s, 200, si.j.error);
  j = (await pedir(`/api/publicaciones/${p.id}/verificacion/${r.j.verificacion.findIndex((v) => v.red === 'facebook')}`, { confirmado: true })).j;
  const fin = await publicar('facebook'); assert.equal(fin.s, 200, fin.j.error); const [a, b] = enviados.map((e) => e[1]);
  assert.equal(a.carpeta, leer().carpeta); assert.equal(b.carpeta, path.join(a.carpeta, 'redes', 'facebook')); assert.equal(b.alt, 'Foto de planta');
});
test('la imagen general sale también en horizontal, y la usan la web y X', async () => {
  const { renderizar } = await import('../src/imagen.js'), { visualDe } = await import('../src/medio.js'), c = path.join(tmp, 'general'); fs.mkdirSync(c);
  assert.deepEqual(await renderizar(redaccion().imagen, c), []); const pub = { carpeta: c, formato: 'imagen', alt: 'a' }, de = (red) => path.basename(visualDe(pub, { red }).archivo);
  assert.deepEqual([de('directus'), de('x'), de('linkedin')], ['web.jpg', 'web.jpg', 'imagen.png']); assert.ok(!fs.existsSync(path.join(c, 'web.html')));
});
test('sube una imagen propia, la convierte y la confirmación anterior deja de valer', async () => {
  const vieja = (await pedir(`/api/publicaciones/${p.id}`, null, 'GET')).j, r = await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'linkedin', datos: png, alt: 'Foto de planta' });
  assert.equal(r.s, 200); assert.notEqual(r.j.piezas[0].huella, vieja.piezas[0].huella); assert.notEqual(r.j.piezas[0].visual.v, vieja.piezas[0].visual.v); assert.equal(r.j.piezas[1].huella, vieja.piezas[1].huella);
  const q = leer(); assert.equal(fs.readFileSync(path.join(q.carpeta, 'redes/linkedin/imagen.jpg')).subarray(0, 3).toString('hex'), 'ffd8ff');
  const v = q.verificacion.find((x) => x.punto === 'Imagen propia de LinkedIn'); assert.match(v.sustento, /800 x 600/); assert.equal(v.confirmado, false);
  assert.equal((await pedir(`/api/piezas/${q.piezas[0].id}/publicar`, { huella: vieja.piezas[0].huella, modo: 'red' })).s, 409); assert.equal(enviados.length, 0);
});
test('rechaza archivos que no son imagen o video, dañados o muy pequeños', async () => {
  const subir = async (b) => (await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'linkedin', datos: b, alt: 'abc' }));
  const html = await subir(Buffer.from('<html><script>alert(1)</script></html>').toString('base64')); assert.equal(html.s, 400); assert.match(html.j.error, /PNG, JPG o WebP/);
  assert.match((await subir(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100)]).toString('base64'))).j.error, /No se pudo leer la imagen/);
  assert.match((await subir(chico)).j.error, /muy pequeño/);
});
test('sube un video propio, conserva la imagen y rechaza volver a imagen si YouTube está', async () => {
  const c = path.join(tmp, 'video'); fs.mkdirSync(c, { recursive: true });
  await grabar({ escenas: [1, 2, 3].map((n) => ({ titulo: `Escena ${n}`, texto: 'Texto corto' })), foto: '' }, c);
  const antes = fs.readFileSync(path.join(leer().carpeta, 'imagen.png')), r = await pedir(`/api/publicaciones/${p.id}/archivo`, { red: 'linkedin', datos: fs.readFileSync(path.join(c, 'video.mp4')).toString('base64'), alt: 'Video de planta' });
  assert.equal(r.s, 200, r.j.error); assert.equal(r.j.piezas[0].visual.formato, 'video'); assert.equal(r.j.piezas[1].visual.formato, 'imagen'); assert.ok(leer().piezas[0].visual.contenido.segundos > 5);
  assert.deepEqual(fs.readFileSync(path.join(leer().carpeta, 'imagen.png')), antes);
  db.prepare("INSERT INTO piezas (publicacion_id, red, texto) VALUES (?, 'youtube', 't')").run(p.id);
  assert.match((await pedir(`/api/publicaciones/${p.id}/visual`, { red: 'youtube', formato: 'imagen' })).j.error, /YouTube solo admite videos/);
});
test('el equipo crea varias publicaciones propias sin IA, y la automática del día ya no gasta', async () => {
  motor.guion({});
  const d = { datos: png, alt: 'Foto', tema: 'Visita a planta', texto: 'Texto del equipo', redes: ['linkedin', 'facebook'] };
  const a = await pedir('/api/propias', d), b = await pedir('/api/propias', d);
  assert.equal(a.s, 201, a.j.error); assert.equal(b.s, 201); assert.equal(motor.pedidos.length, 0);
  const q = leerPublicacion(a.j.id); assert.equal(q.estado, 'lista'); assert.equal(q.piezas.length, 2); assert.ok(q.verificacion.every((v) => v.resultado === 'POR CONFIRMAR'));
  assert.equal(toca(new Date(`${ahoraLima().fecha}T23:30:00-05:00`)), false);
  assert.equal((await pedir(`/api/piezas/${q.piezas[0].id}/publicar`, { huella: 'x', modo: 'red' })).s, 409);
  const c = await pedir('/api/propias', { ...d, textos: { facebook: 'Texto para Facebook' } });
  assert.equal(c.s, 201, c.j.error); assert.deepEqual(Object.fromEntries(leerPublicacion(c.j.id).piezas.map((p) => [p.red, p.texto])), { linkedin: 'Texto del equipo', facebook: 'Texto para Facebook' });
  const n = db.prepare('SELECT count(*) n FROM publicaciones').get().n;
  assert.equal((await pedir('/api/propias', { ...d, redes: ['youtube'] })).s, 409); assert.equal((await pedir('/api/propias', { ...d, datos: 'AAAA' })).s, 400);
  assert.equal(db.prepare('SELECT count(*) n FROM publicaciones').get().n, n);
});
