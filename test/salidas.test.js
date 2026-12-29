import { tmp, motorFalso, guionBase, renderFalso } from './ayuda.js';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
const { crearApp } = await import('../src/server.js');
const { reservar, generar } = await import('../src/agente.js');
const { db, copiarEnArchivo, importarArchivo } = await import('../src/db.js');
const { enTrabajo } = await import('../src/trabajos.js');
const { anotarConsumo, estimarPublicacion, estimarVisual, verCostos } = await import('../src/consumo.js');

const motor = { ...motorFalso(guionBase()), nombre: 'claude-sonnet-5-6' };
let srv, base, app, enviados, recordados, publicar, comprobar, p, dia = 10;
const pedir = async (ruta, metodo = 'GET', cuerpo) => {
  const r = await fetch(base + ruta, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const actual = async () => (await pedir(`/api/publicaciones/${p.id}`)).j;
const confirmar = async () => { for (const [i, v] of (await actual()).verificacion.entries()) if (v.resultado !== 'APROBADO') await pedir(`/api/publicaciones/${p.id}/verificacion/${i}`, 'POST', { confirmado: true }); };
const manana = () => new Date(Date.now() - 5 * 36e5 + 864e5).toISOString().slice(0, 10);
const programar = async (indices = [0, 1], mas = {}) => { const { piezas } = await actual(); return pedir(`/api/publicaciones/${p.id}/programar`, 'POST', { fecha: manana(), hora: '10:00', piezas: indices.map((i) => ({ id: piezas[i].id, huella: piezas[i].huella })), ...mas }); };
const salir = (min = 0) => app.locals.tareas.programadas(new Date(Date.parse(`${manana()}T10:00:00-05:00`) + min * 6e4));

before(async () => {
  app = crearApp({ motor, estaConectada: () => true, publicar: (...a) => publicar(...a), comprobar: (...a) => comprobar(...a), recordar: async (...a) => { recordados.push(a); return 'Grupo de riego'; } });
  await new Promise((ok) => { srv = app.listen(0, '127.0.0.1', ok); }); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
beforeEach(async () => {
  db.exec(`UPDATE piezas SET estado = 'borrador' WHERE estado IN ('programada','incierta')`);
  enviados = []; recordados = []; publicar = async (red, d) => { enviados.push([red, d.texto]); return 'https://red/post'; };
  p = await generar(reservar({ fecha: `2030-04-${dia++}`, origen: 'manual', motor }), { motor, renderizar: renderFalso });
});

test('lo aprobado sale solo a su hora, una vez y sin nada más', async () => {
  assert.match((await programar()).j.error, /confirmar 1 punto/); // antes hay que confirmar
  await confirmar();
  const r = await programar();
  assert.equal(r.s, 200); assert.deepEqual(r.j.piezas.map((x) => x.estado), ['programada', 'programada', 'borrador']);
  await salir(-1); assert.equal(enviados.length, 0);
  await Promise.all([salir(), salir()]); await salir(1);
  assert.deepEqual(enviados.map(([red]) => red).sort(), ['facebook', 'linkedin']);
  const { piezas } = await actual();
  assert.deepEqual(piezas.map((x) => x.estado), ['publicada', 'publicada', 'borrador']); assert.equal(piezas[0].enlace, 'https://red/post');
  assert.match(db.prepare(`SELECT detalle FROM auditoria WHERE accion = 'Publicó a la hora programada' ORDER BY id DESC LIMIT 1`).get().detalle, /aprobada por/);
});
test('lo programado no se puede cambiar, rechazar ni publicar dos veces; al quitarlo no sale', async () => {
  await confirmar(); await programar([0]);
  const x = (await actual()).piezas[0], n = (await actual()).verificacion.findIndex((v) => v.confirmado);
  for (const [ruta, m, c] of [[`piezas/${x.id}`, 'PUT', { texto: 'otro' }], [`piezas/${x.id}`, 'DELETE'], [`piezas/${x.id}/reescribir`, 'POST'], [`piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo: 'red' }], [`publicaciones/${p.id}/descartar`, 'POST'],
    [`publicaciones/${p.id}/visual`, 'POST', { red: x.red, formato: 'imagen' }], [`publicaciones/${p.id}/version`, 'POST', { instruccion: 'otra cosa', investigar: false, formato: 'imagen' }], [`publicaciones/${p.id}/verificacion/${n}`, 'POST', { confirmado: false }]]) {
    const r = await pedir(`/api/${ruta}`, m, c); assert.equal(r.s, 409, ruta); assert.match(r.j.error, /programada/, ruta);
  }
  assert.equal((await programar([0])).s, 409);
  assert.equal((await pedir(`/api/piezas/${x.id}/desprogramar`, 'POST')).j.piezas[0].estado, 'borrador');
  await salir(); assert.equal(enviados.length, 0);
  assert.equal((await pedir(`/api/piezas/${x.id}/desprogramar`, 'POST')).s, 409);
});
test('no sale si el contenido no es el aprobado, si faltó el servidor o si la hora no vale', async () => {
  await confirmar();
  assert.equal((await programar([0], { fecha: '2020-01-01' })).s, 400); assert.equal((await programar([0], { fecha: '2090-01-01' })).s, 400);
  assert.equal((await pedir(`/api/publicaciones/${p.id}/programar`, 'POST', { fecha: manana(), hora: '10:00', piezas: [{ id: (await actual()).piezas[0].id, huella: 'otra' }] })).s, 409);
  await programar();
  db.prepare('UPDATE piezas SET texto = ? WHERE id = ?').run('Cambiado por fuera', (await actual()).piezas[0].id);
  await salir(); let l = (await actual()).piezas;
  assert.equal(l[0].estado, 'error'); assert.match(l[0].error, /No salió a la hora programada. El contenido cambió/); assert.equal(l[1].estado, 'publicada'); assert.equal(enviados.length, 1);
  await programar([0]); await salir(61); l = (await actual()).piezas;
  assert.equal(l[0].estado, 'error'); assert.match(l[0].error, /servidor estuvo apagado/); assert.equal(enviados.length, 1);
});
test('un envío en duda se comprueba solo una vez', async () => {
  let n = 0; publicar = async () => { throw Object.assign(new Error('Buffer la recibió'), { envio: 'e1' }); }; comprobar = async () => { n++; throw Object.assign(new Error('sigue'), { envio: 'e1' }); };
  await confirmar(); await programar([0]); await salir();
  assert.equal((await actual()).piezas[0].estado, 'incierta');
  const luego = (min) => app.locals.tareas.programadas(new Date(Date.now() + min * 6e4));
  await luego(1); assert.equal(n, 0); await luego(4); await luego(8); assert.equal(n, 1);
});
test('un respaldo no lleva nada programado', async () => {
  await confirmar(); await programar([0]);
  const f = path.join(tmp, 'programada.db'); copiarEnArchivo(f);
  assert.equal((await actual()).piezas[0].estado, 'programada'); // la que está en uso no cambia
  importarArchivo(f);
  const x = (await actual()).piezas[0]; assert.equal(x.estado, 'borrador'); assert.match(x.error, /Prográmela de nuevo/);
});
test('el recordatorio de un grupo no cambia la pieza ni se pide dos veces', async () => {
  const x = (await actual()).piezas[1], d = { huella: x.huella, canal: 'g1', fecha: manana(), hora: '09:00' };
  assert.equal((await pedir(`/api/piezas/${x.id}/recordar`, 'POST', d)).s, 409); assert.equal(recordados.length, 0);
  await confirmar();
  const r = await pedir(`/api/piezas/${x.id}/recordar`, 'POST', d);
  assert.equal(r.j.piezas[1].estado, 'borrador'); assert.equal(r.j.piezas[1].recordatorios[0].nombre, 'Grupo de riego'); assert.equal(recordados[0][2], new Date(`${manana()}T09:00:00-05:00`).toISOString());
  assert.equal((await pedir(`/api/piezas/${x.id}/recordar`, 'POST', d)).s, 409); assert.equal(recordados.length, 1);
});
test('separa el costo de cada publicación y lo estima antes de generar', async () => {
  db.exec('DELETE FROM consumo');
  const u = { input_tokens: 1e6, output_tokens: 0 }, m = 'claude-sonnet-5-6';
  await enTrabajo(`p${p.id}`, () => { anotarConsumo('investigacion', m, u); anotarConsumo('redaccion', m, u); anotarConsumo('imagen', m, u); });
  await enTrabajo(`v${p.id}`, () => { anotarConsumo('visual', m, u); anotarConsumo('imagen', m, u); }, { video: true });
  const x = (await pedir('/api/costos')).j.publicaciones.find((y) => y.id === p.id);
  assert.deepEqual(x.partes, { investigacion: 2, textos: 2, imagen: 2, video: 4 }); assert.equal(x.costo, 10);
  assert.equal((await actual()).gasto.costo, 10); assert.ok(verCostos().publicaciones.length > 1);
  assert.deepEqual(estimarPublicacion('imagen', m), { costo: 6, casos: 1, mismoFormato: true }); assert.equal(estimarPublicacion('video', m).mismoFormato, false); assert.equal(estimarPublicacion('imagen', 'otro'), null);
  const e = (await pedir(`/api/publicaciones/${p.id}/estimacion?red=linkedin&formato=video`)).j.estimado;
  assert.ok(e.costo > 0.03 && e.costo < 0.3 && e.maximo > e.costo, JSON.stringify(e)); assert.equal(estimarVisual('video', 'otro', 100), null);
});
