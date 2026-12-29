import { h, api, intentar, avisar, abrirDialogo, dialogo, cancelar, fechaCorta } from './base.js';
import { marcaRed } from './marcas.js';
import { previa } from './previa.js';

const dos = (n) => String(n).padStart(2, '0');
/** Fecha y hora de Perú de un momento, para los campos del formulario. */
const enLima = (t) => { const d = new Date(new Date(t) - 5 * 36e5).toISOString(); return { fecha: d.slice(0, 10), hora: d.slice(11, 16) }; };
/** «lun 29 dic, 10:00» en hora de Perú. */
export const cuandoSale = (iso) => new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Lima' }).format(new Date(iso));

/** Propone el día de la publicación a las 10:00 o, si ya pasó, la próxima hora en punto con al menos 15 minutos de margen. */
function sugerida(dia) {
  const t = Date.parse(`${dia}T10:00:00-05:00`);
  return enLima(t > Date.now() + 9e5 ? t : Math.ceil((Date.now() + 9e5) / 36e5) * 36e5);
}
function camposMomento(dia) {
  const s = sugerida(dia), fecha = h('input', { type: 'date', required: true, value: s.fecha, min: enLima(Date.now()).fecha, max: enLima(Date.now() + 60 * 864e5).fecha }), hora = h('input', { type: 'time', required: true, value: s.hora });
  const aviso = h('p', { className: 'nota', role: 'status' }), ver = () => { aviso.textContent = fecha.value > dia ? `Se preparó para el ${fechaCorta(dia)}. Revise que las fechas y noticias que menciona sigan vigentes.` : ''; aviso.hidden = !aviso.textContent; };
  fecha.addEventListener('change', ver); ver();
  return { leer: () => ({ fecha: fecha.value, hora: hora.value }), aviso, nodo: h('div', { className: 'dos' }, h('label', { className: 'campo' }, h('span', {}, 'Día'), fecha), h('label', { className: 'campo' }, h('span', {}, 'Hora de Perú'), hora)) };
}
/** Por qué una red todavía no se puede programar. */
const falta = (x, s) => (x.estado === 'programada' ? `Ya programada: ${cuandoSale(x.programada)}` : !['borrador', 'error'].includes(x.estado) ? 'Ya salió, o pudo salir'
  : !s.conectada ? 'Sin conectar: se publica a mano' : x.pendientes ? x.pendientes === 1 ? 'Falta confirmar 1 punto' : `Faltan confirmar ${x.pendientes} puntos` : x.avisos.find((a) => a.nivel === 'bloquea')?.texto);

/** Se aprueba una vez, viendo cada red, y Marketa publica sola a esa hora. */
export function dialogoProgramar(pub, red, salidaDe, alListo) {
  const momento = camposMomento(pub.fecha), vistaRed = h('div', { className: 'conf-previa', tabIndex: 0 }), boton = h('button', { className: 'principal' }, 'Aprobar y programar');
  const mostrar = (x) => { vistaRed.replaceChildren(previa(pub, x, { completa: true }).nodo); for (const f of filas) f.ver.setAttribute('aria-pressed', String(f.x === x)); };
  const filas = pub.piezas.map((x) => {
    const s = salidaDe(x), no = falta(x, s), c = h('input', { type: 'checkbox', checked: !no, disabled: !!no, 'aria-label': `Programar en ${x.nombre}`, onchange: () => { boton.disabled = !filas.some((f) => f.c.checked); if (c.checked) mostrar(x); } });
    return { x, s, c, ver: h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => mostrar(x) }, marcaRed(x.red, 18), h('span', {}, x.nombre, h('small', {}, no ?? (s.cuenta ? `En «${s.cuenta}»` : 'Conexión directa')))) };
  });
  boton.disabled = !filas.some((f) => f.c.checked);
  dialogo.setAttribute('aria-labelledby', 'dt');
  dialogo.replaceChildren(h('div', { className: 'conf' }, vistaRed,
    h('div', { className: 'conf-titulo', tabIndex: -1, autofocus: true }, h('h2', { id: 'dt' }, 'Aprobar y programar'), h('p', { className: 'meta' }, 'Revise cada red. A la hora elegida, Marketa publicará exactamente lo que ve aquí, sin volver a preguntar.')),
    h('form', { className: 'conf-acciones', onsubmit: intentar(async () => {
      const l = filas.filter((f) => f.c.checked);
      const nueva = await api(`publicaciones/${pub.id}/programar`, 'POST', { ...momento.leer(), piezas: l.map(({ x, s }) => ({ id: x.id, huella: x.huella, ...(s.canal && { canal: s.canal }) })) });
      dialogo.close(); await alListo(nueva);
      avisar(`Programada: ${cuandoSale(nueva.piezas.find((x) => x.id === l[0].x.id).programada)}, en ${new Intl.ListFormat('es').format(l.map((f) => f.x.nombre))}.`);
    }) },
      h('ul', { className: 'salidas' }, filas.map((f) => h('li', {}, f.c, f.ver))), momento.nodo, momento.aviso,
      h('p', { className: 'nota' }, 'Mientras esté programada no se puede cambiar; puede quitar la programación hasta que salga. El servidor debe estar encendido a esa hora.'),
      h('div', { className: 'acciones' }, boton, cancelar()))));
  mostrar(pub.piezas.find((x) => x.red === red) ?? pub.piezas[0]);
  dialogo.showModal();
}

/** Meta no deja publicar solo en grupos: Buffer avisa en el celular y una persona lo publica. */
export function dialogoRecordar(pub, x, alListo) {
  const momento = camposMomento(pub.fecha), grupo = h('select', {}, x.grupos.map((g) => h('option', { value: g.id }, g.nombre)));
  abrirDialogo('Recordatorio para un grupo', h('form', { className: 'formulario', onsubmit: intentar(async () => {
    const nueva = await api(`piezas/${x.id}/recordar`, 'POST', { ...momento.leer(), huella: x.huella, canal: grupo.value });
    dialogo.close(); await alListo(nueva); avisar('Recordatorio creado en Buffer. El aviso llegará a su celular.');
  }) },
    h('label', { className: 'campo' }, h('span', {}, 'Grupo'), grupo), momento.nodo, momento.aviso,
    h('p', { className: 'nota' }, 'Meta no permite que otras aplicaciones publiquen solas en grupos. A esa hora, la aplicación de Buffer le avisa en el celular con el texto y el archivo listos, y usted lo publica.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Crear recordatorio'), cancelar())));
}
