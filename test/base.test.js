import { tmp } from './ayuda.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aPostgres } from '../src/motores.js';
import { db, cambiarBase, copiarEnArchivo, leerBase, verBase } from '../src/db.js';
import { crearApp } from '../src/server.js';

const srv = crearApp({ motor: { nombre: 'falso', comprobar: async () => ({ listo: true }) } }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
const pedir = async (metodo, cuerpo) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/base`, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) }); return { status: r.status, ...(await r.json()) }; };
after(() => { srv.close(); db.close(); });
const filas = () => db.prepare('SELECT id, fecha, tema, creada FROM publicaciones ORDER BY id').all().map((x) => ({ ...x }));

test('traduce el SQL sin tocar los signos que van dentro de textos', () => {
  assert.equal(aPostgres("SELECT '¿qué?' WHERE a = ? AND b = ?1 AND c = ? -- ¿?"), "SELECT '¿qué?' WHERE a = $1 AND b = $1 AND c = $2 -- ¿?");
  assert.match(aPostgres('INSERT INTO piezas (red) VALUES (?)'), /RETURNING id$/); assert.doesNotMatch(aPostgres('INSERT INTO ajustes VALUES (?, ?)'), /RETURNING/);
});
test('si PostgreSQL no responde, lo explica y sigue con la misma base', async () => {
  const antes = verBase(), r = await pedir('PUT', { tipo: 'postgres', host: '127.0.0.1', puerto: 1, base: 'm', usuario: 'm', clave: 'secreta', ssl: 'no' });
  assert.equal(r.status, 400); assert.match(r.error, /no acepta conexiones en 127\.0\.0\.1:1/); assert.deepEqual(verBase(), antes);
  assert.equal((await pedir('PUT', { tipo: 'postgres', host: 'http://x/y', puerto: 1, base: 'm', usuario: 'm', clave: '', ssl: 'no' })).status, 400);
});
test('el respaldo trae todas las filas, con cualquiera de las dos bases', async () => {
  db.prepare("INSERT INTO publicaciones (fecha, estado, tema) VALUES ('2031-01-01', 'lista', ?)").run('Ñandú \0y té');
  const f = path.join(tmp, 'copia.db'); copiarEnArchivo(f);
  const { DatabaseSync } = await import('node:sqlite'), c = new DatabaseSync(f); assert.equal(c.prepare('SELECT count(*) n FROM publicaciones').get().n, 1); c.close();
});
test('va a PostgreSQL y vuelve con los mismos datos', { skip: !process.env.MARKETA_PRUEBA_PG }, async () => {
  const pg = leerBase(), igual = filas();
  await pedir('PUT', { tipo: 'incluida' }); assert.equal(verBase().tipo, 'incluida'); assert.deepEqual(filas(), igual); assert.equal(leerBase(), null);
  const id = Number(db.prepare("INSERT INTO publicaciones (fecha, estado, tema) VALUES ('2031-01-02', 'lista', 'nueva')").run().lastInsertRowid);
  assert.throws(() => cambiarBase(pg), { ocupada: 1 }); assert.equal(verBase().tipo, 'incluida'); // ya había datos: pregunta antes
  cambiarBase(pg, 'reemplazar'); assert.equal(filas().length, 2); assert.equal(verBase().tipo, 'postgres');
  assert.equal(db.prepare("INSERT INTO publicaciones (fecha, estado) VALUES ('2031-01-03', 'lista')").run().lastInsertRowid, id + 1); // la numeración continúa
  assert.equal('clave' in (await pedir('GET')), false);
  cambiarBase(null); db.prepare('DELETE FROM publicaciones').run(); assert.equal(cambiarBase(pg, 'usar').tipo, 'postgres'); assert.equal(filas().length, 3);
});
test('se recupera de un corte y no guarda una transacción a medias', { skip: !process.env.MARKETA_PRUEBA_PG }, async () => {
  const { default: pg } = await import('pg'), c = leerBase(), otro = new pg.Client({ host: c.host, port: c.puerto, database: c.base, user: c.usuario, password: c.clave }); await otro.connect();
  const cortar = async (pid) => { await otro.query('SELECT pg_terminate_backend($1)', [pid]); await new Promise((r) => setTimeout(r, 200)); }, pid = () => db.prepare('SELECT pg_backend_pid() p').get().p;
  await cortar(pid()); const n = filas().length; // se reconecta sola
  const p = pid(); db.exec('BEGIN'); db.prepare("INSERT INTO publicaciones (fecha, estado) VALUES ('2032-01-01', 'lista')").run(); await cortar(p);
  assert.throws(() => db.prepare("INSERT INTO publicaciones (fecha, estado) VALUES ('2032-01-02', 'lista')").run(), { status: 503 });
  db.exec('ROLLBACK'); assert.equal(filas().length, n); await otro.end();
});
