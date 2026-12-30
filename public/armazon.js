import { $, h, dialogo, PAGINAS, puede } from './base.js';
import { icono } from './iconos.js';
import { pieVersion } from './version.js';
import { pieCuenta } from './usuarios.js';

const GRUPOS = [
  ['Trabajo', ['hoy', 'crear', 'plan', 'consultas', 'eventos', 'resultados']],
  ['Control', ['historial', 'costos', 'marca', 'ajustes', 'usuarios', 'auditoria']],
].map(([t, l]) => [t, l.map((id) => [id, PAGINAS[id]])]); // el mismo nombre que titula cada página
/** Páginas que no son para todos. */
export const EXIGE = { crear: ['editar'], marca: ['marca'], costos: ['ajustes', 'admin'], ajustes: ['ajustes', 'admin'], usuarios: ['admin'], auditoria: ['admin'] };
const visibles = () => GRUPOS.map(([t, l]) => [t, l.filter(([id]) => !EXIGE[id] || puede(...EXIGE[id]))]);
const TEMAS = [['sistema', 'Tema del sistema'], ['claro', 'Tema claro'], ['oscuro', 'Tema oscuro']];
const EN_BARRA = ['hoy', 'plan', 'consultas', 'eventos'];

/** Qué cuenta cada página. Lo que exige revisar parpadea; las propuestas del plan solo se cuentan. */
const PENDIENTES = { hoy: ['por revisar hoy', true], historial: ['por revisar', true], eventos: ['por confirmar', true], plan: ['propuestas sin preparar', false] };
const hueco = (id) => PENDIENTES[id] && h('b', { className: `pendientes${PENDIENTES[id][1] ? ' urge' : ''}`, 'data-de': id, hidden: true });
let vistos = {};
export function pintarPendientes(p) {
  vistos = p ?? {};
  for (const b of document.querySelectorAll('.pendientes')) {
    const id = b.dataset.de, n = vistos[id] ?? 0, texto = `${n} ${PENDIENTES[id][0]}`;
    if (b.dataset.n === String(n)) continue;
    b.dataset.n = n; b.hidden = !n; b.title = texto;
    b.replaceChildren(h('i', { 'aria-hidden': 'true' }), h('span', { 'aria-hidden': 'true' }, n > 99 ? '99+' : n), h('span', { className: 'oculto' }, texto));
  }
}
const fila = (id, nombre, ruta) => h('a', { className: 'opcion', href: `/${id}`, 'aria-current': id === ruta ? 'page' : null, onclick: () => dialogo.close() },
  icono(id), h('span', {}, nombre), hueco(id));
const grupo = ([titulo, l], ruta) => [h('p', { className: 'rotulo' }, titulo), h('nav', { className: 'opciones', 'aria-label': titulo }, l.map(([id, t]) => fila(id, t, ruta)))];

function selectorTema() {
  const c = h('div', { className: 'temas', role: 'group', 'aria-label': 'Tema' });
  const pintar = () => c.replaceChildren(...TEMAS.map(([id, t]) => h('button', { type: 'button', title: t, 'aria-label': t, 'aria-pressed': String(window.tema.leer() === id), onclick: () => { window.tema.poner(id); pintar(); } }, icono(id, 15))));
  pintar();
  return c;
}
const corta = (f) => new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${f}T12:00:00Z`)).replace(/[.,]/g, '').toLowerCase();
function proxima(e) {
  const p = e.proxima;
  if (!e.ajustes.activo) return 'Generación en pausa';
  return p ? `${p.fecha === e.fecha ? 'Hoy' : corta(p.fecha)}, ${p.hora}` : 'Sin fecha programada';
}
const pie = (e) => [
  pieCuenta(e.yo),
  h(puede('admin') ? 'a' : 'p', { className: 'estado-ia', ...(puede('admin') && { href: '/ajustes', onclick: () => dialogo.close() }) }, h('span', { className: `led ${e.motor.listo ? 'ok' : 'pend'}` }), e.motor.listo ? 'IA conectada' : 'IA sin conectar'),
  h('div', { className: 'pie-fila' }, h('p', {}, h('small', {}, 'Próxima generación'), proxima(e)), selectorTema()), pieVersion()].filter(Boolean);

export function pintarArmazon(e, actual) {
  const mas = !EN_BARRA.includes(actual);
  document.body.classList.remove('sin-sesion');
  vistos = e.pendientes ?? {};
  $('#menu').replaceChildren(...visibles().flatMap((g) => grupo(g, actual)));
  $('#pie').replaceChildren(...pie(e));
  $('#inferior').replaceChildren(
    ...GRUPOS[0][1].filter(([id]) => EN_BARRA.includes(id)).map(([id, t]) => h('a', { href: `/${id}`, 'aria-current': id === actual ? 'page' : null }, h('span', {}, icono(id, 20), hueco(id)), t)),
    h('button', { type: 'button', className: mas ? 'activa' : '', onclick: () => {
      dialogo.setAttribute('aria-labelledby', 'dt');
      dialogo.replaceChildren(h('div', { className: 'simple mas' }, h('h2', { id: 'dt' }, 'Más'),
        h('nav', { className: 'opciones', 'aria-label': 'Más secciones' }, visibles().flatMap((g) => g[1]).filter(([id]) => !EN_BARRA.includes(id)).map(([id, t]) => fila(id, t, actual))), pie(e)));
      pintarPendientes(vistos); dialogo.showModal();
    } }, h('span', {}, icono('mas', 20), hueco('historial')), 'Más'));
  pintarPendientes(vistos);
}
