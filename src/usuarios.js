import crypto from 'node:crypto';
import { db } from './db.js';
import { derivar, iguales } from './credenciales.js';

/** Casillas de cada usuario. Los administradores las tienen todas y además usuarios, auditoría, conexiones y versión. */
export const PERMISOS = {
  ia: ['Usar la IA', 'Preparar publicaciones, planes, consultas e imágenes. Consume saldo.'],
  editar: ['Editar contenido', 'Cambiar textos, subir archivos propios y quitar redes.'],
  aprobar: ['Revisar y aprobar', 'Confirmar la verificación y rechazar publicaciones o propuestas.'],
  publicar: ['Publicar en redes', 'Enviar a las redes y a la web, o marcar como publicado.'],
  eventos: ['Administrar eventos', 'Registrar, cargar, editar y eliminar eventos.'],
  marca: ['Editar la marca', 'Logo, guía de marca, historial anterior y clientes reservados.'],
  ajustes: ['Cambiar ajustes', 'Redes que se usan y horario del trabajo automático.'],
};
const TODOS = Object.keys(PERMISOS);
/** El rol marca las casillas por defecto; después se ajustan en cada usuario. */
export const ROLES = {
  admin: { nombre: 'Administrador', detalle: 'Todo, incluidos usuarios, auditoría y conexiones', permisos: TODOS },
  editor: { nombre: 'Editor', detalle: 'Prepara, aprueba y publica', permisos: ['ia', 'editar', 'aprobar', 'publicar', 'eventos'] },
  redactor: { nombre: 'Redactor', detalle: 'Prepara y edita, sin aprobar ni publicar', permisos: ['ia', 'editar', 'eventos'] },
  lector: { nombre: 'Solo lectura', detalle: 'Ve todo el contenido, sin cambiar nada', permisos: [] },
};
const efectivos = (rol, l) => (rol === 'admin' ? [...TODOS, 'admin'] : l.filter((p) => TODOS.includes(p)));

/** Mientras no haya usuarios se entra como antes: con la clave de acceso o, sin clave, desde esta PC. */
export const INVITADOS = {
  local: { id: null, tipo: 'local', usuario: 'Esta PC', nombre: 'Esta PC', rol: 'admin', permisos: efectivos('admin') },
  clave: { id: null, tipo: 'clave', usuario: 'Clave de acceso', nombre: 'Clave de acceso', rol: 'admin', permisos: efectivos('admin') },
};
export const hayUsuarios = () => !!db.prepare('SELECT 1 x FROM usuarios LIMIT 1').get();

const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const claveNueva = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join('')).join('-');
const cifrar = (clave) => { const sal = crypto.randomBytes(16).toString('hex'); return `${sal}:${derivar(clave, sal)}`; };
const coincide = (clave, guardada) => { const [sal, h] = guardada.split(':'); return iguales(derivar(clave, sal), h); };
const NADIE = cifrar(claveNueva()); // un usuario que no existe tarda lo mismo que uno que sí

const presentar = (u) => u && { id: u.id, tipo: 'usuario', usuario: u.usuario, nombre: u.nombre || u.usuario, rol: u.rol, permisos: efectivos(u.rol, JSON.parse(u.permisos)), activo: !!u.activo, temporal: !!u.temporal, ultimo: u.ultimo };
export const leerUsuario = (id) => presentar(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id));
export const listarUsuarios = () => db.prepare('SELECT * FROM usuarios ORDER BY activo DESC, usuario').all().map(presentar);

/** Devuelve el usuario si la clave es la suya y está activo. */
export function entrar(usuario, clave) {
  const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(usuario.trim().toLowerCase());
  if (!coincide(clave, u?.clave ?? NADIE) || !u?.activo) return null;
  db.prepare(`UPDATE usuarios SET ultimo = datetime('now') WHERE id = ?`).run(u.id);
  return presentar(u);
}
export const suClave = (id, clave) => coincide(clave, db.prepare('SELECT clave FROM usuarios WHERE id = ?').get(id)?.clave ?? NADIE);

export function crearUsuario({ usuario, nombre, rol, permisos, clave }) {
  const u = usuario.toLowerCase();
  if (db.prepare('SELECT 1 x FROM usuarios WHERE usuario = ?').get(u)) throw Object.assign(new Error('Ya existe ese usuario.'), { status: 409 });
  const temporal = clave ? null : claveNueva();
  const { lastInsertRowid } = db.prepare('INSERT INTO usuarios (usuario, nombre, rol, permisos, clave, temporal) VALUES (?, ?, ?, ?, ?, ?)').run(u, nombre, rol, JSON.stringify(permisos), cifrar(clave ?? temporal), temporal ? 1 : 0);
  return { usuario: leerUsuario(Number(lastInsertRowid)), temporal };
}
export function guardarUsuario(id, { nombre, rol, permisos, activo }) {
  db.prepare('UPDATE usuarios SET nombre = ?, rol = ?, permisos = ?, activo = ? WHERE id = ?').run(nombre, rol, JSON.stringify(permisos), activo ? 1 : 0, id);
}
export const cambiarClave = (id, clave) => db.prepare('UPDATE usuarios SET clave = ?, temporal = 0 WHERE id = ?').run(cifrar(clave), id);
/** Clave temporal: al entrar hay que cambiarla. */
export function restablecer(id) {
  const clave = claveNueva();
  db.prepare('UPDATE usuarios SET clave = ?, temporal = 1 WHERE id = ?').run(cifrar(clave), id);
  return clave;
}

/** Sesiones en memoria: se pueden cerrar al instante y terminan al reiniciar. Solo se guarda la huella del número de sesión. */
export function crearSesiones(vence) {
  const l = new Map(), huella = (t) => crypto.createHash('sha256').update(t).digest('hex');
  return {
    abrir(usuario) {
      for (const [k, s] of l) if (s.hasta < Date.now()) l.delete(k);
      const t = crypto.randomBytes(32).toString('hex');
      l.set(huella(t), { usuario, hasta: Date.now() + vence });
      return t;
    },
    /** null: no hay sesión. `usuario` null: entró con la clave de acceso. */
    leer(t) { const s = t && l.get(huella(t)); return s && s.hasta > Date.now() ? s : null; },
    cerrar: (t) => l.delete(huella(t)),
    cerrarDe(id, menos) { const no = menos && huella(menos); for (const [k, s] of l) if (s.usuario === id && k !== no) l.delete(k); },
    vaciar: () => l.clear(),
  };
}
