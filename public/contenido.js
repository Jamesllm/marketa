import { h, api, intentar, avisar, abrirDialogo, dialogo, cancelar, giro, botonCancelar, enBase64, selectorFormato, navegar } from './base.js';
import { dinero } from './consumo.js';
import { icono } from './iconos.js';
import { marcaRed } from './marcas.js';

const TIPOS = 'image/png,image/jpeg,image/webp,video/mp4';
export const campo = (t, x, ayuda) => h('label', { className: 'campo' }, h('span', {}, t), x, ayuda && h('small', { className: 'nota' }, ayuda));

/** Elegir o soltar un archivo, con vista previa antes de enviarlo. */
export function selectorArchivo(alElegir = () => {}) {
  let elegido = null, url;
  const muestra = h('div', { className: 'archivo-muestra', hidden: true }), nombre = h('strong', {}, 'Elija un archivo o suéltelo aquí');
  const poner = (f) => {
    if (!f) return;
    if (!TIPOS.split(',').includes(f.type)) return avisar('Suba una imagen PNG, JPG o WebP, o un video MP4.', true);
    if (f.size > (f.type === 'video/mp4' ? 100e6 : 25e6)) return avisar(f.type === 'video/mp4' ? 'El video pesa más de 100 MB.' : 'La imagen pesa más de 25 MB.', true);
    elegido = f; URL.revokeObjectURL(url); url = URL.createObjectURL(f); nombre.textContent = f.name; muestra.hidden = false;
    muestra.replaceChildren(f.type === 'video/mp4' ? h('video', { src: url, controls: true, muted: true }) : h('img', { src: url, alt: 'Archivo elegido' }));
    alElegir(f, url);
  };
  const entrada = h('input', { type: 'file', accept: TIPOS, 'aria-label': 'Imagen o video', onchange: (ev) => poner(ev.target.files[0]) });
  const zona = h('label', { className: 'archivo-zona' }, icono('subir', 20), nombre, h('span', { className: 'nota' }, 'Imagen PNG, JPG o WebP, o video MP4 de hasta 100 MB'), entrada);
  zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('encima'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('encima'));
  zona.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('encima'); poner(e.dataTransfer.files[0]); });
  return { nodo: h('div', { className: 'archivo' }, zona, muestra), leer: async () => { if (!elegido) throw new Error('Elija una imagen o un video.'); return enBase64(elegido); } };
}

/** Para usar lo mismo en las otras redes de la publicación que todavía no salen. */
function enLasDemas(pub, pieza, cada) {
  const otras = pub.piezas.filter((x) => x.red !== pieza.red && ['borrador', 'error'].includes(x.estado)), c = h('input', { type: 'checkbox' });
  return { leer: () => c.checked, nodo: otras.length > 0 && h('label', { className: 'check' }, c, h('span', {}, `Usar también en ${new Intl.ListFormat('es').format(otras.map((x) => x.nombre))}${cada}`)) };
}

/** Otra imagen u otro video con la IA, para la red elegida. Los textos no cambian y no se investiga de nuevo. */
export function dialogoOtroVisual(pub, pieza, alListo, inicial = pieza.visual.formato) {
  const { formatos, medida } = pieza.visual, formato = selectorFormato(inicial, formatos), que = h('textarea', { rows: 4, maxLength: 1000, placeholder: 'Por ejemplo: titular más corto y use la foto del tablero' });
  const demas = enLasDemas(pub, pieza, ', cada una con su medida'), nota = h('small', { className: 'nota' });
  const decir = () => { nota.textContent = formato.value === 'video' ? 'Sale en 1080 x 1920, vertical y sin sonido.' : `Sale en ${medida}, la medida para ${pieza.red === 'directus' ? 'el artículo de su web' : pieza.nombre}.`; };
  // El costo se ve antes de pedirlo. Es un cálculo del servidor: no usa la IA.
  const costo = h('p', { className: 'costo-previo', role: 'status' }, 'Calculando el costo…'), boton = h('button', { className: 'principal' }, 'Generar');
  const estimar = async () => {
    const f = formato.value, que_ = f === 'video' ? 'video' : 'imagen';
    boton.textContent = `Generar ${que_}`; costo.textContent = 'Calculando el costo…';
    let e = null;
    try { e = (await api(`publicaciones/${pub.id}/estimacion?${new URLSearchParams({ red: pieza.red, formato: f })}`)).estimado; } catch { /* se dice abajo */ }
    if (formato.value !== f) return;
    costo.replaceChildren(...(e ? [h('strong', {}, `Costo estimado: ${dinero(e.costo)}`), h('span', {}, `Si la IA tiene que corregir, hasta ${dinero(e.maximo)}.`)] : ['No se pudo estimar el costo con el modelo actual.']));
  };
  formato.addEventListener('change', () => { decir(); estimar(); }); decir(); estimar();
  const hacer = intentar(async () => {
    const d = { red: pieza.red, formato: formato.value, instruccion: que.value, todas: demas.leer() }, video = d.formato === 'video';
    const curso = h('div', { className: 'formulario' }, h('p', { className: 'escribiendo', role: 'status' }, giro(), video ? 'Preparando el video. Suele tardar de 1 a 2 minutos.' : 'Preparando la imagen. Suele tardar menos de un minuto.'), h('div', { className: 'acciones' }, botonCancelar(`v${pub.id}`, async () => {})));
    abrirDialogo(`${video ? 'Otro video' : 'Otra imagen'} para ${pieza.nombre}`, curso);
    try { await alListo(await api(`publicaciones/${pub.id}/visual`, 'POST', d)); avisar(video ? 'Video nuevo. Revíselo y confírmelo en la verificación.' : 'Imagen nueva. Revísela y confírmela en la verificación.'); }
    catch (e) { if (!/^Se canceló/.test(e.message)) throw e; } finally { if (curso.isConnected) dialogo.close(); }
  });
  abrirDialogo(`Generar para ${pieza.nombre}`, h('form', { className: 'formulario', onsubmit: (ev) => { ev.preventDefault(); if (dialogo.open) dialogo.close(); hacer(); } },
    h('div', { className: 'campo' }, h('label', { className: 'campo' }, h('span', {}, 'Qué generar'), formato), nota), campo('Instrucciones (opcional)', que, 'Sin instrucciones, la IA propone una alternativa distinta.'), demas.nodo,
    h('p', { className: 'nota' }, 'Usa los datos de los textos ya revisados y no investiga de nuevo. La IA elige la plantilla, los textos y una de las fotos de DRAGO; no dibuja ni crea fotos ni filma escenas. Para usar otra foto u otro video, suba su propio archivo.'), costo,
    h('div', { className: 'acciones' }, boton, cancelar())));
}

/** Cambia la imagen o el video de la red elegida por un archivo del equipo. No usa IA. */
export function dialogoSubir(pub, pieza, alListo) {
  const { medida, formatos } = pieza.visual, archivo = selectorArchivo(), alt = h('input', { required: true, minLength: 3, maxLength: 300, value: pieza.visual.alt ?? '' }), demas = enLasDemas(pub, pieza, '');
  abrirDialogo(`Subir mi archivo para ${pieza.nombre}`, h('form', { className: 'formulario', onsubmit: intentar(async () => {
    const nueva = await api(`publicaciones/${pub.id}/archivo`, 'POST', { red: pieza.red, todas: demas.leer(), datos: await archivo.leer(), alt: alt.value });
    dialogo.close(); await alListo(nueva); avisar('Archivo guardado. Confírmelo en la verificación antes de publicar.');
  }) },
    archivo.nodo, h('p', { className: 'nota' }, `Medida que conviene: ${[formatos.includes('imagen') && `imagen de ${medida}`, formatos.includes('video') && 'video de 1080 x 1920'].filter(Boolean).join('; ')}.`),
    campo('Texto alternativo', alt, 'Describe lo que se ve, para quien no puede verlo.'), demas.nodo,
    h('p', { className: 'nota' }, 'El archivo anterior se guarda en su carpeta. No gasta IA.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Subir archivo'), cancelar())));
}

/** Contenido del equipo en lugar de una propuesta del plan. Para una desde cero está la página Crear. */
export function dialogoPropio(estado, propuesta) {
  const archivo = selectorArchivo(), tema = h('input', { required: true, minLength: 3, maxLength: 200, value: propuesta?.tema ?? '' });
  const servicio = h('select', {}, h('option', { value: '' }, 'Sin indicar'), estado.servicios.map((s) => h('option', { value: s, selected: s === propuesta?.servicio }, s)));
  const texto = h('textarea', { rows: 6, required: true, maxLength: 3000 }), alt = h('input', { required: true, minLength: 3, maxLength: 300 });
  const marcadas = propuesta?.redes ?? estado.ajustes.redes, redes = estado.redes.filter((r) => estado.ajustes.redes.includes(r.id) || marcadas.includes(r.id)).map((r) => ({ ...r, c: h('input', { type: 'checkbox', checked: marcadas.includes(r.id) }) }));
  abrirDialogo('Usar mi propio contenido', h('form', { className: 'formulario', onsubmit: intentar(async () => {
    const elegidas = redes.filter((r) => r.c.checked).map((r) => r.id);
    if (!elegidas.length) throw new Error('Elija al menos una red.');
    const { id } = await api('propias', 'POST', { datos: await archivo.leer(), alt: alt.value, tema: tema.value, servicio: servicio.value, texto: texto.value, redes: elegidas, ...(propuesta && { propuesta: propuesta.id }) });
    dialogo.close(); navegar(`/publicaciones/${id}`); avisar('Publicación creada. Revísela y confírmela antes de publicar.');
  }) },
    archivo.nodo, campo('Texto alternativo', alt, 'Describe lo que se ve en la imagen o el video.'), campo('Tema', tema), campo('Servicio', servicio),
    campo('Texto', texto, 'Se usa igual en todas las redes. Después puede editarlo en cada una o pedir a la IA que lo reescriba con el tono de esa red.'),
    h('div', { className: 'campo' }, h('span', {}, 'Redes'), h('div', { className: 'elegir-redes', role: 'group', 'aria-label': 'Redes' }, redes.map((r) => h('label', {}, marcaRed(r.id, 20), h('span', {}, r.nombre), r.c)))),
    h('p', { className: 'nota' }, 'No gasta IA. Nada se publica sin su confirmación.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Crear publicación'), cancelar())));
}
