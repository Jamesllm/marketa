import { db } from './db.js';
import { ahoraLima } from './config.js';
import { trabajoActual } from './trabajos.js';

db.exec(`CREATE TABLE IF NOT EXISTS consumo (
  id INTEGER PRIMARY KEY, cuando TEXT NOT NULL DEFAULT (datetime('now')), uso TEXT NOT NULL, modelo TEXT NOT NULL,
  entrada INTEGER NOT NULL, salida INTEGER NOT NULL, cache_escrita INTEGER NOT NULL, cache_leida INTEGER NOT NULL, busquedas INTEGER NOT NULL,
  costo REAL, parcial INTEGER NOT NULL DEFAULT 0)`);
if (!db.prepare('PRAGMA table_info(consumo)').all().some((c) => c.name === 'trabajo')) db.exec('ALTER TABLE consumo ADD COLUMN trabajo TEXT'); // de qué trabajo es cada llamada

/** Lo que llevan gastado los trabajos de una publicación: prepararla, reescribir textos y rehacer la imagen o el video. */
export const costoPublicacion = (id) => db.prepare('SELECT sum(costo) c FROM consumo WHERE trabajo IN (?, ?, ?)').get(`p${id}`, `t${id}`, `v${id}`).c;

// USD por millón de tokens: entrada, salida, escribir en caché (5 min) y leer de caché.
// https://platform.claude.com/docs/en/about-claude/pricing, revisado el 2026-12-22.
const PRECIOS = {
  'claude-opus-5-6': [4, 20, 5, 0.2], 'claude-opus-5-5': [4, 20, 5, 0.2], 'claude-opus-5': [5, 25, 6.25, 0.5], 'claude-opus-4-8': [5, 25, 6.25, 0.5],
  'claude-sonnet-5-6': [2, 10, 2.5, 0.1], 'claude-sonnet-5-5': [2, 10, 2.5, 0.1], 'claude-sonnet-5': [2, 10, 2.5, 0.2],
};
const POR_BUSQUEDA = 0.01;
const precioDe = (m) => PRECIOS[Object.keys(PRECIOS).filter((k) => m === k || m.startsWith(`${k}-20`))[0]];
export function costoDe(modelo, { entrada, salida, cache_escrita, cache_leida, busquedas }) {
  const p = precioDe(modelo);
  return p ? (entrada * p[0] + salida * p[1] + cache_escrita * p[2] + cache_leida * p[3]) / 1e6 + busquedas * POR_BUSQUEDA : null;
}

// El uso `anterior` es lo gastado antes de este registro, tomado de Claude Console: un total, sin detalle por tipo de token.
const USOS = { plan: 'plan', eventos: 'eventos', consulta: 'consultas' }; // lo demás es preparar publicaciones
/** Guarda lo que gastó una llamada. `parcial`: se cortó antes de que la IA informara el total. */
export function anotarConsumo(paso, modelo, u, { parcial = false, busquedas } = {}) {
  const c = { entrada: u?.input_tokens ?? 0, salida: u?.output_tokens ?? 0, cache_escrita: u?.cache_creation_input_tokens ?? 0, cache_leida: u?.cache_read_input_tokens ?? 0, busquedas: u?.server_tool_use?.web_search_requests ?? busquedas ?? 0 };
  if (!Object.values(c).some(Boolean)) return;
  // Un problema al anotar no debe echar a perder un trabajo ya pagado.
  try {
    db.prepare('INSERT INTO consumo (uso, modelo, entrada, salida, cache_escrita, cache_leida, busquedas, costo, parcial, trabajo) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(USOS[paso] ?? 'publicaciones', modelo, c.entrada, c.salida, c.cache_escrita, c.cache_leida, c.busquedas, costoDe(modelo, c), parcial ? 1 : 0, trabajoActual()?.clave ?? null);
  } catch (e) { console.error('[consumo]', e.message); }
}

const SUMA = 'count(*) llamadas, coalesce(sum(entrada),0) entrada, coalesce(sum(salida),0) salida, coalesce(sum(cache_escrita + cache_leida),0) cache, coalesce(sum(entrada + salida + cache_escrita + cache_leida),0) tokens, coalesce(sum(busquedas),0) busquedas, coalesce(sum(costo),0) costo, coalesce(sum(parcial),0) parciales, count(*) - count(costo) sinPrecio';
/** Últimos 30 días, en fecha de Perú. */
export function verConsumo(ahora = new Date()) {
  const hoy = ahoraLima(ahora).fecha, dia = (n) => new Date(Date.parse(`${hoy}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const lista = Array.from({ length: 30 }, (_, i) => dia(i - 29)), local = "date(cuando, '-5 hours')";
  const porDia = new Map(db.prepare(`SELECT ${local} fecha, ${SUMA} FROM consumo WHERE ${local} >= ? GROUP BY 1`).all(lista[0]).map((x) => [x.fecha, x]));
  const desde = db.prepare('SELECT min(cuando) v FROM consumo').get().v;
  // Lo gastado antes de llevar este registro: solo se conoce el total de tokens de planes y publicaciones.
  const anterior = db.prepare(`SELECT coalesce(sum(tokens),0) n FROM (SELECT tokens, creada FROM planes UNION ALL SELECT tokens, creada FROM publicaciones) WHERE creada < ?`).get(desde ?? '9999').n;
  return { total: db.prepare(`SELECT ${SUMA} FROM consumo WHERE ${local} >= ?`).get(lista[0]),
    dias: lista.map((fecha) => ({ fecha, tokens: porDia.get(fecha)?.tokens ?? 0, costo: porDia.get(fecha)?.costo ?? 0 })),
    usos: db.prepare(`SELECT uso, ${SUMA} FROM consumo WHERE ${local} >= ? GROUP BY uso`).all(lista[0]),
    modelos: db.prepare(`SELECT modelo, ${SUMA} FROM consumo WHERE ${local} >= ? GROUP BY modelo ORDER BY costo DESC`).all(lista[0]), anterior };
}
