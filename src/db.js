import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DATOS, REDES, SALIDA } from './config.js';
import { visualDe } from './medio.js';

fs.mkdirSync(DATOS, { recursive: true });
export const db = new DatabaseSync(path.join(DATOS, 'marketa.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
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
    estado TEXT NOT NULL DEFAULT 'borrador', -- borrador | publicando | publicada | error | incierta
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
    estado TEXT NOT NULL DEFAULT 'por confirmar', -- confirmado | por confirmar | pospuesto | cancelado
    origen TEXT NOT NULL, notas TEXT NOT NULL DEFAULT '', aviso TEXT,
    participacion TEXT, motivo TEXT, contenido TEXT,
    actualizado TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS tareas (nombre TEXT PRIMARY KEY, estado TEXT NOT NULL, detalle TEXT, inicio TEXT NOT NULL, fin TEXT);
`);

// Columnas agregadas después de la primera versión.
const hay = new Set(db.prepare('PRAGMA table_info(publicaciones)').all().map((c) => c.name));
for (const [c, t] of Object.entries({ formato: "TEXT NOT NULL DEFAULT 'imagen'", propuesta_id: 'INTEGER', version_de: 'INTEGER', instruccion: 'TEXT', investigacion: 'TEXT', video: 'TEXT', rechazo: 'TEXT' })) {
  if (!hay.has(c)) db.exec(`ALTER TABLE publicaciones ADD COLUMN ${c} ${t}`);
}
const enPiezas = db.prepare('PRAGMA table_info(piezas)').all().map((c) => c.name);
for (const c of ['envio', 'visual']) if (!enPiezas.includes(c)) db.exec(`ALTER TABLE piezas ADD COLUMN ${c} TEXT`); // número del envío en Buffer; imagen o video propio de esa red
// Por día puede haber una publicación general, una por cada propuesta del plan y las que suba el equipo.
db.exec(`DROP INDEX IF EXISTS una_por_dia;
  DROP INDEX IF EXISTS una_vigente;
  CREATE UNIQUE INDEX IF NOT EXISTS una_vigente_2 ON publicaciones(fecha, ifnull(propuesta_id, CASE WHEN origen = 'propia' THEN -id ELSE 0 END)) WHERE estado IN ('generando','lista');`);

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
  p.piezas = db.prepare('SELECT * FROM piezas WHERE publicacion_id = ?').all(id).map((x) => ({ ...x, visual: x.visual ? JSON.parse(x.visual) : null }))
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
