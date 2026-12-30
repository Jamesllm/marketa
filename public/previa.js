import { h } from './base.js';
import { icono } from './iconos.js';
import { urlLogo } from './logo.js';

/** Cada red ordena, recorta y rotula distinto; la vista previa imita su publicación en el inicio. */
const RED = {
  linkedin: { mas: '…más', acciones: [['gusta', 'Recomendar'], ['comentar', 'Comentar'], ['difundir', 'Compartir'], ['avion', 'Enviar']] },
  facebook: { mas: '… Ver más', acciones: [['gusta', 'Me gusta'], ['comentar', 'Comentar'], ['compartir', 'Compartir']] },
  instagram: { mas: '… más', acciones: [['corazon'], ['comentar'], ['avion'], ['guardar']] },
  x: { mas: '… Mostrar más', acciones: [['comentar'], ['difundir'], ['corazon'], ['guardar'], ['avion']] },
  threads: { mas: '… más', acciones: [['corazon'], ['comentar'], ['difundir'], ['avion']] },
  tiktok: { mas: '… más', acciones: [['corazon'], ['comentar'], ['guardar'], ['compartir']], vertical: true },
  youtube: { mas: '… más', acciones: [['gusta'], ['comentar'], ['compartir']], vertical: true },
};
const ENLACE = { instagram: /(#[\p{L}\d_]+)/u, otras: /(#[\p{L}\d_]+|https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:pe|com)(?:\/\S*)?)/u };
const conEnlaces = (texto, red) => texto.split(ENLACE[red] ?? ENLACE.otras).map((t, i) => (i % 2 ? h('span', { className: 'enl' }, t) : t));

function medio(pub, { red, visual }) {
  // `local`: un archivo que todavía no se envía al servidor, en la página Crear.
  if (visual.local === null) return h('div', { className: 'red-sin-archivo' }, icono('subir', 24), 'Suba una imagen o un video');
  if (visual.formato !== 'video') return h('img', { src: visual.local ?? `/imagen/${pub.id}?red=${red}&v=${visual.v}`, alt: visual.alt });
  const v = h('video', { src: visual.local ?? `/video/${pub.id}?red=${red}&v=${visual.v}`, playsInline: true, muted: true, preload: 'metadata', 'aria-label': visual.alt });
  const b = h('button', { type: 'button', 'aria-label': 'Reproducir o pausar el video', onclick: () => (v.paused ? v.play() : v.pause()) }, h('span', {}, icono('reproducir', 24)));
  const caja = h('div', { className: 'reproductor' }, v, b);
  for (const e of ['play', 'pause', 'ended']) v.addEventListener(e, () => caja.classList.toggle('andando', !v.paused && !v.ended));
  return caja;
}

/** El artículo en la web: imagen, título y texto completo. */
function articulo(pub, pieza) {
  const texto = h('div', { className: 'red-texto' }), escribir = (t) => texto.replaceChildren(...conEnlaces(t, 'directus'));
  escribir(pieza.texto);
  return { escribir, nodo: h('article', { className: 'red articulo', 'aria-label': 'Vista previa del artículo' }, medio(pub, pieza), h('div', { className: 'red-cuerpo' }, h('h3', {}, pub.tema), texto)) };
}

/** Devuelve la publicación como se vería en su red. `escribir` cambia el texto sin recargar la imagen ni el video. */
export function previa(pub, pieza, { completa = false } = {}) {
  if (pieza.red === 'directus') return articulo(pub, pieza);
  const { red } = pieza, r = RED[red], insta = red === 'instagram';
  const texto = h('div', { className: 'red-texto' }), mas = h('button', { type: 'button', className: 'red-mas', onclick: () => { abierta = true; medir(); } }, r.mas);
  let abierta = completa;
  const medir = () => {
    texto.classList.toggle('corta', !abierta);
    mas.hidden = abierta || texto.scrollHeight <= texto.clientHeight + 1;
  };
  const cuerpo = h('div', { className: 'red-cuerpo' }, texto, mas);
  const cabeza = h('div', { className: 'red-cabeza' }, h('img', { src: urlLogo(), alt: '' }),
    h('div', {}, h('strong', {}, 'DRAGO'), !insta && h('small', {}, 'Ahora · ', icono('internet', 12))), icono('puntos', 20));
  const acciones = h('div', { className: 'red-acciones', 'aria-hidden': 'true' }, r.acciones.map(([i, t]) => h('span', {}, icono(i, insta || r.vertical ? 24 : 18), t)));
  if (r.vertical) { // pantalla completa: el texto y los iconos van encima
    const pie = h('div', { className: 'red-encima' }, h('div', { className: 'red-cabeza' }, h('img', { src: urlLogo(), alt: '' }), h('strong', {}, 'DRAGO')), red === 'youtube' ? h('p', {}, pub.tema) : cuerpo);
    const nodo = h('article', { className: `red vertical ${red}`, 'aria-label': `Vista previa en ${pieza.nombre}` }, h('div', { className: 'red-pantalla' }, medio(pub, pieza), acciones, pie),
      red === 'youtube' && h('div', { className: 'red-descripcion' }, h('strong', {}, 'Descripción'), cuerpo));
    return conTexto(nodo);
  }
  const nodo = h('article', { className: `red ${red}`, 'aria-label': `Vista previa en ${pieza.nombre}` }, cabeza, ...(insta ? [medio(pub, pieza), acciones, cuerpo] : [cuerpo, medio(pub, pieza), acciones]));
  return conTexto(nodo);

  function conTexto(nodo) {
    const escribir = (t) => { texto.replaceChildren(insta ? h('strong', {}, 'DRAGO ') : '', ...conEnlaces(t, red)); medir(); };
    escribir(pieza.texto);
    new ResizeObserver(medir).observe(cuerpo); // recién insertada o al cambiar de ancho
    return { nodo, escribir };
  }
}
