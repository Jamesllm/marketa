// Crea una clave nueva y la muestra una sola vez. Después hay que reiniciar Marketa.
//   node src/clave.js             con usuarios: la del primer administrador; sin usuarios: la clave de acceso
//   node src/clave.js <usuario>   la de ese usuario
//   node src/clave.js --si-falta  solo si no habría cómo entrar (lo usa "marketa restore")
import { acceso } from './credenciales.js';
import { db } from './db.js';
import { CONSOLA, anotar } from './auditoria.js';
import { claveNueva, hayUsuarios, restablecer } from './usuarios.js';

const pedido = process.argv[2];
try {
  if (pedido === '--si-falta' && (acceso.activa() || hayUsuarios())) console.log('Entre con el usuario o la clave de acceso que tenía ese respaldo.');
  else if (hayUsuarios()) {
    const u = pedido ? db.prepare('SELECT id, usuario FROM usuarios WHERE usuario = ?').get(pedido.toLowerCase())
      : db.prepare(`SELECT id, usuario FROM usuarios WHERE rol = 'admin' ORDER BY activo DESC, id LIMIT 1`).get();
    if (!u) throw new Error(`No existe el usuario «${pedido}».`);
    db.prepare('UPDATE usuarios SET activo = 1 WHERE id = ?').run(u.id);
    const clave = restablecer(u.id);
    anotar(CONSOLA, { tipo: 'usuarios', accion: 'Restableció una contraseña', detalle: u.usuario });
    console.log(`Usuario: ${u.usuario}\nClave: ${clave}\nEs temporal: al entrar se pide cambiarla.`);
  } else if (pedido && pedido !== '--si-falta') throw new Error('Todavía no hay usuarios. Créelos en la web, en Usuarios.');
  else { const clave = claveNueva(); acceso.guardar(clave); console.log(`Clave: ${clave}`); }
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { db.close(); }
