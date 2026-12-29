import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './ayuda.js';
const { toca, proxima } = await import('../src/programador.js');
const { db, guardarAjustes } = await import('../src/db.js');
const lima = (s) => new Date(`${s}:00-05:00`); // martes 22 de diciembre de 2026
const fila = (estado, creada) => db.prepare('INSERT INTO publicaciones (fecha, estado, creada) VALUES (?, ?, ?)').run('2026-12-22', estado, creada);
beforeEach(() => { db.exec('DELETE FROM publicaciones'); guardarAjustes({ activo: true, hora: '07:00', dias: [1, 2, 3, 4, 5] }); });

test('genera a la hora de Perú y recupera el día si la PC se encendió tarde', () => {
  assert.equal(toca(lima('2026-12-22T06:59')), false);
  assert.equal(toca(lima('2026-12-22T07:00')), true);
  assert.equal(toca(lima('2026-12-22T22:30')), true); // en UTC ya es miércoles
});
test('respeta los días y la pausa', () => {
  assert.equal(toca(lima('2026-12-26T10:00')), false);
  guardarAjustes({ activo: false });
  assert.equal(toca(lima('2026-12-22T10:00')), false);
});
test('no repite si ya hay una lista o descartada', () => {
  fila('descartada', '2026-12-22 12:00:00');
  assert.equal(toca(lima('2026-12-22T10:00')), false);
});
test('tras un error espera 20 minutos y se rinde al tercero', () => {
  fila('error', '2026-12-22 15:00:00'); // 10:00 en Lima
  assert.equal(toca(lima('2026-12-22T10:10')), false);
  assert.equal(toca(lima('2026-12-22T10:21')), true);
  fila('error', '2026-12-22 15:21:00'); fila('error', '2026-12-22 15:45:00');
  assert.equal(toca(lima('2026-12-22T18:00')), false);
});
test('anuncia la próxima fecha saltando el fin de semana', () => {
  assert.deepEqual(proxima(lima('2026-12-22T05:00')), { fecha: '2026-12-22', hora: '07:00' });
  assert.deepEqual(proxima(lima('2026-12-25T12:00')), { fecha: '2026-12-28', hora: '07:00' });
});
test('lo aprobado sale aunque otra tarea esté ocupada', async () => {
  const { iniciarProgramador } = await import('../src/programador.js');
  guardarAjustes({ activo: false, plan_activo: false, eventos_activo: false });
  let salidas = 0; const t = iniciarProgramador({ metricas: () => new Promise(() => {}), programadas: async () => { salidas++; } });
  await new Promise((ok) => setImmediate(ok)); clearInterval(t); assert.equal(salidas, 1);
});
