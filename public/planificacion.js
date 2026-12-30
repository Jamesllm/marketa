import { $, h, puede, vista, dialogo, avisar, api, intentar, fechaCorta, enlace, momento, hojaDia, led, FORMATO, abrirDialogo, cancelar, giro, alTerminar, lleva, botonCancelar, textoAvance, enBase64, navegar, PAGINAS } from './base.js';
import { dialogoPropio } from './contenido.js';
import { icono } from './iconos.js';
import { marcaRed } from './marcas.js';

const REDES = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube' };
const esWeb = (u) => /^https?:\/\//.test(u ?? '');
const mayus = (t) => t[0].toUpperCase() + t.slice(1);
const numero = (n) => new Intl.NumberFormat('es-PE').format(n);
const periodo = (e) => (/^\d{4}-/.test(e.desde ?? '') ? (e.hasta && e.hasta !== e.desde ? `${fechaCorta(e.desde)} a ${fechaCorta(e.hasta)}` : fechaCorta(e.desde)) : e.desde);

/** Muestra el dato original guardado por el servidor, no la versión de la IA. */
export function evidencias(l) {
  if (!l.length) return h('p', { className: 'nota' }, 'Sin evidencias.');
  return h('details', { className: 'evid' }, h('summary', {}, l.length === 1 ? '1 evidencia' : `${l.length} evidencias`, icono('flecha', 14)),
    h('ul', {}, l.map((e) => h('li', {}, esWeb(e.url) ? enlace(e.texto || e.url, e.url) : e.texto, ' ', h('span', {}, [e.fuente, periodo(e)].filter(Boolean).join(', ')), h('p', {}, e.explicacion)))));
}
const CONFIANZA = { alta: 'Confianza alta', media: 'Confianza media', baja: 'Confianza baja' };

const pildoras = (l) => h('div', { className: 'pildoras' }, l.map((t) => h('span', { className: 'pildora' }, t)));
function propuesta(p, { estado, alCambiar, tarjeta }) {
  const viva = p.publicacion && ['lista', 'generando'].includes(p.publicacion.estado);
  return h('article', { className: `propuesta ${p.estado}${tarjeta ? ' panel' : ''}` },
    hojaDia(p.fecha),
    h('div', { className: 'cuerpo' }, h('h3', {}, p.tema), h('p', { className: 'nota' }, `${p.servicio} · ${CONFIANZA[p.confianza]}`), pildoras([...p.redes.map((r) => REDES[r]), FORMATO[p.formato]]), h('p', {}, p.justificacion),
      p.motivo && h('p', {}, h('strong', {}, 'Motivo del rechazo: '), p.motivo),
      evidencias(p.evidencias)),
      h('div', { className: 'acciones' },
        viva ? h('a', { className: 'boton', href: `/publicaciones/${p.publicacion.id}` }, p.publicacion.estado === 'lista' ? 'Revisar publicación' : 'Ver avance')
          : p.estado === 'propuesta' && puede('ia') && h('button', { disabled: !estado.motor.listo, onclick: intentar(async () => { const { id } = await api(`propuestas/${p.id}/generar`, 'POST'); navegar(`/publicaciones/${id}`); avisar('Empezó la preparación de la publicación.'); }) }, 'Preparar ahora'),
        !viva && p.estado === 'propuesta' && puede('editar') && h('button', { onclick: () => dialogoPropio(estado, p) }, 'Usar mi contenido'),
        !viva && puede('aprobar') && (p.estado === 'propuesta' ? h('button', { className: 'sutil', onclick: () => rechazar(p, alCambiar) }, 'Rechazar')
          : h('button', { onclick: intentar(async () => { await api(`propuestas/${p.id}/estado`, 'POST', { estado: 'propuesta' }); await alCambiar(); avisar('Propuesta recuperada'); }) }, 'Recuperar'))));
}
function rechazar(p, alCambiar) {
  const motivo = h('textarea', { rows: 3, maxLength: 500 });
  abrirDialogo('¿Rechazar esta propuesta?', h('form', { className: 'formulario', onsubmit: intentar(async () => { await api(`propuestas/${p.id}/estado`, 'POST', { estado: 'rechazada', motivo: motivo.value }); dialogo.close(); await alCambiar(); avisar('Propuesta rechazada'); }) },
    h('p', {}, p.tema), h('label', { className: 'campo' }, h('span', {}, 'Motivo (opcional)'), motivo), h('p', { className: 'nota' }, 'La IA lo tendrá en cuenta en los siguientes planes.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Rechazar'), cancelar())));
}
const sinIA = (estado) => !estado.motor.listo && h('div', { className: 'franja' }, h('p', {}, h('strong', {}, 'La IA no está conectada. '), estado.motor.detalle, ' ', puede('admin') ? h('a', { href: '/ajustes' }, 'Conectarla en Ajustes') : 'Un administrador puede conectarla.'));

// --- Plan semanal ---
let vistaPlan = { modo: localStorage.getItem('plan-vista') === 'calendario' ? 'calendario' : 'tarjetas' };
const situacion = (p) => (p.publicacion?.estado === 'lista' ? ['ok', 'publicación preparada'] : p.publicacion?.estado === 'generando' ? ['pend', 'en preparación'] : p.estado === 'rechazada' ? ['mal', 'rechazada'] : ['pend', 'por preparar']);
/** Las propuestas en tarjetas (la semana elegida) o en el mes (todas las semanas planificadas). */
function quePublicar(d, p, opciones) {
  const caja = h('div', {}), ficha = (x) => propuesta(x, { ...opciones, tarjeta: true });
  const abrir = (x) => {
    const f = propuesta(x, opciones);
    // Lo que se elige abre otra página u otra ventana: esta se cierra antes.
    f.querySelector('.acciones').addEventListener('click', (ev) => { if (ev.target.closest('button, a')) dialogo.close(); }, true);
    abrirDialogo('Propuesta', f, h('div', { className: 'acciones' }, cerrarDialogo()));
  };
  const l = d.planes.flatMap((x) => x.propuestas).filter((x) => x.fecha).map((x) => ({ ...x, inicio: x.fecha, fin: x.fecha, nombre: x.tema, luz: situacion(x)[0], detalle: situacion(x)[1] })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (vistaPlan.plan !== p.id) { vistaPlan.plan = p.id; vistaPlan.mes = p.propuestas[0]?.fecha?.slice(0, 7) ?? p.semana.slice(0, 7); }
  const pintar = () => {
    marcar(vistaPlan.modo);
    caja.replaceChildren(...(vistaPlan.modo === 'calendario' ? calendarioDe(l, { hoy: d.hoy, filtro: vistaPlan, abrir, ficha, pintar, todos: true, nombre: 'propuestas' }) : [h('div', { className: 'tarjetas' }, p.propuestas.map(ficha))]));
  };
  const { nodo, marcar } = selectorVista('propuestas', (v) => { vistaPlan.modo = v; localStorage.setItem('plan-vista', v); pintar(); });
  pintar();
  return h('section', {}, h('div', { className: 'fila-titulo' }, h('h2', {}, 'Qué publicar'), nodo), caja);
}
/** Botones Calendario y Tarjetas, iguales en Plan y en Eventos. */
function selectorVista(que, elegir) {
  const nodo = h('div', { className: 'modos', role: 'group', 'aria-label': `Forma de ver ${que === 'eventos' ? 'los' : 'las'} ${que}` }, [['calendario', 'eventosMes', 'Calendario'], ['tarjetas', 'tarjetas', 'Tarjetas']].map(([v, i, n]) => h('button', { type: 'button', value: v, onclick: () => elegir(v) }, icono(i), n)));
  return { nodo, marcar: (v) => { for (const b of nodo.children) b.setAttribute('aria-pressed', String(b.value === v)); } };
}
export async function verPlan({ estado, volver }, elegido = 0) {
  const d = await api('plan'), p = d.planes[elegido], recargar = () => verPlan({ estado, volver }, elegido);
  const indicacion = h('textarea', { rows: 2, maxLength: 1000, placeholder: 'Por ejemplo: esta semana dé prioridad al agro' }), siguiente = h('input', { type: 'checkbox' });
  const pedir = () => abrirDialogo('Preparar plan de la semana', h('form', { className: 'formulario', onsubmit: intentar(async () => { await api('plan', 'POST', { indicacion: indicacion.value, siguiente: siguiente.checked }); dialogo.close(); await verPlan({ estado, volver }); avisar('Empezó la preparación del plan. Puede seguir usando la web.'); }) },
    h('label', { className: 'campo' }, h('span', {}, 'Indicación (opcional)'), indicacion), h('label', { className: 'check' }, siguiente, 'Planificar la semana siguiente'),
    h('p', { className: 'nota' }, 'Toma varios minutos. Si ya hay un plan de esa semana, el nuevo lo reemplaza; lo que ya se preparó se conserva.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Preparar plan'), cancelar())));
  const boton = puede('ia') && h('button', { className: p ? '' : 'principal', disabled: !estado.motor.listo || !!d.enCurso, onclick: pedir }, p ? 'Preparar otro plan' : 'Preparar plan');
  if (d.enCurso) volver(5000);
  alTerminar('plan', !!d.enCurso, () => avisar(d.error ? `El plan falló. ${d.error}` : 'El plan está listo.', !!d.error));
  const avisos = [sinIA(estado), d.enCurso && h('p', { className: 'franja curso', role: 'status' }, giro(), h('span', {}, `Preparando el plan de la semana del ${fechaCorta(d.enCurso.semana)}. ${d.enCurso.paso ?? ''}. ${lleva(d.enCurso.creada)}${textoAvance(d.enCurso.avance)}`), botonCancelar('plan', recargar)), d.cancelado && h('p', { className: 'franja' }, `Último plan: ${d.cancelado[0].toLowerCase()}${d.cancelado.slice(1)} No se vuelve a intentar solo.`), d.error && h('p', { className: 'franja mal' }, `El último plan falló. ${d.error}`)].filter(Boolean);
  if (!p) return vista.replaceChildren(...avisos, h('div', { className: 'vacio' }, h('h1', {}, PAGINAS.plan), h('h2', { className: 'tema' }, 'Todavía no hay plan'),
    h('p', { className: 'motivo' }, 'La IA lee los resultados de cada canal, investiga el mercado y propone qué publicar cada día y en qué red. Cada propuesta muestra los datos que la respaldan.'), h('div', { className: 'acciones' }, boton)));
  const { datos } = p, con = datos.medidas.filter((m) => m.con), sin = datos.medidas.filter((m) => !m.con);
  vista.replaceChildren(...avisos,
    h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.plan), h('h2', { className: 'tema' }, `Semana del ${fechaCorta(p.semana)}`), h('p', { className: 'motivo' }, datos.resumen),
      h('p', { className: 'nota' }, con.length ? `Datos propios usados: ${con.map((m) => `${m.nombre} (${fechaCorta(m.desde)} a ${fechaCorta(m.hasta)})`).join(', ')}. ` : 'Se preparó sin datos propios, solo con investigación web y eventos. ', sin.length ? `Sin datos de: ${sin.map((m) => m.nombre).join(', ')}.` : ''),
      datos.quitadas > 0 && h('p', { className: 'nota' }, `Recomendaciones omitidas por falta de evidencia o por fecha repetida: ${datos.quitadas}.`)),
      h('div', { className: 'acciones' }, d.planes.length > 1 && h('select', { 'aria-label': 'Semana', className: 'corto', onchange: (ev) => verPlan({ estado, volver }, Number(ev.target.value)) }, d.planes.map((x, i) => h('option', { value: i, selected: i === elegido }, `Semana del ${fechaCorta(x.semana)}`))), boton)),
    h('div', { className: 'apilado' },
      quePublicar(d, p, { estado, alCambiar: recargar }),
      h('section', {}, h('h2', {}, 'Qué funciona en cada red'), h('div', { className: 'panel canales' }, Object.entries(datos.canales).map(([k, t]) => h('div', {}, h('h3', {}, REDES[k]), h('p', {}, t))))),
      h('section', {}, h('h2', {}, 'Publicidad pagada en Meta'), h('p', { className: 'nota' }, 'Son recomendaciones. Esta web no crea campañas ni gasta dinero.'),
        datos.publicidad.length ? h('div', { className: 'tarjetas' }, datos.publicidad.map((x) => h('article', { className: 'propuesta anuncio panel' },
          h('div', { className: 'cuerpo' }, h('h3', {}, x.tema), h('p', { className: 'nota' }, `${x.servicio} · ${CONFIANZA[x.confianza]}`), pildoras([x.objetivo]), h('p', {}, x.motivo), h('p', {}, h('strong', {}, 'Público: '), x.publico), h('p', {}, h('strong', {}, 'Formato: '), x.formato), h('p', {}, h('strong', {}, 'Cómo probarlo: '), x.prueba), evidencias(x.evidencias)))))
          : h('p', { className: 'motivo' }, 'No hubo señales suficientes para recomendar una campaña.'))));
}

// --- Consultas ---
const EJEMPLOS = ['¿Qué me recomiendas publicar esta semana?', '¿Qué temas interesan más en cada red?', '¿Qué evento conviene aprovechar este mes?', '¿Qué tema probarías en anuncios de Meta?'];
let borrador = '';
export async function verConsultas({ estado, volver, id }) {
  const [l, previas] = await Promise.all([id ? api(`consultas/${id}`) : [], api('consultas')]), pensando = l.some((m) => m.estado === 'pensando');
  const enfocado = document.activeElement?.id === 'consulta';
  const area = h('textarea', { id: 'consulta', rows: 3, maxLength: 2000, value: borrador, 'aria-label': 'Su consulta', placeholder: 'Escriba su consulta', oninput: (ev) => { borrador = ev.target.value; } });
  const enviar = async (texto) => { const r = await api('consultas', 'POST', { texto, ...(id && { conversacion: id }) }); borrador = ''; if (r.conversacion === id) await verConsultas({ estado, volver, id }); else navegar(`/consultas/${r.conversacion}`); };
  if (pensando) volver(3000);
  vista.replaceChildren(h('div', { className: `consulta${id ? ' abierta' : ''}${previas.length ? ' con-previas' : ''}` }, h('div', {}, sinIA(estado) || '',
    h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.consultas), !id && h('p', { className: 'motivo' }, !puede('ia') ? 'Aquí se ven las consultas del equipo al agente. Su usuario puede leerlas.' : 'Pregunte al agente. Responde con los resultados de sus canales, el calendario de eventos e investigación web.')), id && puede('ia') && h('a', { className: 'boton', href: '/consultas' }, icono('agregar'), 'Nueva consulta')),
    l.length ? h('div', { className: 'mensajes' }, l.map((m) => (m.rol === 'equipo' ? h('div', { className: 'mensaje equipo' }, m.texto)
      : h('div', { className: 'mensaje ia' }, m.estado === 'pensando' ? h('p', { className: 'meta en-curso', role: 'status' }, giro(), h('span', {}, `Investigando. Puede tardar un par de minutos.${textoAvance(m.avance)}`), botonCancelar(`c${id}`, () => verConsultas({ estado, volver, id }))) : m.estado === 'error' ? h('p', { className: 'franja mal' }, m.texto)
        : [h('div', { className: 'texto' }, m.texto), m.evidencias.length > 0 && evidencias(m.evidencias), m.propuestas.length > 0 && h('div', { className: 'panel' }, m.propuestas.map((p) => propuesta(p, { estado, alCambiar: () => verConsultas({ estado, volver, id }) })))]))))
      : puede('ia') && h('div', { className: 'sugerencias' }, EJEMPLOS.map((t) => h('button', { type: 'button', disabled: !estado.motor.listo, onclick: intentar(() => enviar(t)) }, t))),
    puede('ia') && h('form', { className: 'panel redactar', onsubmit: intentar(() => enviar(area.value)) }, area, h('div', {}, h('button', { className: 'principal', disabled: !estado.motor.listo || pensando }, icono('enviar'), 'Consultar')))),
    previas.length > 0 && h('aside', { className: 'previas' }, h('h2', {}, 'Consultas anteriores'), h('ul', { className: 'panel' }, previas.map((c) => h('li', {}, h('a', { href: `/consultas/${c.id}`, 'aria-current': String(c.id) === String(id) ? 'page' : null }, c.texto, h('span', { className: 'nota' }, momento(c.creada)))))))));
  if (enfocado) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); }
}

// --- Eventos ---
const ORIGEN = { internet: 'Encontrado en internet', archivo: 'Cargado desde archivo', equipo: 'Registrado por el equipo' };
const PARTICIPAR = { exponer: 'Conviene exponer', asistir: 'Conviene asistir', 'solo contenido': 'Solo para contenido', 'no participar': 'No conviene participar' };
const dias = (e) => { const f = (x, o) => new Intl.DateTimeFormat('es-PE', { ...o, timeZone: 'UTC' }).format(new Date(`${x}T12:00:00Z`)); const d = { day: 'numeric' }, m = { day: 'numeric', month: 'short' }; return e.inicio === e.fin ? f(e.inicio, m) : e.inicio.slice(0, 7) === e.fin.slice(0, 7) ? `${f(e.inicio, d)} al ${f(e.fin, m)}` : `${f(e.inicio, m)} al ${f(e.fin, m)}`; };
const ESTADOS = ['confirmado', 'por confirmar', 'no confirmado', 'pospuesto', 'cancelado'], TIPOS = ['feria', 'congreso', 'conferencia', 'seminario', 'webinar', 'taller', 'curso', 'rueda de negocios', 'lanzamiento', 'otro'];
const horario = (e) => (e.hora ? (e.hora_fin ? `${e.hora} a ${e.hora_fin}` : `Desde las ${e.hora}`) : '');
const costoDe = (e) => (e.costo ? (e.costo === 'Gratuito' ? e.costo : `Costo: ${e.costo}`) : '');
let filtro = { texto: '', estado: '', tipo: '', pasados: false, vista: localStorage.getItem('eventos-vista') === 'tarjetas' ? 'tarjetas' : 'calendario' };
export async function verEventos({ estado, volver }, datos) {
  datos ??= await api('eventos');
  const { eventos, hoy, tarea } = datos, buscando = tarea?.estado === 'en curso', ver = (d) => verEventos({ estado, volver }, d);
  if (buscando) volver(5000);
  const fallo = tarea?.estado === 'error';
  alTerminar('eventos', buscando, () => avisar(fallo ? `La búsqueda falló. ${tarea.detalle}` : `Búsqueda terminada. ${tarea.detalle}`, fallo));
  const lista = h('div', { className: 'eventos' }), casilla = h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: filtro.pasados, onchange: (ev) => { filtro.pasados = ev.target.checked; pintar(); } }), 'Mostrar pasados');
  const ficha = (e, editar = () => formulario(e, ver)) => h('article', { className: `evento panel ${e.fin < hoy ? 'pasado' : ''}` }, hojaDia(e.inicio),
    h('div', {}, h('h3', {}, esWeb(e.enlace) ? enlace(e.nombre, e.enlace) : e.nombre), h('p', { className: 'nota' }, [e.fin !== e.inicio ? `Del ${dias(e)} ${e.fin.slice(0, 4)}` : fechaCorta(e.inicio), horario(e), e.lugar, e.tematica].filter(Boolean).join(' · ')), h('div', { className: 'pildoras' }, h('span', { className: 'pildora' }, led(LUZ[e.estado] ?? 'pend'), mayus(e.estado)), e.fin < hoy && e.estado !== 'cancelado' && h('span', { className: 'pildora' }, 'Finalizado'), e.tipo && h('span', { className: 'pildora' }, mayus(e.tipo)), e.costo && h('span', { className: 'pildora costo' }, costoDe(e)), h('span', { className: 'pildora' }, ORIGEN[e.origen])),
      e.aviso && h('p', { className: 'aviso' }, e.aviso), e.participacion && h('p', {}, h('strong', {}, `${PARTICIPAR[e.participacion]}. `), e.motivo), e.contenido && h('p', {}, h('strong', {}, 'Contenido: '), e.contenido), e.notas && h('p', {}, h('strong', {}, 'Notas: '), e.notas)),
    puede('eventos') && h('button', { className: 'icono', title: 'Editar', onclick: editar, 'aria-label': `Editar ${e.nombre}` }, icono('editar')));
  const abrir = (e) => abrirDialogo('Evento', ficha(e, () => { dialogo.close(); formulario(e, ver); }), h('div', { className: 'acciones' }, cerrarDialogo()));
  const pintar = () => {
    const t = filtro.texto.toLowerCase(), l = eventos.filter((e) => (!t || `${e.nombre} ${e.lugar} ${e.tematica} ${e.tipo} ${e.costo}`.toLowerCase().includes(t)) && (!filtro.estado || e.estado === filtro.estado) && (!filtro.tipo || e.tipo === filtro.tipo)), calendario = filtro.vista === 'calendario';
    casilla.hidden = calendario;
    marcar(filtro.vista);
    if (calendario) return lista.replaceChildren(...calendarioDe(l.map((e) => ({ ...e, luz: LUZ[e.estado] ?? 'pend', detalle: [horario(e), e.estado].filter(Boolean).join(', ') })), { hoy, filtro, abrir, ficha, pintar, nombre: 'eventos', vacio: !eventos.length && SIN_EVENTOS }));
    const x = l.filter((e) => filtro.pasados || e.fin >= hoy);
    lista.replaceChildren(x.length ? h('div', { className: 'tarjetas' }, x.map((e) => ficha(e))) : h('p', { className: 'motivo' }, eventos.length ? 'Ningún evento coincide.' : SIN_EVENTOS));
  };
  const { nodo: modos, marcar } = selectorVista('eventos', (v) => { filtro.vista = v; localStorage.setItem('eventos-vista', v); pintar(); });
  const elegir = (k, texto, l) => h('select', { className: 'corto', 'aria-label': `Filtrar por ${k}`, onchange: (ev) => { filtro[k] = ev.target.value; pintar(); } }, h('option', { value: '' }, texto), l.map((x) => h('option', { value: x, selected: filtro[k] === x }, mayus(x))));
  const archivo = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', hidden: true, onchange: intentar(async (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) await revisarArchivo(f, ver); }) });
  vista.replaceChildren(sinIA(estado) || '',
    buscando ? h('p', { className: 'franja curso', role: 'status' }, giro(), h('span', {}, `Buscando eventos en internet. ${lleva(tarea.inicio)}${textoAvance(tarea.avance)} Se detiene sola si pasa de 8 minutos.`), botonCancelar('eventos', async () => ver(await api('eventos'))))
      : fallo ? h('p', { className: 'franja mal', role: 'status' }, h('strong', {}, 'La última búsqueda falló. '), tarea.detalle) : '',
    h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.eventos), tarea?.fin && !buscando && !fallo && h('p', { className: 'nota' }, `Última búsqueda, ${momento(tarea.fin)}: ${tarea.detalle[0].toLowerCase()}${tarea.detalle.slice(1)}`)),
      h('div', { className: 'acciones' }, puede('ia') && h('button', { disabled: !estado.motor.listo || buscando, onclick: intentar(async () => { await ver(await api('eventos/buscar', 'POST')); avisar('Empezó la búsqueda de eventos.'); }) }, buscando ? giro() : icono('internet'), buscando ? 'Buscando…' : 'Buscar en internet'), puede('eventos') && h('button', { onclick: () => archivo.click() }, icono('subir'), 'Cargar Excel o CSV'), archivo, puede('eventos') && h('button', { className: 'principal', onclick: () => formulario(null, ver) }, icono('agregar'), 'Registrar evento'))),
    h('div', { className: 'filtros' }, h('label', { className: 'buscador' }, icono('buscar'), h('input', { type: 'search', value: filtro.texto, placeholder: 'Filtrar por nombre, ciudad o tema', 'aria-label': 'Filtrar eventos', oninput: (ev) => { filtro.texto = ev.target.value; pintar(); } })),
      elegir('estado', 'Todos los estados', ESTADOS), elegir('tipo', 'Todos los tipos', TIPOS), casilla, modos), lista);
  pintar();
}
const LUZ = { confirmado: 'ok', 'no confirmado': 'nada', cancelado: 'mal' }, SIN_EVENTOS = 'Todavía no hay eventos. Busque en internet, cargue su archivo o registre uno.';
const cerrarDialogo = () => h('button', { type: 'button', onclick: () => dialogo.close() }, 'Cerrar');
const nombreMes = (m, month = 'long') => mayus(new Intl.DateTimeFormat('es-PE', { month, year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)));
const sumarMes = (m, n) => { const d = new Date(`${m}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
/** Un mes en cuadrícula, de lunes a domingo. Lo que dura varios días aparece en cada uno. `todos`: ofrece también los meses pasados. */
function calendarioDe(l, { hoy, filtro, abrir, ficha, pintar, nombre, vacio, todos }) {
  const este = hoy.slice(0, 7), enMes = (m) => l.filter((e) => e.inicio.slice(0, 7) <= m && e.fin.slice(0, 7) >= m);
  // Abre en el mes actual o, si está vacío, en el del próximo evento.
  filtro.mes ??= enMes(este).length ? este : l.find((e) => e.fin >= hoy)?.inicio.slice(0, 7) ?? este;
  const m = filtro.mes, ir = (x) => () => { filtro.mes = x; pintar(); }, primero = new Date(`${m}-01T12:00:00Z`), corrido = (primero.getUTCDay() + 6) % 7, total = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const celdas = Array.from({ length: Math.ceil((corrido + total) / 7) * 7 }, (_, i) => new Date(primero.getTime() + (i - corrido) * 864e5).toISOString().slice(0, 10)), delMes = enMes(m);
  const conEventos = [...new Set(l.filter((e) => todos || e.fin >= hoy).map((e) => e.inicio.slice(0, 7)))].sort();
  return [
    h('div', { className: 'cal-cabeza' }, h('h2', { 'aria-live': 'polite' }, nombreMes(m)),
      h('div', { className: 'acciones' }, h('button', { className: 'icono atras', 'aria-label': 'Mes anterior', title: 'Mes anterior', onclick: ir(sumarMes(m, -1)) }, icono('flecha')), h('button', { className: 'icono sigue', 'aria-label': 'Mes siguiente', title: 'Mes siguiente', onclick: ir(sumarMes(m, 1)) }, icono('flecha')), h('button', { disabled: m === este, onclick: ir(este) }, 'Hoy')),
      conEventos.length > 0 && h('div', { className: 'cal-meses', role: 'group', 'aria-label': `Meses con ${nombre}` }, conEventos.map((x) => h('button', { type: 'button', 'aria-pressed': String(x === m), onclick: ir(x) }, nombreMes(x, 'short'), h('span', {}, enMes(x).length))))),
    vacio && h('p', { className: 'motivo bajo' }, vacio),
    h('div', { className: 'cal panel' }, ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'].map((d) => h('div', { className: 'cal-dia', title: d }, h('span', {}, mayus(d)))),
      celdas.map((f) => {
        const del = l.filter((e) => e.inicio <= f && e.fin >= f), fuera = f.slice(0, 7) !== m;
        return h('div', { className: `cal-celda ${fuera ? 'fuera' : ''} ${f === hoy ? 'hoy' : ''} ${del.length ? 'con' : ''}` }, h('time', { dateTime: f }, Number(f.slice(8))),
          del.map((e) => h('button', { type: 'button', className: `cal-evento ${e.luz}`, title: `${e.nombre}, ${e.detalle}`, onclick: () => abrir(e) }, led(e.luz), h('span', {}, e.hora && h('b', {}, `${e.hora} `), e.nombre))));
      })),
    h('div', { className: 'cal-lista' }, delMes.length ? h('div', { className: 'tarjetas' }, delMes.map((e) => ficha(e))) : h('p', { className: 'motivo' }, `Sin ${nombre} este mes.`)),
  ].filter(Boolean);
}
function formulario(e, ver) {
  const c = (k, t, type = 'text', props = {}) => { const i = h('input', { type, value: e?.[k] ?? '', ...props }); campos[k] = i; return h('label', { className: 'campo' }, h('span', {}, t), i); }, campos = {};
  const cuerpo = [c('nombre', 'Nombre', 'text', { required: true, maxLength: 200 }), h('div', { className: 'dos' }, c('inicio', 'Fecha de inicio', 'date', { required: true }), c('fin', 'Fecha de fin', 'date')), h('div', { className: 'dos' }, c('hora', 'Hora de inicio', 'time'), c('hora_fin', 'Hora de fin', 'time')), c('lugar', 'Lugar', 'text', { maxLength: 200 }), c('tematica', 'Temática', 'text', { maxLength: 200 }), c('enlace', 'Enlace', 'url', { maxLength: 500 })];
  const costo = c('costo', 'Costo', 'text', { maxLength: 120, placeholder: 'Gratuito, S/ 150 o USD 300' });
  campos.tipo = h('select', {}, h('option', { value: '' }, 'Sin indicar'), TIPOS.map((x) => h('option', { value: x, selected: x === e?.tipo }, mayus(x))));
  campos.estado = h('select', {}, ESTADOS.map((x) => h('option', { value: x, selected: x === (e?.estado ?? 'por confirmar') }, mayus(x))));
  campos.notas = h('textarea', { rows: 2, maxLength: 1000, value: e?.notas ?? '' });
  abrirDialogo(e ? 'Editar evento' : 'Registrar evento', h('form', { className: 'formulario', onsubmit: intentar(async () => { const d = await api(e ? `eventos/${e.id}` : 'eventos', e ? 'PUT' : 'POST', Object.fromEntries(Object.entries(campos).map(([k, i]) => [k, i.value]))); dialogo.close(); await ver(d); avisar(e ? 'Evento actualizado' : 'Evento registrado'); }) },
    cuerpo[0], h('div', { className: 'dos' }, h('label', { className: 'campo' }, h('span', {}, 'Tipo'), campos.tipo), h('label', { className: 'campo' }, h('span', {}, 'Estado'), campos.estado)),
    h('p', { className: 'nota' }, 'Por confirmar: falta averiguarlo. No confirmado: ya se consultó y el organizador no lo asegura.'), cuerpo[1], cuerpo[2], costo, cuerpo.slice(3), h('label', { className: 'campo' }, h('span', {}, 'Notas'), campos.notas),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Guardar'), cancelar(), e && h('button', { type: 'button', className: 'sutil', onclick: intentar(async () => { if (!confirm(`¿Eliminar "${e.nombre}" del calendario? No se puede deshacer.`)) return; const d = await api(`eventos/${e.id}`, 'DELETE'); dialogo.close(); await ver(d); avisar('Evento eliminado'); }) }, 'Eliminar'))));
}
async function revisarArchivo(f, ver) {
  if (f.size > 5e6) throw new Error('El archivo supera los 5 MB.');
  const datos = await enBase64(f);
  const r = await api('eventos/archivo', 'POST', { nombre: f.name, datos, guardar: false }), ya = r.eventos.filter((e) => e.yaEsta).length;
  abrirDialogo(`Revisar ${f.name}`, h('p', {}, `Eventos nuevos: ${r.eventos.length - ya}. Ya registrados, se actualizan sin duplicar: ${ya}.`),
    r.errores.length > 0 && h('div', { className: 'franja' }, h('p', {}, `Filas que no se cargarán: ${r.errores.length}`), r.errores.slice(0, 8).map((x) => h('p', {}, x))),
    r.eventos.length > 0 && h('ul', { className: 'panel fuentes' }, r.eventos.map((e) => h('li', {}, e.nombre, ' ', h('span', {}, [dias(e), e.inicio.slice(0, 4), horario(e).toLowerCase(), e.tipo, costoDe(e).toLowerCase(), e.lugar, e.yaEsta && 'ya registrado'].filter(Boolean).join(', '))))),
    h('div', { className: 'acciones' }, h('button', { className: 'principal', disabled: !r.eventos.length, onclick: intentar(async () => { const d = await api('eventos/archivo', 'POST', { nombre: f.name, datos, guardar: true }); dialogo.close(); await ver(d); avisar(`Nuevos: ${d.cuenta.nuevo}. Actualizados: ${d.cuenta.actualizado}. Sin cambios: ${d.cuenta.igual}.`); }) }, 'Cargar al calendario'), cancelar()));
}

// --- Resultados ---
const NUM = /^(PEN |USD )?-?[\d.,]+$/;
/** Una columna es de números si todas sus celdas lo son: así cabecera y cifras se alinean. */
const tabla = (cab, filas) => {
  const num = cab.map((_, i) => i > 0 && filas.every((f) => NUM.test(f[i]) || f[i] === 'sin dato')), c = (i) => (num[i] ? 'num' : '');
  return h('table', { className: 'tabla' }, h('thead', {}, h('tr', {}, cab.map((t, i) => h('th', { scope: 'col', className: c(i) }, t)))),
    h('tbody', {}, filas.map((f) => h('tr', {}, f.map((x, i) => h('td', { className: c(i), 'data-t': i ? cab[i] : null }, x ?? ''))))));
};
const cifras = (l) => h('div', { className: 'cifras' }, l.map(([t, n, pie]) => h('div', {}, h('span', {}, t), h('b', {}, numero(n)), pie && h('small', {}, pie))));
const VISTAS = {
  google: (d) => [cifras([['Usuarios activos', d.actual[0], `${numero(d.anterior[0])} en el periodo anterior`], ['Sesiones', d.actual[1], `${numero(d.anterior[1])} en el periodo anterior`], ...(d.ahora == null ? [] : [['Usuarios al leer', d.ahora, 'En los 30 minutos previos']])]),
    tabla(['Página', 'Vistas', 'Usuarios'], d.paginas.slice(0, 8).map((f) => [f.d[0], numero(f.m[0]), numero(f.m[1])])), tabla(['Origen de las visitas', 'Sesiones', 'Eventos clave'], d.origenes.slice(0, 6).map((f) => [f.d[0], numero(f.m[0]), numero(f.m[2])]))],
  busquedas: (d) => [tabla(['Búsqueda en Google', 'Apariciones', 'Periodo anterior', 'Clics'], d.consultas.slice(0, 12).map((c) => [c.q, numero(c.impresiones), numero(c.antes), numero(c.clics)]))],
  meta_ads: (d) => [d.campanas.length ? tabla(['Campaña', 'Gasto', 'Alcance', 'Clics al enlace', 'Contactos'], d.campanas.slice(0, 12).map((c) => [c.nombre, `${c.moneda} ${numero(c.gasto)}`, numero(c.alcance), numero(c.clics), numero(c.contactos)])) : h('p', { className: 'motivo' }, 'No hubo campañas en el periodo.')],
};
const ROTULO = { vistas: 'vistas', interacciones: 'interacciones', clics: 'clics', seguidores: 'seguidores', seguidores_nuevos: 'seguidores nuevos' };
const vistaRed = (d) => [Object.keys(d.totales).length > 0 && cifras(Object.entries(d.totales).map(([k, v]) => [mayus(ROTULO[k]), v])),
  d.publicaciones.length ? tabla(['Publicación', 'Fecha', 'Formato', 'Interacciones', 'Vistas'], [...d.publicaciones].sort((a, b) => b.interacciones - a.interacciones).slice(0, 8).map((p) => [esWeb(p.enlace) ? enlace(p.texto || 'Sin texto', p.enlace) : p.texto, h('span', { className: 'sin-corte' }, fechaCorta(p.fecha)), p.formato.replace(/_/g, ' '), numero(p.interacciones), p.vistas == null ? 'sin dato' : numero(p.vistas)])) : h('p', { className: 'motivo' }, 'No hubo publicaciones en el periodo.')];
/** Lo que Buffer sabe de cada publicación, comparado por red. Elegir una red filtra la lista de abajo. */
const sinDato = (n) => (n == null ? 'sin dato' : numero(n));
let redElegida = '';
function vistaBuffer({ publicaciones: l }) {
  if (!l.length) return [h('p', { className: 'motivo' }, 'No hubo publicaciones en el periodo.')];
  const suma = (x, k) => x.reduce((a, p) => a + (p[k] ?? 0), 0), cada100 = (x) => { const v = suma(x, 'vistas'); return v ? new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 }).format(suma(x, 'interacciones') / v * 100) : 'sin dato'; };
  const redes = Object.keys(REDES).map((r) => [r, l.filter((p) => p.red === r)]).filter(([, x]) => x.length).sort((a, b) => suma(b[1], 'vistas') - suma(a[1], 'vistas')), tope = Math.max(1, ...redes.map(([, x]) => suma(x, 'vistas')));
  if (redElegida && !redes.some(([r]) => r === redElegida)) redElegida = '';
  const lista = h('div', {}), filtros = h('div', { className: 'modos', role: 'group', 'aria-label': 'Red' }, [['', 'Todas'], ...redes.map(([r]) => [r, REDES[r]])].map(([v, n]) => h('button', { type: 'button', value: v, onclick: () => { redElegida = v; todas = false; pintar(); } }, n)));
  let todas = false;
  const pintar = () => {
    for (const b of filtros.children) b.setAttribute('aria-pressed', String(b.value === redElegida));
    const x = l.filter((p) => !redElegida || p.red === redElegida).sort((a, b) => b.publicada.localeCompare(a.publicada));
    lista.replaceChildren(tabla(['Publicación', 'Red', 'Fecha', 'Formato', 'Vistas', 'Alcance', 'Interacciones'], (todas ? x : x.slice(0, 10)).map((p) => [esWeb(p.enlace) ? enlace(p.texto || 'Sin texto', p.enlace) : p.texto || 'Sin texto', h('span', { className: 'nombre-red' }, marcaRed(p.red, 14), REDES[p.red]), h('span', { className: 'sin-corte' }, fechaCorta(p.fecha)), p.formato, sinDato(p.vistas), sinDato(p.alcance), sinDato(p.interacciones)])),
      !todas && x.length > 10 ? h('div', { className: 'mas-registros' }, h('button', { type: 'button', onclick: () => { todas = true; pintar(); } }, `Ver las ${x.length}`)) : '');
  };
  pintar();
  return [cifras([['Publicaciones', l.length], ['Vistas', suma(l, 'vistas')], ['Interacciones', suma(l, 'interacciones'), 'Reacciones, comentarios, compartidos y guardados']]),
    h('table', { className: 'tabla por-red' }, h('thead', {}, h('tr', {}, ['Red', 'Vistas', 'Publicaciones', 'Interacciones', 'Interacciones por cada 100 vistas'].map((t, i) => h('th', { scope: 'col', className: i > 1 ? 'num' : '' }, t)))),
      h('tbody', {}, redes.map(([r, x]) => h('tr', {}, h('td', {}, h('span', { className: 'nombre-red' }, marcaRed(r), REDES[r])), h('td', { 'data-t': 'Vistas' }, h('span', { className: 'barra-red' }, h('i', { style: `width:${suma(x, 'vistas') / tope * 100}%` }), h('b', {}, numero(suma(x, 'vistas'))))),
        h('td', { className: 'num', 'data-t': 'Publicaciones' }, numero(x.length)), h('td', { className: 'num', 'data-t': 'Interacciones' }, numero(suma(x, 'interacciones'))), h('td', { className: 'num', 'data-t': 'Por cada 100 vistas' }, cada100(x)))))),
    h('div', { className: 'elegir-red' }, h('h3', {}, 'Publicaciones recientes'), filtros), lista];
}
VISTAS.buffer = vistaBuffer;
export async function verResultados(_, l) {
  l ??= await api('analitica');
  const alguna = l.some((m) => m.activa), vacia = (m) => !m.datos && !m.error && !m.avisos.length;
  vista.replaceChildren(h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.resultados), h('p', { className: 'motivo' }, 'Lo que la IA usa para recomendar. Buffer se lee como máximo una vez al día al abrir esta página; el resto, cada 6 horas.')),
    puede('editar') && h('button', { disabled: !alguna, onclick: intentar(async () => { await verResultados(_, await api('analitica/actualizar', 'POST')); avisar('Lectura terminada'); }) }, icono('actualizar'), 'Actualizar ahora')),
    ...[l.filter((m) => m.id === 'buffer' && !vacia(m)), l.filter((m) => m.id !== 'buffer' && !vacia(m)), l.filter(vacia)].filter((g) => g.length).map((g) => h('div', { className: `fuentes-datos${vacia(g[0]) ? ' vacias' : g[0].id === 'buffer' ? ' entera' : ''}` }, g.map((m) => h('section', { className: 'panel fuente' }, h('header', {}, h('h2', {}, led(m.error ? 'mal' : m.datos ? 'ok' : m.activa ? 'pend' : ''), m.nombre), h('span', {}, m.datos ? `${fechaCorta(m.desde)} a ${fechaCorta(m.hasta)} · Leído el ${momento(m.tomada_en)}` : m.activa ? 'Sin lectura todavía' : puede('admin') ? h('a', { href: '/ajustes' }, 'Conectar en Ajustes') : 'Sin conectar')),
      m.error && h('p', { className: 'mal' }, `La última lectura falló: ${m.error}`), m.avisos.map((a) => h('p', { className: 'nota' }, `No se pudo leer una parte. ${a}`)), m.datos && (VISTAS[m.id] ?? vistaRed)(m.datos))))));
}
