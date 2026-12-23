import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { motorFalso, guionBase, renderFalso, redaccion, investigacion, verificacion } from './ayuda.js';
const { reservar, generar } = await import('../src/agente.js');
const { db } = await import('../src/db.js');
let n = 0;
const correr = async (guion, renderizar = renderFalso) => {
  const motor = motorFalso({ ...guionBase(), ...guion });
  // Un mes entre pruebas para que el historial de una no afecte a otra.
  const fecha = `20${30 + n++}-01-10`;
  const p = await generar(reservar({ fecha, origen: 'manual', motor }), { motor, renderizar });
  return { p, pasos: motor.pedidos.map((x) => x.paso), motor };
};

test('deja la publicación lista, con tres borradores y los archivos del día', async () => {
  const { p } = await correr({});
  assert.equal(p.estado, 'lista');
  assert.deepEqual(p.piezas.map((x) => [x.red, x.estado]), [['linkedin', 'borrador'], ['facebook', 'borrador'], ['instagram', 'borrador']]);
  for (const f of ['linkedin.txt', 'facebook.txt', 'instagram.txt', 'verificacion.md']) assert.ok(fs.existsSync(path.join(p.carpeta, f)), f);
});
test('solo hay una publicación vigente por día', () => {
  const motor = motorFalso({});
  reservar({ fecha: '2029-05-05', origen: 'manual', motor });
  assert.throws(() => reservar({ fecha: '2029-05-05', origen: 'manual', motor }), { status: 409 });
});
test('corrige un texto que nombra a un cliente', async () => {
  const mala = redaccion(); mala.textos.linkedin += ' CLIENTE UNO';
  const { p, pasos } = await correr({ redaccion: [mala, redaccion()] });
  assert.equal(pasos.filter((x) => x === 'redaccion').length, 2);
  assert.doesNotMatch(p.piezas[0].texto, /CLIENTE UNO/);
});
test('si dos redes llevan el mismo texto, la IA lo rehace', async () => {
  const mala = redaccion(); mala.textos.instagram = mala.textos.facebook;
  const { p, motor } = await correr({ redaccion: [mala, redaccion()] });
  const l = motor.pedidos.filter((x) => x.paso === 'redaccion');
  assert.equal(l.length, 2); assert.match(l[1].mensaje, /Instagram: repite casi igual el texto de Facebook/);
  assert.notEqual(p.piezas[1].texto, p.piezas[2].texto);
});
test('una FALLA obliga a corregir y verificar otra vez', async () => {
  const { p, pasos } = await correr({ verificacion: [verificacion('FALLA'), verificacion('APROBADO')] });
  assert.equal(pasos.filter((x) => x === 'verificacion').length, 2);
  assert.ok(p.verificacion.every((v) => v.resultado === 'APROBADO'));
});
test('una FALLA que persiste queda a la vista y sin confirmar', async () => {
  const { p } = await correr({ verificacion: verificacion('FALLA') });
  assert.equal(p.verificacion[0].resultado, 'FALLA');
  assert.equal(p.verificacion[0].confirmado, false);
});
test('una noticia con una sola fuente no oficial vuelve a investigarse', async () => {
  const floja = investigacion({ tipo: 'noticia', hechos: [{ afirmacion: 'x', clase: 'noticia', fuentes: ['https://a.pe/1', 'https://www.a.pe/2'] }], fuentes: [] });
  const { p, pasos } = await correr({ investigacion: floja });
  assert.equal(pasos.filter((x) => x === 'investigacion').length, 2);
  assert.ok(p.verificacion.some((v) => v.resultado === 'POR CONFIRMAR' && /segunda fuente/.test(v.sustento)));
});
test('si la imagen se corta, pide un ajuste y vuelve a dibujar', async () => {
  let k = 0;
  const { p, pasos } = await correr({ ajuste_imagen: { ...redaccion().imagen, titulo: 'Corto' } }, async (i, c) => { await renderFalso(i, c); return k++ ? [] : ['Texto cortado']; });
  assert.ok(pasos.includes('ajuste_imagen'));
  assert.equal(p.imagen.titulo, 'Corto');
});
test('un error de la IA queda registrado y libera el día', async () => {
  const { p, motor } = await correr({ investigacion: new Error('sin saldo') });
  assert.equal(p.estado, 'error'); assert.match(p.error, /sin saldo/);
  assert.ok(reservar({ fecha: p.fecha, origen: 'manual', motor }));
});
test('no repite el servicio de la publicación anterior', async () => {
  db.prepare(`INSERT INTO publicaciones (fecha, estado, tema, servicio) VALUES ('2060-01-09','lista','t','IoT y monitoreo')`).run();
  const motor = motorFalso({ ...guionBase(), investigacion: [investigacion(), investigacion({ servicio: 'Datos y analítica' })] });
  const p = await generar(reservar({ fecha: '2060-01-10', origen: 'manual', motor }), { motor, renderizar: renderFalso });
  assert.equal(p.servicio, 'Datos y analítica');
});
