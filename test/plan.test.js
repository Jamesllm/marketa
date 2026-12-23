import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { motorFalso, guionBase, renderFalso, redaccion, investigacion } from './ayuda.js';
const { db, guardarAjustes, recuperarTrasReinicio, leerPublicacion } = await import('../src/db.js');
const { crearApp } = await import('../src/server.js');
const { reservarPlan, generarPlan, verPlanes, propuestasDe, lunesDe, tope, preguntar, responder, verConversacion, rechazos } = await import('../src/plan.js');
const { pendientes, tocaPlan } = await import('../src/programador.js');
const { reservar, generar, reservarVersion } = await import('../src/agente.js');
const { ahoraLima } = await import('../src/config.js');
const HOY = ahoraLima().fecha, WEB = 'https://ejemplo.pe/nota';
const grabarFalso = async (_, c) => { for (const f of ['video.mp4', 'escenas.png']) fs.writeFileSync(path.join(c, f), 'v'); return { problemas: [], segundos: 18 }; };
const prop = (x = {}) => ({ fecha: HOY, redes: ['linkedin'], formato: 'imagen', tema: 'Tema A', servicio: 'IoT y monitoreo', angulo: 'a', justificacion: 'j', confianza: 'alta', evidencias: [{ tipo: 'dato', ref: 'LI1', explicacion: 'e' }], ...x });
const plan = (propuestas, publicidad = []) => ({ resumen: 'r', canales: { linkedin: 'l', facebook: 'f', instagram: 'i' }, propuestas, publicidad, fuentes: [{ url: WEB, medio: 'Medio', titulo: 'Nota', fecha: HOY }] });
const medir = () => db.prepare(`INSERT INTO mediciones VALUES ('linkedin', ?, ?, datetime('now'), ?, '[]', NULL, datetime('now'))`).run(HOY, HOY, JSON.stringify({ totales: { vistas: 500, interacciones: 20, clics: 9 }, publicaciones: [] }));
process.env.LINKEDIN_ORGANIZACION_ID = '123'; process.env.LINKEDIN_TOKEN = 'x'.repeat(30);
beforeEach(() => { db.exec('DELETE FROM piezas; DELETE FROM publicaciones; DELETE FROM propuestas; DELETE FROM mensajes; DELETE FROM planes; DELETE FROM mediciones; DELETE FROM eventos'); guardarAjustes({ activo: true, hora: '00:00', dias: [0, 1, 2, 3, 4, 5, 6], plan_activo: true, plan_dia: 1, plan_hora: '00:00' }); medir(); });
const hacerPlan = async (...r) => { const motor = motorFalso({ plan: r }), id = reservarPlan({ origen: 'manual' }); await generarPlan(id, { motor }); return motor; };

test('cada evidencia muestra el dato original y su periodo, no lo que diga la IA', async () => {
  const motor = await hacerPlan(plan([prop()]));
  assert.match(motor.pedidos[0].mensaje, /LI1 \| LinkedIn \| .*500 vistas/);
  const e = verPlanes().planes[0].propuestas[0].evidencias[0];
  assert.match(e.texto, /500 vistas/); assert.equal(e.fuente, 'LinkedIn'); assert.equal(e.desde, HOY);
});
test('una referencia inventada se devuelve a la IA y, si insiste, la propuesta no entra', async () => {
  const mala = prop({ tema: 'Inventada', evidencias: [{ tipo: 'dato', ref: 'GA99', explicacion: 'e' }], redes: ['facebook'] });
  const motor = await hacerPlan(plan([prop(), mala]));
  assert.equal(motor.pedidos.length, 2); assert.match(motor.pedidos[1].mensaje, /GA99/);
  const p = verPlanes().planes[0];
  assert.deepEqual(p.propuestas.map((x) => x.tema), ['Tema A']); assert.equal(p.datos.quitadas, 1);
});
test('sin datos propios la confianza no puede ser alta', async () => {
  await hacerPlan(plan([prop({ evidencias: [{ tipo: 'web', ref: WEB, explicacion: 'e' }] })]));
  assert.equal(verPlanes().planes[0].propuestas[0].confianza, 'media');
  assert.equal(tope('alta', []), 'baja');
});
test('publicidad se recomienda aparte, con su propia evidencia', async () => {
  const ad = { tema: 'Agro', servicio: 'IoT y monitoreo', objetivo: 'Mensajes', publico: 'p', formato: 'f', motivo: 'm', prueba: 'x', confianza: 'media', evidencias: [{ tipo: 'web', ref: WEB, explicacion: 'e' }] };
  await hacerPlan(plan([prop()], [ad, { ...ad, tema: 'Sin sustento', evidencias: [] }]));
  assert.deepEqual(verPlanes().planes[0].datos.publicidad.map((x) => x.tema), ['Agro']);
});
test('un plan nuevo de la misma semana reemplaza al anterior y no se preparan dos a la vez', async () => {
  await hacerPlan(plan([prop()])); await hacerPlan(plan([prop({ tema: 'Tema B' })]));
  assert.deepEqual(propuestasDe(HOY).map((x) => x.tema), ['Tema B']);
  reservarPlan({ origen: 'manual' }); assert.throws(() => reservarPlan({ origen: 'manual' }), /Ya se está preparando/);
  recuperarTrasReinicio(); reservarPlan({ origen: 'manual' });
});
test('en automático prepara las propuestas de hoy, omite las rechazadas y espera al plan en curso', async () => {
  await hacerPlan(plan([prop(), prop({ redes: ['facebook'], tema: 'Tema C', formato: 'video' })]));
  assert.deepEqual(pendientes().map((x) => x.tema), ['Tema A', 'Tema C']);
  db.exec(`UPDATE propuestas SET estado = 'rechazada', motivo = 'ya se dijo' WHERE tema = 'Tema A'`);
  assert.deepEqual(pendientes().map((x) => x.tema), ['Tema C']); assert.deepEqual({ ...rechazos()[0] }, { tema: 'Tema A', motivo: 'ya se dijo' });
  assert.equal(tocaPlan(), false);
  const [p] = pendientes(); reservar({ origen: 'programada', motor: motorFalso({}), propuesta: p.id });
  assert.deepEqual(pendientes(), []);
  db.exec('DELETE FROM publicaciones; DELETE FROM propuestas; DELETE FROM planes');
  assert.equal(tocaPlan(), true); assert.deepEqual(pendientes(), [null]);
  reservarPlan({ origen: 'programada' }); assert.deepEqual(pendientes(), []);
});
test('una propuesta genera solo sus redes y con su formato', async () => {
  await hacerPlan(plan([prop({ redes: ['facebook'], formato: 'video' })]));
  const [p] = propuestasDe(HOY), r = redaccion(), escenas = [1, 2, 3].map((n) => ({ titulo: `Escena ${n}`, texto: 't' }));
  const motor = motorFalso({ ...guionBase(), redaccion: { ...r, textos: { facebook: r.textos.facebook }, video: { escenas, foto: '' } } });
  const id = reservar({ origen: 'manual', motor, propuesta: p.id, formato: p.formato });
  const pub = await generar(id, { motor, renderizar: renderFalso, grabar: grabarFalso });
  assert.equal(pub.estado, 'lista', pub.error); assert.deepEqual(pub.piezas.map((x) => x.red), ['facebook']); assert.equal(pub.video.escenas.length, 3);
  assert.match(motor.pedidos[0].mensaje, /Tema: Tema A/);
});
test('otra versión reemplaza a la anterior; si falla, la anterior vuelve', async () => {
  const motor = motorFalso(guionBase()), op = { motor, renderizar: renderFalso, grabar: grabarFalso };
  const a = await generar(reservar({ origen: 'manual', motor }), op);
  const b = await generar(reservarVersion(a, { motor, formato: 'imagen', instruccion: 'Más corto' }), { ...op, investigar: false });
  assert.equal(b.estado, 'lista', b.error); assert.equal(leerPublicacion(a.id).estado, 'reemplazada'); assert.notEqual(a.carpeta, b.carpeta);
  assert.equal(motor.pedidos.filter((x) => x.paso === 'investigacion').length, 1); // reutiliza las fuentes
  assert.match(motor.pedidos.findLast((x) => x.paso === 'redaccion').mensaje, /Más corto/);
  const roto = motorFalso({ ...guionBase(), investigacion: new Error('caída') });
  const c = await generar(reservarVersion(b, { motor: roto, formato: 'imagen', instruccion: 'Otra vez' }), { ...op, motor: roto });
  assert.equal(c.estado, 'error'); assert.equal(leerPublicacion(b.id).estado, 'lista');
  reservarVersion(b, { motor, formato: 'imagen', instruccion: 'Corte' }); recuperarTrasReinicio(); assert.equal(leerPublicacion(b.id).estado, 'lista');
});
test('la consulta recuerda la conversación y sus propuestas no se generan solas', async () => {
  const motor = motorFalso({ consulta: { respuesta: 'Hable de IoT', evidencias: [{ tipo: 'dato', ref: 'LI1', explicacion: 'e' }], propuestas: [prop()], fuentes: [] } });
  const q = preguntar({ texto: '¿Qué publico?' }); assert.throws(() => preguntar({ texto: 'otra', conversacion: q.conversacion }), /Espere/);
  await responder(q.id, { motor });
  const m = verConversacion(q.conversacion); assert.equal(m[1].texto, 'Hable de IoT'); assert.equal(m[1].propuestas.length, 1); assert.deepEqual(propuestasDe(HOY), []);
  await responder(preguntar({ texto: '¿Y mañana?', conversacion: q.conversacion }).id, { motor });
  assert.match(motor.pedidos.at(-1).mensaje, /Equipo: ¿Qué publico\?[\s\S]*Usted: Hable de IoT[\s\S]*Consulta actual:\n¿Y mañana\?/);
});
test('lunesDe da el lunes de la semana', () => { assert.equal(lunesDe('2026-12-27'), '2026-12-21'); assert.equal(lunesDe('2026-12-21'), '2026-12-21'); });

let srv, base;
before(async () => { const motor = motorFalso(guionBase()); await new Promise((ok) => { srv = crearApp({ motor, medir: async () => {}, opcionesGenerar: { renderizar: renderFalso, grabar: grabarFalso } }).listen(0, '127.0.0.1', ok); }); base = `http://127.0.0.1:${srv.address().port}/api/`; });
after(() => srv.close());
test('por la web: pedir versión exige decir qué cambia y no toca lo ya publicado', async () => {
  const post = async (r, c) => { const x = await fetch(base + r, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) }); return { s: x.status, j: await x.json() }; };
  const motor = motorFalso(guionBase()), p = await generar(reservar({ origen: 'manual', motor }), { motor, renderizar: renderFalso });
  const d = { instruccion: 'Más corto', investigar: false, formato: 'imagen' };
  assert.equal((await post(`publicaciones/${p.id}/version`, { ...d, instruccion: '' })).s, 400);
  db.prepare(`UPDATE piezas SET estado = 'publicada' WHERE id = ?`).run(p.piezas[0].id);
  assert.equal((await post(`publicaciones/${p.id}/version`, d)).s, 409);
  db.prepare(`UPDATE piezas SET estado = 'borrador' WHERE id = ?`).run(p.piezas[0].id);
  const r = await post(`publicaciones/${p.id}/version`, d); assert.equal(r.s, 202);
  for (let i = 0; i < 50 && leerPublicacion(r.j.id).estado === 'generando'; i++) await new Promise((x) => setTimeout(x, 20));
  const e = await (await fetch(`${base}estado`)).json(); assert.equal(e.hoy.id, r.j.id); assert.equal(e.deHoy.length, 1);
  const f = new Date(Date.parse(HOY) + 2 * 864e5).toISOString().slice(0, 10);
  const pid = Number(db.prepare(`INSERT INTO propuestas (fecha, redes, formato, tema, servicio, angulo, justificacion, evidencias, confianza) VALUES (?, '["linkedin","facebook","instagram"]', 'imagen', 'T', 'IoT y monitoreo', 'a', 'j', '[]', 'baja')`).run(f).lastInsertRowid);
  const g = await post(`propuestas/${pid}/generar`, {}); assert.equal(leerPublicacion(g.j.id).fecha, f); // conserva su día
  assert.equal((await post(`propuestas/${pid}/generar`, {})).s, 409);
  for (let i = 0; i < 50 && leerPublicacion(g.j.id).estado === 'generando'; i++) await new Promise((x) => setTimeout(x, 20));
  await post(`publicaciones/${r.j.id}/descartar`, { motivo: 'No es el momento' }); assert.equal(rechazos()[0].motivo, 'No es el momento');
});
