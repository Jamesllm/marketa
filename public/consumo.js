import { h, enlace, fechaCorta } from './base.js';

const NOMBRES = { publicaciones: 'Publicaciones', plan: 'Plan de la semana', eventos: 'Búsqueda de eventos', consultas: 'Consultas', anterior: 'Antes de este registro' };
const modeloCorto = (m) => m.replace(/^claude-/, '').replace(/-20\d{6}$/, '').replace(/^([a-z]+)-(\d+)-?(\d*)$/, (_, n, a, b) => `${n[0].toUpperCase()}${n.slice(1)} ${a}${b && `.${b}`}`);
const numero = (n) => new Intl.NumberFormat('es-PE').format(n);
const dinero = (n) => (n > 0 && n < 0.01 ? 'menos de US$ 0.01' : `US$ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const svg = (t, a, ...hijos) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...hijos); return e; };

/** Una columna por día. Al pasar el cursor, tocar o enfocar se lee el valor de ese día. */
function columnas(titulo, total, dias, campo, texto) {
  const max = Math.max(...dias.map((d) => d[campo])), lectura = h('span', { className: 'lectura', role: 'status' }), leer = (d) => () => { lectura.textContent = d ? `${fechaCorta(d.fecha)}: ${texto(d[campo])}` : ''; };
  return h('div', {}, h('h4', {}, titulo, h('strong', { className: 'cifra' }, texto(total))),
    h('div', { className: 'columnas', role: 'group', 'aria-label': `${titulo}, por día`, onmouseleave: leer(null) }, dias.map((d) => {
      const barra = h('i', {}); barra.style.height = max && d[campo] ? `max(3px, ${d[campo] / max * 100}%)` : '0';
      return h('span', { ...(d[campo] && { tabIndex: 0, role: 'img', 'aria-label': `${fechaCorta(d.fecha)}: ${texto(d[campo])}` }), onmouseenter: leer(d), onfocus: leer(d), onclick: leer(d) }, barra);
    })),
    h('p', { className: 'extremos' }, h('span', {}, fechaCorta(dias[0].fecha)), lectura, h('span', {}, 'Hoy')));
}

function pastel(usos, total) {
  let a = -Math.PI / 2;
  const punto = (x) => `${16 + 16 * Math.cos(x)} ${16 + 16 * Math.sin(x)}`;
  return svg('svg', { viewBox: '0 0 32 32', class: 'pastel', role: 'img', 'aria-label': 'Reparto del gasto por tipo de trabajo' }, ...usos.filter((u) => u.costo > 0).map((u) => {
    const parte = u.costo / total, desde = a, clase = `porcion uso-${u.uso}`; a += parte * 2 * Math.PI;
    const forma = parte > 0.9999 ? svg('circle', { cx: 16, cy: 16, r: 16, class: clase }) : svg('path', { class: clase, d: `M16 16L${punto(desde)}A16 16 0 ${parte > 0.5 ? 1 : 0} 1 ${punto(a)}Z` });
    const t = svg('title', {}); t.textContent = `${NOMBRES[u.uso]}: ${dinero(u.costo)}`; forma.append(t);
    return forma;
  }));
}

/** Gasto de la IA en los últimos 30 días. El costo se calcula aquí con las tarifas públicas de Anthropic. */
export function consumoIA({ total: t, dias, usos, modelos = [], anterior }) {
  const antes = usos.find((u) => u.uso === 'anterior'); // solo se conoce su total
  const previo = antes ? 'Lo anterior a este registro se tomó de Claude Console. Sus tokens son solo los del plan, porque los demás no se guardaron.' : anterior > 0 && `Antes de llevar este registro se usaron ${numero(anterior)} tokens en planes y publicaciones; no hay detalle para calcular su costo.`;
  const consola = ['El cobro real y su saldo están en ', enlace('Claude Console', 'https://platform.claude.com/usage'), '.'];
  if (!t.llamadas) return h('div', { className: 'consumo' }, h('h3', {}, 'Consumo de los últimos 30 días'), h('p', { className: 'nota' }, 'Los gráficos aparecerán con el próximo trabajo de la IA. ', previo, previo && ' ', consola));
  const orden = Object.keys(NOMBRES).map((k) => usos.find((u) => u.uso === k)).filter(Boolean);
  return h('div', { className: 'consumo' }, h('h3', {}, 'Consumo de los últimos 30 días'),
    h('div', { className: 'graficos' }, columnas('Dinero (estimado)', t.costo, dias, 'costo', dinero), columnas('Tokens', t.tokens, dias, 'tokens', numero)),
    h('div', {}, h('h4', {}, 'En qué se gastó'), h('div', { className: 'reparto' }, t.costo > 0 && pastel(orden, t.costo),
      h('ul', {}, orden.map((u) => h('li', { className: `uso-${u.uso}` }, h('span', {}, NOMBRES[u.uso]), h('strong', {}, dinero(u.costo)), h('span', {}, `${numero(u.tokens)} tokens`)))))),
    modelos.length > 0 && h('div', {}, h('h4', {}, 'Por modelo'), h('ul', { className: 'modelos' }, modelos.map((m) => h('li', {}, h('span', {}, modeloCorto(m.modelo)), h('strong', {}, dinero(m.costo)), h('span', {}, `${numero(m.tokens)} tokens`))))),
    h('p', { className: 'nota' }, `${antes ? 'Desde que hay registro. ' : ''}Entrada: ${numero(t.entrada - (antes?.entrada ?? 0))}. Salida: ${numero(t.salida)}. Caché: ${numero(t.cache)}. Búsquedas web: ${numero(t.busquedas - (antes?.busquedas ?? 0))}.`,
      t.parciales > 0 && ` ${t.parciales === 1 ? 'Una llamada se cortó' : `${t.parciales} llamadas se cortaron`} antes de terminar y su costo real puede ser algo mayor.`,
      t.sinPrecio > 0 && ' Una parte usó un modelo sin tarifa registrada y no suma dinero.'),
    h('p', { className: 'nota' }, previo, previo && ' ', consola));
}
