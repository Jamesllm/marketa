import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { motorFalso, guionBase, renderFalso } from './ayuda.js';
for (const k of ['ANTHROPIC_API_KEY', 'ACCESO_CLAVE', 'HOST', 'PUERTO']) delete process.env[k];
const { crearApp } = await import('../src/server.js');
const { acceso } = await import('../src/credenciales.js');
const { db, copiarEnArchivo, importarArchivo } = await import('../src/db.js');
const { reglaDe } = await import('../src/auditoria.js');

let srv, base, app;
const salieron = [];
/** Una persona con su propio navegador. */
const persona = () => {
  let cookie = '';
  const f = async (ruta, metodo = 'GET', cuerpo) => {
    const r = await fetch(`${base}/api/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    const t = await r.text();
    return { s: r.status, t, j: JSON.parse(t) };
  };
  return Object.assign(f, { entrar: (usuario, clave) => f('entrar', 'POST', { usuario, clave }) });
};
const jefe = persona(), CLAVE = 'clave-del-jefe';
const crear = async (usuario, rol, permisos) => {
  const { j } = await jefe('usuarios', 'POST', { usuario, rol, permisos }), p = persona();
  assert.equal((await p.entrar(usuario, j.temporal)).s, 200);
  assert.equal((await p('mi/clave', 'POST', { actual: j.temporal, nueva: `${usuario}-propia-1` })).s, 200);
  return Object.assign(p, { id: j.usuario.id });
};
before(async () => {
  app = crearApp({ motor: motorFalso(guionBase()), medir: async () => {}, probar: async () => ({ ok: true, detalle: 'bien' }), estaConectada: () => true, publicar: async (r) => { salieron.push(r); return 'https://ejemplo.pe/1'; }, opcionesGenerar: { renderizar: renderFalso } });
  await new Promise((ok) => { srv = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

test('toda acción que cambia algo tiene su regla', () => {
  const l = app.router.stack.filter((c) => c.route).flatMap(({ route }) => Object.keys(route.methods).filter((m) => m !== 'get').map((m) => [m.toUpperCase(), route.path]));
  assert.ok(l.length > 40);
  for (const [method, ruta] of l) {
    if (ruta === '/api/entrar') continue;
    const p = ruta.replace(':clave', 'plan').replace(':grupo', 'ia').replace(':archivo', 'marca').replace(/:\w+/g, '1');
    assert.ok(!reglaDe({ method, path: p }).accion.toString().startsWith(method), `${method} ${ruta} no tiene regla`);
  }
});
test('sin usuarios se entra como antes; el primero es administrador y reemplaza a la clave', async () => {
  assert.equal((await jefe('estado')).j.yo.tipo, 'local');
  acceso.guardar('clave-compartida');
  const otro = persona();
  assert.deepEqual((await jefe('entrada')).j, { usuarios: false });
  assert.equal((await jefe('estado')).s, 401);
  for (const p of [jefe, otro]) assert.equal((await p('entrar', 'POST', { clave: 'clave-compartida' })).s, 200);
  assert.equal((await jefe('usuarios', 'POST', { usuario: 'jefe', rol: 'lector' })).s, 400); // sin contraseña
  assert.equal((await jefe('usuarios', 'POST', { usuario: 'Jefe', nombre: 'Jefa', rol: 'lector', clave: CLAVE })).s, 201);
  const { yo } = (await jefe('estado')).j;
  assert.equal(yo.usuario, 'jefe'); assert.equal(yo.rol, 'admin'); assert.ok(yo.permisos.includes('admin'));
  assert.equal((await otro('estado')).s, 401); // la sesión de la clave compartida se cerró
  assert.equal((await otro('entrar', 'POST', { clave: 'clave-compartida' })).s, 401);
  assert.equal((await otro.entrar('JEFE', CLAVE)).s, 200);
  assert.ok(!/"clave"/.test((await jefe('usuarios')).t));
});
test('la contraseña temporal obliga a cambiarla antes de usar nada', async () => {
  const { j } = await jefe('usuarios', 'POST', { usuario: 'nueva', rol: 'editor', permisos: ['ia'] }), p = persona();
  assert.match(j.temporal, /^(\w{4}-){3}\w{4}$/);
  assert.equal((await jefe('usuarios', 'POST', { usuario: 'NUEVA', rol: 'editor' })).s, 409);
  await p.entrar('nueva', j.temporal);
  const r = await p('estado'); assert.equal(r.s, 403); assert.equal(r.j.cambiar, true);
  assert.equal((await p('generar', 'POST')).s, 403);
  assert.equal((await p('mi/clave', 'POST', { actual: 'otra', nueva: 'mi-clave-nueva' })).s, 400);
  assert.equal((await p('mi/clave', 'POST', { actual: j.temporal, nueva: 'mi-clave-nueva' })).s, 200);
  assert.deepEqual((await p('estado')).j.yo.permisos, ['ia']);
});
test('cada rol hace solo lo suyo, y un cambio de permisos vale al momento', async () => {
  const lector = await crear('lector', 'lector', []), red = await crear('redactor', 'redactor', ['ia', 'editar', 'eventos']);
  for (const p of [lector, red]) for (const g of ['conexiones', 'base', 'usuarios', 'auditoria', 'sistema/actualizacion', 'USUARIOS', 'usuarios/']) assert.ok([403, 404].includes((await p(g)).s), g);
  for (const [r, m] of [['generar', 'POST'], ['GENERAR', 'POST'], ['generar/', 'POST'], ['ajustes', 'PUT'], ['eventos', 'POST'], ['marca/marca', 'PUT'], ['usuarios', 'POST'], ['conexiones/ia', 'PUT'], ['base', 'PUT'], ['sistema/actualizar', 'POST'], ['no/existe', 'POST']]) assert.equal((await lector(r, m)).s, 403, r);
  assert.equal((await lector('plan')).s, 200);
  const { j: { id } } = await red('generar', 'POST', { indicacion: 'bombas' });
  let pub; for (let i = 0; i < 100 && (pub = (await red(`publicaciones/${id}`)).j).estado === 'generando'; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(pub.estado, 'lista');
  const x = pub.piezas[0];
  assert.equal((await red(`piezas/${x.id}`, 'PUT', { texto: `${x.texto} hoy` })).s, 200);
  assert.equal((await red(`publicaciones/${id}/verificacion/1`, 'POST', { confirmado: true })).s, 403);
  pub = (await jefe(`publicaciones/${id}/verificacion/1`, 'POST', { confirmado: true })).j;
  const y = pub.piezas[0], pedir = { huella: y.huella, modo: 'red' };
  assert.equal((await red(`piezas/${y.id}/publicar`, 'POST', pedir)).s, 403); assert.equal(salieron.length, 0);
  await jefe(`usuarios/${red.id}`, 'PUT', { rol: 'redactor', permisos: ['publicar'], activo: true });
  assert.equal((await red(`piezas/${y.id}/publicar`, 'POST', pedir)).j.piezas[0].estado, 'publicada'); assert.equal(salieron.length, 1);
  assert.equal((await red('generar', 'POST')).s, 403);
});
test('la auditoría dice quién hizo qué, sin contraseñas, y no se puede borrar', async () => {
  const l = (await jefe('auditoria')).j.registros, de = (u, a) => l.find((r) => r.usuario === u && r.accion === a);
  assert.match(de('redactor', 'Publicó').detalle, /LinkedIn · Paradas de bombas/);
  assert.equal(de('redactor', 'Pidió preparar una publicación').detalle, 'bombas');
  assert.match(de('jefe', 'Confirmó un punto de la verificación').detalle, /^Punto 1/);
  assert.ok(de('redactor', 'Editó un texto')); assert.ok(de('jefe', 'Ingresó')); assert.ok(de('Clave de acceso', 'Creó un usuario'));
  assert.ok(!l.some((r) => r.usuario === 'lector' && r.tipo !== 'sesion' && r.tipo !== 'usuarios')); // lo rechazado no se hizo
  assert.ok(!JSON.stringify(l).includes(CLAVE)); assert.ok(l.every((r) => r.ip === '127.0.0.1'));
  assert.ok((await jefe('auditoria?tipo=publicacion')).j.registros.every((r) => r.tipo === 'publicacion'));
  assert.equal((await jefe('auditoria?texto=BOMBAS&tipo=publicacion')).j.registros.length, 1);
  assert.equal((await jefe('auditoria?texto=redactor&antes=1')).j.registros.length, 0);
  assert.equal((await jefe('auditoria', 'DELETE')).s, 404);
});
test('ediciones seguidas del mismo texto dejan una sola línea', async () => {
  const n = () => db.prepare(`SELECT count(*) n FROM auditoria WHERE accion = 'Editó un texto'`).get().n, antes = n();
  const x = db.prepare(`SELECT id, texto FROM piezas WHERE estado = 'borrador'`).get();
  for (const t of ['a', 'b', 'c']) await jefe(`piezas/${x.id}`, 'PUT', { texto: `${x.texto} ${t}` });
  assert.equal(n(), antes + 1);
});
test('desactivar o restablecer corta el acceso al instante; nadie se quita el suyo', async () => {
  const p = await crear('temporal', 'editor', ['ia']), d = { rol: 'editor', permisos: ['ia'] };
  assert.equal((await jefe(`usuarios/${p.id}`, 'PUT', { ...d, activo: false })).s, 200);
  assert.equal((await p('estado')).s, 401); assert.equal((await p.entrar('temporal', 'temporal-propia-1')).s, 401);
  const r = await jefe(`usuarios/${p.id}`, 'PUT', { ...d, activo: true, restablecer: true });
  assert.equal((await p.entrar('temporal', 'temporal-propia-1')).s, 401); assert.equal((await p.entrar('temporal', r.j.temporal)).s, 200);
  const yo = (await jefe('estado')).j.yo;
  for (const c of [{ rol: 'editor', activo: true }, { rol: 'admin', activo: false }]) assert.equal((await jefe(`usuarios/${yo.id}`, 'PUT', c)).s, 409);
  assert.equal((await p('salir', 'POST')).s, 200); assert.equal((await p('estado')).s, 401);
});
test('usuarios y auditoría van en el respaldo', () => {
  const f = path.join(process.env.DATOS_DIR, 'copia.db'), n = (t) => db.prepare(`SELECT count(*) n FROM ${t}`).get().n, antes = [n('usuarios'), n('auditoria')];
  copiarEnArchivo(f); db.exec('DELETE FROM usuarios'); importarArchivo(f);
  assert.deepEqual([n('usuarios'), n('auditoria')], antes);
});
test('quien olvidó su contraseña la recupera desde el servidor', async () => {
  const correr = (...a) => execFileSync(process.execPath, ['--no-warnings', fileURLToPath(new URL('../src/clave.js', import.meta.url)), ...a], { env: process.env, encoding: 'utf8' });
  assert.match(correr('--si-falta'), /Entre con el usuario/);
  const t = correr(), clave = /^Clave: (.+)$/m.exec(t)[1], p = persona();
  assert.match(t, /^Usuario: jefe$/m);
  assert.equal((await p.entrar('jefe', clave)).s, 200); assert.equal((await p('estado')).j.cambiar, true);
});
test('tras cinco intentos fallidos hay que esperar', async () => {
  const p = persona();
  for (let i = 0; i < 5; i++) assert.equal((await p.entrar('nadie', 'x')).s, 401);
  assert.equal((await p.entrar('nadie', 'x')).s, 429);
});
