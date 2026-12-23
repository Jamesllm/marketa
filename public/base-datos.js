import { h, dialogo, api, intentar, abrirDialogo, avisar } from './base.js';
import { icono } from './iconos.js';

const CIFRADO = { no: 'Sin cifrar: mismo servidor o red interna', cifrada: 'Cifrada', comprobada: 'Cifrada y con certificado comprobado' };
const SQL = "CREATE ROLE marketa LOGIN PASSWORD 'su-clave';\nCREATE DATABASE marketa OWNER marketa;";

/** Dónde se guardan los datos: en la base incluida o en un PostgreSQL propio. */
export function seccionBase(b) {
  const caja = h('div', { className: 'panel' }), propia = b.tipo === 'postgres';
  const pintar = (n) => caja.parentElement.replaceWith(seccionBase(n));
  caja.append(...[
    h('p', {}, propia ? `PostgreSQL ${b.version} en ${b.host}:${b.puerto}, base «${b.base}», usuario «${b.usuario}».` : 'Base incluida (SQLite): un solo archivo, marketa.db, en la carpeta datos.'),
    h('div', { className: 'acciones' },
      h('button', { type: 'button', onclick: () => conectar(b, pintar) }, icono('actualizar'), propia ? 'Cambiar la conexión' : 'Usar mi PostgreSQL'),
      propia && h('button', { type: 'button', onclick: () => volver(pintar) }, 'Volver a la base incluida')),
  ]);
  return h('section', { id: 'base-datos' }, h('h2', {}, 'Base de datos'), h('p', { className: 'meta bajo' }, 'Guarda publicaciones, planes, consultas, eventos, consumo y ajustes. Las imágenes, los videos y las claves siguen en archivos.'), caja);
}

function conectar(b, pintar) {
  const campo = (nombre, valor, extra = {}) => h('input', { name: nombre, value: valor ?? '', required: true, autocomplete: 'off', spellcheck: false, ...extra });
  const host = campo('host', b.host ?? 'localhost'), puerto = campo('puerto', b.puerto ?? 5432, { type: 'number', min: 1, max: 65535 }), base = campo('base', b.base ?? 'marketa'), usuario = campo('usuario', b.usuario ?? 'marketa');
  const clave = campo('clave', '', { type: 'password', autocomplete: 'new-password', required: false });
  const ssl = h('select', {}, Object.entries(CIFRADO).map(([k, t]) => h('option', { value: k, selected: k === (b.ssl ?? 'no') }, t)));
  const etiqueta = (t, c, ayuda) => h('label', { className: 'campo' }, h('span', {}, t), c, ayuda && h('small', {}, ayuda));
  const enviar = async (existentes) => {
    const r = await api('base', 'PUT', { tipo: 'postgres', host: host.value, puerto: Number(puerto.value), base: base.value, usuario: usuario.value, clave: clave.value, ssl: ssl.value, existentes });
    if (r.ocupada) return aviso.replaceChildren(h('p', { className: 'franja' }, `Esa base ya tiene ${r.ocupada} registros de Marketa. Si usa esos datos, los que ve ahora no se copian. Si los reemplaza, los de PostgreSQL se borran.`),
      h('div', { className: 'acciones' }, h('button', { type: 'button', onclick: intentar(() => enviar('usar')) }, 'Usar esos datos'), h('button', { type: 'button', onclick: intentar(() => enviar('reemplazar')) }, 'Reemplazarlos')));
    dialogo.close(); pintar(r); avisar('Marketa ya usa PostgreSQL');
  };
  const aviso = h('div', { className: 'aviso-base' });
  abrirDialogo('Usar mi PostgreSQL', h('form', { className: 'formulario', onsubmit: intentar(() => enviar()) },
    h('p', { className: 'meta' }, 'Se prueba la conexión y se copian los datos actuales. Si algo falla, Marketa sigue con la base de ahora.'),
    etiqueta('Servidor', host, b.servidor ? 'localhost es este mismo servidor.' : 'Nombre o IP.'), etiqueta('Puerto', puerto), etiqueta('Base de datos', base), etiqueta('Usuario', usuario),
    etiqueta('Contraseña', clave, 'Se guarda en el servidor y no vuelve a mostrarse.'), etiqueta('Conexión', ssl),
    h('details', {}, h('summary', {}, 'Todavía no tengo la base creada'), h('p', { className: 'nota' }, 'Ejecute esto en PostgreSQL con un usuario administrador:'), h('pre', { className: 'registro' }, SQL)),
    aviso, h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Conectar y copiar datos'), h('button', { type: 'button', onclick: () => dialogo.close() }, 'Cancelar'))));
}

function volver(pintar) {
  abrirDialogo('Volver a la base incluida', h('p', {}, 'Los datos de PostgreSQL se copian al archivo marketa.db, que reemplaza el contenido anterior de ese archivo. En PostgreSQL no se borra nada.'),
    h('div', { className: 'acciones' }, h('button', { type: 'button', className: 'principal', onclick: intentar(async () => { const r = await api('base', 'PUT', { tipo: 'incluida' }); dialogo.close(); pintar(r); avisar('Marketa usa la base incluida'); }) }, 'Volver y copiar datos'),
      h('button', { type: 'button', onclick: () => dialogo.close() }, 'Cancelar')));
}
