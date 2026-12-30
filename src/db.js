import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATOS, REDES, SALIDA } from './config.js';
import { visualDe } from './medio.js';
import { abrirPostgres, abrirSqlite, contar, copiar } from './motores.js';

fs.mkdirSync(DATOS, { recursive: true });
/** Qué base se usa: sin este archivo, la incluida. Aparte de credenciales.json porque depende del equipo y no va en los respaldos. */
const CONFIG = path.join(DATOS, 'base.json'), INCLUIDA = path.join(DATOS, 'marketa.db');
export const leerBase = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`No se pudo leer ${CONFIG}: ${e.message}`); } };
function guardarBase(c) {
  if (!c) return fs.rmSync(CONFIG, { force: true });
  fs.writeFileSync(`${CONFIG}.tmp`, JSON.stringify(c, null, 2), { mode: 0o600 }); fs.renameSync(`${CONFIG}.tmp`, CONFIG);
}
/** Abre una base y crea lo que le falte. */
export function abrir(c, archivo = INCLUIDA) {
  const m = c ? abrirPostgres(c) : abrirSqlite(archivo);
  try { preparar(m); return m; } catch (e) { m.close(); throw e; }
}
function preparar(m) {
m.exec(`
  CREATE TABLE IF NOT EXISTS publicaciones (
    id INTEGER PRIMARY KEY,
    fecha TEXT NOT NULL,
    estado TEXT NOT NULL,              -- generando | lista | error | descartada
    paso TEXT, error TEXT, origen TEXT, motor TEXT,
    tema TEXT, servicio TEXT, tipo TEXT, motivo TEXT, plantilla TEXT,
    imagen TEXT, alt TEXT, carpeta TEXT,
    fuentes TEXT NOT NULL DEFAULT '[]',
    verificacion TEXT NOT NULL DEFAULT '[]',
    tokens INTEGER NOT NULL DEFAULT 0,
    creada TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS piezas (
    id INTEGER PRIMARY KEY,
    publicacion_id INTEGER NOT NULL REFERENCES publicaciones(id),
    red TEXT NOT NULL, texto TEXT NOT NULL,
    editada INTEGER NOT NULL DEFAULT 0,
    estado TEXT NOT NULL DEFAULT 'borrador', -- borrador | programada | publicando | publicada | error | incierta
    via TEXT, enlace TEXT, error TEXT, publicada_en TEXT,
    UNIQUE (publicacion_id, red)
  );
  CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);

  -- Última lectura de cada fuente de datos. Si una lectura falla se conserva la anterior y se anota el error.
  CREATE TABLE IF NOT EXISTS mediciones (
    fuente TEXT PRIMARY KEY, desde TEXT, hasta TEXT, tomada_en TEXT, datos TEXT, avisos TEXT NOT NULL DEFAULT '[]', error TEXT, intento_en TEXT
  );
  CREATE TABLE IF NOT EXISTS planes (
    id INTEGER PRIMARY KEY, semana TEXT NOT NULL, estado TEXT NOT NULL, -- generando | listo | error | reemplazado
    origen TEXT, paso TEXT, error TEXT, datos TEXT, tokens INTEGER NOT NULL DEFAULT 0, creada TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS un_plan_a_la_vez ON planes(estado) WHERE estado = 'generando';
  CREATE TABLE IF NOT EXISTS mensajes (
    id INTEGER PRIMARY KEY, conversacion INTEGER NOT NULL, rol TEXT NOT NULL, -- equipo | ia
    estado TEXT NOT NULL DEFAULT 'listo', -- pensando | listo | error
    texto TEXT NOT NULL DEFAULT '', evidencias TEXT NOT NULL DEFAULT '[]', creada TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS propuestas (
    id INTEGER PRIMARY KEY, plan_id INTEGER REFERENCES planes(id), mensaje_id INTEGER REFERENCES mensajes(id),
    fecha TEXT, redes TEXT NOT NULL, formato TEXT NOT NULL, tema TEXT NOT NULL, servicio TEXT NOT NULL, angulo TEXT NOT NULL,
    justificacion TEXT NOT NULL, evidencias TEXT NOT NULL, confianza TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'propuesta', motivo TEXT -- propuesta | rechazada
  );
  CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, inicio TEXT NOT NULL, fin TEXT NOT NULL,
    lugar TEXT NOT NULL DEFAULT '', tematica TEXT NOT NULL DEFAULT '', enlace TEXT NOT NULL DEFAULT '',
    estado TEXT NOT NULL DEFAULT 'por confirmar', -- confirmado | por confirmar | no confirmado | pospuesto | cancelado
    origen TEXT NOT NULL, notas TEXT NOT NULL DEFAULT '', aviso TEXT,
    participacion TEXT, motivo TEXT, contenido TEXT,
    actualizado TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS tareas (nombre TEXT PRIMARY KEY, estado TEXT NOT NULL, detalle TEXT, inicio TEXT NOT NULL, fin TEXT);
  CREATE TABLE IF NOT EXISTS consumo (
    id INTEGER PRIMARY KEY, cuando TEXT NOT NULL DEFAULT (datetime('now')), uso TEXT NOT NULL, modelo TEXT NOT NULL,
    entrada INTEGER NOT NULL, salida INTEGER NOT NULL, cache_escrita INTEGER NOT NULL, cache_leida INTEGER NOT NULL, busquedas INTEGER NOT NULL,
    costo REAL, parcial INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY, usuario TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL DEFAULT '', rol TEXT NOT NULL, -- admin | editor | redactor | lector
    permisos TEXT NOT NULL DEFAULT '[]', clave TEXT NOT NULL, temporal INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1,
    ultimo TEXT, creado TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Quién hizo qué. Guarda el nombre además del número, para que se entienda siempre. Desde la web no se borra.
  CREATE TABLE IF NOT EXISTS auditoria (
    id INTEGER PRIMARY KEY, cuando TEXT NOT NULL DEFAULT (datetime('now')), usuario_id INTEGER, usuario TEXT NOT NULL,
    tipo TEXT NOT NULL, accion TEXT NOT NULL, detalle TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT ''
  );
`);

// Columnas agregadas después de la primera versión.
const agregar = (t, columnas) => { const hay = m.columnas(t); for (const [c, tipo] of Object.entries(columnas)) if (!hay.includes(c)) m.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${tipo}`); };
agregar('publicaciones', { formato: "TEXT NOT NULL DEFAULT 'imagen'", propuesta_id: 'INTEGER', version_de: 'INTEGER', instruccion: 'TEXT', investigacion: 'TEXT', video: 'TEXT', rechazo: 'TEXT' });
agregar('piezas', { envio: 'TEXT', visual: 'TEXT' }); // número del envío en Buffer; imagen o video propio de esa red
// Salida programada: cuándo (UTC), la huella de lo que se aprobó, quién y en qué cuenta. Recordatorios pedidos a Buffer para grupos.
agregar('piezas', { programada: 'TEXT', aprobada: 'TEXT', aprobo: 'TEXT', canal: 'TEXT', recordatorios: "TEXT NOT NULL DEFAULT '[]'" });
agregar('eventos', { tipo: "TEXT NOT NULL DEFAULT ''", hora: "TEXT NOT NULL DEFAULT ''", hora_fin: "TEXT NOT NULL DEFAULT ''", costo: "TEXT NOT NULL DEFAULT ''" }); // vacío: no se sabe
agregar('consumo', { trabajo: 'TEXT', parte: 'TEXT' }); // de qué trabajo es cada llamada y en qué se gastó
// Por día puede haber una publicación general, una por cada propuesta del plan y las que suba el equipo.
m.exec(`DROP INDEX IF EXISTS una_por_dia;
  DROP INDEX IF EXISTS una_vigente;
  CREATE UNIQUE INDEX IF NOT EXISTS una_vigente_2 ON publicaciones(fecha, ifnull(propuesta_id, CASE WHEN origen = 'propia' THEN -id ELSE 0 END)) WHERE estado IN ('generando','lista');`);
}

let actual;
try { actual = abrir(leerBase()); } catch (e) {
  if (!leerBase()) throw e;
  console.error(`${e.message}\nMarketa no arranca sin su base de datos. Cuando PostgreSQL responda, enciéndala de nuevo. Para usar la base incluida, borre ${CONFIG}.`);
  process.exit(1);
}
export const db = { prepare: (s) => actual.prepare(s), exec: (s) => actual.exec(s), close: () => actual.close() };

export function verBase() {
  const c = leerBase();
  return actual.tipo === 'incluida' ? { tipo: 'incluida' } : { tipo: 'postgres', version: actual.version, host: c.host, puerto: c.puerto, base: c.base, usuario: c.usuario, ssl: c.ssl };
}
/** Cambia de base sin reiniciar y lleva los datos. `existentes` decide qué hacer si PostgreSQL ya tiene datos de Marketa: usar | reemplazar. */
export function cambiarBase(c, existentes) {
  if (!c && actual.tipo === 'incluida') return verBase();
  const nueva = abrir(c);
  try {
    const n = c ? contar(nueva) : 0;
    if (n && !existentes) throw Object.assign(new Error('Esa base ya tiene datos de Marketa.'), { status: 409, ocupada: n });
    if (!n || existentes === 'reemplazar') copiar(actual, nueva);
    guardarBase(c);
  } catch (e) { nueva.close(); throw e; }
  const anterior = actual; actual = nueva; anterior.close();
  recuperarTrasReinicio();
  return verBase();
}
/** Copia completa en un archivo, aunque se esté usando. Lo programado va sin programar: si se restaura en otra PC, no sale dos veces. */
export function copiarEnArchivo(archivo) {
  const incluida = actual.tipo === 'incluida';
  if (incluida) actual.prepare('VACUUM INTO ?').run(archivo);
  const m = abrir(null, archivo);
  try {
    if (!incluida) copiar(actual, m);
    m.exec(`UPDATE piezas SET estado = 'borrador', programada = NULL, aprobada = NULL, error = 'Estaba programada cuando se hizo el respaldo. Prográmela de nuevo si todavía debe salir.' WHERE estado = 'programada'`);
  } finally { m.close(); }
}
/** Lleva a la base en uso los datos de un archivo de respaldo. */
export function importarArchivo(archivo) { const m = abrir(null, archivo); try { copiar(m, actual); } finally { m.close(); } }

const DEFECTO = { activo: true, hora: '07:00', dias: [1, 2, 3, 4, 5], plan_activo: true, plan_dia: 1, plan_hora: '06:00', eventos_activo: true, redes: ['linkedin', 'facebook', 'instagram'], redes_elegidas: false };
export function leerAjustes() {
  const r = Object.fromEntries(db.prepare('SELECT clave, valor FROM ajustes').all().map((x) => [x.clave, JSON.parse(x.valor)]));
  return { ...DEFECTO, ...r };
}
export function guardarAjustes(a) {
  const q = db.prepare('INSERT INTO ajustes VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
  for (const k of Object.keys(DEFECTO)) if (k in a) q.run(k, JSON.stringify(a[k]));
  return leerAjustes();
}

/** Huella de lo que la persona ve al confirmar. Si algo cambia, la confirmación deja de valer. */
export function huella(pieza, pub) {
  const { alt, archivo } = visualDe(pub, pieza), h = crypto.createHash('sha256').update(JSON.stringify([pieza.red, pieza.texto, alt]));
  if (archivo) h.update(fs.readFileSync(archivo));
  return h.digest('hex');
}

export function leerPublicacion(id) {
  const p = db.prepare('SELECT * FROM publicaciones WHERE id = ?').get(id);
  if (!p) return null;
  p.imagen = p.imagen ? JSON.parse(p.imagen) : null;
  p.video = p.video ? JSON.parse(p.video) : null;
  // Los datos pueden venir de otra PC, por ejemplo de Windows al servidor: la carpeta se busca por su nombre.
  if (p.carpeta && !fs.existsSync(p.carpeta)) p.carpeta = path.join(SALIDA, p.carpeta.split(/[\\/]/).pop());
  p.fuentes = JSON.parse(p.fuentes);
  p.verificacion = JSON.parse(p.verificacion);
  const orden = Object.keys(REDES);
  p.piezas = db.prepare('SELECT * FROM piezas WHERE publicacion_id = ?').all(id).map((x) => ({ ...x, visual: x.visual ? JSON.parse(x.visual) : null, recordatorios: JSON.parse(x.recordatorios) }))
    .sort((a, b) => orden.indexOf(a.red) - orden.indexOf(b.red));
  return p;
}

export function actualizar(id, campos) {
  const k = Object.keys(campos);
  db.prepare(`UPDATE publicaciones SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`)
    .run(...k.map((x) => (campos[x] !== null && typeof campos[x] === 'object' ? JSON.stringify(campos[x]) : campos[x])), id);
}

/** Tras un corte: lo que se estaba generando queda cancelado, para no gastar otra vez sin que alguien lo pida; lo que se estaba publicando es incierto. */
export function recuperarTrasReinicio() {
  const cortadas = db.prepare(`SELECT version_de v FROM publicaciones WHERE estado='generando' AND version_de IS NOT NULL`).all();
  db.exec(`UPDATE planes SET estado='cancelado', paso=NULL, error='Se interrumpió al cerrarse el servidor.' WHERE estado='generando';
           UPDATE mensajes SET estado='error', texto='La respuesta se interrumpió al cerrarse el servidor.' WHERE estado='pensando';
           UPDATE tareas SET estado='cancelada', detalle='Se interrumpió al cerrarse el servidor.', fin=datetime('now') WHERE estado='en curso';`);
  db.exec(`UPDATE publicaciones SET estado='cancelada', paso=NULL, error='La generación se interrumpió al cerrarse el servidor.' WHERE estado='generando';
           UPDATE piezas SET estado='incierta', error='El servidor se cerró mientras publicaba. Revise la red antes de reintentar.' WHERE estado='publicando';`);
  for (const { v } of cortadas) restaurarVersion(v);
}

/** Si la versión nueva no se completó, la anterior vuelve a estar vigente. */
export const restaurarVersion = (id) => db.prepare(`UPDATE publicaciones SET estado='lista' WHERE id = ? AND estado='reemplazada'`).run(id);
