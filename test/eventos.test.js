import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { motorFalso } from './ayuda.js';
const { db } = await import('../src/db.js');
const { leerFecha, leerCsv, leerArchivo, consolidar, todos, Evento, buscarEventos, reservarBusqueda, verTarea } = await import('../src/eventos.js');
const ev = (x = {}) => Evento.parse({ nombre: 'Expomina Perú 2027', inicio: '2027-04-21', fin: '2027-04-23', lugar: 'Lima', enlace: 'https://expomina.example/', ...x });
beforeEach(() => db.exec('DELETE FROM eventos; DELETE FROM tareas'));

test('entiende las fechas que se escriben en Perú y rechaza las imposibles', () => {
  const r = (a, b = a) => ({ inicio: a, fin: b });
  assert.deepEqual(leerFecha('15/04/2027'), r('2027-04-15')); assert.deepEqual(leerFecha('2027-04-15'), r('2027-04-15'));
  assert.deepEqual(leerFecha('15 de setiembre de 2027'), r('2027-09-15')); assert.deepEqual(leerFecha('Del 15 al 17 de abril de 2027'), r('2027-04-15', '2027-04-17'));
  assert.deepEqual(leerFecha('30 de abril al 2 de mayo del 2027'), r('2027-04-30', '2027-05-02')); assert.deepEqual(leerFecha(new Date('2027-04-15')), r('2027-04-15'));
  for (const x of ['31/02/2027', 'abril', '', null]) assert.equal(leerFecha(x), null);
});
test('CSV con punto y coma, comillas y tildes de Windows', async () => {
  assert.deepEqual(leerCsv('a;b\r\n"x;1";"di ""ya"""'), [['a', 'b'], ['x;1', 'di "ya"']]);
  const t = 'Evento;Fecha de inicio;Fecha fin;Ubicación;Página web\r\nMinería Hoy;15/04/2027;17/04/2027;Arequipa;www.mineria.pe\r\nSin fecha;pronto;;;\r\n';
  const { eventos, errores } = await leerArchivo('base.csv', Buffer.from(t, 'latin1'));
  assert.equal(eventos.length, 1); assert.deepEqual([eventos[0].nombre, eventos[0].fin, eventos[0].enlace], ['Minería Hoy', '2027-04-17', 'https://www.mineria.pe']);
  assert.match(errores[0], /Fila 3.*pronto/);
  await assert.rejects(leerArchivo('x.csv', Buffer.from('a,b\n1,2')), /Nombre/); await assert.rejects(leerArchivo('x.xlsx', Buffer.from('nada')), /Excel/);
});
test('Excel real con fecha numérica', async () => {
  const hoja = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Nombre</t></is></c><c r="B1" t="inlineStr"><is><t>Fecha</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Agro Tech</t></is></c><c r="B2" s="1"><v>46492</v></c></row></sheetData></worksheet>`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', P = 'http://schemas.openxmlformats.org/package/2006';
  const f = { '[Content_Types].xml': `<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="H" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${M}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`, 'xl/worksheets/sheet1.xml': hoja };
  const partes = [], dir = []; let pos = 0;
  for (const [n, t] of Object.entries(f)) { const d = Buffer.from(t), z = deflateRawSync(d), nb = Buffer.from(n), c = Buffer.alloc(26); c.writeUInt16LE(20, 0); c.writeUInt16LE(8, 4); c.writeUInt32LE(crc32(d), 10); c.writeUInt32LE(z.length, 14); c.writeUInt32LE(d.length, 18); c.writeUInt16LE(nb.length, 22);
    const l = Buffer.concat([Buffer.from('PK\x03\x04'), c, nb, z]), o = Buffer.alloc(14); o.writeUInt32LE(pos, 10); dir.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), c, o, nb])); partes.push(l); pos += l.length; }
  const cd = Buffer.concat(dir), fin = Buffer.alloc(22); fin.write('PK\x05\x06', 'latin1'); fin.writeUInt16LE(dir.length, 8); fin.writeUInt16LE(dir.length, 10); fin.writeUInt32LE(cd.length, 12); fin.writeUInt32LE(pos, 16);
  const { eventos, errores } = await leerArchivo('b.xlsx', Buffer.concat([...partes, cd, fin]));
  assert.deepEqual(errores, []); assert.deepEqual([eventos[0].nombre, eventos[0].inicio], ['Agro Tech', '2027-04-15']);
});
test('no duplica el mismo evento con otro nombre, pero sí separa ediciones y ferias distintas', () => {
  consolidar(ev(), 'archivo');
  assert.equal(consolidar(ev({ nombre: 'EXPOMINA 2027' }), 'archivo').resultado, 'actualizado');
  assert.equal(todos().length, 1);
  assert.equal(consolidar(ev({ nombre: 'Expomina Perú 2028', inicio: '2028-04-20', fin: '2028-04-22' }), 'internet').resultado, 'nuevo');
  assert.equal(consolidar(ev({ nombre: 'Feria Internacional Expo Agro', enlace: '' }), 'internet').resultado, 'nuevo');
});
test('un archivo sin columna de estado no cambia el estado ya registrado', async () => {
  consolidar(ev({ estado: 'confirmado' }), 'internet');
  const { eventos } = await leerArchivo('b.csv', Buffer.from('Evento,Fecha,Fecha fin,Notas\nExpomina 2027,21/04/2027,23/04/2027,Pedir pase'));
  consolidar(eventos[0], 'archivo'); assert.equal(todos()[0].estado, 'confirmado'); assert.equal(todos()[0].notas, 'Pedir pase');
});
test('internet completa vacíos pero no pisa lo que cargó el equipo', () => {
  consolidar(ev({ tematica: '' }), 'equipo');
  consolidar(ev({ inicio: '2027-04-28', fin: '2027-04-30', tematica: 'Minería' }), 'internet');
  const [e] = todos(); assert.equal(e.inicio, '2027-04-21'); assert.equal(e.tematica, 'Minería'); assert.match(e.aviso, /2027-04-28/); assert.equal(e.origen, 'equipo');
});
test('la búsqueda omite lo que no tiene fecha o página y guarda la recomendación', async () => {
  const x = { nombre: 'Agro IoT 2027', inicio: '2027-08-10', fin: '2027-08-12', lugar: 'Ica', tematica: 'Agro', enlace: 'https://a.pe', estado: 'confirmado' };
  const motor = motorFalso({ eventos: { eventos: [x, { ...x, nombre: 'Sin enlace', enlace: '' }, { ...x, nombre: 'Mala fecha', inicio: 'abril' }], recomendaciones: [{ nombre: 'Agro IoT 2027', participacion: 'asistir', motivo: 'm', contenido: 'c' }] } });
  reservarBusqueda(); assert.throws(reservarBusqueda, /Ya se están/);
  await buscarEventos({ motor });
  assert.equal(todos().length, 1); assert.equal(todos()[0].participacion, 'asistir'); assert.match(verTarea().detalle, /Omitidos.*: 2/);
});
