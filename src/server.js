import fs from 'node:fs';
import { renderizar as renderizarReal } from './imagen.js';
import { MEDIDAS, carpetaDeRed, formatosDe, medidaDe, visualDe } from './medio.js';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { z } from 'zod';
import { EN_SERVIDOR, RAIZ, REDES, SERVICIOS, admiten, ahoraLima } from './config.js';
import { db, leerAjustes, guardarAjustes, leerPublicacion, actualizar, huella, recuperarTrasReinicio, cambiarBase, verBase } from './db.js';
import { crearMotorClaude, explicar } from './motor.js';
import { reservar, reservarVersion, generar, exportar, escribirPara, crearCarpeta } from './agente.js';
import { reservarPlan, generarPlan, verPlanes, leerPropuesta, preguntar, responder, verConversacion, verConversaciones } from './plan.js';
import { Evento, todos, crearEvento, guardarEvento, duplicadoDe, consolidar, leerArchivo, buscarEventos, reservarBusqueda, verTarea } from './eventos.js';
import { mediciones, actualizarTodo, refrescar, probarFuente } from './analitica.js';
import { revisarTexto, repetidos } from './reglas.js';
import { clientesReservados, guiaDeMarca, historialImportado, leerHistorial, guardarDocumento, guardarReservados, rutaLogo, guardarLogo } from './marca.js';
import { viaDe, cuentasDe, publicarEnRed, probarRed } from './redes.js';
import { verBuffer, elegirCanal, comprobarEnvio, gruposDe, recordarEnGrupo } from './buffer.js';
import { GRUPOS, cred, interno, guardarGrupo, quitarGrupo, describir, acceso as accesoGuardado, esLocal } from './credenciales.js';
import { verDirectus, elegirDestino } from './directus.js';
import { carpetaTemporal, colocar, letrasVisual, prepararArchivo, puntoPropio, rehacer, PUNTOS_VISUALES } from './visual.js';
import { costoPublicacion, detalleCosto, estimarPublicacion, estimarVisual, verConsumo, verCostos } from './consumo.js';
import { enTrabajo, cancelar, avance, hayTrabajos, Cancelado } from './trabajos.js';
import { VERSION, cambiosLocales, conBoton, estadoActualizacion, pedirActualizacion, versionesNuevas } from './sistema.js';
import { INVITADOS, PERMISOS, ROLES, cambiarClave, crearSesiones, crearUsuario, entrar, guardarUsuario, hayUsuarios, leerUsuario, listarUsuarios, restablecer, suClave } from './usuarios.js';
import { SOLA, TIPOS, anotar, reglaDe, registroDe, verAuditoria } from './auditoria.js';
import { jsonGrande, mantenerViva, rutasPartes } from './partes.js';
import { iniciarProgramador, proxima } from './programador.js';

const fallo = (status, m) => Object.assign(new Error(m), { status });

export function crearApp({ motor, acceso = accesoGuardado, enMarcha = acceso.red(), probar = probarRed, medir = refrescar, publicar = publicarEnRed, comprobar = comprobarEnvio, recordar = recordarEnGrupo, estaConectada = (r) => !!viaDe(r), opcionesGenerar = {}, latido = 15000 }) {
  const app = express();
  const vence = 12 * 36e5, sesiones = crearSesiones(vence);
  /** Hay que identificarse: con usuario y contraseña o, mientras no haya usuarios, con la clave de acceso. */
  const protegida = () => hayUsuarios() || acceso.activa();
  const numeroDe = (req) => /(?:^|; )sesion=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
  const quienEs = (req) => {
    const con = hayUsuarios();
    if (!con && !acceso.activa()) return INVITADOS.local;
    const s = sesiones.leer(numeroDe(req));
    if (!s) return null;
    if (!con) return s.usuario === null ? INVITADOS.clave : null;
    const u = s.usuario === null ? null : leerUsuario(s.usuario); // se lee cada vez: un cambio de permisos vale al momento
    return u?.activo ? u : null;
  };
  const ipDe = (req) => (req.ip ?? '').replace(/^::ffff:/, '');

  app.disable('x-powered-by');
  if (process.env.DETRAS_DE_PROXY === '1') app.set('trust proxy', 1); // con dominio, el HTTPS lo pone Caddy
  app.use((req, res, next) => {
    res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    // Sin clave solo se atiende a esta PC, incluso si otra web apunta su dominio a 127.0.0.1.
    if (!protegida() && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return next(fallo(403, 'Acceso solo desde esta PC.'));
    // Exigir JSON impide que un formulario de otra web dispare acciones.
    if (req.path.startsWith('/api/') && req.method !== 'GET' && !req.is(req.path.startsWith('/api/partes/') ? 'application/octet-stream' : 'application/json')) return next(fallo(415, 'Se esperaba JSON.'));
    next();
  });
  app.get('/api/salud', (req, res) => res.json({ ok: true }));
  const json = express.json({ limit: '1mb' });
  app.use((req, res, next) => (/^\/api\/(eventos\/archivo|propias|publicaciones\/\d+\/archivo)$/.test(req.path) ? next() : json(req, res, next))); // esas rutas leen archivos, ya con la sesión comprobada
  for (const f of ['geist', 'geist-mono']) app.use('/fuentes', express.static(path.join(RAIZ, `node_modules/@fontsource-variable/${f}/files`)));
  app.use(express.static(path.join(RAIZ, 'public')));
  // Cada página tiene su dirección; todas abren la misma aplicación, que muestra la que toca o pide la clave.
  const pagina = (req, res) => res.sendFile(path.join(RAIZ, 'public/index.html'));
  app.get(/^\/(hoy|crear|plan|consultas|eventos|resultados|historial|marca|costos|ajustes|usuarios|auditoria|publicaciones)(\/\d+)?\/?$/, pagina);
  app.get('/logo', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(rutaLogo() ?? path.join(RAIZ, 'public/icono.svg')); });

  // Los intentos se cuentan por dirección, para que alguien de fuera no deje sin entrar al equipo.
  const intentos = new Map();
  const exigirClave = (req, comprobar, status, mensaje = 'La clave no es correcta.') => {
    const ip = ipDe(req), t = intentos.get(ip) ?? { n: 0, hasta: 0 };
    if (Date.now() < t.hasta) throw fallo(429, 'Demasiados intentos. Espere un minuto.');
    const r = comprobar();
    if (r) { intentos.delete(ip); return r; }
    if (intentos.size > 5000) intentos.clear();
    intentos.set(ip, t.n + 1 >= 5 ? { n: 0, hasta: Date.now() + 6e4 } : { n: t.n + 1, hasta: 0 });
    throw fallo(status, mensaje);
  };
  const corta = (v) => String(v ?? '').slice(0, 200);
  const abrirSesion = (req, res, usuario) => res.cookie('sesion', sesiones.abrir(usuario), { httpOnly: true, sameSite: 'strict', maxAge: vence, secure: req.secure });
  app.get('/api/entrada', (req, res) => res.json({ usuarios: hayUsuarios() }));
  app.post('/api/entrar', (req, res) => {
    const con = hayUsuarios(), usuario = corta(req.body?.usuario).slice(0, 60), clave = corta(req.body?.clave);
    let yo = INVITADOS.clave;
    try {
      const r = exigirClave(req, () => (con ? entrar(usuario, clave) : acceso.comprobar(clave)), 401, con ? 'El usuario o la contraseña no son correctos.' : undefined);
      if (con) yo = r;
    } catch (e) {
      if (e.status === 401) anotar({ usuario: con ? usuario || '(vacío)' : INVITADOS.clave.usuario }, { tipo: 'sesion', accion: 'Intento de ingreso fallido' }, ipDe(req));
      throw e;
    }
    abrirSesion(req, res, yo.id);
    anotar(yo, { tipo: 'sesion', accion: 'Ingresó' }, ipDe(req));
    res.json({ ok: true });
  });
  // Desde aquí hace falta una sesión. Lo que cambia algo exige además su permiso y queda en la auditoría.
  app.use((req, res, next) => {
    const yo = req.yo = quienEs(req);
    if (!yo) return next(fallo(401, 'Inicie sesión.'));
    if (yo.temporal && !/^\/api\/(mi\/clave|salir)\/?$/i.test(req.path)) return next(Object.assign(fallo(403, 'Cambie su contraseña temporal para continuar.'), { cambiar: true }));
    if (['GET', 'HEAD'].includes(req.method)) return next();
    const regla = reglaDe(req);
    if (regla.permiso && !yo.permisos.includes(regla.permiso)) return next(fallo(403, regla.permiso === 'admin' ? 'Solo un administrador puede hacer esto.' : `No tiene permiso para esto: ${PERMISOS[regla.permiso][0].toLowerCase()}. Pídalo a un administrador.`));
    mantenerViva(req, res, latido);
    const enviar = res.json.bind(res);
    res.json = (r) => {
      if (res.statusCode < 400) { const x = registroDe(regla, req.body, r); if (x) anotar(req.yo, x, ipDe(req)); }
      return enviar(r);
    };
    next();
  });
  const soloAdmin = (req, res, next) => next(req.yo.permisos.includes('admin') ? undefined : fallo(403, 'Solo un administrador puede ver esto.'));

  rutasPartes(app);

  // --- Usuarios y auditoría ---
  const Clave = z.string().min(10, 'La contraseña necesita 10 caracteres o más.').max(200);
  const conRol = (u) => ({ ...u, rolNombre: ROLES[u.rol].nombre });
  const DatosUsuario = z.object({ nombre: z.string().trim().max(120).default(''), rol: z.enum(Object.keys(ROLES)), permisos: z.array(z.enum(Object.keys(PERMISOS))).default([]) });
  app.get('/api/usuarios', soloAdmin, (req, res) => res.json({ usuarios: listarUsuarios().map(conRol), roles: ROLES, permisos: PERMISOS }));
  app.post('/api/usuarios', (req, res) => {
    const primero = !hayUsuarios();
    const d = DatosUsuario.extend({ usuario: z.string().trim().min(3, 'El usuario necesita 3 caracteres o más.').max(60).regex(/^[a-zA-Z0-9._@-]+$/, 'El usuario lleva solo letras sin tilde, números y . _ @ -'), clave: Clave.optional() }).parse(req.body);
    if (primero && !d.clave) throw fallo(400, 'Escriba la contraseña de este primer usuario.');
    // El primero es siempre administrador. Desde ese momento la clave de acceso ya no abre la web.
    const r = crearUsuario({ ...d, ...(primero ? { rol: 'admin' } : { clave: undefined }) });
    if (primero) { entrar(r.usuario.usuario, d.clave); sesiones.vaciar(); abrirSesion(req, res, r.usuario.id); }
    res.status(201).json({ usuario: conRol(r.usuario), temporal: r.temporal });
  });
  app.put('/api/usuarios/:id', (req, res) => {
    const d = DatosUsuario.extend({ activo: z.boolean(), restablecer: z.boolean().default(false) }).parse(req.body), u = leerUsuario(Number(req.params.id));
    if (!u) throw fallo(404, 'No existe ese usuario.');
    // Nadie se quita a sí mismo el acceso: así siempre queda un administrador.
    if (u.id === req.yo.id && (d.rol !== u.rol || !d.activo || d.restablecer)) throw fallo(409, 'No puede cambiar su propio rol ni desactivarse. Pídalo a otro administrador.');
    guardarUsuario(u.id, d);
    const temporal = d.restablecer ? restablecer(u.id) : null;
    if (!d.activo || temporal) sesiones.cerrarDe(u.id);
    res.json({ usuario: conRol(leerUsuario(u.id)), temporal });
  });
  app.post('/api/mi/clave', (req, res) => {
    const d = z.object({ actual: z.string().max(200), nueva: Clave }).parse(req.body), { id } = req.yo;
    if (!id) throw fallo(409, 'Todavía no hay usuarios. La clave de acceso se cambia en Ajustes.');
    exigirClave(req, () => suClave(id, d.actual), 400, 'La contraseña actual no es correcta.');
    if (d.nueva === d.actual) throw fallo(400, 'La contraseña nueva debe ser distinta.');
    cambiarClave(id, d.nueva);
    sesiones.cerrarDe(id, numeroDe(req));
    res.json({ ok: true });
  });
  app.post('/api/salir', (req, res) => { const n = numeroDe(req); if (n) sesiones.cerrar(n); res.clearCookie('sesion'); res.json({ ok: true }); });
  app.get('/api/auditoria', soloAdmin, (req, res) => {
    const d = z.object({ antes: z.coerce.number().int().positive().optional(), texto: z.string().trim().max(100).default(''), tipo: z.enum(['', ...Object.keys(TIPOS)]).default('') }).parse(req.query);
    res.json({ ...verAuditoria(d), tipos: TIPOS });
  });

  const copias = (p) => repetidos(Object.fromEntries(p.piezas.map((x) => [x.red, x.texto])));
  // Cambia con el archivo, para que el navegador no muestre la imagen o el video anterior.
  const verVersion = (archivo) => { try { return Math.round(fs.statSync(archivo).mtimeMs); } catch { return 0; } };
  const vistaDe = (p, x) => { const v = visualDe(p, x); return { formato: v.formato, alt: v.alt, v: verVersion(v.archivo), propia: !!x.visual, medida: MEDIDAS[medidaDe(x.red)].texto, formatos: formatosDe(x.red) }; };
  /** Los puntos que hay que confirmar para publicar en una red: los generales y los de su propia imagen o video. */
  const faltan = (p, x) => p.verificacion.filter((v) => v.resultado !== 'APROBADO' && !v.confirmado && (v.red ? v.red === x.red : !(x.visual && PUNTOS_VISUALES.includes(v.punto)))).length;
  const presentar = (p) => p && {
    id: p.id, fecha: p.fecha, estado: p.estado, paso: p.paso, avance: avance(`p${p.id}`), error: p.error, origen: p.origen, motor: p.motor,
    tema: p.tema, servicio: p.servicio, tipo: p.tipo, motivo: p.motivo, alt: p.alt, fuentes: p.fuentes, verificacion: p.verificacion, tokens: p.tokens, costo: costoPublicacion(p.id), gasto: p.estado === 'generando' ? null : detalleCosto(p.id),
    tieneImagen: !!p.carpeta && p.estado !== 'generando', formato: p.formato, video: p.video, instruccion: p.instruccion, rechazo: p.rechazo,
    redesLibres: p.estado === 'lista' ? admiten(Object.keys(REDES), p.formato).filter((r) => leerAjustes().redes.includes(r) && !p.piezas.some((x) => x.red === r)).map((r) => ({ id: r, nombre: REDES[r].nombre })) : [],
    propuesta: p.propuesta_id ? leerPropuesta(p.propuesta_id) : null, puedeReusar: !!p.investigacion,
    piezas: p.piezas.map((x) => ({ ...x, nombre: REDES[x.red].nombre, visual: vistaDe(p, x), pendientes: faltan(p, x), abrir: REDES[x.red].abrir ?? `${cred('DIRECTUS_URL') || 'https://directus.com'}/admin`, conectada: estaConectada(x.red), salida: viaDe(x.red), cuentas: cuentasDe(x.red), grupos: gruposDe(x.red).map(({ id, nombre }) => ({ id, nombre })),
      avisos: [...revisarTexto(x.red, x.texto, clientesReservados()), ...(p.estado === 'lista' && ['borrador', 'error'].includes(x.estado) ? copias(p).filter((c) => c.red === x.red).map((c) => ({ nivel: 'aviso', repetido: true, texto: `Repite casi igual el texto de ${REDES[c.de].nombre}. Cada red debe tener su propio tono.` })) : [])], huella: huella(x, p) })),
  };
  const buscar = (id) => leerPublicacion(Number(id)) ?? (() => { throw fallo(404, 'No existe esa publicación.'); })();
  const buscarPieza = (id) => {
    const x = db.prepare('SELECT * FROM piezas WHERE id = ?').get(Number(id));
    if (!x) throw fallo(404, 'No existe esa pieza.');
    const p = buscar(x.publicacion_id);
    if (p.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    return { x: p.piezas.find((y) => y.id === x.id), p };
  };
  // Lo vigente va primero; un fallo o un rechazo solo se muestra si no hay nada más.
  const deHoy = () => {
    const l = db.prepare(`SELECT id, estado, tema, error, propuesta_id FROM publicaciones WHERE fecha = ? AND estado <> 'reemplazada' ORDER BY estado IN ('lista','generando') DESC, id DESC`).all(ahoraLima().fecha);
    const vigentes = l.filter((x) => ['lista', 'generando'].includes(x.estado)).reverse();
    return vigentes.length ? vigentes : l.slice(0, 1);
  };

  let motorVisto = { listo: false, detalle: 'Comprobando…' }, vistoEn = 0;
  const estadoMotor = async () => {
    if (Date.now() - vistoEn > (motorVisto.listo ? 3e5 : 2e4)) { motorVisto = await motor.comprobar(); vistoEn = Date.now(); }
    return motorVisto;
  };
  const exigirIA = async () => { const m = await estadoMotor(); if (!m.listo) throw fallo(503, m.detalle); };
  const lanzar = async (origen, { indicacion, formato, propuesta } = {}) => {
    await exigirIA();
    const { fecha } = ahoraLima(); // una propuesta se puede preparar antes, pero conserva su día
    const id = reservar({ fecha: propuesta?.fecha > fecha ? propuesta.fecha : fecha, origen, motor, formato: formato ?? propuesta?.formato, propuesta: propuesta?.id });
    enTrabajo(`p${id}`, () => generar(id, { motor, indicacion, ...opcionesGenerar }), { video: (formato ?? propuesta?.formato) === 'video' });
    return id;
  };
  const lanzarPlan = async (origen, { indicacion, siguiente } = {}) => {
    await exigirIA();
    const id = reservarPlan({ origen, siguiente });
    enTrabajo('plan', async () => { await medir(24, ['buffer']); return generarPlan(id, { motor, indicacion }); });
    return id;
  };
  const lanzarEventos = async () => { await exigirIA(); reservarBusqueda(); enTrabajo('eventos', () => buscarEventos({ motor })); };
  const sola = (tipo, accion, f) => async (...a) => { const r = await f(...a); anotar(SOLA, { tipo, accion, detalle: a[0]?.tema }); return r; };
  app.locals.tareas = { publicacion: sola('contenido', 'Empezó a preparar la publicación del día', (p) => lanzar('programada', { propuesta: p })), plan: sola('plan', 'Empezó a preparar el plan de la semana', () => lanzarPlan('programada')),
    eventos: sola('eventos', 'Empezó a buscar eventos', lanzarEventos), metricas: () => medir(6) };

  /** Lo que espera a una persona en cada página. */
  const pendientes = () => {
    const { fecha } = ahoraLima(), n = (sql, ...v) => db.prepare(`SELECT count(*) n FROM ${sql}`).get(...v).n;
    const piezas = `piezas x JOIN publicaciones p ON p.id = x.publicacion_id WHERE p.estado = 'lista' AND x.estado IN ('borrador','error','incierta')`;
    return {
      hoy: n(`${piezas} AND p.fecha = ?`, fecha), historial: n(piezas),
      plan: n(`propuestas r JOIN planes l ON l.id = r.plan_id WHERE l.estado = 'listo' AND r.estado = 'propuesta' AND r.fecha >= ?
        AND NOT EXISTS (SELECT 1 FROM publicaciones p WHERE p.propuesta_id = r.id AND p.estado IN ('lista','generando'))`, fecha),
      eventos: n(`eventos WHERE ifnull(fin, inicio) >= ? AND estado <> 'cancelado' AND (estado = 'por confirmar' OR aviso IS NOT NULL)`, fecha),
    };
  };
  app.get('/api/pendientes', (req, res) => res.json(pendientes()));
  app.get('/api/estado', async (req, res) => {
    const hoy = deHoy(), pedida = hoy.find((x) => x.id === Number(req.query.p)) ?? hoy[0];
    res.json({ fecha: ahoraLima().fecha, yo: { ...req.yo, rolNombre: ROLES[req.yo.rol].nombre }, motor: { nombre: motor.nombre, ...(await estadoMotor()) }, ajustes: leerAjustes(), proxima: proxima(), pendientes: pendientes(),
      servicios: SERVICIOS, redes: Object.entries(REDES).map(([k, v]) => ({ id: k, nombre: v.nombre, formatos: formatosDe(k), conectada: estaConectada(k) })),
      hoy: pedida ? presentar(leerPublicacion(pedida.id)) : null, deHoy: hoy.map(({ id, estado, tema, propuesta_id }) => ({ id, estado, tema: tema ?? (propuesta_id ? leerPropuesta(propuesta_id).tema : null) })) });
  });
  app.get('/api/publicaciones', (req, res) => {
    const l = db.prepare('SELECT id, fecha, estado, tema, servicio, error, formato FROM publicaciones ORDER BY fecha DESC, id DESC LIMIT 200').all();
    const q = db.prepare('SELECT red, estado, programada FROM piezas WHERE publicacion_id = ?');
    res.json(l.map((p) => ({ ...p, piezas: q.all(p.id).map((x) => ({ ...x, nombre: REDES[x.red].nombre })) })));
  });
  app.get('/api/publicaciones/:id', (req, res) => res.json(presentar(buscar(req.params.id))));
  const deRed = (p, red) => { const x = p.piezas.find((y) => y.red === red); return x && visualDe(p, x); };
  app.get('/imagen/:id', (req, res) => {
    const p = buscar(req.params.id);
    if (!p.carpeta) throw fallo(404, 'Sin imagen.');
    res.set('Cache-Control', 'no-store');
    const v = deRed(p, req.query.red), archivo = v?.formato === 'imagen' ? v.archivo : path.join(v?.carpeta ?? p.carpeta, 'imagen.png');
    if ('descargar' in req.query) res.attachment(`drago-${p.fecha}${v ? `-${req.query.red}` : ''}${path.extname(archivo)}`);
    res.sendFile(fs.existsSync(archivo) ? archivo : path.join(p.carpeta, 'imagen.png'));
  });

  app.get(['/video/:id', '/escenas/:id'], (req, res) => {
    const p = buscar(req.params.id), archivo = req.path.startsWith('/video') ? 'video.mp4' : 'escenas.png';
    const v = deRed(p, req.query.red), carpeta = v?.carpeta ?? p.carpeta;
    if (!carpeta || (v ? v.formato !== 'video' : !p.video)) throw fallo(404, 'Sin video.');
    res.set('Cache-Control', 'no-store');
    if ('descargar' in req.query) res.attachment(`drago-${p.fecha}.mp4`);
    res.sendFile(path.join(carpeta, archivo));
  });

  const Formato = z.enum(['imagen', 'video']);
  const abierta = (x) => ['borrador', 'error'].includes(x.estado);
  /** Lo aprobado para salir solo no se cambia sin quitar antes esa aprobación. */
  const sinProgramar = (l) => {
    const x = l.filter((y) => y.estado === 'programada').map((y) => REDES[y.red].nombre);
    if (x.length) throw fallo(409, `Está programada en ${x.join(', ')}. Quite primero la programación.`);
  };
  const exigirFormato = (p, formato) => {
    const no = p.piezas.filter((x) => !admiten([x.red], formato).length).map((x) => REDES[x.red].nombre);
    if (no.length) throw fallo(409, `${no.join(' y ')} solo admite videos. Quite esa red o use un video.`);
  };
  app.post('/api/generar', async (req, res) => {
    const d = z.object({ indicacion: z.string().trim().max(1000).default(''), formato: Formato.default('imagen') }).parse(req.body);
    res.status(202).json({ id: await lanzar('manual', d) });
  });
  app.post('/api/publicaciones/:id/version', async (req, res) => {
    const d = z.object({ instruccion: z.string().trim().min(5, 'Escriba qué debe cambiar.').max(1000), investigar: z.boolean(), formato: Formato }).parse(req.body);
    await exigirIA();
    const p = buscar(req.params.id);
    if (p.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    sinProgramar(p.piezas);
    if (p.piezas.some((x) => ['publicada', 'publicando', 'incierta'].includes(x.estado))) throw fallo(409, 'Ya salió, o pudo salir, en alguna red.');
    const id = reservarVersion(p, { motor, ...d });
    enTrabajo(`p${id}`, () => generar(id, { motor, investigar: d.investigar || !p.investigacion, ...opcionesGenerar }), { video: d.formato === 'video' });
    res.status(202).json({ id });
  });
  // --- Imagen o video de cada red: hacer otro con la IA o subir el propio ---
  /** Las redes que reciben el cambio: la elegida y, si se pide, las demás que aún no salen. Lo publicado no se toca. */
  const destinos = (id, red, formato, todas) => {
    const p = buscar(id), x = p.piezas.find((y) => y.red === red);
    if (p.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    if (!x) throw fallo(404, 'Esa red ya no está en esta publicación.');
    sinProgramar([x]);
    if (!abierta(x)) throw fallo(409, `Ya salió, o pudo salir, en ${REDES[red].nombre}.`);
    if (formato && !formatosDe(red).includes(formato)) throw fallo(409, red === 'directus' ? 'El artículo de la web solo lleva imagen.' : `${REDES[red].nombre} solo admite videos.`);
    return { p, redes: [red, ...(todas ? p.piezas.filter((y) => y.red !== red && abierta(y) && (!formato || formatosDe(y.red).includes(formato))).map((y) => y.red) : [])] };
  };
  /** Comprueba otra vez y cambia archivos y datos de una vez, sin esperas en medio. */
  const ponerVisual = async (id, red, todas, temporal, visual, puntoDe) => {
    const { p, redes } = destinos(id, red, visual.formato, todas), listas = redes.filter((r) => fs.existsSync(path.join(temporal, r)));
    const nuevos = listas.map((r) => { const v = puntoDe(r); return { ...v, punto: `${v.punto} de ${REDES[r].nombre}`, red: r, visual: true }; }), q = db.prepare('UPDATE piezas SET visual = ? WHERE publicacion_id = ? AND red = ?');
    for (const r of listas) { colocar(path.join(temporal, r), carpetaDeRed(p, r)); q.run(JSON.stringify(visual), p.id, r); }
    actualizar(p.id, { verificacion: [...p.verificacion.filter((v) => !(v.visual && listas.includes(v.red))), ...nuevos] });
    await exportar(p.id);
    return presentar(leerPublicacion(p.id));
  };
  const Red = z.enum(Object.keys(REDES)), Todas = z.boolean().default(false);
  app.post('/api/publicaciones/:id/visual', async (req, res) => {
    const d = z.object({ red: Red, formato: Formato, instruccion: z.string().trim().max(1000).default(''), todas: Todas }).parse(req.body), { p, redes } = destinos(req.params.id, d.red, d.formato, d.todas), clave = `v${p.id}`;
    await exigirIA();
    if (avance(clave)) throw fallo(409, 'Ya se está haciendo otra imagen u otro video de esta publicación.');
    const temporal = carpetaTemporal(p.carpeta), en = (r) => path.join(temporal, r), avisos = {};
    try {
      let r;
      const renderizar = opcionesGenerar.renderizar ?? renderizarReal;
      try {
        r = await enTrabajo(clave, async () => {
          fs.mkdirSync(en(d.red));
          const hecho = await rehacer(p, { ...d, motor, carpeta: en(d.red), renderizar, grabar: opcionesGenerar.grabar });
          // Las demás llevan el mismo contenido en su medida: se dibujan sin volver a usar la IA.
          for (const otra of redes.slice(1)) {
            if (d.formato === 'video' || medidaDe(otra) === medidaDe(d.red)) fs.cpSync(en(d.red), en(otra), { recursive: true });
            else { fs.mkdirSync(en(otra)); avisos[otra] = await renderizar(hecho.contenido, en(otra), medidaDe(otra)); }
          }
          return hecho;
        }, { video: d.formato === 'video' });
      } catch (e) {
        if (e instanceof Cancelado) throw fallo(409, 'Se canceló. La publicación queda como estaba.');
        console.error(`[visual ${p.id}]`, e.message); throw fallo(502, explicar(e));
      }
      res.json(await ponerVisual(p.id, d.red, d.todas, temporal, { formato: d.formato, alt: r.alt, contenido: r.contenido },
        (x) => (avisos[x]?.length ? { ...r.punto, sustento: `${r.punto.sustento} Revise también: ${avisos[x].join(' ')}` } : r.punto)));
    } finally { fs.rmSync(temporal, { recursive: true, force: true }); }
  });
  const conArchivo = jsonGrande(150);
  const Archivo = { datos: z.string().min(1, 'Elija un archivo.'), alt: z.string().trim().min(3, 'Describa la imagen o el video en una frase.').max(300) };
  app.post('/api/publicaciones/:id/archivo', conArchivo, async (req, res) => {
    const d = z.object({ ...Archivo, red: Red, todas: Todas }).parse(req.body), { p } = destinos(req.params.id, d.red), temporal = carpetaTemporal(p.carpeta), en = (r) => path.join(temporal, r);
    try {
      fs.mkdirSync(en(d.red));
      const m = await prepararArchivo(Buffer.from(d.datos, 'base64'), en(d.red));
      for (const otra of destinos(p.id, d.red, m.formato, d.todas).redes.slice(1)) fs.cpSync(en(d.red), en(otra), { recursive: true });
      res.json(await ponerVisual(p.id, d.red, d.todas, temporal, { formato: m.formato, alt: d.alt, contenido: { propio: true, segundos: m.segundos } }, (r) => puntoPropio(m, [r])));
    } finally { fs.rmSync(temporal, { recursive: true, force: true }); }
  });
  /** Una publicación hecha por el equipo: no usa la IA. Pasa por la misma confirmación que las demás. */
  app.post('/api/propias', conArchivo, async (req, res) => {
    const d = z.object({ ...Archivo, tema: z.string().trim().min(3, 'Escriba el tema.').max(200), servicio: z.enum(['', ...SERVICIOS]).default(''), texto: z.string().trim().min(1, 'Escriba el texto.').max(3000),
      textos: z.record(z.string(), z.string().trim().max(3000)).default({}), // el de cada red, si son distintos
      redes: z.array(z.enum(Object.keys(REDES))).min(1, 'Elija al menos una red.'), propuesta: z.number().int().optional() }).parse(req.body);
    const propuesta = d.propuesta ? leerPropuesta(d.propuesta) : null, { fecha: hoy } = ahoraLima(), fecha = propuesta?.fecha > hoy ? propuesta.fecha : hoy;
    if (d.propuesta && propuesta?.estado !== 'propuesta') throw fallo(409, 'Esa propuesta ya no está disponible.');
    const redes = [...new Set(d.redes)], id = reservar({ fecha, origen: 'propia', motor: { nombre: 'equipo' }, propuesta: propuesta?.id });
    let carpeta;
    try {
      carpeta = await crearCarpeta(fecha, id);
      const m = await prepararArchivo(Buffer.from(d.datos, 'base64'), carpeta);
      exigirFormato({ piezas: redes.map((red) => ({ red })) }, m.formato);
      const q = db.prepare('INSERT INTO piezas (publicacion_id, red, texto, editada) VALUES (?, ?, ?, 1)');
      db.exec('BEGIN');
      try {
        for (const red of redes) q.run(id, red, d.textos[red] || d.texto);
        actualizar(id, { estado: 'lista', paso: null, formato: m.formato, tema: d.tema, servicio: d.servicio || (propuesta?.servicio ?? ''), alt: d.alt, carpeta, video: m.formato === 'video' ? { propio: true, segundos: m.segundos } : null,
          verificacion: [{ punto: 'Contenido del equipo', resultado: 'POR CONFIRMAR', confirmado: false, sustento: 'Lo escribió el equipo. La IA no lo investigó ni lo verificó: confirme datos, cifras y fuentes, y que no nombra clientes ni promete resultados.' }, puntoPropio(m, redes)] });
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    } catch (e) { // no queda una publicación a medias
      db.prepare('DELETE FROM publicaciones WHERE id = ?').run(id);
      if (carpeta) fs.rmSync(carpeta, { recursive: true, force: true });
      throw e;
    }
    await exportar(id);
    res.status(201).json({ id });
  });
  app.post('/api/publicaciones/:id/descartar', (req, res) => {
    const { motivo } = z.object({ motivo: z.string().trim().max(500).default('') }).parse(req.body);
    const p = buscar(req.params.id);
    if (p.estado !== 'lista') throw fallo(409, 'Solo se rechaza una publicación lista.');
    sinProgramar(p.piezas);
    if (p.piezas.some((x) => ['publicada', 'publicando', 'incierta'].includes(x.estado))) throw fallo(409, 'No se puede rechazar: ya salió, o pudo salir, en alguna red.');
    actualizar(p.id, { estado: 'descartada', rechazo: motivo });
    res.json({ ok: true });
  });
  app.put('/api/piezas/:id', async (req, res) => {
    const { texto } = z.object({ texto: z.string().trim().min(1, 'El texto está vacío.').max(3000, 'El texto supera los 3000 caracteres.') }).parse(req.body);
    const { x, p } = buscarPieza(req.params.id);
    sinProgramar([x]);
    if (!abierta(x)) throw fallo(409, 'Este texto ya no se puede editar.');
    if (texto !== x.texto) db.prepare('UPDATE piezas SET texto = ?, editada = 1 WHERE id = ?').run(texto, x.id);
    await exportar(p.id);
    res.json(presentar(leerPublicacion(p.id)));
  });
  /** La IA escribe el texto de una red; después una persona debe confirmar que no cambió los datos. */
  const adaptar = async (p, red, guardar) => {
    await exigirIA();
    const clave = `t${p.id}`;
    if (avance(clave)) throw fallo(409, 'Ya se está escribiendo un texto de esta publicación.');
    let texto;
    try { texto = await enTrabajo(clave, () => escribirPara(p, red, { motor })); } catch (e) {
      if (e instanceof Cancelado) throw fallo(409, 'Se canceló. No se cambió ningún texto.');
      console.error(`[texto ${red}]`, e.message); throw fallo(502, explicar(e));
    }
    const ahora = buscar(p.id); // mientras escribía pudo cambiar
    if (ahora.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    guardar(ahora, texto);
    const punto = `Texto de ${REDES[red].nombre} escrito aparte por la IA`;
    actualizar(p.id, { verificacion: [...ahora.verificacion.filter((v) => v.punto !== punto), { punto, red, resultado: 'POR CONFIRMAR', confirmado: false,
      sustento: 'Usa los datos de los textos ya verificados, pero se escribió después de la verificación. Compare fechas, cifras, nombres y condiciones con los demás.' }] });
    await exportar(p.id);
    return presentar(leerPublicacion(p.id));
  };
  // Suma una red a una publicación lista, con un texto propio para esa red.
  app.post('/api/publicaciones/:id/piezas', async (req, res) => {
    const { red } = z.object({ red: z.enum(Object.keys(REDES)) }).parse(req.body), p = buscar(req.params.id);
    if (p.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    if (!admiten([red], p.formato).length) throw fallo(409, `${REDES[red].nombre} solo admite videos.`);
    const libre = (q) => { if (q.piezas.some((x) => x.red === red)) throw fallo(409, `${REDES[red].nombre} ya está en esta publicación.`); };
    libre(p);
    res.status(201).json(await adaptar(p, red, (q, texto) => { libre(q); db.prepare('INSERT INTO piezas (publicacion_id, red, texto) VALUES (?, ?, ?)').run(q.id, red, texto); }));
  });
  app.post('/api/piezas/:id/reescribir', async (req, res) => {
    const { x, p } = buscarPieza(req.params.id);
    sinProgramar([x]);
    if (!abierta(x)) throw fallo(409, 'Este texto ya no se puede cambiar.');
    res.json(await adaptar(p, x.red, (q, texto) => {
      const t = db.prepare(`UPDATE piezas SET texto = ?, editada = 0 WHERE id = ? AND texto = ? AND estado IN ('borrador','error')`).run(texto, x.id, x.texto);
      if (!t.changes) throw fallo(409, 'El texto cambió mientras la IA escribía. Se conserva el suyo.');
    }));
  });
  app.delete('/api/piezas/:id', (req, res) => {
    const { x, p } = buscarPieza(req.params.id);
    sinProgramar([x]);
    if (!abierta(x)) throw fallo(409, 'Ya salió, o pudo salir, en esa red.');
    if (p.piezas.length === 1) throw fallo(409, 'Es la única red. Si no la quiere, rechace la publicación.');
    db.prepare('DELETE FROM piezas WHERE id = ?').run(x.id);
    res.json(presentar(leerPublicacion(p.id)));
  });
  app.post('/api/publicaciones/:id/verificacion/:n', async (req, res) => {
    const { confirmado } = z.object({ confirmado: z.boolean() }).parse(req.body);
    const p = buscar(req.params.id), v = p.verificacion[Number(req.params.n)];
    if (!v || p.estado !== 'lista') throw fallo(404, 'No existe ese punto.');
    if (!confirmado) sinProgramar(p.piezas.filter((x) => !v.red || v.red === x.red));
    v.confirmado = confirmado;
    actualizar(p.id, { verificacion: p.verificacion });
    await exportar(p.id);
    res.json(presentar(leerPublicacion(p.id)));
  });

  /** Por qué una pieza no puede salir tal como está; null si puede. `vista`: huella de lo que la persona aprobó. */
  const impedimento = (p, x, { vista, canal, manual }) => {
    if (vista !== huella(x, p)) return 'El contenido cambió desde que lo revisó. Vuelva a revisarlo.';
    const pend = faltan(p, x);
    if (pend) return pend === 1 ? 'Falta confirmar 1 punto de la verificación.' : `Faltan confirmar ${pend} puntos de la verificación.`;
    const bloqueo = revisarTexto(x.red, x.texto, clientesReservados()).find((a) => a.nivel === 'bloquea');
    if (bloqueo) return bloqueo.texto;
    if (manual) return null;
    if (canal && viaDe(x.red, canal)?.canal !== canal) return 'La cuenta que eligió ya no está disponible. Revísela en Ajustes.';
    return canal || estaConectada(x.red) ? null : `${REDES[x.red].nombre} no está conectada.`;
  };
  const cerrar = (x, estado, via, enlace, error) => db.prepare(`UPDATE piezas SET estado = ?, via = ?, enlace = ?, error = ?, publicada_en = CASE WHEN ? = 'publicada' THEN datetime('now') END WHERE id = ?`)
    .run(estado, via, enlace, error, estado, x.id);
  const contenidoDe = (p, x) => { const v = visualDe(p, x); return { texto: x.texto, alt: v.alt, carpeta: v.carpeta, imagen: v.imagen, formato: v.formato, titulo: p.tema, resumen: v.contenido?.bajada ?? p.imagen?.bajada, fecha: p.fecha }; };
  /** Envía una pieza que ya se tomó (estado 'publicando') y anota cómo terminó. */
  const enviarPieza = async (p, x, canal) => {
    try { cerrar(x, 'publicada', 'red', await publicar(x.red, { ...contenidoDe(p, x), canal }), null); } catch (e) {
      console.error(`[${x.red}]`, e.message);
      if (e.rechazada) return void cerrar(x, 'error', 'red', null, `${REDES[x.red].nombre} no lo publicó: ${e.message}`);
      cerrar(x, 'incierta', 'red', null, e.envio ? e.message : `No se sabe si llegó a publicarse: ${e.message}`);
      if (e.envio) db.prepare('UPDATE piezas SET envio = ? WHERE id = ?').run(e.envio, x.id);
    }
  };

  // Hacia las redes solo sale lo que una persona aprobó: con la huella exacta de lo que vio, ahora o a la hora que eligió.
  app.post('/api/piezas/:id/publicar', async (req, res) => {
    const d = z.object({ huella: z.string(), modo: z.enum(['red', 'manual']), canal: z.string().max(100).optional() }).parse(req.body);
    const { x, p } = buscarPieza(req.params.id);
    sinProgramar([x]);
    if (!abierta(x)) throw fallo(409, 'Esta pieza ya se publicó o se está publicando.');
    const no = impedimento(p, x, { vista: d.huella, canal: d.canal, manual: d.modo === 'manual' });
    if (no) throw fallo(409, no);
    if (d.modo === 'manual') cerrar(x, 'publicada', 'manual', null, null);
    else {
      // Toma exclusiva: dos clics o dos pestañas no publican dos veces.
      const t = db.prepare(`UPDATE piezas SET estado = 'publicando', error = NULL, envio = NULL WHERE id = ? AND estado IN ('borrador','error')`).run(x.id);
      if (!t.changes) throw fallo(409, 'Esta pieza ya se está publicando.');
      await enviarPieza(p, x, d.canal);
    }
    res.json(presentar(leerPublicacion(p.id)));
  });

  // --- Salidas programadas: la persona aprueba antes y Marketa publica a esa hora ---
  const Momento = { fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha no es válida.'), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora no es válida.') };
  const DIAS_MAX = 60, TARDE_MIN = 60;
  /** Fecha y hora de Perú en UTC. */
  const momentoDe = ({ fecha, hora }) => {
    const t = Date.parse(`${fecha}T${hora}:00-05:00`);
    if (Number.isNaN(t)) throw fallo(400, 'La fecha no es válida.');
    if (t <= Date.now()) throw fallo(400, 'Esa hora ya pasó. Elija una posterior.');
    if (t > Date.now() + DIAS_MAX * 864e5) throw fallo(400, `Se puede programar hasta con ${DIAS_MAX} días de anticipación.`);
    return new Date(t).toISOString();
  };
  app.post('/api/publicaciones/:id/programar', (req, res) => {
    const d = z.object({ ...Momento, piezas: z.array(z.object({ id: z.number().int(), huella: z.string(), canal: z.string().max(100).optional() })).min(1, 'Elija al menos una red.') }).parse(req.body);
    const p = buscar(req.params.id), cuando = momentoDe(d);
    if (p.estado !== 'lista') throw fallo(409, 'Esta publicación ya no está vigente.');
    const l = d.piezas.map((y) => {
      const x = p.piezas.find((z2) => z2.id === y.id);
      if (!x) throw fallo(404, 'Esa red ya no está en esta publicación.');
      const no = abierta(x) ? impedimento(p, x, { vista: y.huella, canal: y.canal }) : 'Ya está programada, o ya salió.';
      if (no) throw fallo(409, `${REDES[x.red].nombre}: ${no}`);
      return y;
    });
    // Se guarda la cuenta de ese momento: si después cambia la de Ajustes, sale por donde se aprobó.
    const q = db.prepare(`UPDATE piezas SET estado = 'programada', programada = ?, aprobada = ?, aprobo = ?, canal = ?, error = NULL, envio = NULL WHERE id = ? AND estado IN ('borrador','error')`);
    for (const y of l) q.run(cuando, y.huella, req.yo.nombre || req.yo.usuario, y.canal ?? viaDe(p.piezas.find((x) => x.id === y.id).red)?.canal ?? null, y.id);
    res.json(presentar(leerPublicacion(p.id)));
  });
  app.post('/api/piezas/:id/desprogramar', (req, res) => {
    const { x, p } = buscarPieza(req.params.id);
    if (!db.prepare(`UPDATE piezas SET estado = 'borrador', programada = NULL, aprobada = NULL, aprobo = NULL, canal = NULL WHERE id = ? AND estado = 'programada'`).run(x.id).changes) throw fallo(409, 'Ya no está programada: puede estar saliendo ahora.');
    res.json(presentar(leerPublicacion(p.id)));
  });
  /** Pide a Buffer un aviso en el celular para publicar a mano en un grupo. No cambia el estado de la pieza. */
  app.post('/api/piezas/:id/recordar', async (req, res) => {
    const d = z.object({ ...Momento, huella: z.string(), canal: z.string().max(100) }).parse(req.body), { x, p } = buscarPieza(req.params.id), cuando = momentoDe(d);
    const no = impedimento(p, x, { vista: d.huella, manual: true });
    if (no) throw fallo(409, no);
    if (x.recordatorios.some((r) => r.canal === d.canal && r.cuando === cuando)) throw fallo(409, 'Ese recordatorio ya está pedido.');
    let nombre;
    try { nombre = await recordar(x.red, d.canal, cuando, contenidoDe(p, x)); } catch (e) {
      throw fallo(502, e.rechazada ? `Buffer no creó el recordatorio: ${e.message}` : `No se sabe si Buffer creó el recordatorio. Revíselo en Buffer antes de pedirlo otra vez. ${e.message}`);
    }
    const ahora = JSON.parse(db.prepare('SELECT recordatorios r FROM piezas WHERE id = ?').get(x.id).r);
    db.prepare('UPDATE piezas SET recordatorios = ? WHERE id = ?').run(JSON.stringify([...ahora, { canal: d.canal, nombre, cuando }]), x.id);
    res.json(presentar(leerPublicacion(p.id)));
  });

  // Pregunta una vez a Buffer cómo terminó un envío. Lo pide la persona o, si salió sola, una única vez a los 3 minutos.
  const comprobada = new Map(), porComprobar = new Map();
  const comprobarPieza = async (x) => {
    comprobada.set(x.id, Date.now());
    const cierre = db.prepare(`UPDATE piezas SET estado = ?, enlace = ?, error = ?, publicada_en = CASE WHEN ?1 = 'publicada' THEN datetime('now') END WHERE id = ? AND estado = 'incierta'`);
    try { cierre.run('publicada', await comprobar(x.envio), null, x.id); } catch (e) {
      if (e.fallida) cierre.run('error', null, `${REDES[x.red].nombre} no lo publicó: ${e.message}`, x.id);
      else if (!e.envio) throw fallo(502, `No se pudo comprobar: ${e.message}`);
    }
  };
  app.post('/api/piezas/:id/comprobar', async (req, res) => {
    const { x, p } = buscarPieza(req.params.id);
    if (x.estado !== 'incierta' || !x.envio) throw fallo(409, 'Esta pieza no tiene un envío por comprobar.');
    if (Date.now() - (comprobada.get(x.id) ?? 0) < 30000) throw fallo(429, 'La acaba de comprobar. Espere medio minuto para no gastar consultas de Buffer.');
    porComprobar.delete(x.id);
    await comprobarPieza(x);
    res.json(presentar(leerPublicacion(p.id)));
  });
  app.locals.tareas.programadas = async (ahora = new Date()) => {
    for (const [id, en] of porComprobar) if (ahora >= en) {
      porComprobar.delete(id);
      const x = db.prepare(`SELECT * FROM piezas WHERE id = ? AND estado = 'incierta'`).get(id);
      if (x?.envio) await comprobarPieza(x).catch((e) => console.error(`[${x.red}]`, e.message));
    }
    for (const { id, programada, publicacion_id } of db.prepare(`SELECT id, programada, publicacion_id FROM piezas WHERE estado = 'programada' AND programada <= ? ORDER BY programada, id`).all(ahora.toISOString())) {
      // Toma exclusiva: si alguien la quitó o la cambió hace un instante, no sale.
      if (!db.prepare(`UPDATE piezas SET estado = 'publicando' WHERE id = ? AND estado = 'programada' AND programada = ?`).run(id, programada).changes) continue;
      const p = leerPublicacion(publicacion_id), x = p.piezas.find((y) => y.id === id);
      let no;
      try {
        no = p.estado !== 'lista' ? 'La publicación ya no está vigente.'
          : ahora - new Date(programada) > TARDE_MIN * 6e4 ? 'El servidor estuvo apagado a esa hora. Prográmela de nuevo o publíquela ahora.'
          : impedimento(p, x, { vista: x.aprobada, canal: x.canal ?? undefined });
      } catch (e) { no = `No se pudo leer su imagen o video. ${e.message}`; }
      if (no) cerrar(x, 'error', 'red', null, `No salió a la hora programada. ${no}`);
      else await enviarPieza(p, x, x.canal ?? undefined);
      const y = db.prepare('SELECT estado, envio, error FROM piezas WHERE id = ?').get(id);
      if (y.estado === 'incierta' && y.envio) porComprobar.set(id, new Date(Date.now() + 3 * 6e4));
      anotar(SOLA, { tipo: 'publicacion', accion: y.estado === 'publicada' ? 'Publicó a la hora programada' : y.estado === 'incierta' ? 'Envió a la hora programada, falta confirmar' : 'No pudo publicar a la hora programada',
        detalle: [REDES[x.red].nombre, p.tema, `aprobada por ${x.aprobo}`, y.error].filter(Boolean).join(' · ') });
    }
  };

  // --- Costos ---
  app.get('/api/costos', (req, res) => {
    if (!req.yo.permisos.some((x) => ['ajustes', 'admin'].includes(x))) throw fallo(403, 'Su usuario no tiene permiso para ver los costos.');
    res.json(verCostos());
  });
  app.get('/api/estimacion', (req, res) => res.json({ estimado: estimarPublicacion(Formato.parse(req.query.formato), motor.nombre) }));
  app.get('/api/publicaciones/:id/estimacion', (req, res) => {
    const d = z.object({ red: Red, formato: Formato, instruccion: z.string().max(1000).default('') }).parse(req.query), p = buscar(req.params.id);
    if (!p.piezas.some((x) => x.red === d.red)) throw fallo(404, 'Esa red ya no está en esta publicación.');
    res.json({ estimado: estimarVisual(d.formato, motor.nombre, letrasVisual(p, d)) });
  });
  app.post('/api/piezas/:id/resolver', (req, res) => {
    const { publicada } = z.object({ publicada: z.boolean() }).parse(req.body);
    const { x, p } = buscarPieza(req.params.id);
    if (x.estado !== 'incierta') throw fallo(409, 'Esta pieza no está en duda.');
    db.prepare(`UPDATE piezas SET estado = ?, error = NULL, publicada_en = CASE WHEN ? THEN datetime('now') END WHERE id = ?`).run(publicada ? 'publicada' : 'borrador', publicada ? 1 : 0, x.id);
    res.json(presentar(leerPublicacion(p.id)));
  });
  app.put('/api/ajustes', (req, res) => {
    const a = z.object({ activo: z.boolean(), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora no es válida.'), dias: z.array(z.number().int().min(0).max(6)),
      plan_activo: z.boolean(), plan_dia: z.number().int().min(0).max(6), plan_hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora no es válida.'), eventos_activo: z.boolean(), redes: z.array(z.enum(Object.keys(REDES))).min(1, 'Deje al menos una red.') }).partial().parse(req.body);
    res.json({ ajustes: guardarAjustes(a.redes ? { ...a, redes_elegidas: true } : a), proxima: proxima() });
  });

  // --- Cancelar un trabajo de la IA: plan, eventos, p<publicación> o c<conversación> ---
  app.post('/api/trabajos/:clave/cancelar', async (req, res) => {
    if (!await cancelar(req.params.clave)) throw fallo(409, 'Ese trabajo ya terminó.');
    res.json({ ok: true });
  });

  // --- Plan semanal ---
  app.get('/api/plan', (req, res) => res.json(verPlanes()));
  app.post('/api/plan', async (req, res) => {
    const d = z.object({ indicacion: z.string().trim().max(1000).default(''), siguiente: z.boolean().default(false) }).parse(req.body);
    res.status(202).json({ id: await lanzarPlan('manual', d) });
  });
  const propuestaDe = (req) => leerPropuesta(Number(req.params.id)) ?? (() => { throw fallo(404, 'No existe esa propuesta.'); })();
  app.post('/api/propuestas/:id/generar', async (req, res) => {
    const p = propuestaDe(req);
    if (p.estado !== 'propuesta') throw fallo(409, 'Esa propuesta fue rechazada.');
    res.status(202).json({ id: await lanzar('manual', { propuesta: p }) });
  });
  app.post('/api/propuestas/:id/estado', (req, res) => {
    const d = z.object({ estado: z.enum(['propuesta', 'rechazada']), motivo: z.string().trim().max(500).default('') }).parse(req.body), p = propuestaDe(req);
    db.prepare('UPDATE propuestas SET estado = ?, motivo = ? WHERE id = ?').run(d.estado, d.motivo, p.id);
    res.json({ ok: true });
  });

  // --- Consultas al agente ---
  app.get('/api/consultas', (req, res) => res.json(verConversaciones()));
  app.get('/api/consultas/:n', (req, res) => res.json(verConversacion(Number(req.params.n))));
  app.post('/api/consultas', async (req, res) => {
    const d = z.object({ texto: z.string().trim().min(3, 'Escriba su consulta.').max(2000), conversacion: z.number().int().positive().optional() }).parse(req.body);
    await exigirIA();
    const r = preguntar(d);
    enTrabajo(`c${r.conversacion}`, () => responder(r.id, { motor }));
    res.status(202).json(r);
  });

  // --- Analítica ---
  // Buffer renueva sus métricas una vez al día: se leen al abrir la página si pasó un día, nunca en segundo plano.
  app.get('/api/analitica', async (req, res) => { await medir(24, ['buffer']); res.json(mediciones()); });
  app.post('/api/analitica/actualizar', async (req, res) => { await actualizarTodo(); res.json(mediciones()); });

  // --- Calendario de eventos ---
  const verEventos = () => ({ hoy: ahoraLima().fecha, tarea: verTarea(), eventos: todos() });
  const eventoDe = (req) => todos().find((e) => e.id === Number(req.params.id)) ?? (() => { throw fallo(404, 'No existe ese evento.'); })();
  const sinDuplicar = (e) => { const x = duplicadoDe(e, todos()); if (x) throw fallo(409, `Ya está registrado como "${x.nombre}" (${x.inicio}).`); };
  app.get('/api/eventos', (req, res) => res.json(verEventos()));
  app.post('/api/eventos', (req, res) => { const e = Evento.parse(req.body); sinDuplicar(e); crearEvento(e, 'equipo'); res.status(201).json(verEventos()); });
  app.post('/api/eventos/buscar', async (req, res) => { await lanzarEventos(); res.status(202).json(verEventos()); });
  app.post('/api/eventos/archivo', jsonGrande(8), async (req, res) => {
    const d = z.object({ nombre: z.string().max(260), datos: z.string(), guardar: z.boolean() }).parse(req.body);
    const { eventos, errores } = await leerArchivo(d.nombre, Buffer.from(d.datos, 'base64'));
    if (!d.guardar) { const l = todos(); return res.json({ errores, eventos: eventos.map((e) => ({ ...e, yaEsta: duplicadoDe(e, l)?.nombre ?? null })) }); }
    const cuenta = { nuevo: 0, actualizado: 0, igual: 0 };
    db.exec('BEGIN');
    try { for (const e of eventos) cuenta[consolidar(e, 'archivo').resultado]++; db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    res.json({ cuenta, errores, ...verEventos() });
  });
  app.put('/api/eventos/:id', (req, res) => {
    const x = eventoDe(req), e = Evento.parse({ tipo: x.tipo, hora: x.hora, hora_fin: x.hora_fin, costo: x.costo, ...req.body }); // una pestaña abierta antes de actualizar no manda los datos nuevos
    sinDuplicar({ ...e, id: x.id });
    guardarEvento(x.id, e);
    db.prepare(`UPDATE eventos SET origen = 'equipo' WHERE id = ?`).run(x.id);
    res.json(verEventos());
  });
  app.delete('/api/eventos/:id', (req, res) => { db.prepare('DELETE FROM eventos WHERE id = ?').run(eventoDe(req).id); res.json(verEventos()); });

  // --- Conexiones. Las respuestas nunca incluyen los secretos ---
  const verConexiones = () => {
    const red = acceso.red();
    return { grupos: describir(), buffer: verBuffer(), directus: verDirectus(), pruebas: interno.leer('PRUEBAS') ?? {}, consumo: verConsumo(), acceso: { conClave: acceso.activa(), usuarios: hayUsuarios(), abierta: !esLocal(red.host), puerto: red.puerto, fija: EN_SERVIDOR,
      reiniciar: red.host !== enMarcha.host || red.puerto !== enMarcha.puerto } };
  };
  const grupoDe = (req) => { if (!Object.hasOwn(GRUPOS, req.params.grupo)) throw fallo(404, 'No existe esa conexión.'); return req.params.grupo; };
  // El último resultado se recuerda, para que al volver a entrar se sepa qué está conectado sin gastar otra consulta.
  const anotarPrueba = (g, r) => { const p = { ...interno.leer('PRUEBAS') }; if (r) p[g] = { ok: r.ok, detalle: r.detalle }; else delete p[g]; interno.guardar('PRUEBAS', p); return r; };
  const probarGrupo = async (g) => anotarPrueba(g, await probarSinAnotar(g));
  const probarSinAnotar = async (g) => {
    if (['google', 'meta_ads'].includes(g)) return probarFuente(g);
    if (g !== 'ia') { const r = await probar(g); if (r.ok && g !== 'directus') medir(0, g.startsWith('buffer') ? ['buffer'] : undefined).catch((e) => console.error('[métricas]', e.message)); return r; }
    vistoEn = 0;
    const m = await estadoMotor();
    return { ok: m.listo, detalle: m.listo ? `La IA responde con el modelo ${motor.nombre}.` : m.detalle };
  };
  app.get('/api/conexiones', soloAdmin, (req, res) => res.json(verConexiones()));
  app.put('/api/conexiones/acceso', (req, res) => {
    const d = z.object({ actual: z.string().max(200).default(''), nueva: z.string().max(200).default(''), abierta: z.boolean(),
      puerto: z.number().int().min(1024, 'El puerto va de 1024 a 65535.').max(65535, 'El puerto va de 1024 a 65535.') }).parse(req.body);
    const con = hayUsuarios();
    if (con) exigirClave(req, () => suClave(req.yo.id, d.actual), 403, 'Su contraseña no es correcta.');
    else if (acceso.activa()) exigirClave(req, () => acceso.comprobar(d.actual), 403);
    if (con && d.nueva) throw fallo(409, 'Ahora se entra con usuario y contraseña. Cambie la suya en Mi cuenta.');
    if (d.nueva && d.nueva.length < 10) throw fallo(400, 'La clave nueva necesita 10 caracteres o más.');
    if (d.abierta && !con && !d.nueva && !acceso.segura()) throw fallo(400, 'Para abrir la web a otras PCs defina una clave de 10 caracteres o más.');
    if (d.nueva) { acceso.guardar(d.nueva); sesiones.vaciar(); abrirSesion(req, res, null); } // cierra las demás sesiones
    acceso.guardarRed({ host: d.abierta ? '0.0.0.0' : '127.0.0.1', puerto: d.puerto });
    res.json(verConexiones());
  });
  app.put('/api/conexiones/buffer/cuenta', (req, res) => {
    const { red, id } = z.object({ red: z.string(), id: z.string() }).parse(req.body);
    elegirCanal(red, id);
    res.json(verConexiones());
  });
  app.put('/api/conexiones/directus/destino', async (req, res) => {
    await elegirDestino(z.object({ coleccion: z.string().max(200), estado: z.string().max(200).optional(), fijos: z.record(z.string().max(200), z.string().max(500)).optional(),
      campos: z.object(Object.fromEntries(['titulo', 'texto', 'resumen', 'imagen', 'fecha', 'slug', 'alt'].map((k) => [k, z.string().max(200)]))).optional() }).parse(req.body));
    res.json(verConexiones());
  });
  app.put('/api/conexiones/:grupo', async (req, res) => {
    const g = grupoDe(req);
    guardarGrupo(g, z.record(z.string(), z.string().max(6000)).parse(req.body));
    res.json({ prueba: await probarGrupo(g), ...verConexiones() });
  });
  app.post('/api/conexiones/:grupo/probar', async (req, res) => res.json({ prueba: await probarGrupo(grupoDe(req)), ...verConexiones() }));
  app.delete('/api/conexiones/:grupo', (req, res) => { const g = grupoDe(req); quitarGrupo(g); anotarPrueba(g, null); vistoEn = 0; res.json(verConexiones()); });

  // --- Guía de marca e historial del agente anterior ---
  // --- Versión y actualización ---
  app.get('/api/base', soloAdmin, (req, res) => res.json({ ...verBase(), servidor: EN_SERVIDOR }));
  const Base = z.object({ host: z.string().trim().regex(/^[A-Za-z0-9_.:-]{1,253}$/, 'El servidor no es válido. Escriba solo el nombre o la IP.'), puerto: z.number().int().min(1).max(65535),
    base: z.string().trim().min(1, 'Escriba el nombre de la base.').max(63), usuario: z.string().trim().min(1, 'Escriba el usuario.').max(63), clave: z.string().max(500), ssl: z.enum(['no', 'cifrada', 'comprobada']) });
  app.put('/api/base', (req, res) => {
    if (hayTrabajos() || db.prepare("SELECT 1 FROM piezas WHERE estado = 'publicando'").get()) throw fallo(409, 'Hay un trabajo en marcha. Espere a que termine o cancélelo antes de cambiar de base.');
    const existentes = z.enum(['usar', 'reemplazar']).optional().parse(req.body.existentes);
    try {
      const r = cambiarBase(req.body.tipo === 'incluida' ? null : Base.parse(req.body), existentes);
      if (existentes === 'usar') sesiones.vaciar(); // esa base trae sus propios usuarios
      res.json({ ...r, servidor: EN_SERVIDOR });
    } catch (e) {
      if (e.ocupada) return res.json({ ocupada: e.ocupada });
      throw e instanceof z.ZodError || e.status === 409 ? e : fallo(400, e.message);
    }
  });
  app.get('/api/sistema', (req, res) => res.json({ version: VERSION, boton: conBoton(), servidor: EN_SERVIDOR, cambios: cambiosLocales }));
  app.get('/api/sistema/nuevas', async (req, res) => res.json(await versionesNuevas(fetch, req.query.ahora === '1')));
  app.get('/api/sistema/actualizacion', soloAdmin, (req, res) => res.json({ ...estadoActualizacion(), version: VERSION }));
  app.post('/api/sistema/actualizar', (req, res) => {
    if (!conBoton()) throw fallo(409, 'El botón de actualizar no está activado. En el servidor ejecute: sudo marketa ui-update enable');
    if (['pedida', 'en curso'].includes(estadoActualizacion().estado)) throw fallo(409, 'Ya hay una actualización en curso.');
    if (hayTrabajos()) throw fallo(409, 'La IA está trabajando y la actualización cortaría ese trabajo. Espere a que termine o cancélelo.');
    pedirActualizacion();
    res.json({ ok: true });
  });

  const verMarca = () => { const h = historialImportado(), l = leerHistorial(h); return { marca: guiaDeMarca(), historial: h, temas: l.temas.length, ignoradas: l.ignoradas.slice(0, 5), logo: !!rutaLogo(), reservados: clientesReservados() }; };
  app.get('/api/marca', (req, res) => res.json(verMarca()));
  app.put('/api/marca/logo', (req, res) => {
    const b = Buffer.from(z.object({ datos: z.string().min(1) }).parse(req.body).datos, 'base64');
    if (b.length < 24 || b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw fallo(400, 'El logo no es una imagen PNG.');
    guardarLogo(b);
    res.json(verMarca());
  });
  app.delete('/api/marca/logo', (req, res) => { guardarLogo(null); res.json(verMarca()); });
  app.put('/api/marca/reservados', (req, res) => {
    const { nombres } = z.object({ nombres: z.array(z.string().trim().min(2, 'Cada nombre necesita 2 letras o más.').max(100, 'Un nombre es demasiado largo.')).max(500) }).parse(req.body);
    guardarReservados([...new Set(nombres)]);
    res.json(verMarca());
  });
  app.put('/api/marca/:archivo', (req, res) => {
    const archivo = z.enum(['marca', 'historial']).parse(req.params.archivo);
    const { texto } = z.object({ texto: z.string().max(200000, 'El archivo es demasiado largo.') }).parse(req.body);
    if (archivo === 'marca' && !texto.trim()) throw fallo(400, 'La guía de marca no puede quedar vacía.');
    if (texto.includes('\0')) throw fallo(400, 'El archivo no es de texto.');
    guardarDocumento(archivo, texto);
    res.json(verMarca());
  });

  app.use('/api', (req, res, next) => next(fallo(404, 'No existe esa ruta.')));
  app.get(/^\/[^.]*$/, (req, res) => { res.status(404); pagina(req, res); });
  app.use((e, req, res, next) => {
    const status = e instanceof z.ZodError ? 400 : e.status ?? 500;
    if (status === 500) console.error(e);
    res.status(status).json({ ...(e.cambiar && { cambiar: true }), error: e instanceof z.ZodError ? e.issues[0].message : status === 500 ? 'Error interno. Revise la consola del servidor.' : e.message });
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { host, puerto } = accesoGuardado.red();
  if (!esLocal(host) && !accesoGuardado.segura() && !hayUsuarios()) {
    console.error('Para abrir la web fuera de esta PC cree un usuario o defina una clave de acceso de 10 caracteres o más.');
    process.exit(1);
  }
  recuperarTrasReinicio();
  const motor = crearMotorClaude();
  const app = crearApp({ motor });
  app.listen(puerto, host, (e) => {
    if (e) { console.error(e.message); process.exit(1); }
    console.log(`Marketa en http://${host}:${puerto} · modelo ${motor.nombre}`);
    iniciarProgramador(app.locals.tareas);
  });
}
