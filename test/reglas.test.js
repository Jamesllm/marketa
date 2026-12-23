import './ayuda.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { redaccion } from './ayuda.js';
const { revisarTexto, revisarRedaccion } = await import('../src/reglas.js');
const t = (red, s, r) => revisarTexto(red, s, r).map((x) => x.texto).join(' ');

test('una redacción correcta no tiene observaciones', () => {
  assert.deepEqual(revisarRedaccion(redaccion(), { fotos: [], reservados: ['Agua del Valle'] }), []);
});
test('detecta extensión, emojis, hashtags, cierre y pregunta', () => {
  assert.match(t('linkedin', 'Corto 🚀 #a #b #c #d #e'), /palabras.*5 hashtags.*emojis.*cierre/);
  assert.match(t('facebook', 'Hola'), /pregunta/);
});
test('las marcas de lista no cuentan como emojis', () => {
  assert.doesNotMatch(t('facebook', '✅ uno\n✅ dos\n🌱 tres'), /emojis/);
});
test('nombrar a un cliente bloquea, sin falsos positivos por palabras parecidas', () => {
  const r = ['Agua del Valle', 'TUMAN', 'X9X'];
  assert.equal(revisarTexto('linkedin', 'Con agua del valle, mejoramos', r).filter((x) => x.nivel === 'bloquea').length, 1);
  assert.match(t('linkedin', 'Túman', r), /cliente/);
  assert.doesNotMatch(t('linkedin', 'La tumanada de la luz', r), /cliente/);
});
test('distingue tuteo de palabras que empiezan igual', () => {
  assert.match(t('facebook', 'Cuida tú la bomba'), /tutear/);
  assert.doesNotMatch(t('facebook', 'El túnel y la tubería actúan'), /tutear/);
});
