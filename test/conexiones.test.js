import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, motorFalso } from './ayuda.js';
for (const k of ['ANTHROPIC_API_KEY', 'ACCESO_CLAVE', 'FACEBOOK_PAGINA_TOKEN', 'HOST', 'PUERTO']) delete process.env[k];
const { crearApp } = await import('../src/server.js');
const { cred, acceso } = await import('../src/credenciales.js');
const { historial } = await import('../src/marca.js');
const TOKEN = 'EAAsecreto-de-prueba-000000wxyz';
let srv, base, cookie = '';
const pedir = async (ruta, metodo = 'GET', cuerpo, conCookie = true) => {
  const r = await fetch(`${base}/api/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(conCookie && { Cookie: cookie }) }, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}) });
  const c = r.headers.get('set-cookie'); if (c && conCookie) cookie = c.split(';')[0];
  const t = await r.text();
  return { s: r.status, t, j: JSON.parse(t) };
};
before(async () => {
  await new Promise((ok) => { srv = crearApp({ motor: motorFalso({}), medir: async () => {}, probar: async () => ({ ok: true, detalle: 'bien' }) }).listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

test('guarda un token, lo usa al momento y nunca lo devuelve', async () => {
  const r = await pedir('conexiones/facebook', 'PUT', { FACEBOOK_PAGINA_ID: '123456', FACEBOOK_PAGINA_TOKEN: ` ${TOKEN}\n` });
  assert.equal(r.s, 200); assert.equal(r.j.prueba.ok, true);
  assert.equal(cred('FACEBOOK_PAGINA_TOKEN'), TOKEN);
  for (const x of [r, await pedir('conexiones'), await pedir('estado')]) assert.ok(!x.t.includes(TOKEN));
  assert.equal(r.j.grupos.facebook.FACEBOOK_PAGINA_TOKEN.final, 'wxyz');
});
test('dejar el token vacío lo conserva; quitar lo borra', async () => {
  await pedir('conexiones/facebook', 'PUT', { FACEBOOK_PAGINA_ID: '654321', FACEBOOK_PAGINA_TOKEN: '' });
  assert.equal(cred('FACEBOOK_PAGINA_TOKEN'), TOKEN); assert.equal(cred('FACEBOOK_PAGINA_ID'), '654321');
  assert.deepEqual((await pedir('conexiones')).j.pruebas.facebook, { ok: true, detalle: 'bien' }); // se recuerda sin volver a probar
  await pedir('conexiones/facebook', 'DELETE');
  assert.equal((await pedir('conexiones')).j.pruebas.facebook, undefined);
  assert.equal(cred('FACEBOOK_PAGINA_TOKEN'), '');
});
test('un valor inválido no guarda nada, ni permite tocar otros ajustes', async () => {
  assert.equal((await pedir('conexiones/facebook', 'PUT', { FACEBOOK_PAGINA_ID: '../me', FACEBOOK_PAGINA_TOKEN: TOKEN })).s, 400);
  assert.equal(cred('FACEBOOK_PAGINA_TOKEN'), '');
  await pedir('conexiones/instagram', 'PUT', { INSTAGRAM_CUENTA_ID: '777', CLAVE_HASH: 'x', HOST: '0.0.0.0' });
  assert.equal(acceso.activa(), false); assert.equal(acceso.red().host, '127.0.0.1');
  assert.equal((await pedir('conexiones/__proto__', 'PUT', {})).s, 404);
});
test('marca.md: reemplaza, guarda copia de la anterior y rechaza vacío', async () => {
  const antes = (await pedir('marca')).j.marca;
  assert.equal((await pedir('marca/marca', 'PUT', { texto: ' ' })).s, 400);
  assert.equal((await pedir('marca/marca', 'PUT', { texto: '# Nueva guía' })).j.marca, '# Nueva guía');
  const d = path.join(tmp, 'marca', 'anteriores');
  assert.equal(fs.readFileSync(path.join(d, fs.readdirSync(d)[0]), 'utf8'), antes);
  assert.equal((await pedir('marca/fotos', 'PUT', { texto: 'x' })).s, 400);
});
test('historial.md: entiende listas y tablas, avisa lo que no entiende y evita repetir', async () => {
  const texto = '| fecha | tema | servicio | plantilla |\n|---|---|---|---|\n| 2026-12-17 | Respaldo de datos | Software a medida | lista |\n- 2026-12-16 | Bombas | IoT y monitoreo | foto\n15/12/2026 | Otro | IA | foto';
  const { j } = await pedir('marca/historial', 'PUT', { texto });
  assert.equal(j.temas, 2); assert.deepEqual(j.ignoradas, ['15/12/2026 | Otro | IA | foto']);
  assert.deepEqual(historial('2026-12-22').map((x) => x.tema), ['Respaldo de datos', 'Bombas']);
});
test('acceso: exige clave para abrir la web, la guarda derivada y cierra las demás sesiones', async () => {
  const d = { actual: '', nueva: '', abierta: true, puerto: 4310 };
  assert.equal((await pedir('conexiones/acceso', 'PUT', d)).s, 400);
  assert.equal((await pedir('conexiones/acceso', 'PUT', { ...d, nueva: 'corta' })).s, 400);
  const r = await pedir('conexiones/acceso', 'PUT', { ...d, nueva: 'clave-larga-1' });
  assert.equal(r.s, 200); assert.equal(r.j.acceso.reiniciar, true);
  assert.ok(!fs.readFileSync(path.join(tmp, 'datos', 'credenciales.json'), 'utf8').includes('clave-larga-1'));
  assert.equal((await pedir('conexiones', 'GET', null, false)).s, 401);
  assert.equal((await pedir('conexiones')).s, 200);
  const vieja = cookie;
  assert.equal((await pedir('conexiones/acceso', 'PUT', { ...d, nueva: 'clave-larga-2' })).s, 403); // sin la actual
  assert.equal((await pedir('conexiones/acceso', 'PUT', { ...d, actual: 'clave-larga-1', nueva: 'clave-larga-2' })).s, 200);
  cookie = vieja;
  assert.equal((await pedir('conexiones')).s, 401);
  assert.equal((await pedir('entrar', 'POST', { clave: 'clave-larga-2' })).s, 200);
});
test('la búsqueda web no envía el país: la API rechaza PE', async () => {
  const { herramientas } = await import('../src/motor.js');
  assert.ok(herramientas().every((t) => !t.user_location));
});
