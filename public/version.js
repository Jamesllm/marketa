import { h, puede, dialogo, api, intentar, abrirDialogo, fechaCorta, giro } from './base.js';
import { icono } from './iconos.js';

let sistema = null, nuevas = null, viendo = false;
const pies = new Set();
const hayNueva = () => nuevas?.nuevas[0]?.version;
function repintar() { for (const p of pies) if (p.isConnected) pintarPie(p); else pies.delete(p); }
function pintarPie(p) {
  p.hidden = !sistema;
  if (sistema) p.replaceChildren(h('span', {}, `Versión ${sistema.version}`), hayNueva() ? h('strong', {}, `Hay una nueva: ${hayNueva()}`) : '');
}
/** Al entrar se usa lo que el servidor recuerda; al abrir la ventana se vuelve a preguntar a GitHub. */
let pedido;
const cargar = () => (pedido ??= api('sistema').then(async (s) => { sistema = s; repintar(); nuevas = await api('sistema/nuevas'); repintar(); }).catch(() => { pedido = null; }));

/** Va al pie del menú: qué versión hay y si salió otra. */
export function pieVersion() {
  const b = h('button', { type: 'button', className: 'version', hidden: true, onclick: () => abrirVersion() });
  pies.add(b); pintarPie(b); cargar();
  return b;
}
const notas = (l) => l.map((v) => h('article', { className: 'novedad' }, h('h3', {}, `Marketa ${v.version}`, v.fecha && h('span', { className: 'nota' }, fechaCorta(v.fecha))),
  v.notas.length ? v.notas.map((s) => [h('p', { className: 'meta' }, s.titulo), h('ul', {}, s.puntos.map((p) => h('li', {}, p)))]).flat() : h('p', { className: 'nota' }, 'Sin notas para esta versión.')));

const TEXTO = { pedida: 'Solicitud enviada. El servidor va a empezar.', 'en curso': 'Actualizando: respaldo, descarga y reinicio.', reinicio: 'Marketa se está reiniciando.' };
/** Solo mientras se actualiza se pregunta cada 3 segundos, y es al propio servidor. */
async function seguir(caja) {
  viendo = true;
  const limite = Date.now() + 18e5; let fallos = 0;
  while (caja.isConnected && Date.now() < limite) {
    let e;
    try { e = await api('sistema/actualizacion'); fallos = 0; } catch (x) { if (x.silencio) break; fallos++; e = { estado: 'reinicio' }; }
    if (!caja.isConnected) break;
    if (e.estado === 'lista') { caja.replaceChildren(h('p', { className: 'franja curso' }, `Listo: Marketa ${e.version}. Recargando…`)); setTimeout(() => location.reload(), 1500); break; }
    if (e.estado === 'fallo') { caja.replaceChildren(h('p', { className: 'franja mal' }, `La actualización falló. Marketa sigue en la versión ${e.version} y sus datos no cambiaron.`), e.registro ? h('pre', { className: 'registro' }, e.registro) : ''); break; }
    caja.replaceChildren(h('p', { className: 'franja curso', role: 'status' }, giro(), h('span', {}, `${TEXTO[e.estado] ?? TEXTO.pedida} ${fallos > 40 ? 'Está demorando más de lo normal; revise el servidor con: sudo marketa logs' : 'Tarda unos minutos. Puede cerrar esta ventana.'}`)), e.registro ? h('pre', { className: 'registro' }, e.registro) : '');
    await new Promise((r) => setTimeout(r, 3000));
  }
  viendo = false;
}

export async function abrirVersion() {
  const caja = h('div', { className: 'avance-version' }), cuerpo = h('div', { className: 'novedades' }, h('p', { className: 'meta en-curso' }, giro(), 'Buscando versiones nuevas'));
  abrirDialogo('Versión y novedades', caja, cuerpo, h('div', { className: 'acciones' }, h('button', { type: 'button', onclick: () => dialogo.close() }, 'Cerrar')));
  await cargar();
  if (sistema) { nuevas = await api('sistema/nuevas?ahora=1').catch(() => nuevas); repintar(); }
  if (!cuerpo.isConnected) return;
  if (!sistema) return cuerpo.replaceChildren(h('p', { className: 'franja' }, 'Reinicie el servidor de Marketa para ver la versión y las actualizaciones.'));
  const l = nuevas?.nuevas ?? [], instaladas = sistema.cambios, hay = l.length > 0;
  const boton = h('button', { type: 'button', className: 'principal', onclick: intentar(async () => { await api('sistema/actualizar', 'POST'); acciones.remove(); seguir(caja); }) }, icono('actualizar'), `Actualizar a la ${hayNueva()}`);
  const acciones = h('div', { className: 'acciones' }, boton);
  cuerpo.replaceChildren(...[
    h('p', {}, 'Versión instalada: ', h('strong', {}, sistema.version), hay ? '' : nuevas?.error ? `. ${nuevas.error}` : '. Está al día.'),
    hay && !puede('admin') && h('p', { className: 'nota' }, 'Un administrador puede actualizar.'),
    hay && puede('admin') && sistema.boton && h('p', { className: 'nota' }, 'Antes de actualizar se guarda un respaldo. Marketa se reinicia y deja de responder alrededor de un minuto.'),
    hay && puede('admin') && sistema.boton && acciones,
    hay && puede('admin') && !sistema.boton && h('p', { className: 'franja' }, sistema.servidor ? ['Para actualizar con un botón, active la opción en el servidor: ', h('code', {}, 'sudo marketa ui-update enable')] : ['Esta Marketa corre sin Docker. Para actualizarla, detenga el servidor y ejecute ', h('code', {}, 'git pull'), ', ', h('code', {}, 'npm install'), ' y ', h('code', {}, 'npm start'), '.']),
    ...notas(l),
    instaladas.length > 0 && h('details', { open: !hay }, h('summary', {}, 'Novedades de la versión instalada y anteriores'), ...notas(instaladas)),
  ].filter(Boolean));
  if (sistema.boton && puede('admin') && !viendo) { const e = await api('sistema/actualizacion').catch(() => null); if (['pedida', 'en curso'].includes(e?.estado)) { acciones.remove(); seguir(caja); } }
}
