// Hilo que habla con PostgreSQL. Una sola conexión: así una transacción nunca se mezcla con otra consulta.
import { workerData } from 'node:worker_threads';
import pg from 'pg';

const { puerto, senal, conexion, esquema } = workerData;
pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, Number); // count() y sum() llegan como texto
let cliente = null, enTransaccion = false, cortada = false;

async function conectar() {
  const c = new pg.Client({ ...conexion, application_name: 'marketa', connectionTimeoutMillis: 6000, statement_timeout: 20000, query_timeout: 25000, keepAlive: true });
  const soltar = () => { if (cliente === c) { cliente = null; if (enTransaccion) cortada = true; } };
  c.on('error', soltar); c.on('end', soltar);
  try { await c.connect(); await c.query(`SET search_path TO "${esquema}"; SET TIME ZONE 'UTC'`); } catch (e) { c.end().catch(() => {}); throw Object.assign(e, { conexion: true }); }
  cliente = c;
}
async function consultar({ sql, valores }) {
  const fin = /^\s*(COMMIT|ROLLBACK)\b/i.exec(sql)?.[1].toUpperCase();
  // Si la conexión se cortó a mitad de una transacción, lo que falta no debe guardarse suelto.
  if (cortada) { if (fin) { cortada = enTransaccion = false; } if (fin === 'ROLLBACK') return { filas: [], cambios: 0 }; throw Object.assign(new Error('Se cortó la conexión.'), { conexion: true }); }
  if (!cliente) await conectar();
  const c = cliente;
  try {
    const r = await (valores ? c.query(sql, valores) : c.query(sql));
    if (/^\s*BEGIN\b/i.test(sql)) enTransaccion = true; else if (fin) enTransaccion = false;
    return { filas: r.rows ?? [], cambios: r.rowCount ?? 0 };
  } catch (e) {
    if (!e.severity) { // no respondió PostgreSQL: es la red
      e.conexion = true; if (cliente === c) { cliente = null; cortada = enTransaccion && !fin; if (fin) enTransaccion = false; } c.end().catch(() => {});
    }
    throw e;
  }
}
let cola = Promise.resolve();
puerto.on('message', (m) => { cola = cola.then(async () => {
  let r;
  try { r = await consultar(m); } catch (e) { r = { error: { mensaje: e.message || String(e.code ?? e), codigo: e.code, conexion: !!e.conexion } }; }
  puerto.postMessage({ n: m.n, ...r }); Atomics.add(senal, 0, 1); Atomics.notify(senal, 0);
}); });
