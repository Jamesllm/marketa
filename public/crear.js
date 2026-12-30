import { h, api, intentar, avisar, navegar } from './base.js';
import { marcaRed } from './marcas.js';
import { previa } from './previa.js';
import { icono } from './iconos.js';
import { campo, selectorArchivo } from './contenido.js';

/** Página Crear: una publicación del equipo desde cero, con la vista previa de cada red mientras se escribe. No usa la IA. */
export function paginaCrear(estado) {
  let archivo = null, actual = null, vista = null; // archivo elegido, red que se está viendo y su vista previa
  const comun = { texto: '' }, propios = {};
  const tema = h('input', { required: true, minLength: 3, maxLength: 200, placeholder: 'Por ejemplo: Visita técnica en Piura', oninput: () => pintar() }), alt = h('input', { required: true, minLength: 3, maxLength: 300 });
  const servicio = h('select', {}, h('option', { value: '' }, 'Sin indicar'), estado.servicios.map((s) => h('option', { value: s }, s)));
  const texto = h('textarea', { rows: 9, maxLength: 3000, 'aria-label': 'Texto', oninput: () => { if (distintos.checked && actual) propios[actual] = texto.value; else comun.texto = texto.value; vista?.escribir(texto.value); contar(); } });
  const cuenta = h('span', { className: 'nota' }), paraCual = h('span', {}, 'Texto'), contar = () => { cuenta.textContent = `${[...texto.value].length} caracteres`; };
  const distintos = h('input', { type: 'checkbox', onchange: () => poner() });
  const redes = estado.redes.filter((r) => estado.ajustes.redes.includes(r.id)).map((r) => ({ ...r, ayuda: h('small', {}), c: h('input', { type: 'checkbox', checked: true, onchange: () => poner() }) }));
  const marcadas = () => redes.filter((r) => r.c.checked), textoDe = (id) => (distintos.checked ? propios[id] ?? comun.texto : comun.texto);
  const fichas = h('div', { className: 'redes', role: 'tablist', 'aria-label': 'Red de la vista previa' }), muestra = h('div', {});

  const pintar = () => {
    const r = redes.find((x) => x.id === actual);
    if (!r) { vista = null; return muestra.replaceChildren(h('p', { className: 'motivo sin-previa' }, 'Elija al menos una red para ver cómo quedará.')); }
    vista = previa({ tema: tema.value || 'Tema de la publicación' }, { red: r.id, nombre: r.nombre, texto: textoDe(r.id) || 'Aquí se verá su texto.', visual: { formato: archivo?.formato ?? 'imagen', alt: alt.value, local: archivo?.url ?? null } }, { completa: true });
    muestra.replaceChildren(vista.nodo);
  };
  /** Ajusta las redes al archivo elegido y muestra el texto que corresponde. */
  function poner() {
    for (const r of redes) {
      const cabe = !archivo || r.formatos.includes(archivo.formato);
      if (!cabe) r.c.checked = false;
      r.c.disabled = !cabe; r.ayuda.textContent = r.formatos.length > 1 ? '' : r.formatos[0] === 'video' ? 'Solo video' : 'Solo imagen';
    }
    const l = marcadas();
    if (!l.some((r) => r.id === actual)) actual = l[0]?.id ?? null;
    fichas.replaceChildren(...l.map((r) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(r.id === actual), onclick: () => { actual = r.id; poner(); } }, marcaRed(r.id, 16), r.nombre)));
    fichas.hidden = !l.length;
    texto.value = actual ? textoDe(actual) : comun.texto;
    paraCual.textContent = distintos.checked && actual ? `Texto para ${redes.find((r) => r.id === actual).nombre}` : 'Texto para todas las redes';
    contar(); pintar();
  }
  const selector = selectorArchivo((f, url) => { archivo = { formato: f.type === 'video/mp4' ? 'video' : 'imagen', url }; poner(); });

  const crear = intentar(async () => {
    const l = marcadas().map((r) => r.id);
    if (!l.length) throw new Error('Elija al menos una red.');
    const vacia = l.find((id) => !textoDe(id).trim());
    if (vacia) { actual = vacia; poner(); texto.focus(); throw new Error(distintos.checked ? `Falta el texto de ${redes.find((r) => r.id === vacia).nombre}.` : 'Escriba el texto.'); }
    const { id } = await api('propias', 'POST', { datos: await selector.leer(), alt: alt.value, tema: tema.value, servicio: servicio.value, texto: textoDe(l[0]), redes: l, ...(distintos.checked && { textos: Object.fromEntries(l.map((r) => [r, textoDe(r)])) }) });
    navegar(`/publicaciones/${id}`); avisar('Publicación creada. Confirme la verificación para publicarla o programarla.');
  });
  const nodo = h('form', { className: 'mesa crear', onsubmit: crear },
    h('div', { className: 'panel formulario' },
      h('div', { className: 'campo' }, h('span', {}, 'Imagen o video'), selector.nodo),
      h('div', { className: 'campo' }, h('span', {}, 'Redes'), h('div', { className: 'elegir-redes', role: 'group', 'aria-label': 'Redes' }, redes.map((r) => h('label', {}, marcaRed(r.id, 20), h('span', {}, r.nombre, r.ayuda), r.c)))),
      campo('Tema', tema, 'Para reconocerla en el historial. También es el título en YouTube y en el artículo de su web.'),
      h('div', { className: 'campo' }, paraCual, texto, cuenta),
      h('label', { className: 'check' }, distintos, 'Escribir un texto distinto para cada red'),
      campo('Texto alternativo', alt, 'Describe lo que se ve, para quien no puede verlo.'),
      campo('Servicio', servicio),
      h('p', { className: 'nota' }, 'Crear no gasta IA y no publica nada. En el siguiente paso la revisa y elige publicarla o programarla.'),
      h('div', { className: 'acciones' }, h('button', { className: 'principal' }, icono('agregar'), 'Crear publicación'))),
    h('aside', { className: 'panel lado', 'aria-label': 'Vista previa' }, fichas, muestra));
  poner();
  return nodo;
}
