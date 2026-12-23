import { tmp } from './ayuda.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const control = path.join(tmp, 'control'); fs.mkdirSync(control); process.env.MARKETA_CONTROL = control;
const s = await import('../src/sistema.js');
const poner = (estado, started) => fs.writeFileSync(path.join(control, 'status'), `state=${estado}\nfrom=1.0.0\nto=1.1.0\nstarted=${started}\nfinished=\n`);

test('compara versiones por número y lee las notas del CHANGELOG', () => {
  assert.ok(s.comparar('1.10.0', '1.9.9') > 0); assert.equal(s.comparar('1.0.0', '1.0.0'), 0);
  const [a, b] = s.leerCambios('# N\n\n## 1.2.0 — 2026-12-23\n\n### Nuevo\n- **Uno**\n- Dos\n\n## 1.10.0\n- Tres\n');
  assert.deepEqual([a.version, b.version, b.fecha, b.notas], ['1.10.0', '1.2.0', '2026-12-23', [{ titulo: 'Nuevo', puntos: ['Uno', 'Dos'] }]]);
  assert.equal(s.cambiosLocales[0].version, s.VERSION); // la versión instalada tiene sus novedades escritas
});
test('avisa solo de versiones publicadas más nuevas y no repite la consulta', async () => {
  let pedidos = [], tag = 'v0.9.0', notas = '## 99.2.0\n- Sin publicar\n## 99.1.0 — 2026-12-30\n- Algo\n## 0.9.0\n- Viejo', real = Date.now, mas = 0;
  Date.now = () => real() + mas;
  try {
    const traer = async (u) => { pedidos.push(u); if (tag === 'caida') throw new Error('sin red'); return u.includes('/latest') ? { status: 302, headers: new Headers({ location: `https://github.com/a/b/releases/tag/${tag}` }) } : { ok: !!notas, text: async () => notas }; };
    const ver = async (ahora) => (await s.versionesNuevas(traer, ahora)).nuevas.map((x) => x.version);
    assert.deepEqual(await ver(), []); assert.equal(pedidos.length, 1);
    tag = 'v99.1.0'; assert.deepEqual(await ver(), []); assert.deepEqual(await ver(true), []); assert.equal(pedidos.length, 1); // recordado
    mas = 21000; assert.deepEqual(await ver(), []); assert.deepEqual(await ver(true), ['99.1.0']); // al pulsar aparece la recién publicada
    assert.ok(pedidos.every((u) => !u.includes('api.github.com')));
    mas = 42000; tag = 'caida'; const r = await s.versionesNuevas(traer, true); assert.match(r.error, /No se pudo/); assert.equal(r.nuevas[0].version, '99.1.0');
    mas = 63000; tag = 'v99.4.0'; notas = ''; assert.deepEqual(await ver(true), ['99.4.0']);
  } finally { Date.now = real; }
});
test('la solicitud y su estado pasan por la carpeta compartida', () => {
  assert.ok(s.conBoton()); assert.equal(s.estadoActualizacion().estado, 'ninguna');
  s.pedirActualizacion(); assert.equal(s.estadoActualizacion().estado, 'pedida'); fs.rmSync(path.join(control, 'update-request'));
  poner('running', new Date().toISOString()); assert.equal(s.estadoActualizacion().estado, 'en curso');
  poner('running', new Date(Date.now() - 36e5).toISOString()); assert.equal(s.estadoActualizacion().estado, 'fallo');
  poner('done', new Date().toISOString()); assert.equal(s.estadoActualizacion().estado, 'lista');
});
test('actualizar exige que la IA no esté trabajando y no se pide dos veces', async () => {
  const { crearApp } = await import('../src/server.js'), { enTrabajo } = await import('../src/trabajos.js');
  const srv = crearApp({ motor: { nombre: 'falso', comprobar: async () => ({ listo: true }) } }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const pedir = () => fetch(`http://127.0.0.1:${srv.address().port}/api/sistema/actualizar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status);
  let soltar; const t = enTrabajo('x', () => new Promise((r) => { soltar = r; }));
  await new Promise((r) => setImmediate(r)); assert.equal(await pedir(), 409); soltar(); await t;
  assert.equal(await pedir(), 200); assert.equal(await pedir(), 409); srv.close();
});
test('una publicación traída de otra PC encuentra su carpeta', async () => {
  const { db, leerPublicacion } = await import('../src/db.js'), { SALIDA } = await import('../src/config.js');
  const id = db.prepare(`INSERT INTO publicaciones (fecha, estado, carpeta) VALUES ('2026-01-01', 'lista', 'C:\\Users\\x\\publicaciones\\2026-01-01-v3')`).run().lastInsertRowid;
  assert.equal(leerPublicacion(id).carpeta, path.join(SALIDA, '2026-01-01-v3'));
});
