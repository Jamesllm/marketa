import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { z } from 'zod';
import './ayuda.js';

// Imita la API de Anthropic: cada pedido recibe la siguiente respuesta del guion; 'colgado' nunca termina.
const pedidos = [], guion = [];
let cortadas = 0, alLlegar = () => {};
const falsa = http.createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; });
  const avisa = alLlegar; // el de este pedido, no el del siguiente caso
  req.on('end', () => {
    pedidos.push(JSON.parse(t));
    const g = guion.shift() ?? 'colgado', ev = (type, x) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`);
    res.on('close', () => { if (!res.writableFinished) cortadas++; });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } } });
    ev('content_block_start', { index: 0, content_block: { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} } });
    ev('content_block_stop', { index: 0 });
    if (g !== 'colgado') {
      ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: '{"a":1}' } });
      ev('content_block_stop', { index: 1 });
      ev('message_delta', { delta: { stop_reason: g }, usage: { output_tokens: 20 } });
      ev('message_stop', {}); res.end();
    }
    setTimeout(avisa, 50);
  });
});
await new Promise((ok) => falsa.listen(0, '127.0.0.1', ok));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${falsa.address().port}`;
process.env.ANTHROPIC_API_KEY = 'prueba';
const { crearMotorClaude } = await import('../src/motor.js');
const { enTrabajo, cancelar, avance, Cancelado, hayTrabajos } = await import('../src/trabajos.js');
const { reservarPlan, generarPlan, verPlanes } = await import('../src/plan.js');
const { reservarBusqueda, buscarEventos, verTarea, todos } = await import('../src/eventos.js');
const { reservar, generar } = await import('../src/agente.js');
const { leerPublicacion, guardarAjustes, db } = await import('../src/db.js');
const { verConsumo, costoDe } = await import('../src/consumo.js');
const { tocaPlan, tocaEventos, toca } = await import('../src/programador.js');
const motor = crearMotorClaude(), esquema = z.object({ a: z.number() });
const llegada = () => new Promise((ok) => { alLlegar = ok; });
beforeEach(() => { pedidos.length = 0; guion.length = 0; cortadas = 0; });
after(() => { falsa.closeAllConnections(); falsa.close(); });

test('cancelar corta la conexión con la IA y no la vuelve a llamar', async () => {
  const llego = llegada(), t = enTrabajo('x', () => motor.pedir({ sistema: 's', mensaje: 'm', esquema, web: true })), fin = assert.rejects(t, Cancelado);
  await llego;
  assert.equal(avance('x').busquedas, 1);
  assert.equal(await cancelar('x'), true); await fin;
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(cortadas, 1); assert.equal(pedidos.length, 1);
  assert.equal(hayTrabajos(), false); assert.equal(await cancelar('x'), false);
});
test('la investigación se detiene a las 3 vueltas', async () => {
  guion.push('pause_turn', 'pause_turn', 'pause_turn', 'end_turn');
  await assert.rejects(motor.pedir({ sistema: 's', mensaje: 'm', esquema, web: true }), /se alargó demasiado/);
  assert.equal(pedidos.length, 3);
});
test('una pausa se continúa y suma todo lo usado', async () => {
  guion.push('pause_turn', 'end_turn');
  db.exec('DELETE FROM consumo');
  assert.deepEqual(await motor.pedir({ paso: 'eventos', sistema: 's', mensaje: 'm', esquema, web: true }), { datos: { a: 1 }, tokens: 240 });
  const c = verConsumo(); assert.equal(c.total.tokens, 240); assert.equal(c.usos[0].uso, 'eventos'); assert.equal(c.modelos[0].modelo, 'claude-opus-5-6'); assert.equal(c.dias.length, 30); assert.equal(c.dias.at(-1).tokens, 240);
  assert.ok(Math.abs(c.total.costo - (200 * 4 + 40 * 20) / 1e6) < 1e-9); assert.equal(c.total.parciales, 0);
});
test('calcula el costo con cada tarifa y no inventa el de un modelo desconocido', () => {
  const u = { entrada: 1e6, salida: 1e6, cache_escrita: 1e6, cache_leida: 1e6, busquedas: 10 };
  assert.ok(Math.abs(costoDe('claude-opus-5-6', u) - 29.3) < 1e-9); assert.ok(Math.abs(costoDe('claude-sonnet-5-6', u) - 14.7) < 1e-9);
  assert.equal(costoDe('otro', u), null);
});
test('lo cancelado también se anota, como parcial', async () => {
  db.exec('DELETE FROM consumo');
  const llego = llegada(), fin = assert.rejects(enTrabajo('y', () => motor.pedir({ paso: 'plan', sistema: 's', mensaje: 'm', esquema, web: true })), Cancelado);
  await llego; await cancelar('y'); await fin;
  const { total } = verConsumo(); assert.equal(total.parciales, 1); assert.equal(total.tokens, 101); assert.equal(total.busquedas, 1);
  await new Promise((r) => setTimeout(r, 150)); // que el corte no se cuente en el caso siguiente
});
test('plan, eventos y publicación cancelados no guardan nada ni se relanzan solos', async () => {
  guardarAjustes({ activo: true, plan_activo: true, eventos_activo: true, dias: [0, 1, 2, 3, 4, 5, 6], plan_dia: 1, plan_hora: '00:00', hora: '00:00' });
  let llego = llegada(); const plan = reservarPlan({ origen: 'programada' }); enTrabajo('plan', () => generarPlan(plan, { motor })); await llego; await cancelar('plan');
  llego = llegada(); reservarBusqueda(); enTrabajo('eventos', () => buscarEventos({ motor })); await llego; await cancelar('eventos');
  const antes = todos().length;
  llego = llegada(); const id = reservar({ fecha: '2026-12-22', origen: 'manual', motor }); enTrabajo(`p${id}`, () => generar(id, { motor })); await llego; await cancelar(`p${id}`);
  assert.match(verPlanes().cancelado, /Se canceló\. Tokens usados: 101/); assert.equal(verPlanes().enCurso, null); assert.equal(verPlanes().planes.length, 0);
  assert.equal(verTarea().estado, 'cancelada'); assert.equal(todos().length, antes);
  assert.equal(leerPublicacion(id).estado, 'cancelada'); assert.equal(leerPublicacion(id).piezas.length, 0);
  const luego = (h) => new Date(Date.now() + h * 36e5);
  assert.equal(tocaEventos(luego(12)), false);
  const semana = db.prepare('SELECT semana FROM planes WHERE id = ?').get(plan).semana;
  assert.equal(tocaPlan(new Date(`${semana}T23:30:00-05:00`)), false);
  assert.equal(toca(new Date('2026-12-22T23:30:00-05:00')), false);
  await new Promise((r) => setTimeout(r, 150)); // el corte tarda un instante en llegar al servidor
  assert.equal(cortadas, 3); assert.equal(pedidos.length, 3);
});
