import { h, api, avisar, intentar } from './base.js';
import { icono } from './iconos.js';

const LADO = 400, REDES = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram']];
let version = Date.now(); // cambia al guardar, para que el navegador no muestre el logo anterior
export const urlLogo = () => `/logo?v=${version}`;

/** Propone fondo y tamaño: un logo cuadrado y opaco llena el espacio; uno alargado o transparente entra completo en el círculo. */
function proponer(img) {
  const c = new OffscreenCanvas(100, 100).getContext('2d');
  c.drawImage(img, 0, 0, 100, 100);
  const d = c.getImageData(0, 0, 100, 100).data;
  const largo = Math.max(img.width, img.height), entero = Math.round((largo / Math.hypot(img.width, img.height)) * 95);
  if ([0, 99, 9900, 9999].every((i) => d[i * 4 + 3] > 250)) {
    return { fondo: `#${[0, 1, 2].map((i) => d[i].toString(16).padStart(2, '0')).join('')}`, tamano: Math.min(img.width, img.height) / largo > 0.95 ? 100 : entero };
  }
  let luz = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { luz += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; n++; }
  return { fondo: n && luz / n > 190 ? '#0a1628' : '#ffffff', tamano: entero };
}

export function seccionLogo(tieneLogo) {
  let img = null;
  const lienzos = REDES.map(([red, nombre]) => [red, nombre, h('canvas', { width: LADO, height: LADO })]);
  const nota = h('span', { className: 'nota', role: 'status' });
  const tamano = h('input', { type: 'range', min: 40, max: 200, oninput: () => pintar() });
  const fondo = h('input', { type: 'color', oninput: () => pintar() });
  const pintar = () => {
    for (const [, , l] of lienzos) {
      const c = l.getContext('2d'), k = (LADO / Math.max(img.width, img.height)) * (tamano.value / 100), an = img.width * k, al = img.height * k;
      c.imageSmoothingQuality = 'high';
      c.fillStyle = fondo.value; c.fillRect(0, 0, LADO, LADO);
      c.drawImage(img, (LADO - an) / 2, (LADO - al) / 2, an, al);
    }
  };
  const mostrarActual = () => {
    const a = new Image();
    a.onload = () => { for (const [, , l] of lienzos) { const c = l.getContext('2d'); c.clearRect(0, 0, LADO, LADO); c.drawImage(a, 0, 0, LADO, LADO); } };
    a.src = urlLogo();
  };
  const editar = (si) => { ajuste.hidden = guardar.hidden = cancelar.hidden = !si; quitar.hidden = si || !tieneLogo; subir.lastChild.textContent = si ? 'Elegir otro' : tieneLogo ? 'Cambiar logo' : 'Subir logo'; };
  const terminar = (r, texto) => { tieneLogo = r.logo; version = Date.now(); for (const i of document.querySelectorAll('.marca img')) i.src = urlLogo(); document.querySelector('link[rel=icon]').href = urlLogo(); editar(false); mostrarActual(); nota.textContent = texto; avisar(r.logo ? 'Logo guardado' : 'Logo quitado'); };

  const archivo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: intentar(async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (f.size > 20e6) throw new Error('La imagen pesa más de 20 MB.');
    try { img = await createImageBitmap(f); } catch { throw new Error('No se pudo abrir la imagen. Use un archivo PNG, JPG o WebP.'); }
    const p = proponer(img);
    fondo.value = p.fondo; tamano.value = p.tamano;
    pintar(); editar(true); nota.textContent = 'Sin guardar';
  }) });
  const subir = h('button', { type: 'button', onclick: () => archivo.click() }, icono('subir'), 'Subir logo');
  const guardar = h('button', { type: 'button', className: 'principal', onclick: intentar(async () => {
    terminar(await api('marca/logo', 'PUT', { datos: lienzos[0][2].toDataURL('image/png').split(',')[1] }), 'Guardado. Ya aparece en el menú y en las vistas previas.');
  }) }, 'Guardar logo');
  const cancelar = h('button', { type: 'button', onclick: () => { editar(false); mostrarActual(); nota.textContent = ''; } }, 'Cancelar');
  const quitar = h('button', { type: 'button', onclick: intentar(async () => terminar(await api('marca/logo', 'DELETE'), 'Se quitó. Vuelve la D de muestra.')) }, 'Quitar');
  const ajuste = h('div', { className: 'logo-ajuste' }, h('label', { className: 'campo' }, h('span', {}, 'Tamaño'), tamano), h('label', { className: 'campo' }, h('span', {}, 'Fondo'), fondo));
  editar(false); mostrarActual();

  return h('section', {}, h('h2', {}, 'Logo'),
    h('p', { className: 'meta bajo' }, 'Aparece en el menú, en la pestaña del navegador y como foto de perfil en las vistas previas. No cambia la foto real de sus páginas ni el diseño de las imágenes.'),
    h('div', { className: 'panel documento' },
      h('div', { className: 'logo-redes' }, lienzos.map(([red, nombre, l]) => h('div', { className: `logo-red ${red}` }, l, h('div', {}, h('strong', {}, 'DRAGO'), h('small', {}, nombre))))),
      ajuste, h('div', { className: 'acciones' }, guardar, subir, cancelar, quitar, archivo, nota)));
}
