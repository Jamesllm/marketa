import { REDES } from './config.js';
import { db } from './db.js';

export const TIPOS = { sesion: 'Ingresos', contenido: 'Contenido', publicacion: 'Publicación en redes', plan: 'Plan y consultas', eventos: 'Eventos', marca: 'Marca', ajustes: 'Ajustes', usuarios: 'Usuarios' };
const CONSOLA = { id: null, usuario: 'Consola del servidor' }, SOLA = { id: null, usuario: 'Marketa' };
export { CONSOLA, SOLA };

/** Deja constancia de una acción. Si la base falla, se avisa en la consola y la acción sigue. `junta` une ediciones seguidas de lo mismo. */
export function anotar(yo, { tipo, accion, detalle = '', junta }, ip = '') {
  try {
    const d = String(detalle ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (junta) {
      const u = db.prepare('SELECT id, accion, detalle, cuando FROM auditoria WHERE usuario = ? ORDER BY id DESC LIMIT 1').get(yo.usuario);
      if (u?.accion === accion && u.detalle === d && Date.now() - new Date(`${u.cuando.replace(' ', 'T')}Z`) < 6e5) return void db.prepare(`UPDATE auditoria SET cuando = datetime('now') WHERE id = ?`).run(u.id);
    }
    db.prepare('INSERT INTO auditoria (usuario_id, usuario, tipo, accion, detalle, ip) VALUES (?, ?, ?, ?, ?, ?)').run(yo.id ?? null, yo.usuario, tipo, accion, d, ip);
  } catch (e) { console.error('[auditoría]', e.message); }
}
export const POR_PAGINA = 100;
export function verAuditoria({ antes, texto = '', tipo = '' }) {
  const t = `%${texto.toLowerCase()}%`;
  const l = db.prepare(`SELECT id, cuando, usuario, tipo, accion, detalle, ip FROM auditoria WHERE id < ? AND (? = '' OR tipo = ?) AND (lower(usuario) LIKE ? OR lower(accion) LIKE ? OR lower(detalle) LIKE ?) ORDER BY id DESC LIMIT ${POR_PAGINA + 1}`)
    .all(antes ?? 2147483647, tipo, tipo, t, t, t);
  return { registros: l.slice(0, POR_PAGINA), hayMas: l.length > POR_PAGINA };
}

const red = (r) => REDES[r]?.nombre ?? r, con = (...l) => l.filter(Boolean).join(' · ');
/** Sobre qué recae la acción. Se lee antes, porque la acción puede borrarlo. */
const BLANCOS = {
  publicaciones: (id) => ({ de: db.prepare('SELECT tema FROM publicaciones WHERE id = ?').get(id)?.tema }),
  piezas: (id) => { const x = db.prepare('SELECT x.red, p.tema FROM piezas x JOIN publicaciones p ON p.id = x.publicacion_id WHERE x.id = ?').get(id); return x ? { de: con(red(x.red), x.tema) } : {}; },
  propuestas: (id) => ({ de: db.prepare('SELECT tema FROM propuestas WHERE id = ?').get(id)?.tema }),
  eventos: (id) => ({ de: db.prepare('SELECT nombre FROM eventos WHERE id = ?').get(id)?.nombre }),
  usuarios: (id) => ({ de: db.prepare('SELECT usuario FROM usuarios WHERE id = ?').get(id)?.usuario }),
};
function salida({ b, r, id, de }) {
  const x = r.piezas?.find((y) => y.id === id);
  if (x?.estado !== 'publicada') return ['Intentó publicar', con(de, x?.error)];
  return [b.modo === 'manual' ? 'Marcó como publicada a mano' : 'Publicó', de];
}

/**
 * Todo lo que cambia algo: [método, ruta, permiso, tipo, acción, detalle]. La primera que coincide decide.
 * Lo que no esté aquí queda solo para administradores. El detalle recibe { b: pedido, r: respuesta, m: ruta, id, de }.
 */
const ACCIONES = [
  ['POST', 'generar', 'ia', 'contenido', 'Pidió preparar una publicación', ({ b }) => b.indicacion],
  ['POST', 'publicaciones/(\\d+)/version', 'ia', 'contenido', 'Pidió otra versión', ({ b, de }) => con(de, b.instruccion)],
  ['POST', 'publicaciones/(\\d+)/visual', 'ia', 'contenido', 'Generó otra imagen o video', ({ b, de }) => con(red(b.red), de, b.instruccion)],
  ['POST', 'publicaciones/(\\d+)/archivo', 'editar', 'contenido', 'Subió una imagen o un video', ({ b, de }) => con(red(b.red), de)],
  ['POST', 'publicaciones/(\\d+)/piezas', 'ia', 'contenido', 'Agregó una red', ({ b, de }) => con(red(b.red), de)],
  ['POST', 'publicaciones/(\\d+)/descartar', 'aprobar', 'contenido', 'Rechazó una publicación', ({ b, de }) => con(de, b.motivo)],
  ['POST', 'publicaciones/(\\d+)/verificacion/(\\d+)', 'aprobar', 'contenido', ({ b, r, m, de }) => [b.confirmado ? 'Confirmó un punto de la verificación' : 'Quitó la confirmación de un punto', con(r.verificacion[Number(m[2])]?.punto, de)]],
  ['POST', 'propias', 'editar', 'contenido', 'Subió contenido propio', ({ b }) => con(b.redes.map(red).join(', '), b.tema)],
  ['PUT', 'piezas/(\\d+)', 'editar', 'contenido', 'Editó un texto', null, true],
  ['DELETE', 'piezas/(\\d+)', 'editar', 'contenido', 'Quitó una red'],
  ['POST', 'piezas/(\\d+)/reescribir', 'ia', 'contenido', 'Reescribió un texto con la IA'],
  ['POST', 'piezas/(\\d+)/publicar', 'publicar', 'publicacion', salida],
  ['POST', 'publicaciones/(\\d+)/programar', 'publicar', 'publicacion', 'Aprobó y programó la salida', ({ b, r, de }) => con(r.piezas.filter((x) => b.piezas.some((y) => y.id === x.id)).map((x) => x.nombre).join(', '), `${b.fecha} ${b.hora}`, de)],
  ['POST', 'piezas/(\\d+)/desprogramar', 'publicar', 'publicacion', 'Quitó la programación'],
  ['POST', 'piezas/(\\d+)/recordar', 'publicar', 'publicacion', 'Pidió un recordatorio para un grupo', ({ b, de }) => con(`${b.fecha} ${b.hora}`, de)],
  ['POST', 'piezas/(\\d+)/comprobar', 'publicar', 'publicacion', 'Comprobó un envío'],
  ['POST', 'piezas/(\\d+)/resolver', 'publicar', 'publicacion', ({ b, de }) => [b.publicada ? 'Confirmó que sí se publicó' : 'Indicó que no se publicó', de]],
  ['POST', 'trabajos/([^/]+)/cancelar', 'ia', 'contenido', 'Canceló un trabajo de la IA', ({ m }) => ({ plan: 'Plan de la semana', eventos: 'Búsqueda de eventos' })[m[1]] ?? BLANCOS.publicaciones(/^[pvt](\d+)$/.exec(m[1])?.[1] ?? 0).de],
  ['POST', 'plan', 'ia', 'plan', 'Pidió un plan de la semana', ({ b }) => b.indicacion],
  ['POST', 'propuestas/(\\d+)/generar', 'ia', 'plan', 'Pidió preparar una propuesta'],
  ['POST', 'propuestas/(\\d+)/estado', 'aprobar', 'plan', ({ b, de }) => [b.estado === 'rechazada' ? 'Rechazó una propuesta' : 'Recuperó una propuesta', con(de, b.motivo)]],
  ['POST', 'consultas', 'ia', 'plan', 'Consultó a la IA', ({ b }) => b.texto],
  ['POST', 'analitica/actualizar', 'editar', 'contenido', 'Actualizó los resultados'],
  ['POST', 'eventos', 'eventos', 'eventos', 'Registró un evento', ({ b }) => b.nombre],
  ['POST', 'eventos/buscar', 'ia', 'eventos', 'Buscó eventos en internet'],
  ['POST', 'eventos/archivo', 'eventos', 'eventos', ({ b, r }) => b.guardar && ['Cargó eventos de un archivo', `${b.nombre}: ${r.cuenta.nuevo} nuevos, ${r.cuenta.actualizado} actualizados`]],
  ['PUT', 'eventos/(\\d+)', 'eventos', 'eventos', 'Editó un evento'],
  ['DELETE', 'eventos/(\\d+)', 'eventos', 'eventos', 'Eliminó un evento'],
  ['PUT', 'ajustes', 'ajustes', 'ajustes', ({ b, r }) => (b.redes ? ['Cambió las redes que se usan', r.ajustes.redes.map(red).join(', ')] : ['Cambió el trabajo automático', ''])],
  ['PUT', 'marca/logo', 'marca', 'marca', 'Cambió el logo'],
  ['DELETE', 'marca/logo', 'marca', 'marca', 'Quitó el logo'],
  ['PUT', 'marca/reservados', 'marca', 'marca', 'Cambió los clientes reservados', ({ r }) => `${r.reservados.length} en la lista`],
  ['PUT', 'marca/(marca|historial)', 'marca', 'marca', ({ m }) => [m[1] === 'marca' ? 'Cambió la guía de marca' : 'Cambió el historial anterior', '']],
  ['PUT', 'conexiones/acceso', 'admin', 'ajustes', 'Cambió el acceso a la web'],
  ['PUT', 'conexiones/buffer/cuenta', 'admin', 'ajustes', 'Eligió la cuenta de una red', ({ b }) => red(b.red)],
  ['PUT', 'conexiones/directus/destino', 'admin', 'ajustes', 'Cambió el destino en Directus', ({ b }) => b.coleccion],
  ['POST', 'conexiones/([^/]+)/probar', 'admin', 'ajustes', () => null],
  ['PUT', 'conexiones/([^/]+)', 'admin', 'ajustes', 'Guardó una conexión', ({ m }) => m[1]],
  ['DELETE', 'conexiones/([^/]+)', 'admin', 'ajustes', 'Quitó una conexión', ({ m }) => m[1]],
  ['PUT', 'base', 'admin', 'ajustes', ({ r }) => !r.ocupada && ['Cambió la base de datos', r.tipo === 'postgres' ? `PostgreSQL en ${r.host}` : 'Base incluida']],
  ['POST', 'sistema/actualizar', 'admin', 'ajustes', 'Pidió actualizar Marketa'],
  ['POST', 'usuarios', 'admin', 'usuarios', 'Creó un usuario', ({ r }) => con(r.usuario.usuario, r.usuario.rolNombre)],
  ['PUT', 'usuarios/(\\d+)', 'admin', 'usuarios', ({ b, r, de }) => ['Editó un usuario', con(de, r.usuario.rolNombre, !b.activo && 'desactivado', b.restablecer && 'clave restablecida')]],
  ['POST', 'partes(?:/[^/]+)?', null, 'contenido', () => null],
  ['POST', 'mi/clave', null, 'usuarios', 'Cambió su contraseña'],
  ['POST', 'salir', null, 'sesion', 'Cerró su sesión'],
].map(([metodo, ruta, permiso, tipo, accion, detalle, junta]) => ({ metodo, ruta: new RegExp(`^/api/${ruta}$`), permiso, tipo, accion, detalle, junta }));

/** Regla de una petición. Express no distingue mayúsculas ni la barra final, así que aquí tampoco. */
export function reglaDe(req) {
  const ruta = req.path.replace(/\/+$/, '');
  for (const a of ACCIONES) {
    const m = a.metodo === req.method && new RegExp(a.ruta, 'i').exec(ruta);
    if (m) return { ...a, m, id: Number(m[1]), ...(BLANCOS[ruta.split('/')[2].toLowerCase()]?.(Number(m[1]) || 0)) };
  }
  return { permiso: 'admin', tipo: 'ajustes', accion: `${req.method} ${ruta}`, m: [] };
}
/** Lo que se anota cuando la acción salió bien; null si no hay nada que anotar. */
export function registroDe(a, b, r) {
  const ctx = { b: b ?? {}, r: r ?? {}, m: a.m, id: a.id, de: a.de };
  try {
    if (typeof a.accion === 'function') { const x = a.accion(ctx); return x ? { tipo: a.tipo, accion: x[0], detalle: x[1] } : null; }
    return { tipo: a.tipo, accion: a.accion, detalle: a.detalle ? a.detalle(ctx) : a.de, junta: a.junta };
  } catch (e) { console.error('[auditoría]', e.message); return { tipo: a.tipo, accion: typeof a.accion === 'string' ? a.accion : 'Cambio', detalle: a.de }; }
}
