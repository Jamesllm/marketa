export const $ = (s) => document.querySelector(s);
export const vista = $('#vista'), dialogo = $('#dialogo');

/** Crea elementos sin interpretar HTML: los textos de la IA nunca se ejecutan. */
export function h(tag, props = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && !k.startsWith('aria')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat().filter((x) => x != null && x !== false));
  return e;
}
/** Quién usa la web. El servidor comprueba cada permiso; aquí solo se evita mostrar lo que no podrá hacer. */
export const sesion = { yo: null };
export const puede = (...l) => l.some((p) => sesion.yo?.permisos.includes(p));
/** Cada página tiene su dirección: /plan, /eventos, /publicaciones/12. */
export const PAGINAS = { hoy: 'Hoy', crear: 'Crear', plan: 'Plan', consultas: 'Consultas', eventos: 'Eventos', resultados: 'Resultados', historial: 'Historial', costos: 'Costos', marca: 'Marca', ajustes: 'Ajustes', usuarios: 'Usuarios', auditoria: 'Auditoría', publicaciones: 'Historial' };
export const ruta = () => location.pathname.replace(/^\/|\/$/g, '') || 'hoy';
export function navegar(a) {
  if (a === location.pathname) return;
  history.pushState(null, '', a);
  window.dispatchEvent(new Event('navegar'));
}

let tAviso;
export function avisar(t, malo = false) {
  // Popover: se ve por encima del diálogo abierto.
  const a = $('#aviso');
  clearTimeout(tAviso);
  if (a.matches(':popover-open')) a.hidePopover();
  a.classList.toggle('mal', malo); a.showPopover(); a.textContent = t;
  tAviso = setTimeout(() => { a.hidePopover(); a.textContent = ''; }, malo ? 10000 : 6000);
}

const PARTE = 768 * 1024;
const enviar = (ruta, metodo, body, mas) => fetch(`/api/${ruta}`, metodo === 'GET' ? {} : { method: metodo, headers: { 'Content-Type': 'application/json', ...mas }, body })
  .catch(() => { throw new Error('No hay conexión con el servidor.'); });
/** Lo que pesa más de 900 KB viaja en partes: los servidores web suelen rechazar pedidos grandes. */
async function enPartes(todo) {
  const { id } = await api('partes', 'POST'), total = Math.ceil(todo.size / PARTE);
  let n = 0;
  const llevar = async () => {
    while (n < total) {
      const i = n++, parte = todo.slice(i * PARTE, (i + 1) * PARTE);
      const mandar = async () => leer(await enviar(`partes/${id}?n=${i}`, 'POST', parte, { 'Content-Type': 'application/octet-stream' }));
      await mandar().catch(mandar); // una parte perdida se repite una vez
    }
  };
  await Promise.all([llevar(), llevar(), llevar()]);
  return { 'X-Partes': `${id}:${total}` };
}
/** Si no llega JSON, respondió otro programa que está delante de Marketa, o se cortó. */
async function leer(r) {
  const j = await r.text().then(JSON.parse).catch(() => null);
  if (!j) throw new Error(r.status === 413 ? 'El archivo pesa más de lo que acepta su servidor web (nginx o similar).' : 'Se cortó la respuesta del servidor. Recargue la página y revise cómo quedó antes de repetirlo.');
  if ((!r.ok || j.fallo) && r.status !== 401 && !j.cambiar) throw new Error(j.error || 'Algo falló en el servidor.');
  return j;
}
export async function api(ruta, metodo = 'GET', cuerpo) {
  let body = JSON.stringify(cuerpo ?? {}), mas;
  if (body.length > 900000) { mas = await enPartes(new Blob([body])); body = '{}'; }
  const r = await enviar(ruta, metodo, body, mas);
  if (metodo !== 'GET' && !['entrar', 'salir', 'partes'].includes(ruta)) window.dispatchEvent(new Event('cambio'));
  const j = await leer(r);
  if (r.status === 401 && ruta !== 'entrar') { window.dispatchEvent(new Event('sin-sesion')); throw Object.assign(new Error('Inicie sesión.'), { silencio: true }); }
  if (j.cambiar) { window.dispatchEvent(new Event('clave-temporal')); throw Object.assign(new Error(j.error), { silencio: true }); }
  if (!r.ok) throw new Error(j.error || 'Algo falló en el servidor.');
  return j;
}
export const giro = () => h('span', { className: 'giro', 'aria-hidden': 'true' });
const HACIENDO = { Guardar: 'Guardando', Buscar: 'Buscando', Generar: 'Iniciando', Preparar: 'Iniciando', Probar: 'Probando', Comprobar: 'Comprobando', Cancelar: 'Cancelando', Quitar: 'Quitando', Copiar: 'Copiando', Consultar: 'Enviando', Cambiar: 'Guardando', Cerrar: 'Cerrando', Actualizar: 'Actualizando', Cargar: 'Cargando',
  Eliminar: 'Eliminando', Subir: 'Subiendo', Crear: 'Creando', Rechazar: 'Rechazando', Recuperar: 'Recuperando', Continuar: 'Guardando', Reescribir: 'Escribiendo', Escribir: 'Escribiendo', Ingresar: 'Ingresando', 'Sí,': 'Publicando', Aprobar: 'Programando' };
/** Barra superior: alguna acción sigue en marcha, aunque se haya iniciado desde una lista o un archivo. */
let enMarcha = 0;
export async function conBarra(f) {
  const t = setTimeout(() => document.body.classList.add('trabajando'), 150);
  enMarcha++;
  try { return await f(); } finally { clearTimeout(t); if (!--enMarcha) document.body.classList.remove('trabajando'); }
}
/** El botón se bloquea al instante y, si la respuesta demora, dice qué está haciendo. */
function ocupar(b) {
  if (!(b instanceof HTMLButtonElement)) return () => {};
  const antes = [...b.childNodes], texto = b.textContent.trim();
  b.disabled = true;
  const t = setTimeout(() => {
    if (b.role === 'tab') return;
    b.setAttribute('aria-busy', 'true');
    const haciendo = HACIENDO[texto.split(' ')[0]];
    b.replaceChildren(giro(), haciendo ? `${haciendo}…` : texto);
  }, 150);
  return () => { clearTimeout(t); if (b.ariaBusy) { b.removeAttribute('aria-busy'); b.replaceChildren(...antes); } b.disabled = false; };
}
export const intentar = (f) => async (ev) => {
  ev?.preventDefault?.();
  const de = ev?.submitter ?? ev?.currentTarget, soltar = ocupar(de instanceof HTMLFormElement ? de.querySelector('button.principal') : de);
  try { await conBarra(() => f(ev)); } catch (e) { if (!e.silencio) avisar(e.message, true); } finally { soltar(); }
};
/** Corta de verdad el trabajo de la IA; lo ya consumido no se recupera. */
export const botonCancelar = (clave, alCancelar) => puede('ia') && h('button', { type: 'button', className: 'cancelar', onclick: intentar(async () => {
  if (!confirm('¿Cancelar este trabajo? Se pierde lo avanzado, y lo que la IA ya consumió sí se cobra.')) return;
  await api(`trabajos/${clave}/cancelar`, 'POST');
  vistos.clear(); await alCancelar(); avisar('Cancelado. La IA dejó de trabajar en esto.');
}) }, 'Cancelar');
export const textoAvance = (a) => (a && a.busquedas + a.paginas ? ` Búsquedas: ${a.busquedas}. Páginas abiertas: ${a.paginas}.` : '');
/** Avisa una sola vez cuando termina un trabajo largo que se vio en marcha. */
const vistos = new Set();
export function alTerminar(trabajo, enCurso, avisarFin) {
  if (enCurso) vistos.add(trabajo); else if (vistos.delete(trabajo)) avisarFin();
}
/** "hace 3 min": da idea de cuánto lleva un trabajo. La base guarda la hora en UTC. */
export const lleva = (t) => { const m = Math.floor((Date.now() - new Date(`${t.replace(' ', 'T')}Z`)) / 60000); return m < 1 ? 'Empezó hace un momento.' : `Empezó hace ${m} min.`; };

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const fechaLarga = (f) => {
  const s = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`));
  return s[0].toUpperCase() + s.slice(1);
};
export const fechaCorta = (f) => new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`));
/** Hoja de calendario: día de la semana, número y mes. */
export const hojaDia = (f) => {
  const x = (o) => new Intl.DateTimeFormat('es-PE', { ...o, timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`)).replace('.', '').toLowerCase();
  return h('div', { className: 'dia', title: fechaLarga(f) }, h('span', {}, x({ weekday: 'short' })), h('b', {}, Number(f.slice(8))), h('span', {}, x({ month: 'short' })));
};
export const led = (c = '') => h('span', { className: `led ${c}`, 'aria-hidden': 'true' });
export const enlace = (t, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, t);
/** La base guarda la hora en UTC. */
export const momento = (t) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' }).format(new Date(`${t.replace(' ', 'T')}Z`));
export const FORMATO = { imagen: 'Imagen', video: 'Video' };
// Un clic fuera cierra el diálogo; no si se empezó a arrastrar desde dentro, por ejemplo al seleccionar texto.
const afuera = (e) => { const r = dialogo.getBoundingClientRect(); return e.target === dialogo && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
let empezoFuera = false;
dialogo.addEventListener('pointerdown', (e) => { empezoFuera = afuera(e); });
dialogo.addEventListener('click', (e) => { if (empezoFuera && afuera(e)) dialogo.close(); });
dialogo.addEventListener('close', () => { if (!dialogo.open) dialogo.replaceChildren(); }); // detiene el video
export function abrirDialogo(titulo, ...hijos) {
  dialogo.setAttribute('aria-labelledby', 'dt');
  dialogo.replaceChildren(h('div', { className: 'simple' }, h('h2', { id: 'dt' }, titulo), ...hijos));
  dialogo.showModal();
}
/** Lee un archivo elegido por la persona. */
export const enBase64 = (f) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] ?? ''); r.onerror = () => mal(new Error('No se pudo leer el archivo.')); r.readAsDataURL(f); });
export const selectorFormato = (v, admite = Object.keys(FORMATO)) => h('select', { disabled: admite.length < 2 }, Object.entries(FORMATO).filter(([k]) => admite.includes(k)).map(([k, t]) => h('option', { value: k, selected: k === v }, k === 'video' ? 'Video vertical, sin sonido' : t)));
export const cancelar = () => h('button', { type: 'button', onclick: () => dialogo.close() }, 'Cancelar');
