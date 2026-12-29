import { ahoraLima } from './config.js';
import { db, leerAjustes } from './db.js';
import { propuestasDe, lunesDe, fechasDisponibles } from './plan.js';
import { verTarea } from './eventos.js';
import { hayTrabajos } from './trabajos.js';

const MAX_INTENTOS = 3, ESPERA_MIN = 20;

/** Decide si toca generar. Si la PC estaba apagada a la hora prevista, se genera al encenderla. */
/** Un fallo se reintenta hasta 3 veces, con espera entre uno y otro. */
const reintentar = (filas, ahora) => {
  if (!filas.length) return true;
  if (filas.some((x) => x.estado !== 'error') || filas.length >= MAX_INTENTOS) return false;
  return ahora - new Date(`${filas[0].creada.replace(' ', 'T')}Z`) > ESPERA_MIN * 6e4;
};

/** El plan de la semana se prepara en su día y hora, o en cuanto se encienda la PC esa semana. */
export function tocaPlan(ahora = new Date()) {
  const a = leerAjustes(), l = ahoraLima(ahora), n = (d) => (d + 6) % 7;
  if (!a.plan_activo || n(l.dia) < n(a.plan_dia) || (l.dia === a.plan_dia && l.hora < a.plan_hora)) return false;
  const semana = lunesDe(l.fecha);
  if (!fechasDisponibles(semana, l.fecha).length) return false;
  return reintentar(db.prepare('SELECT estado, creada FROM planes WHERE semana = ? ORDER BY id DESC').all(semana), ahora);
}
export function tocaEventos(ahora = new Date()) {
  const t = verTarea();
  if (!leerAjustes().eventos_activo || t?.estado === 'en curso') return false;
  return !t || ahora - new Date(`${t.inicio.replace(' ', 'T')}Z`) > (t.estado === 'error' ? 0.25 : 7) * 864e5;
}

/** Publicaciones por preparar ahora: las propuestas del plan o, si no hay plan, una general. */
export function pendientes(ahora = new Date()) {
  const a = leerAjustes(), l = ahoraLima(ahora);
  if (!a.activo || !a.dias.includes(l.dia) || l.hora < a.hora) return [];
  if (db.prepare(`SELECT 1 FROM planes WHERE estado = 'generando'`).get()) return []; // el plan de hoy puede traer propuestas
  const filas = db.prepare('SELECT estado, creada FROM publicaciones WHERE propuesta_id = ? ORDER BY id DESC'), del = propuestasDe(l.fecha);
  if (del.length) return del.filter((p) => reintentar(filas.all(p.id), ahora));
  return toca(ahora) ? [null] : [];
}

export function toca(ahora = new Date()) {
  const a = leerAjustes(), l = ahoraLima(ahora);
  if (!a.activo || !a.dias.includes(l.dia) || l.hora < a.hora) return false;
  const hoy = db.prepare('SELECT estado, creada FROM publicaciones WHERE fecha = ? ORDER BY id DESC').all(l.fecha);
  return reintentar(hoy, ahora);
}

export function proxima(ahora = new Date()) {
  const a = leerAjustes();
  if (!a.activo || !a.dias.length) return null;
  for (let i = 0; i < 8; i++) {
    const l = ahoraLima(new Date(ahora.getTime() + i * 864e5));
    if (!a.dias.includes(l.dia)) continue;
    if (i === 0 && (l.hora >= a.hora || db.prepare('SELECT 1 FROM publicaciones WHERE fecha = ?').get(l.fecha))) continue;
    return { fecha: l.fecha, hora: a.hora };
  }
  return null;
}

export function iniciarProgramador({ publicacion, plan, eventos, metricas, programadas }) {
  const ultimo = {};
  const probar = async (nombre, f) => {
    try { await f(); delete ultimo[nombre]; } catch (e) {
      if (e.message !== ultimo[nombre]) console.error(`[programador: ${nombre}]`, e.message);
      ultimo[nombre] = e.message;
    }
  };
  let ocupado = false;
  const tic = async () => {
    if (ocupado) return;
    ocupado = true;
    await probar('métricas', metricas);
    await probar('eventos', async () => { if (!hayTrabajos() && tocaEventos()) await eventos(); });
    await probar('plan', async () => { if (!hayTrabajos() && tocaPlan()) await plan(); });
    await probar('publicación', async () => { if (hayTrabajos()) return; const [p] = pendientes(); if (p !== undefined) await publicacion(p); });
    ocupado = false;
  };
  // Lo aprobado sale a su hora aunque la IA esté ocupada con otra cosa.
  let saliendo = false;
  const salidas = async () => { if (saliendo) return; saliendo = true; await probar('salidas', programadas); saliendo = false; };
  salidas(); tic();
  setInterval(salidas, 20000).unref();
  return setInterval(tic, 30000);
}
