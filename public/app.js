import { $, h, sesion, puede, vista, dialogo, avisar, api, intentar, DIAS, fechaLarga, enlace, led, FORMATO, abrirDialogo, cancelar, giro, alTerminar, conBarra, botonCancelar, textoAvance, selectorFormato, PAGINAS, ruta as rutaActual, navegar } from './base.js';
import { EXIGE, pintarArmazon, pintarPendientes } from './armazon.js';
import { pantallaEntrar, pantallaTemporal, verAuditoria, verUsuarios } from './usuarios.js';
import { icono } from './iconos.js';
import { marcaRed, tieneMarca } from './marcas.js';
import { previa } from './previa.js';
import { consumoIA, dinero, listaPartes, notaEstimado, paginaCostos } from './consumo.js';
import { cuandoSale, dialogoProgramar, dialogoRecordar } from './salidas.js';
import { seccionLogo } from './logo.js';
import { abrirVersion } from './version.js';
import { seccionBase } from './base-datos.js';
import { dialogoOtroVisual, dialogoSubir } from './contenido.js';
import { paginaCrear } from './crear.js';
import { verPlan, verConsultas, verEventos, verResultados, evidencias } from './planificacion.js';

const TIPOS = { noticia: 'Noticia', consejo: 'Consejo práctico', caso: 'Caso real' };
const PIEZA = { borrador: ['Por aprobar', 'pend'], programada: ['Programada', 'ok'], publicando: ['Publicando', ''], publicada: ['Publicada', 'ok'], error: ['No salió', 'mal'], incierta: ['Por revisar', 'mal'] };
const PASOS = ['Buscando noticias y eligiendo el tema', 'Escribiendo los textos', 'Verificando fuentes y cifras', 'Diseñando la imagen', 'Produciendo el video'];

let estado, pub, vistaPrevia, red = 'linkedin', reloj, guardando = Promise.resolve();

/** Una publicación abierta desde su dirección es parte del Historial. */
const seccion = (ruta) => (ruta === 'publicaciones' ? 'historial' : ruta);
/** El título de cada página es siempre el nombre de su opción en el menú. */
const titulo = () => {
  const id = seccion(rutaActual().split('/')[0]);
  return ['hoy', 'historial'].includes(id) && puede('editar') ? h('div', { className: 'encabezado' }, h('h1', {}, PAGINAS[id]), h('div', { className: 'acciones' }, h('a', { className: 'boton', href: '/crear' }, icono('agregar'), 'Crear publicación')))
    : h('h1', { className: 'titulo' }, PAGINAS[id]);
};

async function ir() {
  clearTimeout(reloj);
  await guardando.catch(() => {});
  const [ruta, id] = rutaActual().split('/');
  document.title = `${PAGINAS[seccion(ruta)] ?? 'Página no encontrada'} · Marketa`;
  try {
    estado = await api(`estado${ruta === 'hoy' && id ? `?p=${Number(id)}` : ''}`);
    sesion.yo = estado.yo;
    pintarArmazon(estado, seccion(ruta));
    if (EXIGE[ruta] && !puede(...EXIGE[ruta])) return vista.replaceChildren(titulo(), h('p', { className: 'motivo' }, 'Su usuario no tiene permiso para esta página. Pídalo a un administrador.'));
    if (estado.ajustes.redes_elegidas === false && puede('ajustes') && !['usuarios', 'auditoria'].includes(ruta)) return verBienvenida();
    const volver = (ms) => { reloj = setTimeout(ir, ms); };
    if (ruta === 'plan') await verPlan({ estado, volver });
    else if (ruta === 'consultas') await verConsultas({ estado, volver, id: Number(id) || null });
    else if (ruta === 'eventos') await verEventos({ estado, volver });
    else if (ruta === 'resultados') await verResultados({ estado });
    else if (ruta === 'historial') await verHistorial();
    else if (ruta === 'crear') vista.replaceChildren(titulo(), paginaCrear(estado));
    else if (ruta === 'costos') vista.replaceChildren(titulo(), paginaCostos(await api('costos')));
    else if (ruta === 'ajustes') await verAjustes();
    else if (ruta === 'marca') await verMarca();
    else if (ruta === 'usuarios') await verUsuarios({ estado });
    else if (ruta === 'auditoria') await verAuditoria();
    else if (ruta === 'publicaciones') { pub = await api(`publicaciones/${Number(id)}`); verPublicacion(); }
    else if (ruta === 'hoy') verHoy();
    else vista.replaceChildren(h('div', { className: 'vacio' }, h('h1', {}, 'Esta página no existe'), h('p', { className: 'motivo' }, 'Revise la dirección o vuelva al inicio.'), h('div', {}, h('a', { className: 'boton', href: '/hoy' }, 'Ir a Hoy'))));
  } catch (e) { if (!e.silencio) vista.replaceChildren(h('p', { className: 'franja mal' }, e.message)); }
}

/** Los contadores del menú se leen de nuevo tras cada acción y al volver a la pestaña, nunca por reloj. */
let tContar;
const contar = () => { clearTimeout(tContar); tContar = setTimeout(() => { if (!document.hidden && !document.body.classList.contains('sin-sesion')) api('pendientes').then(pintarPendientes, () => {}); }, 200); };
window.addEventListener('cambio', contar);
document.addEventListener('visibilitychange', contar);

function franjaMotor() {
  if (estado.motor.listo) return null;
  return h('div', { className: 'franja' },
    h('p', {}, h('strong', {}, 'La IA no está conectada. '), estado.motor.detalle),
    h('p', {}, 'Mientras tanto no se generan publicaciones nuevas. ', puede('admin') ? h('a', { href: '/ajustes' }, 'Conectarla en Ajustes') : 'Un administrador puede conectarla.'));
}

/** Una casilla por red, con su icono. */
function selectorRedes(marcadas) {
  const l = estado.redes.map((r) => ({ ...r, c: h('input', { type: 'checkbox', checked: marcadas.includes(r.id) }) }));
  return { valores: () => l.filter((x) => x.c.checked).map((x) => x.id),
    nodo: h('div', { className: 'elegir-redes', role: 'group', 'aria-label': 'Redes sociales' }, l.map((x) => h('label', {}, marcaRed(x.id, 20), h('span', {}, x.nombre, { youtube: h('small', {}, 'Solo video'), directus: h('small', {}, 'Artículo de su web') }[x.id]), x.c))) };
}
const guardarRedes = async (s) => {
  if (!s.valores().length) throw new Error('Elija al menos una red.');
  await api('ajustes', 'PUT', { redes: s.valores() });
};

/** Primer ingreso: no se usa nada más hasta elegir las redes. */
function verBienvenida() {
  const s = selectorRedes(estado.ajustes.redes);
  vista.replaceChildren(h('div', { className: 'vacio partida' },
    h('div', {}, h('h1', {}, '¿Qué redes sociales va a usar?'),
    h('p', { className: 'motivo' }, 'Marketa preparará textos y vistas previas solo para las que elija. Puede cambiarlas después en Ajustes.')),
    h('form', { className: 'panel', onsubmit: intentar(async () => { await guardarRedes(s); await ir(); avisar('Redes guardadas'); }) },
      s.nodo, h('p', { className: 'nota' }, 'Cada red lleva su propio texto, así que elegir más redes aumenta el consumo de IA.'),
      h('div', {}, h('button', { className: 'principal' }, 'Continuar')))));
}

const seguir = () => alTerminar(`p${pub.id}`, pub.estado === 'generando', () => avisar(pub.estado === 'error' ? `No se pudo preparar la publicación. ${pub.error}` : 'La publicación está lista para revisar.', pub.estado === 'error'));

function verHoy() {
  pub = estado.hoy;
  if (pub) seguir();
  if (pub?.estado === 'generando') return verAvance();
  if (pub?.estado === 'lista') return verPublicacion();
  const formato = selectorFormato('imagen');
  const indicacion = h('textarea', { id: 'indicacion', rows: 3, maxLength: 1000, placeholder: 'Por ejemplo: algo sobre mantenimiento de bombas' });
  vista.replaceChildren(titulo(), h('div', { className: 'vacio' },
    franjaMotor(),
    pub?.estado === 'cancelada' && h('p', { className: 'franja' }, `La última preparación no terminó. ${pub.error}`),
    pub?.estado === 'error' && h('p', { className: 'franja mal' }, `La última generación falló. ${pub.error}`),
    h('div', { className: 'partida' }, h('div', {}, h('p', { className: 'meta' }, fechaLarga(estado.fecha)),
    h('h2', { className: 'tema' }, pub?.estado === 'descartada' ? 'Rechazó la publicación de hoy' : 'Todavía no hay publicación para hoy'),
    h('p', { className: 'motivo' }, 'La IA busca noticias del sector, elige un tema, escribe los textos, diseña la imagen y verifica las fuentes. Nada se publica sin su confirmación.')),
    puede('ia') && h('form', { className: 'panel', onsubmit: intentar(async () => { await api('generar', 'POST', { indicacion: indicacion.value, formato: formato.value }); await ir(); avisar('Empezó la preparación. Puede seguir usando la web.'); }) },
      puede('ia') && h('label', { className: 'campo' }, h('span', {}, 'Tema o indicación (opcional)'), indicacion),
      puede('ia') && h('label', { className: 'campo' }, h('span', {}, 'Formato'), formato),
      puede('ia') && notaEstimado(formato, (f) => api(`estimacion?formato=${f}`)),
      h('div', { className: 'acciones' }, puede('ia') && h('button', { className: 'principal', disabled: !estado.motor.listo }, 'Generar publicación'))))));
}


/** Con plan puede haber varias publicaciones el mismo día. */
function otrasDeHoy() {
  if (rutaActual().startsWith('publicaciones/') || estado.deHoy.length < 2) return '';
  return h('nav', { className: 'varias', 'aria-label': 'Publicaciones de hoy' }, estado.deHoy.map((p) => h('a', { href: `/hoy/${p.id}`, 'aria-current': p.id === pub.id ? 'true' : null }, p.tema ?? 'En preparación')));
}

function verAvance() {
  const pasos = pub.formato === 'video' ? PASOS : PASOS.slice(0, 4), i = pasos.indexOf(pub.paso);
  vista.replaceChildren(titulo(), otrasDeHoy(), h('div', { className: 'avance partida' },
    h('div', {}, h('p', { className: 'meta' }, fechaLarga(pub.fecha)),
    h('h2', { className: 'tema' }, pub.tema || pub.propuesta?.tema || 'Preparando la publicación de hoy'),
    h('p', { className: 'motivo' }, 'Puede cerrar esta página: el trabajo sigue en el servidor.'),
    h('div', { className: 'acciones' }, botonCancelar(`p${pub.id}`, ir), h('span', { className: 'nota' }, `${textoAvance(pub.avance)} ${pub.costo != null ? `Gastado hasta ahora: US$ ${pub.costo.toFixed(2)}.` : ''}`.trim()))),
    h('ol', { className: 'panel' }, pasos.map((p, n) => h('li', { className: n < i ? 'hecho' : n === i ? 'ahora' : '' }, n === i && giro(), p)))));
  reloj = setTimeout(ir, 4000);
}

const pendientes = () => pub.verificacion.filter((v) => v.resultado !== 'APROBADO' && !v.confirmado).length;

/** Mientras una red está recibiendo la publicación, se le pregunta a Marketa cómo va. No consulta a Buffer. */
function vigilarEnvio() {
  clearTimeout(reloj);
  const enviando = (p) => p.piezas.filter((x) => x.estado === 'publicando').map((x) => x.id).join(), antes = enviando(pub);
  if (!antes) return;
  reloj = setTimeout(async () => {
    await guardando.catch(() => {});
    const n = await api(`publicaciones/${pub.id}`).catch(() => null);
    if (dialogo.open || !n || enviando(n) === antes) return vigilarEnvio();
    pub = n; verPublicacion();
  }, 5000);
}
function verPublicacion() {
  const vigente = pub.estado === 'lista';
  seguir(); vigilarEnvio();
  if (pub.estado === 'generando') return verAvance();
  if (!pub.piezas.length) return vista.replaceChildren(titulo(), h('div', { className: 'vacio' }, h('p', { className: 'meta' }, fechaLarga(pub.fecha)), h('h2', { className: 'tema' }, pub.tema || 'No se completó'), h('p', { className: 'motivo' }, pub.error)));
  if (!pub.piezas.some((x) => x.red === red)) red = pub.piezas[0].red;
  const salio = pub.piezas.some((x) => ['programada', 'publicada', 'publicando', 'incierta'].includes(x.estado));
  vista.replaceChildren(
    titulo(), franjaMotor() ?? '', otrasDeHoy(),
    h('div', { className: 'cabecera' },
      h('div', {},
        h('h2', { className: 'tema' }, pub.tema),
        h('p', { className: 'meta' }, [fechaLarga(pub.fecha), pub.servicio, TIPOS[pub.tipo], FORMATO[pub.formato], pub.origen === 'propia' && 'Contenido del equipo', gastoIA(), { descartada: 'Rechazada', reemplazada: 'Reemplazada por otra versión' }[pub.estado]].filter(Boolean).join(' · ')), pub.motivo && h('p', { className: 'motivo' }, pub.motivo),
        pub.instruccion && h('p', { className: 'motivo' }, h('strong', {}, 'Cambio pedido: '), pub.instruccion),
        pub.rechazo && h('p', { className: 'motivo' }, h('strong', {}, 'Motivo del rechazo: '), pub.rechazo)),
      vigente && !salio && h('div', { className: 'acciones' }, puede('ia') && h('button', { disabled: !estado.motor.listo, onclick: pedirVersion }, icono('actualizar'), 'Pedir otra versión'), puede('aprobar') && h('button', { className: 'sutil', onclick: confirmarDescarte }, 'Rechazar'))),
    h('div', { className: 'mesa' },
      h('div', { className: 'textos' }, h('section', { className: 'panel', id: 'editor', 'aria-label': 'Textos por red' }), h('div', { id: 'verificacion' })),
      h('aside', { className: 'panel lado' },
        h('div', { id: 'cambiar' }),
        h('div', { id: 'previa' }),
        h('div', { className: 'pie', id: 'pie-previa' }))));
  pintarEditor(); pintarPrevia(); pintarVerificacion();
}
function pintarPrevia() {
  const x = pub.piezas.find((p) => p.red === red);
  vistaPrevia = previa(pub, x);
  $('#previa').replaceChildren(vistaPrevia.nodo);
  // Siempre a la vista. Si en esta red ya no se puede cambiar, se dice por qué.
  const no = pub.estado !== 'lista' ? 'Esta publicación ya no está vigente.' : x.estado === 'programada' ? 'Está programada con esta versión. Quite la programación para cambiarla.' : !['borrador', 'error'].includes(x.estado) ? `Ya salió, o pudo salir, en ${x.nombre}: esa imagen ya no se cambia desde aquí.${pub.piezas.some((p) => ['borrador', 'error'].includes(p.estado)) ? ' Elija otra red para cambiar la suya.' : ''}` : '';
  $('#cambiar').replaceChildren(!puede('ia', 'editar') ? '' : h('div', { className: 'cambiar', role: 'group', 'aria-label': `Cambiar la imagen o el video de ${x.nombre}` },
    puede('ia') && h('button', { disabled: !!no || !estado.motor.listo, onclick: conTextoGuardado(dialogoOtroVisual) }, icono('actualizar'), x.visual.formato === 'video' ? 'Generar otro' : 'Generar otra'),
    puede('ia') && x.visual.formato !== 'video' && x.visual.formatos.includes('video') && h('button', { disabled: !!no || !estado.motor.listo, onclick: conTextoGuardado((...a) => dialogoOtroVisual(...a, 'video')) }, icono('video'), 'Generar video'),
    puede('editar') && h('button', { disabled: !!no, onclick: conTextoGuardado(dialogoSubir) }, icono('subir'), 'Subir mi archivo'), no && h('p', { className: 'nota' }, no)));
  $('#pie-previa').replaceChildren(h('p', {}, h('strong', {}, 'Texto alternativo: '), x.visual.alt), descargas(x));
}

/** Guarda antes lo que se estaba escribiendo: la respuesta trae la publicación completa. */
const conTextoGuardado = (abrir) => intentar(async () => {
  await guardando;
  const { id } = pub;
  abrir(pub, pub.piezas.find((p) => p.red === red), async (nueva) => { if (pub?.id === id && $('#editor')) { pub = nueva; verPublicacion(); } });
});
const gastoIA = () => pub.costo != null && `IA: US$ ${pub.costo.toFixed(2)}`;

const descargas = (x) => h('div', { className: 'acciones' }, x.visual.formato === 'video' && h('a', { className: 'boton', href: `/video/${pub.id}?red=${x.red}&descargar` }, icono('descargar'), 'Descargar video'),
  h('a', { className: 'boton', href: `/imagen/${pub.id}?red=${x.red}&descargar` }, icono('descargar'), 'Descargar imagen'));

function pedirVersion() {
  const que = h('textarea', { rows: 4, required: true, minLength: 5, maxLength: 1000, placeholder: 'Por ejemplo: enfóquelo en agroexportadoras y quite el tercer consejo' });
  const investigar = h('input', { type: 'checkbox', checked: !pub.puedeReusar, disabled: !pub.puedeReusar }), formato = selectorFormato(pub.formato);
  abrirDialogo('Pedir otra versión', h('form', { className: 'formulario', onsubmit: intentar(async () => {
    const { id } = await api(`publicaciones/${pub.id}/version`, 'POST', { instruccion: que.value, investigar: investigar.checked, formato: formato.value });
    dialogo.close(); navegar(`/publicaciones/${id}`); avisar('Empezó la nueva versión.');
  }) },
    h('label', { className: 'campo' }, h('span', {}, '¿Qué debe cambiar?'), que),
    h('label', { className: 'campo' }, h('span', {}, 'Formato'), formato),
    h('label', { className: 'check' }, investigar, 'Investigar de nuevo antes de escribir'), notaEstimado(formato, (f) => api(`estimacion?formato=${f}`)),
    h('p', { className: 'nota' }, pub.puedeReusar ? 'Si no la marca, usa las mismas fuentes. La versión actual se conserva en el historial.' : 'Esta publicación no guardó su investigación, así que se investiga de nuevo. La versión actual se conserva en el historial.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Generar otra versión'), cancelar())));
}

/** La cuenta elegida para esta publicación; si no se tocó, la de Ajustes. */
const elegidas = new Map();
function salidaDe(x) {
  const c = x.cuentas.find((y) => y.id === (elegidas.get(x.id) ?? x.salida?.canal));
  return c ? { conectada: true, canal: c.id, cuenta: c.nombre } : { conectada: x.conectada, canal: x.salida?.canal, cuenta: x.salida?.cuenta };
}
const destinoDirectus = (x) => `la colección «${x.salida.cuenta}»${x.salida.estado ? `, con estado «${x.salida.estado}»` : ''}`;
/** Por dónde saldrá: Buffer, la conexión directa con la red, Directus, o a mano. */
function porDonde(x, fija = false) {
  if (x.salida?.via === 'directus') return h('p', { className: 'por-donde' }, led('ok'), marcaRed('directus', 16), h('span', {}, h('strong', {}, 'Conectada con Directus'), `, ${destinoDirectus(x)}`));
  if (x.cuentas.length && !fija) {
    const s = salidaDe(x);
    return h('label', { className: 'por-donde' }, led(s.conectada ? 'ok' : 'pend'), marcaRed('buffer', 16), h('strong', {}, 'Sale en'),
      h('select', { onchange: (ev) => { elegidas.set(x.id, ev.target.value); pintarEditor(); } }, !s.conectada && h('option', { value: '' }, 'Elija una cuenta'),
        x.cuentas.map((c) => h('option', { value: c.id, selected: c.id === s.canal }, `${c.nombre}${c.detalle ? ` (${c.detalle})` : ''}, ${c.buffer}`))));
  }
  if (x.salida?.via === 'buffer' || x.cuentas.length) {
    const s = salidaDe(x), de = x.cuentas.find((c) => c.id === s.canal)?.buffer ?? 'Buffer';
    return h('p', { className: 'por-donde' }, led('ok'), marcaRed('buffer', 16), h('span', {}, h('strong', {}, `Conectada con ${de}`), `, cuenta «${s.cuenta}»`));
  }
  if (x.conectada) return h('p', { className: 'por-donde' }, led('ok'), marcaRed(x.red, 16), h('span', {}, h('strong', {}, 'Conexión directa'), ` con ${x.nombre}, sin pasar por Buffer`));
  return h('p', { className: 'por-donde' }, led(), marcaRed(x.red, 16), h('span', {}, h('strong', {}, 'Sin conectar'), ', se publica a mano. ', puede('admin') && h('a', { href: '/ajustes' }, 'Conectar en Ajustes')));
}

const cuentaDe = (x) => { const c = x.cuentas.find((y) => y.id === x.canal)?.nombre ?? (x.salida?.canal === x.canal && x.salida?.cuenta); return c ? `, en «${c}»` : ''; };
/** La IA escribe el texto de una red. Mientras tanto se puede cancelar. */
async function escribir(nombre, pedido) {
  const id = pub.id, trabajando = h('div', { className: 'formulario' },
    h('p', { className: 'escribiendo', role: 'status' }, giro(), `La IA está escribiendo con el tono de ${nombre}. Suele tardar menos de un minuto.`),
    h('div', { className: 'acciones' }, botonCancelar(`t${id}`, async () => {})));
  abrirDialogo(`Texto para ${nombre}`, trabajando);
  try {
    const nueva = await pedido();
    if (pub?.id !== id) return false;
    pub = nueva; return true;
  } catch (e) { if (/^Se canceló/.test(e.message)) return false; throw e; } finally { if (trabajando.isConnected) dialogo.close(); }
}

function pintarEditor() {
  const x = pub.piezas.find((p) => p.red === red), abierta = pub.estado === 'lista' && ['borrador', 'error'].includes(x.estado), editable = abierta && puede('editar'), n = x.pendientes;
  const area = h('textarea', { value: x.texto, readOnly: !editable, maxLength: 3000, 'aria-label': `Texto para ${x.nombre}`, spellcheck: true });
  const guardado = h('span', {}, x.editada ? pub.origen === 'propia' ? 'Texto del equipo' : 'Editado por una persona después de la verificación' : 'Texto de la IA, sin cambios');
  const avisos = h('ul', { className: 'avisos' });
  const pintarAvisos = (p) => avisos.replaceChildren(...p.avisos.map((a) => h('li', { className: a.nivel }, a.texto)));
  const reescribir = intentar(async () => {
    if (!confirm(`¿Escribir de nuevo el texto de ${x.nombre} con el tono de esa red? Reemplaza el actual y usa IA. Los demás no cambian.`)) return;
    await guardar();
    if (await escribir(x.nombre, () => api(`piezas/${x.id}/reescribir`, 'POST'))) { verPublicacion(); avisar(`Texto de ${x.nombre} listo. Revíselo y confirme sus datos en la verificación.`); }
  });
  const copia = x.avisos.some((a) => a.repetido), s = salidaDe(x);
  pintarAvisos(x);
  let t, sucio = false;
  const guardar = () => {
    clearTimeout(t);
    if (!sucio) return guardando;
    sucio = false;
    const texto = area.value;
    guardando = guardando.catch(() => {}).then(async () => {
      try {
        pub = await api(`piezas/${x.id}`, 'PUT', { texto });
        guardado.textContent = 'Guardado'; pintarAvisos(pub.piezas.find((p) => p.id === x.id));
      } catch (e) { sucio = true; guardado.textContent = `Sin guardar. ${e.message}`; throw e; }
    });
    return guardando;
  };
  area.addEventListener('input', () => { sucio = true; vistaPrevia.escribir(area.value); guardado.textContent = 'Guardando…'; clearTimeout(t); t = setTimeout(() => guardar().catch(() => {}), 700); });
  area.addEventListener('blur', () => guardar().catch(() => {}));

  const alCambiar = async (nueva) => { if (pub?.id === nueva.id && $('#editor')) { pub = nueva; verPublicacion(); } };
  const programar = intentar(async () => { await guardar(); dialogoProgramar(pub, x.red, salidaDe, alCambiar); });
  const recordar = puede('publicar') && pub.estado === 'lista' && x.grupos.length > 0 && h('button', { disabled: n > 0, onclick: intentar(async () => { await guardar(); dialogoRecordar(pub, pub.piezas.find((p) => p.id === x.id), alCambiar); }) }, icono('reloj'), 'Recordar en un grupo');
  const acciones = abierta
    ? [puede('publicar') && h('button', { className: 'principal', disabled: n > 0, onclick: intentar(async () => { await guardar(); confirmarPublicacion(x.id); }) }, s.conectada ? `Publicar en ${x.nombre}` : `Preparar para ${x.nombre}`),
      puede('publicar') && s.conectada && h('button', { disabled: n > 0, onclick: programar }, icono('reloj'), 'Programar'), recordar,
      h('button', { onclick: intentar(async () => { await navigator.clipboard.writeText(area.value); avisar('Texto copiado'); }) }, icono('copiar'), 'Copiar texto'),
      puede('ia') && h('button', { className: copia ? 'principal' : '', disabled: !estado.motor.listo, onclick: reescribir }, icono('actualizar'), `Reescribir para ${x.nombre}`),
      puede('editar') && pub.piezas.length > 1 && h('button', { className: 'sutil', onclick: intentar(async () => {
        if (!confirm(`¿Quitar ${x.nombre} de esta publicación? Se borra su texto.`)) return;
        await guardar(); pub = await api(`piezas/${x.id}`, 'DELETE'); red = pub.piezas[0].red; verPublicacion(); avisar(`${x.nombre} se quitó de esta publicación`);
      }) }, 'Quitar red'),
      !puede('publicar') && h('span', { className: 'nota' }, 'La publica alguien con ese permiso.'),
      n > 0 && h('span', { className: 'nota' }, n === 1 ? 'Falta confirmar 1 punto de la verificación.' : `Faltan confirmar ${n} puntos de la verificación.`)]
    : x.estado === 'programada' ? [h('p', { className: 'sale' }, icono('reloj'), h('span', {}, h('strong', {}, `Sale sola: ${cuandoSale(x.programada)}`), `Hora de Perú${cuentaDe(x)}. La aprobó ${x.aprobo}.`)),
      puede('publicar') && h('button', { onclick: intentar(async () => { pub = await api(`piezas/${x.id}/desprogramar`, 'POST'); verPublicacion(); avisar(`Ya no saldrá sola en ${x.nombre}.`); }) }, 'Quitar programación'), recordar]
    : [recordar, x.enlace && h('a', { className: 'boton', href: x.enlace, target: '_blank', rel: 'noopener' }, icono('abrir'), `Ver en ${x.nombre}`),
      x.estado === 'publicando' && h('p', { className: 'nota' }, giro(), ` Enviando a ${x.nombre}. Puede tardar unos minutos; esta página se actualiza sola.`),
      x.estado === 'publicada' && h('span', { className: 'nota' }, x.via === 'manual' ? 'La publicó una persona a mano.' : 'Publicada desde esta web.')];

  $('#editor').replaceChildren(
    h('div', { className: 'redes', role: 'tablist' }, pub.piezas.map((p) => h('button', { role: 'tab', 'aria-selected': String(p.red === red),
      onclick: intentar(async () => { await guardar(); red = p.red; pintarEditor(); pintarPrevia(); }) }, led(PIEZA[p.estado][1]), p.nombre, h('small', {}, p.estado === 'programada' ? cuandoSale(p.programada) : PIEZA[p.estado][0]))),
      puede('ia') && pub.redesLibres.length > 0 && h('select', { 'aria-label': 'Agregar otra red', disabled: !estado.motor.listo, onchange: intentar(async (ev) => {
        const nueva = ev.target.value; ev.target.value = '';
        await guardar();
        const { nombre } = pub.redesLibres.find((r) => r.id === nueva);
        if (await escribir(nombre, () => api(`publicaciones/${pub.id}/piezas`, 'POST', { red: nueva }))) { red = nueva; verPublicacion(); avisar(`${nombre} se agregó con su propio texto. Revíselo antes de publicar.`); }
      }) }, h('option', { value: '' }, 'Agregar red'), pub.redesLibres.map((r) => h('option', { value: r.id }, r.nombre)))),
    h('div', { className: 'editor' },
      x.error && h('div', { className: 'franja mal' }, h('p', {}, x.error),
        x.estado === 'incierta' && puede('publicar') && h('div', { className: 'acciones' },
          x.envio && h('button', { className: 'principal', onclick: intentar(async () => {
            pub = await api(`piezas/${x.id}/comprobar`, 'POST'); verPublicacion();
            const y = pub.piezas.find((p) => p.id === x.id);
            avisar({ publicada: `Confirmado: salió en ${y.nombre}.`, incierta: 'Buffer todavía la está enviando. Pruebe otra vez en un minuto.' }[y.estado] ?? y.error, y.estado === 'error');
          }) }, 'Comprobar'),
          h('a', { className: 'boton', href: x.abrir, target: '_blank', rel: 'noopener' }, `Abrir ${x.nombre}`),
          h('button', { onclick: resolver(x, true) }, 'Sí se publicó'), h('button', { onclick: resolver(x, false) }, 'No se publicó'))),
      area, h('div', { className: 'estado-texto' }, guardado), avisos, abierta && porDonde(x), h('div', { className: 'acciones' }, acciones),
      x.recordatorios.length > 0 && h('p', { className: 'nota' }, `Recordatorios pedidos a Buffer: ${x.recordatorios.map((r) => `${r.nombre}, ${cuandoSale(r.cuando)}`).join('; ')}.`)));
}
const resolver = (x, publicada) => intentar(async () => { pub = await api(`piezas/${x.id}/resolver`, 'POST', { publicada }); verPublicacion(); avisar(publicada ? 'Marcada como publicada.' : 'Lista para volver a publicarla.'); });

function pintarVerificacion() {
  const n = pendientes(), vigente = pub.estado === 'lista';
  $('#verificacion').replaceChildren(
    pub.propuesta ? h('section', { className: 'seccion' }, h('h2', {}, 'Por qué se propuso'), h('p', { className: 'motivo' }, pub.propuesta.justificacion), evidencias(pub.propuesta.evidencias)) : '',
    h('section', { className: 'seccion' }, h('h2', {}, 'Verificación'),
      h('p', { className: 'meta' }, n ? 'Revise lo que quedó por confirmar. Sin eso no se puede publicar.' : 'Todo está comprobado o confirmado.'),
      h('ul', { className: 'panel puntos' }, pub.verificacion.map((v, i) => h('li', {},
        h('span', { className: 'res' }, led(v.resultado === 'APROBADO' || v.confirmado ? 'ok' : v.resultado === 'FALLA' ? 'mal' : 'pend'), v.confirmado ? 'Confirmado' : { APROBADO: 'Aprobado', FALLA: 'Falla' }[v.resultado] ?? 'Por confirmar'),
        h('div', {}, h('strong', {}, v.punto), h('p', {}, v.sustento),
          v.resultado !== 'APROBADO' && vigente && h('label', {}, h('input', { type: 'checkbox', checked: v.confirmado, disabled: !puede('aprobar'),
            onchange: intentar(async (ev) => {
              const c = ev.target;
              try { pub = await api(`publicaciones/${pub.id}/verificacion/${i}`, 'POST', { confirmado: c.checked }); } catch (e) { c.checked = !c.checked; throw e; }
              pintarEditor(); pintarVerificacion();
            }) }), 'Lo revisé y lo confirmo')))))),
    pub.gasto?.costo > 0 ? h('section', { className: 'seccion' }, h('h2', {}, 'Costo de la IA'), h('p', { className: 'meta' }, `${dinero(pub.gasto.costo)} en total${pub.gasto.sinPrecio ? ', sin contar un modelo sin tarifa registrada' : ''}. Estimado con las tarifas públicas.`), h('div', { className: 'panel' }, listaPartes(pub.gasto.partes))) : '',
    !pub.fuentes.length ? '' : h('section', { className: 'seccion' }, h('h2', {}, 'Fuentes'), h('p', { className: 'meta' }, 'Páginas leídas para preparar esta publicación.'),
      h('ul', { className: 'panel fuentes' }, pub.fuentes.map((f) => h('li', {},
        /^https?:\/\//.test(f.url) ? h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, f.titulo || f.url) : f.titulo, ' ',
        h('span', {}, [f.medio, f.fecha, f.oficial && 'fuente oficial'].filter(Boolean).join(' · ')))))));
}

function confirmarPublicacion(id) {
  const x = pub.piezas.find((p) => p.id === id), s = salidaDe(x), web = x.red === 'directus', listo = s.conectada;
  const enviar = (modo) => intentar(async () => {
    if (modo === 'red') $('.conf-acciones').append(h('p', { className: 'nota', role: 'status' }, `Enviando a ${x.nombre} y esperando su respuesta. Puede tardar unos minutos; no cierre esta página.`));
    try { pub = await api(`piezas/${x.id}/publicar`, 'POST', { huella: x.huella, modo, ...(modo === 'red' && s.canal && { canal: s.canal }) }); } catch (e) {
      pub = await api(`publicaciones/${pub.id}`).catch(() => pub); verPublicacion(); // pudo salir aunque se cortara la respuesta
      throw e;
    } finally { dialogo.close(); }
    verPublicacion();
    const y = pub.piezas.find((p) => p.id === id);
    avisar(y.estado === 'publicada' ? (modo === 'red' ? web ? 'Artículo creado en Directus.' : `Publicado en ${y.nombre}.` : 'Marcada como publicada.') : y.error, y.estado !== 'publicada');
  });
  const titulo = h('h2', { id: 'dt' }, listo ? web ? '¿Enviar a Directus ahora?' : `¿Publicar en ${x.nombre} ahora?` : `Publicar a mano en ${x.nombre}`);
  dialogo.setAttribute('aria-labelledby', 'dt');
  dialogo.replaceChildren(h('div', { className: 'conf' },
    h('div', { className: 'conf-previa', tabIndex: 0 }, previa(pub, x, { completa: true }).nodo),
    h('div', { className: 'conf-titulo', tabIndex: -1, autofocus: true }, titulo,
      listo && web ? h('p', { className: 'meta' }, `Se creará un artículo en ${destinoDirectus(x)}. ${x.salida.estado ? 'Ese estado decide si ya se ve en su web.' : 'Esa colección no tiene estado: puede verse en su web de inmediato.'}`)
        : listo ? h('p', { className: 'meta' }, `Saldrá en ${s.cuenta ? `la cuenta «${s.cuenta}»` : 'la página de DRAGO'}, visible para todos, con este mismo texto y ${x.visual.formato === 'video' ? 'video' : 'imagen'}.`)
        : h('p', { className: 'meta' }, `${x.nombre} no está conectada. Puede conectarla en Ajustes, o copie el texto, descargue ${x.visual.formato === 'video' ? 'el video' : 'la imagen'} y publíquelo usted.`),
      listo && porDonde(x, true)),
    h('div', { className: 'conf-acciones' },
      !listo && h('div', { className: 'acciones' },
        h('button', { onclick: intentar(async () => { await navigator.clipboard.writeText(x.texto); avisar('Texto copiado'); }) }, icono('copiar'), 'Copiar texto'),
        descargas(x),
        h('a', { className: 'boton', href: x.abrir, target: '_blank', rel: 'noopener' }, icono('abrir'), `Abrir ${x.nombre}`)),
      h('div', { className: 'acciones' },
        h('button', { className: 'principal', onclick: enviar(listo ? 'red' : 'manual') }, listo ? web ? 'Sí, enviar' : 'Sí, publicar' : 'Ya la publiqué'),
        h('button', { onclick: () => dialogo.close() }, 'Cancelar')))));
  dialogo.showModal();
}

function confirmarDescarte() {
  const motivo = h('textarea', { rows: 3, maxLength: 500, placeholder: 'Por ejemplo: ya hablamos de bombas este mes' });
  abrirDialogo('¿Rechazar esta publicación?', h('form', { className: 'formulario', onsubmit: intentar(async () => {
    await api(`publicaciones/${pub.id}/descartar`, 'POST', { motivo: motivo.value }); dialogo.close();
    if (rutaActual() === 'hoy') await ir(); else navegar('/hoy');
    avisar('Publicación rechazada');
  }) },
    h('label', { className: 'campo' }, h('span', {}, 'Motivo (opcional)'), motivo),
    h('p', { className: 'nota' }, 'La IA tendrá en cuenta el motivo en las siguientes propuestas. La publicación queda en el historial.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Rechazar'), cancelar())));
}

async function verHistorial() {
  const l = await api('publicaciones');
  const E = { generando: 'Generando', error: 'Falló', descartada: 'Rechazada', reemplazada: 'Reemplazada', cancelada: 'Cancelada' };
  vista.replaceChildren(titulo(),
    l.length ? h('div', { className: 'panel' }, h('table', { className: 'tabla' },
      h('thead', {}, h('tr', {}, ['Fecha', 'Tema', 'Servicio', 'Estado'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, l.map((p) => h('tr', {}, h('td', { className: 'fecha' }, p.fecha.split('-').reverse().join('/')),
        h('td', {}, h('a', { href: `/publicaciones/${p.id}` }, p.tema || 'Sin tema')), h('td', {}, p.servicio ?? ''),
        h('td', {}, E[p.estado] ?? h('div', { className: 'estados' }, p.piezas.map((x) => h('span', { className: 'pildora' }, led(PIEZA[x.estado][1]), `${x.nombre}: ${x.estado === 'programada' ? cuandoSale(x.programada) : PIEZA[x.estado][0].toLowerCase()}`)))))))))
      : h('p', { className: 'motivo' }, 'Aquí quedarán todas las publicaciones, también las rechazadas.'));
}

async function verAjustes() {
  const a = estado.ajustes, admin = puede('admin'), [conexiones, base] = admin ? await Promise.all([api('conexiones'), api('base')]) : [];
  const planActivo = h('input', { type: 'checkbox', checked: a.plan_activo }), planHora = h('input', { type: 'time', value: a.plan_hora, required: true }), eventosActivo = h('input', { type: 'checkbox', checked: a.eventos_activo });
  const planDia = h('select', {}, [1, 2, 3, 4, 5, 6, 0].map((d) => h('option', { value: d, selected: d === a.plan_dia }, DIAS[d][0].toUpperCase() + DIAS[d].slice(1))));
  const activo = h('input', { type: 'checkbox', checked: a.activo }), hora = h('input', { type: 'time', value: a.hora, required: true });
  const dias = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ d, c: h('input', { type: 'checkbox', checked: a.dias.includes(d) }) }));
  const redes = selectorRedes(a.redes);
  vista.replaceChildren(titulo(), h('div', { className: `ajustes en-ajustes${admin ? '' : ' sin-conexiones'}` },
    h('section', {}, h('h2', {}, 'Redes sociales'),
      h('p', { className: 'meta bajo' }, 'Marketa prepara contenido solo para las marcadas. Lo ya preparado no se borra.'),
      h('form', { className: 'panel', onsubmit: intentar(async () => { await guardarRedes(redes); await ir(); avisar('Redes guardadas'); }) },
        redes.nodo, h('div', {}, h('button', { className: 'principal' }, 'Guardar redes')))),
    h('section', {}, h('h2', { className: 'titulo' }, 'Trabajo automático'),
      h('form', { className: 'panel', onsubmit: intentar(async () => {
        await api('ajustes', 'PUT', { activo: activo.checked, hora: hora.value, dias: dias.filter((x) => x.c.checked).map((x) => x.d),
          plan_activo: planActivo.checked, plan_dia: Number(planDia.value), plan_hora: planHora.value, eventos_activo: eventosActivo.checked });
        await ir(); avisar('Ajustes guardados');
      }) },
        h('div', { className: 'grupo' }, h('label', { className: 'check' }, planActivo, 'Preparar el plan de la semana'),
        h('div', { className: 'dos' }, h('label', { className: 'campo' }, h('span', {}, 'Día del plan'), planDia), h('label', { className: 'campo' }, h('span', {}, 'Hora del plan'), planHora))),
        h('div', { className: 'grupo' }, h('label', { className: 'check' }, eventosActivo, 'Buscar eventos en internet cada semana')),
        h('div', { className: 'grupo' }, h('label', { className: 'check' }, activo, 'Preparar las publicaciones de cada día'),
        h('label', { className: 'campo corto' }, h('span', {}, 'Hora de las publicaciones'), hora),
        h('fieldset', {}, h('legend', {}, 'Días'), h('div', { className: 'dias' }, dias.map((x) => h('label', { className: 'check' }, x.c, DIAS[x.d][0].toUpperCase() + DIAS[x.d].slice(1)))))),
        h('p', { className: 'nota' }, 'Las horas son de Perú. Cada día se preparan las propuestas del plan; si no hay plan, una publicación general. Nada se publica sin que una persona lo apruebe antes. Si el servidor estaba apagado, el trabajo del día se hace al encenderlo.'),
        h('div', {}, h('button', { className: 'principal' }, 'Guardar')))),
    admin && h('section', { id: 'acceso' }, seccionAcceso(conexiones.acceso)),
    admin && h('div', { className: 'columna' }, h('section', { id: 'conexiones' }, seccionConexiones(conexiones)),
    base && seccionBase(base),
    h('section', { id: 'version' }, h('h2', {}, 'Versión'), h('p', { className: 'meta bajo' }, 'Qué trae cada versión y si hay una más nueva.'), h('div', { className: 'panel' }, h('button', { type: 'button', onclick: abrirVersion }, icono('actualizar'), 'Ver versión y actualizar'))))));
}

const CONEXIONES = [
  { id: 'ia', nombre: 'IA (Claude)', ayuda: () => ['Cree una clave en ', enlace('Claude Console', 'https://platform.claude.com'), '. El uso se cobra por consumo en esa cuenta.'],
    campos: [['ANTHROPIC_API_KEY', 'Clave de API'], ['MODELO', 'Modelo', { 'claude-opus-5-6': 'Claude Opus 5.6, mayor calidad', 'claude-sonnet-5-6': 'Claude Sonnet 5.6, más económico' }]] },
  { id: 'buffer', nombre: 'Buffer: publicar con un clic', ayuda: () => ['Buffer usa la sesión que ya tiene abierta en el navegador para autorizar cada red. Esta web nunca ve sus contraseñas.'],
    pasos: () => [['Entre a ', enlace('Buffer, Canales', 'https://publish.buffer.com/channels'), ' y conecte sus redes. Use el mismo navegador donde ya inició sesión.'],
      ['En ', enlace('Buffer, API', 'https://publish.buffer.com/settings/api'), ' cree una clave con todos los permisos de publicaciones, cuentas y archivos.'], ['Péguela aquí y pulse Guardar y probar.']],
    campos: [['BUFFER_CLAVE', 'Clave de API de Buffer']] },
  { id: 'buffer2', nombre: 'Buffer 2: su segunda cuenta', ayuda: () => ['Opcional. Tiene su propia clave, su propia cuota y sus propias redes. Lo que ya sale por la primera cuenta no cambia.'],
    pasos: () => [['Entre a ', enlace('Buffer', 'https://publish.buffer.com/settings/api'), ' con su segunda cuenta. Use una ventana de incógnito para no cerrar la primera.'],
      ['Conecte allí sus redes y cree una clave con todos los permisos de publicaciones, cuentas y archivos.'], ['Péguela aquí y pulse Guardar y probar.']],
    campos: [['BUFFER_CLAVE_2', 'Clave de API de la segunda cuenta']] },
  { id: 'directus', nombre: 'Directus: artículos de su web', ayuda: () => ['Crea un artículo con su imagen en el Directus de su servidor, siempre con su confirmación. No cambia ni borra lo que ya existe.'],
    pasos: () => [['En Directus cree un usuario para Marketa con permiso de lectura y creación en la colección de artículos, y en los archivos (directus_files).'],
      ['Abra ese usuario, genere su token estático en el campo Token, cópielo y guarde. ', enlace('Guía de Directus', 'https://directus.com/docs/guides/connect/authentication')], ['Escriba aquí la dirección y el token, y pulse Guardar y probar.']],
    campos: [['DIRECTUS_URL', 'Dirección de Directus, por ejemplo https://directus.drago.pe'], ['DIRECTUS_TOKEN', 'Token estático']] },
  { id: 'facebook', nombre: 'Facebook directo', ayuda: () => ['Necesita un token de página, no de usuario, con los permisos pages_manage_posts, pages_read_engagement y pages_show_list, y read_insights para leer resultados. Se obtiene en ', enlace('Meta for Developers', 'https://developers.facebook.com/tools/explorer/'), '.'],
    campos: [['FACEBOOK_PAGINA_ID', 'Identificador de la página'], ['FACEBOOK_PAGINA_TOKEN', 'Token de página']] },
  { id: 'instagram', nombre: 'Instagram directo', ayuda: () => ['Usa el token de Facebook, que además necesita instagram_basic e instagram_content_publish, y instagram_manage_insights para leer resultados. La cuenta debe ser profesional y estar vinculada a la página.'],
    campos: [['INSTAGRAM_CUENTA_ID', 'Identificador de la cuenta']] },
  { id: 'linkedin', nombre: 'LinkedIn directo', ayuda: () => ['Para publicar, el token necesita w_organization_social; para leer resultados, r_organization_social y rw_organization_admin. LinkedIn debe aprobar antes su aplicación en ', enlace('LinkedIn Developers', 'https://www.linkedin.com/developers/apps'), '.'],
    campos: [['LINKEDIN_ORGANIZACION_ID', 'Identificador de la empresa'], ['LINKEDIN_TOKEN', 'Token de acceso'], ['LINKEDIN_VERSION', 'Versión de la API']] },
  { id: 'google', nombre: 'Google Analytics y búsquedas', ayuda: () => ['En ', enlace('Google Cloud', 'https://console.cloud.google.com/iam-admin/serviceaccounts'), ' cree una cuenta de servicio con clave JSON y active Google Analytics Data API y Search Console API. Luego agregue el correo de esa cuenta como lector en Analytics y en Search Console.'],
    campos: [['GA_PROPIEDAD_ID', 'Identificador de la propiedad de Analytics'], ['GOOGLE_CUENTA_SERVICIO', 'Contenido del archivo JSON', 'largo'], ['SEARCH_CONSOLE_SITIO', 'Sitio en Search Console (opcional)']] },
  { id: 'meta_ads', nombre: 'Anuncios de Meta', ayuda: () => ['Solo para leer resultados de campañas. El token necesita ads_read sobre la cuenta publicitaria. Esta web no crea campañas ni gasta.'],
    campos: [['META_ADS_CUENTA_ID', 'Identificador de la cuenta, sin "act_"'], ['META_ADS_TOKEN', 'Token de acceso']] },
];
const pruebas = {}; // último resultado de cada conexión, mientras la página siga abierta

function seccionConexiones(c, abierta) {
  const insegura = !isSecureContext;
  const anunciar = (r, si) => avisar(r.prueba ? r.prueba.detalle : si, r.prueba?.ok === false);
  const repintar = (g) => (r) => { if (r.prueba) pruebas[g] = r.prueba; else delete pruebas[g]; $('#conexiones').replaceChildren(...seccionConexiones(r, g)); };
  // Solo las redes elegidas, o las que ya tienen datos. Instagram usa el token de Facebook.
  const usa = estado.ajustes.redes, visibles = CONEXIONES.filter(({ id }) => id === 'directus' || !estado.redes.some((r) => r.id === id) || usa.includes(id) || (id === 'facebook' && usa.includes('instagram'))
    || Object.values(c.grupos[id]).some((v) => v.origen === 'web' || v.final));
  return [h('h2', {}, 'Conexiones'),
    h('p', { className: 'meta bajo' }, 'Para publicar en redes basta con Buffer. Las conexiones directas son opcionales: permiten leer resultados y tienen prioridad al publicar. Las claves se guardan en el servidor y no vuelven a mostrarse completas.'),
    insegura && h('p', { className: 'franja' }, 'Esta página no usa HTTPS: lo que escriba viaja sin cifrar por la red. Configure las claves desde la PC del servidor.'),
    h('div', { className: 'panel' }, visibles.map((x) => {
      const campos = c.grupos[x.id], reciente = pruebas[x.id], completa = x.campos.every(([k]) => campos[k].opcional || campos[k].valor || campos[k].final);
      const lista = x.id === 'ia' ? estado.motor.listo : completa;
      const p = !lista ? null : x.id === 'ia' ? { ok: true } : reciente ?? c.pruebas?.[x.id] ?? (c.buffer[x.id]?.canales.length ? { ok: true } : null);
      const [clase, texto, signo] = p?.ok && x.id === 'directus' && !(c.directus.destino?.campos.titulo && c.directus.destino.campos.texto) ? ['pend', 'Falta elegir la colección'] : p?.ok ? ['ok', 'Conectada', 'listo'] : p || reciente?.ok === false ? ['mal', 'No responde bien'] : lista ? ['pend', 'Falta probar'] : ['', 'Sin conectar'];
      const aviso = reciente ?? (p?.ok === false ? p : null);
      const deWeb = Object.values(campos).some((v) => v.origen === 'web');
      const entradas = {};
      const boton = (t, metodo, ruta, props = {}) => h('button', { type: 'button', ...props, onclick: intentar(async () => {
        if (metodo === 'DELETE' && !confirm(`¿Quitar las credenciales de ${x.nombre} guardadas en esta web?`)) return;
        const r = await api(ruta, metodo); estado = await api('estado'); repintar(x.id)(r); anunciar(r, 'Credenciales quitadas');
      }) }, t);
      return h('details', { className: `conexion ${clase}`, open: x.id === abierta },
        h('summary', {}, tieneMarca(x.id) ? marcaRed(x.id) : icono({ ia: 'consultas', google: 'internet', meta_ads: 'resultados', directus: 'internet' }[x.id], 18), h('strong', {}, x.nombre), h('span', { className: 'situacion' }, signo && icono(signo, 14), texto), icono('flecha')),
        h('form', { autocomplete: 'off', onsubmit: intentar(async () => {
          const r = await api(`conexiones/${x.id}`, 'PUT', Object.fromEntries(Object.entries(entradas).map(([k, e]) => [k, e.value])));
          estado = await api('estado'); repintar(x.id)(r); anunciar(r, 'Credenciales guardadas');
        }) },
          aviso && h('p', { className: `resultado ${aviso.ok ? 'ok' : 'mal'}`, role: 'status' }, aviso.detalle),
          h('p', { className: 'nota' }, x.ayuda()),
          x.pasos && !lista && h('ol', { className: 'pasos' }, x.pasos().map((p) => h('li', {}, p))),
          x.id === 'ia' && c.consumo && consumoIA(c.consumo),
          c.buffer[x.id]?.cupo && cuotaBuffer(c.buffer[x.id].cupo),
          c.buffer[x.id]?.canales.length > 0 && cuentasBuffer(c.buffer, x.id, repintar(x.id)),
          x.id === 'directus' && c.directus.colecciones.length > 0 && destinoEnDirectus(c.directus, repintar('directus')),
          x.campos.map(([k, etiqueta, opciones]) => {
            const v = campos[k];
            entradas[k] = opciones === 'largo' ? h('textarea', { rows: 4, spellcheck: false, autocomplete: 'off' }) : opciones
              ? h('select', {}, Object.entries({ ...(opciones[v.valor] ? {} : { [v.valor]: v.valor }), ...opciones }).map(([o, t]) => h('option', { value: o, selected: o === v.valor }, t)))
              : h('input', { type: v.secreto ? 'password' : 'text', value: v.valor, autocomplete: v.secreto ? 'new-password' : 'off', spellcheck: false, inputMode: v.secreto || ['SEARCH_CONSOLE_SITIO', 'DIRECTUS_URL'].includes(k) ? 'text' : 'numeric' });
            return h('label', { className: 'campo' }, h('span', {}, etiqueta), entradas[k],
              v.final && h('small', {}, `${v.final.includes('@') ? 'Guardada, cuenta' : 'Guardada, termina en'} ${v.final}${v.origen === 'env' ? ' (archivo .env)' : ''}. Déjela vacía para conservarla.`));
          }),
          h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Guardar y probar'),
            lista && boton('Probar', 'POST', `conexiones/${x.id}/probar`), deWeb && boton('Quitar', 'DELETE', `conexiones/${x.id}`, { className: 'sutil' }))));
    }))].filter(Boolean);
}

/** Lo que queda del cupo de Buffer, según su última respuesta: verlo no gasta consultas. */
function cuotaBuffer({ quedan, total, visto }) {
  const n = (v) => new Intl.NumberFormat('es-PE').format(v), cuando = visto && new Date(visto).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' });
  const pct = total ? Math.min(100, quedan / total * 100) : null, clase = pct === null || pct > 25 ? 'ok' : pct > 10 ? 'pend' : 'mal';
  const pastel = () => {
    const s = (t, a, ...hijos) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...hijos); return e; };
    const c = { cx: 16, cy: 16, r: 8, fill: 'none', 'stroke-width': 16 };
    // La porción gastada empieza arriba y avanza como un reloj; lo demás es lo que queda.
    return s('svg', { viewBox: '0 0 32 32', class: 'pastel', role: 'img', 'aria-label': `Queda el ${Math.floor(pct)} % de la cuota` },
      s('circle', { ...c, class: 'gastado' }), s('circle', { ...c, class: 'queda', pathLength: 100, 'stroke-dasharray': `${pct} 100`, 'stroke-dashoffset': pct - 100, transform: 'rotate(-90 16 16)' }));
  };
  return h('div', { className: `cuota ${clase}` }, pct !== null && pastel(), h('div', {},
    h('p', {}, h('strong', {}, n(quedan)), total ? ` de ${n(total)} consultas disponibles` : ' consultas disponibles'),
    total && h('p', { className: 'leyenda' }, h('span', { className: 'queda' }, `Queda ${pct > 0 && pct < 1 ? 'menos de 1' : Math.floor(pct)} %`), h('span', { className: 'gastado' }, `Usadas: ${n(total - quedan)}`)),
    h('p', { className: 'nota' }, `Cuota de 30 días. Solo se gasta al probar, publicar o comprobar.${cuando ? ` Dato del ${cuando.replace(/\.$/, '')}.` : ''}`)));
}

/** Una fila por red. Si hay varias cuentas se elige una; así no sale por error en un perfil personal. */
function cuentasBuffer(buffer, cual, repintar) {
  const dos = buffer.buffer.canales.length && buffer.buffer2.canales.length, propios = buffer[cual].canales;
  const canales = ['buffer', 'buffer2'].flatMap((g) => buffer[g].canales.map((c) => ({ ...c, de: dos ? `, ${g === 'buffer' ? 'Buffer' : 'Buffer 2'}` : '' })));
  const suyas = estado.redes.filter((r) => propios.some((c) => c.red === r.id)), apagadas = suyas.filter((r) => !estado.ajustes.redes.includes(r.id));
  return h('div', { className: 'cuentas' }, apagadas.length > 0 && h('p', { className: 'nota' }, `También tiene ${apagadas.map((r) => r.nombre).join(', ')}. Para usarla, márquela arriba, en Redes sociales.`), suyas.filter((r) => !apagadas.includes(r)).map((r) => {
    const l = canales.filter((c) => c.red === r.id), utiles = l.filter((c) => !c.problema), texto = (c) => `${c.nombre}${c.detalle ? ` (${c.detalle})` : ''}${c.de}`;
    if (!utiles.length) return h('p', {}, led('mal'), marcaRed(r.id, 16), `${r.nombre}: ${texto(l[0])}. ${l[0].problema}`);
    if (utiles.length === 1 && utiles[0].elegido) return h('p', {}, led('ok'), marcaRed(r.id, 16), `${r.nombre}: ${texto(utiles[0])}`);
    return h('label', { className: 'campo' }, h('span', { className: 'con-marca' }, marcaRed(r.id, 16), `${r.nombre}: ¿en qué cuenta se publica?`), h('select', { onchange: intentar(async (ev) => {
      const n = await api('conexiones/buffer/cuenta', 'PUT', { red: r.id, id: ev.target.value }); estado = await api('estado'); repintar(n); avisar('Cuenta elegida');
    }) }, !utiles.some((c) => c.elegido) && h('option', { value: '' }, 'Elija una cuenta'), utiles.map((c) => h('option', { value: c.id, selected: c.elegido }, texto(c)))));
  }));
}

/** En qué colección y en qué campos se guarda cada artículo. */
function destinoEnDirectus({ colecciones, destino: d }, repintar) {
  const guardar = async (cuerpo, aviso) => { const r = await api('conexiones/directus/destino', 'PUT', cuerpo); estado = await api('estado'); repintar(r); avisar(aviso); };
  const lista = (l, v, vacio) => h('select', {}, vacio && h('option', { value: '' }, vacio), l.map((x) => h('option', { value: x.valor ?? x, selected: (x.valor ?? x) === v }, x.texto ?? x)));
  const coleccion = h('select', { onchange: intentar(async (ev) => { if (ev.target.value) await guardar({ coleccion: ev.target.value }, 'Colección elegida. Revise los campos.'); }) },
    !d && h('option', { value: '' }, 'Elija una colección'), colecciones.map((c) => h('option', { value: c.valor, selected: c.valor === d?.coleccion }, c.texto)));
  const nodo = h('div', { className: 'destino' }, h('label', { className: 'campo' }, h('span', {}, '¿En qué colección se guardan los artículos?'), coleccion));
  if (!d) return nodo;
  const E = { titulo: 'Título', texto: 'Texto', resumen: 'Resumen', imagen: 'Imagen', fecha: 'Fecha', slug: 'Dirección corta (slug)', alt: 'Descripción de la imagen' };
  const campos = Object.fromEntries(Object.keys(E).map((k) => [k, lista(d.caben[k], d.campos[k], ['titulo', 'texto'].includes(k) ? 'Elija un campo' : 'No enviar')])), est = d.estados.length > 0 && lista(d.estados, d.estado);
  const fijos = d.fijos.map((f) => ({ ...f, control: f.opciones.length ? lista(f.opciones, f.valor, !f.valor && 'Elija un valor') : h('input', { value: f.valor, maxLength: 500 }) }));
  nodo.append(...[h('div', { className: 'dos' }, Object.entries(E).map(([k, t]) => h('label', { className: 'campo' }, h('span', {}, t), campos[k])), est && h('label', { className: 'campo' }, h('span', {}, 'Se crea con estado'), est)),
    fijos.length > 0 && h('div', {}, h('p', { className: 'nota' }, 'Su Directus también exige estos datos. Irán iguales en todos los artículos.'),
      h('div', { className: 'dos' }, fijos.map((f) => h('label', { className: 'campo' }, h('span', {}, f.texto), f.control)))),
    !est && h('p', { className: 'franja' }, 'Esta colección no tiene un campo de estado: lo que envíe puede verse en su web de inmediato.'),
      d.faltan.length > 0 && h('p', { className: 'franja' }, `Directus exige también: ${d.faltan.join(', ')}. Complételos, o deles un valor por defecto en Directus.`),
      !estado.ajustes.redes.includes('directus') && h('p', { className: 'nota' }, 'Para que la IA escriba el artículo, marque Directus arriba, en Redes sociales.')].filter(Boolean),
    h('div', {}, h('button', { type: 'button', onclick: intentar(() => guardar({ coleccion: d.coleccion, campos: Object.fromEntries(Object.entries(campos).map(([k, e]) => [k, e.value])), fijos: Object.fromEntries(fijos.map((f) => [f.campo, f.control.value])), ...(est && { estado: est.value }) }, 'Campos guardados')) }, 'Guardar campos')));
  return nodo;
}

function seccionAcceso(a) {
  const actual = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', minLength: 10 });
  const abierta = h('input', { type: 'checkbox', checked: a.abierta }), puerto = h('input', { type: 'number', min: 1024, max: 65535, value: a.puerto, required: true });
  if (a.usuarios && a.fija) return [h('h2', {}, 'Acceso a esta web'), h('p', { className: 'meta bajo' }, 'Se entra con usuario y contraseña.'), h('div', { className: 'panel suelto' }, h('a', { className: 'boton', href: '/usuarios' }, icono('usuarios'), 'Administrar usuarios'))];
  return [h('h2', {}, 'Acceso a esta web'),
    h('p', { className: 'meta bajo' }, a.usuarios ? 'Se entra con usuario y contraseña.' : a.conClave ? 'Protegida con una clave compartida.' : 'Sin clave: solo se abre desde esta PC.', a.usuarios ? '' : ' ', !a.usuarios && h('a', { href: '/usuarios' }, 'Crear usuarios')),
    a.reiniciar && h('p', { className: 'franja' }, 'Reinicie el servidor para aplicar el cambio de puerto o de acceso desde otras PCs.'),
    h('form', { className: 'panel', onsubmit: intentar(async () => {
      const r = await api('conexiones/acceso', 'PUT', { actual: actual.value, nueva: nueva.value, abierta: abierta.checked, puerto: Number(puerto.value) });
      $('#acceso').replaceChildren(...seccionAcceso(r.acceso)); avisar('Acceso guardado');
    }) },
      (a.conClave || a.usuarios) && h('label', { className: 'campo' }, h('span', {}, a.usuarios ? 'Su contraseña' : 'Clave actual'), actual),
      !a.usuarios && h('label', { className: 'campo' }, h('span', {}, a.conClave ? 'Clave nueva (opcional)' : 'Clave de acceso'), nueva, h('small', {}, 'Mínimo 10 caracteres.')),
      !a.fija && h('label', { className: 'check' }, abierta, 'Permitir el acceso desde otras PCs de la red'),
      !a.fija && h('label', { className: 'campo corto' }, h('span', {}, 'Puerto'), puerto),
      h('div', {}, h('button', { className: 'principal' }, 'Guardar')))].filter(Boolean);
}

/** Los archivos hechos en Windows pueden no ser UTF-8; así no se pierden las tildes. */
async function leerArchivo(f) {
  if (f.size > 400000) throw new Error('El archivo es demasiado grande.');
  const b = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

async function verMarca() {
  const m = await api('marca');
  const documento = (id, titulo, ayuda, resumen) => {
    const area = h('textarea', { value: m[id], rows: id === 'marca' ? 22 : 10, spellcheck: false, 'aria-label': titulo, maxLength: 200000 });
    const nota = h('span', { className: 'nota' });
    const archivo = h('input', { type: 'file', accept: '.md,.txt,text/plain,text/markdown', hidden: true, onchange: intentar(async (ev) => {
      const f = ev.target.files[0]; ev.target.value = '';
      if (!f) return;
      area.value = await leerArchivo(f); nota.textContent = `Se cargó ${f.name}. Revise y guarde.`;
    }) });
    area.addEventListener('input', () => { nota.textContent = 'Cambios sin guardar'; });
    const estadoDoc = h('div', {}, resumen(m));
    return h('section', {}, h('h2', {}, titulo), h('p', { className: 'meta bajo' }, ayuda), estadoDoc,
      h('form', { className: 'panel documento', onsubmit: intentar(async () => {
        const r = await api(`marca/${id}`, 'PUT', { texto: area.value });
        nota.textContent = 'Guardado'; estadoDoc.replaceChildren(resumen(r)); avisar(`${titulo}: guardado`);
      }) }, area, h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Guardar'),
        h('button', { type: 'button', onclick: () => archivo.click() }, icono('subir'), `Cargar ${id}.md`), archivo, nota)));
  };
  vista.replaceChildren(titulo(), h('div', { className: 'ajustes en-marca' },
    seccionLogo(m.logo),
    documento('marca', 'Guía de marca', 'La IA la lee completa antes de escribir: servicios, datos permitidos, tono y prohibiciones. Vale desde la próxima generación.', () => ''),
    documento('historial', 'Historial del agente anterior', 'Una línea por tema: fecha | tema | servicio | plantilla, con la fecha como 2026-12-17. Lo que se genera aquí se registra solo.',
      (r) => (r.ignoradas.length ? h('div', { className: 'franja' }, h('p', {}, `Temas reconocidos: ${r.temas}. Estas líneas no se entienden y no se tomarán en cuenta:`), r.ignoradas.map((l) => h('p', {}, h('code', {}, l))))
        : h('p', { className: 'meta bajo' }, r.temas ? `Temas reconocidos: ${r.temas}. Los de los últimos 30 días no se repiten.` : 'Todavía no hay temas cargados.'))),
    m.reservados && seccionReservados(m.reservados)));
}

/** Sin esta lista, nada impide publicar el nombre de un cliente. */
function seccionReservados(l) {
  const area = h('textarea', { rows: 5, value: l.join('\n'), spellcheck: false, 'aria-label': 'Clientes reservados', placeholder: 'Un nombre por línea' });
  const aviso = h('div', {}), pintar = (n) => aviso.replaceChildren(n ? '' : h('p', { className: 'franja' }, 'La lista está vacía: Marketa no puede detectar el nombre de un cliente en un texto.'));
  pintar(l.length);
  return h('section', {}, h('h2', {}, 'Clientes reservados'), h('p', { className: 'meta bajo' }, 'Un nombre por línea. Un texto que nombre a uno de ellos no se puede publicar.'), aviso,
    h('form', { className: 'panel documento lista-corta', onsubmit: intentar(async () => {
      const r = await api('marca/reservados', 'PUT', { nombres: area.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) });
      area.value = r.reservados.join('\n'); pintar(r.reservados.length); avisar('Clientes reservados: guardado');
    }) }, area, h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Guardar'))));
}

const cambiar = () => { if (dialogo.open) dialogo.close(); scrollTo(0, 0); conBarra(ir); };
window.addEventListener('navegar', cambiar);
window.addEventListener('popstate', () => { ordenar(); cambiar(); });
// Los enlaces internos cambian de página sin recargar; con Ctrl o el botón central abren otra pestaña como siempre.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target || a.origin !== location.origin || !(a.pathname.split('/')[1] in PAGINAS)) return;
  e.preventDefault(); navegar(a.pathname);
});
/** La raíz lleva a Hoy, y las direcciones anteriores (#plan, #p/12) siguen sirviendo. */
function ordenar() {
  const [, p, id = ''] = /^#(\w+)(\/\d+)?$/.exec(location.hash) ?? [], n = p === 'p' ? 'publicaciones' : p;
  if (n in PAGINAS) history.replaceState(null, '', `/${n}${id}`);
  else if (location.pathname === '/') history.replaceState(null, '', '/hoy');
}
window.addEventListener('sin-sesion', () => { clearTimeout(reloj); pantallaEntrar(ir); });
window.addEventListener('clave-temporal', () => { clearTimeout(reloj); pantallaTemporal(ir); });
ordenar();
ir();
