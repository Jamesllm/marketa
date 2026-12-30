import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { motorFalso, guionBase, renderFalso } from './ayuda.js';
const { crearApp } = await import('../src/server.js');
const { reservar, generar } = await import('../src/agente.js');

/** Un proxy como nginx sin configurar: rechaza más de 1 MB y corta si pasan 400 ms sin recibir nada. */
let srv, proxy, base, publicar;
before(async () => {
  srv = crearApp({ motor: motorFalso(guionBase()), estaConectada: () => true, publicar: (...a) => publicar(...a), latido: 100 });
  srv = await new Promise((ok) => { const s = srv.listen(0, '127.0.0.1', () => ok(s)); });
  proxy = http.createServer((q, r) => {
    const l = []; let pesa = 0;
    q.on('data', (d) => { pesa += d.length; l.push(d); }).on('end', () => {
      if (pesa > 1048576) return r.writeHead(413).end('<html>413</html>');
      const s = http.request({ port: srv.address().port, host: '127.0.0.1', path: q.url, method: q.method, headers: q.headers }, (x) => { if (!r.headersSent) r.writeHead(x.statusCode, x.headers); x.pipe(r); });
      s.setTimeout(400, () => { s.destroy(); if (!r.headersSent) r.writeHead(504).end('<html>504</html>'); });
      s.on('error', () => {}); s.end(Buffer.concat(l));
    });
  });
  await new Promise((ok) => proxy.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${proxy.address().port}/api/`;
});
after(() => { proxy.close(); srv.close(); });
const pedir = async (ruta, cuerpo, mas) => { const r = await fetch(base + ruta, cuerpo === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', ...mas }, body: Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo) }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* del proxy */ } return { s: r.status, j, t }; };
const lista = async (fecha) => {
  const p = await generar(reservar({ fecha, origen: 'manual', motor: motorFalso(guionBase()) }), { motor: motorFalso(guionBase()), renderizar: renderFalso });
  for (const [i, v] of p.verificacion.entries()) if (v.resultado !== 'APROBADO') await pedir(`publicaciones/${p.id}/verificacion/${i}`, { confirmado: true });
  return (await pedir(`publicaciones/${p.id}`)).j;
};

test('un envío lento llega completo aunque el proxy corte lo que calla', async () => {
  const p = await lista('2031-05-01'), x = p.piezas[0];
  publicar = () => new Promise((ok) => setTimeout(ok, 1200, 'https://red/post'));
  const r = await pedir(`piezas/${x.id}/publicar`, { huella: x.huella, modo: 'red' });
  assert.equal(r.s, 200); assert.match(r.t, /^ +\{/); assert.equal(r.j.piezas[0].estado, 'publicada'); assert.equal(r.j.fallo, undefined);
});
test('un archivo grande entra en partes, y un fallo del final se distingue', async () => {
  const cuerpo = Buffer.from(JSON.stringify({ datos: 'A'.repeat(2500000), alt: 'Foto de ñandú', tema: 'Tema', texto: 'Hola', redes: ['linkedin'] }));
  assert.equal((await pedir('propias', cuerpo)).s, 413);
  const subir = async (saltar) => { const { id } = (await pedir('partes', {})).j, n = Math.ceil(cuerpo.length / 768e3); for (let i = n - 1; i >= 0; i--) if (i !== saltar) assert.equal((await pedir(`partes/${id}?n=${i}`, cuerpo.subarray(i * 768e3, (i + 1) * 768e3), { 'Content-Type': 'application/octet-stream' })).s, 200); return { 'X-Partes': `${id}:${n}` }; };
  assert.match((await pedir('propias', {}, await subir(1))).j.error, /incompleto/);
  const h = await subir(), r = await pedir('propias', {}, h);
  assert.equal(r.s, 400); assert.doesNotMatch(r.j.error, /Elija|incompleto|venció/, r.j.error); // llegó entero: lo que no sirve es la imagen
  assert.match((await pedir('propias', {}, h)).j.error, /venció/);
  assert.equal((await pedir('partes/x?n=0', { a: 1 })).s, 415);
});
