import { db } from './db.js';
import { ahoraLima } from './config.js';
import { trabajoActual } from './trabajos.js';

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
/** En qué se fue cada llamada de una publicación. */
const parteDe = (paso) => ({ investigacion: 'investigacion', redaccion: 'textos', adaptacion: 'textos', verificacion: 'verificacion', ajuste_imagen: 'imagen', ajuste_video: 'video' })[paso]
  ?? (['visual', 'imagen'].includes(paso) ? trabajoActual()?.video ? 'video' : 'imagen' : null);
/** Guarda lo que gastó una llamada. `parcial`: se cortó antes de que la IA informara el total. */
export function anotarConsumo(paso, modelo, u, { parcial = false, busquedas } = {}) {
  const c = { entrada: u?.input_tokens ?? 0, salida: u?.output_tokens ?? 0, cache_escrita: u?.cache_creation_input_tokens ?? 0, cache_leida: u?.cache_read_input_tokens ?? 0, busquedas: u?.server_tool_use?.web_search_requests ?? busquedas ?? 0 };
  if (!Object.values(c).some(Boolean)) return;
  // Un problema al anotar no debe echar a perder un trabajo ya pagado.
  try {
    db.prepare('INSERT INTO consumo (uso, modelo, entrada, salida, cache_escrita, cache_leida, busquedas, costo, parcial, trabajo, parte) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(USOS[paso] ?? 'publicaciones', modelo, c.entrada, c.salida, c.cache_escrita, c.cache_leida, c.busquedas, costoDe(modelo, c), parcial ? 1 : 0, trabajoActual()?.clave ?? null, parteDe(paso));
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
  const anterior = db.prepare(`SELECT coalesce(sum(tokens),0) n FROM (SELECT tokens, creada FROM planes UNION ALL SELECT tokens, creada FROM publicaciones) x WHERE creada < ?`).get(desde ?? '9999').n;
  return { total: db.prepare(`SELECT ${SUMA} FROM consumo WHERE ${local} >= ?`).get(lista[0]),
    dias: lista.map((fecha) => ({ fecha, tokens: porDia.get(fecha)?.tokens ?? 0, costo: porDia.get(fecha)?.costo ?? 0 })),
    usos: db.prepare(`SELECT uso, ${SUMA} FROM consumo WHERE ${local} >= ? GROUP BY uso`).all(lista[0]),
    modelos: db.prepare(`SELECT modelo, ${SUMA} FROM consumo WHERE ${local} >= ? GROUP BY modelo ORDER BY costo DESC`).all(lista[0]), anterior };
}

/** Lo gastado en cada publicación, separado por partes. Las llamadas anteriores a este detalle van en `otros`. */
function porPublicacion() {
  const m = new Map();
  for (const x of db.prepare('SELECT trabajo, parte, modelo, sum(costo) costo, count(*) n, count(costo) con FROM consumo WHERE trabajo IS NOT NULL GROUP BY trabajo, parte, modelo').all()) {
    const id = Number(/^[ptv](\d+)$/.exec(x.trabajo)?.[1]);
    if (!id) continue;
    if (!m.has(id)) m.set(id, { costo: 0, inicial: 0, sinPrecio: false, partes: {}, modelos: [] });
    const p = m.get(id), k = x.parte ?? 'otros', c = x.costo ?? 0;
    p.costo += c; p.partes[k] = (p.partes[k] ?? 0) + c; if (x.trabajo[0] === 'p') p.inicial += c;
    if (x.n > x.con) p.sinPrecio = true;
    if (!p.modelos.includes(x.modelo)) p.modelos.push(x.modelo);
  }
  return m;
}
export const detalleCosto = (id) => { const x = porPublicacion().get(id); return x ? { costo: x.costo, partes: x.partes, sinPrecio: x.sinPrecio } : null; };
export function verCostos() {
  const m = porPublicacion();
  return { consumo: verConsumo(), publicaciones: db.prepare('SELECT id, fecha, tema, formato, estado, origen FROM publicaciones ORDER BY fecha DESC, id DESC LIMIT 200').all()
    .map((p) => { const x = m.get(p.id); return { ...p, costo: x?.costo ?? null, completa: x?.inicial > 0, partes: x?.partes ?? {}, sinPrecio: !!x?.sinPrecio }; }) };
}

/** Lo que suele costar preparar una publicación entera: el promedio de las últimas 10 con ese formato, o de cualquiera si no hay. Solo cuentan las del modelo en uso. */
export function estimarPublicacion(formato, modelo) {
  const m = porPublicacion(), l = db.prepare(`SELECT id, formato FROM publicaciones WHERE estado IN ('lista','descartada','reemplazada') ORDER BY id DESC LIMIT 200`).all()
    .filter((p) => { const x = m.get(p.id); return x?.inicial > 0 && !x.sinPrecio && x.modelos.includes(modelo); });
  const iguales = l.filter((p) => p.formato === formato), usadas = (iguales.length ? iguales : l).slice(0, 10).map((p) => m.get(p.id).inicial);
  return usadas.length ? { costo: usadas.reduce((a, b) => a + b, 0) / usadas.length, casos: usadas.length, mismoFormato: iguales.length > 0 } : null;
}

const VUELTAS_VISUAL = 3; // las mismas que intenta `rehacer`
/** Rehacer una imagen o un video: una llamada que lo escribe y otra que lo revisa, hasta tres veces si hay que corregir. `letras`: tamaño del pedido. */
export function estimarVisual(formato, modelo, letras) {
  const c = (entrada, salida) => costoDe(modelo, { entrada, salida, cache_escrita: 0, cache_leida: 0, busquedas: 0 });
  const vuelta = c(letras / 3 + 1500, formato === 'video' ? 2500 : 1500);
  if (vuelta === null) return null;
  const una = vuelta + c(5000, 250);
  return { costo: una, maximo: una * VUELTAS_VISUAL };
}
