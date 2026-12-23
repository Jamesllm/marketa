import { $, h, vista, dialogo, avisar, api, intentar, momento, abrirDialogo, cancelar, led, PAGINAS } from './base.js';
import { icono } from './iconos.js';

const campo = (t, c, ayuda) => h('label', { className: 'campo' }, h('span', {}, t), c, ayuda && h('small', {}, ayuda));
const secreto = (autocomplete, extra = {}) => h('input', { type: 'password', autocomplete, required: true, ...extra });
const nueva = () => secreto('new-password', { minLength: 10, maxLength: 200 });
/** Se escribe dos veces: un error al teclear dejaría a la persona sin entrar. */
const iguales = (a, b) => { if (a.value !== b.value) throw new Error('Las dos contraseñas no coinciden.'); };

// --- Ingreso ---
const sola = (alEnviar, ...hijos) => {
  document.body.classList.add('sin-sesion');
  if (dialogo.open) dialogo.close();
  document.title = 'Ingresar · Marketa';
  vista.replaceChildren(h('form', { className: 'entrar', onsubmit: intentar(alEnviar) }, h('img', { src: '/logo', alt: 'Grupo Drago', width: 40, height: 40 }), ...hijos));
  vista.querySelector('input').focus();
};
export async function pantallaEntrar(seguir) {
  const { usuarios } = await api('entrada').catch(() => ({ usuarios: true }));
  const usuario = h('input', { autocomplete: 'username', autocapitalize: 'off', spellcheck: false, required: true, maxLength: 60 }), clave = secreto('current-password');
  sola(async () => { await api('entrar', 'POST', { ...(usuarios && { usuario: usuario.value }), clave: clave.value }); await seguir(); },
    h('h1', {}, 'Ingresar a Marketa'), usuarios && campo('Usuario', usuario), campo(usuarios ? 'Contraseña' : 'Clave de acceso', clave), h('button', { className: 'principal' }, 'Ingresar'));
}
/** Con una contraseña temporal no se usa nada más hasta cambiarla. */
export function pantallaTemporal(seguir) {
  const actual = secreto('current-password'), a = nueva(), b = nueva();
  sola(async () => { iguales(a, b); await api('mi/clave', 'POST', { actual: actual.value, nueva: a.value }); await seguir(); avisar('Contraseña guardada'); },
    h('h1', {}, 'Elija su contraseña'), h('p', { className: 'motivo' }, 'La que recibió es temporal. Desde ahora entrará con la que escriba aquí.'),
    campo('Contraseña temporal', actual), campo('Contraseña nueva', a, 'Mínimo 10 caracteres.'), campo('Repita la contraseña nueva', b), h('button', { className: 'principal' }, 'Guardar y continuar'),
    h('button', { type: 'button', className: 'sutil', onclick: intentar(salir) }, 'Cerrar sesión'));
}
const salir = async () => { await api('salir', 'POST'); window.dispatchEvent(new Event('sin-sesion')); };

/** Al pie del menú: quién está usando la web. En esta PC sin clave no hay sesión que mostrar. */
export const pieCuenta = (yo) => yo.tipo !== 'local' && h('button', { type: 'button', className: 'cuenta', title: 'Mi cuenta', onclick: () => abrirCuenta(yo) }, icono('cuenta'), h('span', {}, yo.nombre, h('small', {}, yo.tipo === 'clave' ? 'Sin usuario propio' : yo.rolNombre)));
function abrirCuenta(yo) {
  const cerrar = h('button', { type: 'button', onclick: intentar(salir) }, icono('salir'), 'Cerrar sesión');
  if (yo.tipo === 'clave') return abrirDialogo('Mi cuenta', h('p', { className: 'motivo' }, 'Entró con la clave de acceso, que es la misma para todos. Cree su usuario en Usuarios para que la auditoría sepa quién hizo cada cosa.'), h('div', { className: 'acciones' }, h('a', { className: 'boton', href: '/usuarios', onclick: () => dialogo.close() }, 'Ir a Usuarios'), cerrar));
  const actual = secreto('current-password'), a = nueva(), b = nueva();
  abrirDialogo('Mi cuenta', h('p', { className: 'motivo' }, `${yo.nombre} · ${yo.usuario} · ${yo.rolNombre}`),
    h('form', { className: 'formulario', onsubmit: intentar(async () => { iguales(a, b); await api('mi/clave', 'POST', { actual: actual.value, nueva: a.value }); dialogo.close(); avisar('Contraseña cambiada. Sus otras sesiones se cerraron.'); }) },
      h('input', { type: 'text', autocomplete: 'username', value: yo.usuario, hidden: true, readOnly: true }),
      campo('Contraseña actual', actual), campo('Contraseña nueva', a, 'Mínimo 10 caracteres.'), campo('Repita la contraseña nueva', b),
      h('div', { className: 'acciones' }, h('button', { className: 'principal' }, 'Cambiar contraseña'), cerrar)));
}

// --- Usuarios ---
export async function verUsuarios({ estado }, emitida) {
  const d = await api('usuarios'), total = Object.keys(d.permisos).length, volver = (e) => verUsuarios({ estado }, e);
  if (!d.usuarios.length) return primerUsuario();
  vista.replaceChildren(
    h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.usuarios), h('p', { className: 'motivo' }, 'Quién entra a Marketa y qué puede hacer cada uno.')),
      h('div', { className: 'acciones' }, h('button', { className: 'principal', onclick: () => fichaUsuario(null, d, estado.yo, volver) }, icono('agregar'), 'Nuevo usuario'))),
    emitida ? h('div', { className: 'franja temporal', role: 'status' }, h('p', {}, h('strong', {}, `Contraseña temporal de ${emitida.usuario}`)), h('p', {}, h('code', {}, emitida.clave), h('button', { type: 'button', onclick: intentar(async () => { await navigator.clipboard.writeText(emitida.clave); avisar('Contraseña copiada'); }) }, icono('copiar'), 'Copiar')),
      h('p', { className: 'nota' }, 'Entréguela por un canal seguro. Solo se muestra esta vez y se pedirá cambiarla al entrar.')) : '',
    h('div', { className: 'panel' }, h('table', { className: 'tabla' }, h('thead', {}, h('tr', {}, ['Usuario', 'Rol', 'Permisos', 'Último ingreso', 'Estado', ''].map((t) => h('th', { scope: 'col' }, t || h('span', { className: 'oculto' }, 'Editar'))))),
      h('tbody', {}, d.usuarios.map((u) => h('tr', {}, h('td', {}, h('strong', {}, u.nombre), u.nombre !== u.usuario && h('div', { className: 'nota' }, u.usuario)),
        h('td', { 'data-t': 'Rol' }, u.rolNombre), h('td', { 'data-t': 'Permisos' }, u.rol === 'admin' ? 'Todos' : `${u.permisos.length} de ${total}`), h('td', { 'data-t': 'Último ingreso' }, u.ultimo ? momento(u.ultimo) : 'Nunca'),
        h('td', { 'data-t': 'Estado' }, h('span', { className: 'pildora' }, led(!u.activo ? 'mal' : u.temporal ? 'pend' : 'ok'), !u.activo ? 'Desactivado' : u.temporal ? 'Clave temporal' : 'Activo')),
        h('td', { className: 'num' }, h('button', { className: 'icono', title: 'Editar', 'aria-label': `Editar ${u.usuario}`, onclick: () => fichaUsuario(u, d, estado.yo, volver) }, icono('editar')))))))));
}
function primerUsuario() {
  const usuario = h('input', { required: true, minLength: 3, maxLength: 60, autocomplete: 'username', autocapitalize: 'off', spellcheck: false, placeholder: 'jperez' }), nombre = h('input', { maxLength: 120, autocomplete: 'name', placeholder: 'Juan Pérez' }), a = nueva(), b = nueva();
  vista.replaceChildren(h('h1', { className: 'titulo' }, PAGINAS.usuarios), h('div', { className: 'vacio partida' },
    h('div', {}, h('h2', { className: 'tema' }, 'Cree su usuario de administrador'), h('p', { className: 'motivo' }, 'Es el primero. Después podrá crear los del equipo y decidir qué hace cada uno.'),
      h('p', { className: 'motivo' }, h('strong', {}, 'Desde ese momento se entra con usuario y contraseña'), ', y la clave de acceso actual deja de abrir la web.')),
    h('form', { className: 'panel', onsubmit: intentar(async () => {
      iguales(a, b);
      await api('usuarios', 'POST', { usuario: usuario.value, nombre: nombre.value, rol: 'admin', clave: a.value });
      window.dispatchEvent(new Event('navegar')); avisar('Usuario creado. Ya está dentro con él.');
    }) }, campo('Usuario', usuario, 'Letras sin tilde, números y . _ @ -'), campo('Nombre', nombre), campo('Contraseña', a, 'Mínimo 10 caracteres.'), campo('Repita la contraseña', b), h('div', {}, h('button', { className: 'principal' }, 'Crear administrador')))));
}
function fichaUsuario(u, { roles, permisos }, yo, volver) {
  const propio = u?.id === yo.id, usuario = h('input', { required: true, minLength: 3, maxLength: 60, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, value: u?.usuario ?? '', disabled: !!u, placeholder: 'jperez' }), nombre = h('input', { maxLength: 120, autocomplete: 'off', value: u && u.nombre !== u.usuario ? u.nombre : '', placeholder: 'Juan Pérez' });
  const rol = h('select', { disabled: propio, onchange: () => { marcar(roles[rol.value].permisos); pintar(); } }, Object.entries(roles).map(([k, r]) => h('option', { value: k, selected: k === (u?.rol ?? 'editor') }, r.nombre)));
  const l = Object.entries(permisos).map(([k, [t, ayuda]]) => ({ k, c: h('input', { type: 'checkbox' }), t, ayuda })), marcar = (p) => { for (const x of l) x.c.checked = p.includes(x.k); };
  const detalle = h('small', {}), casillas = h('fieldset', {}, h('legend', {}, 'Permisos'), h('div', { className: 'permisos' }, l.map((x) => h('label', { className: 'check' }, x.c, h('span', {}, x.t, h('small', {}, x.ayuda))))));
  const activo = h('input', { type: 'checkbox', checked: u?.activo ?? true }), otra = h('input', { type: 'checkbox' });
  const pintar = () => { detalle.textContent = roles[rol.value].detalle; casillas.hidden = rol.value === 'admin'; };
  marcar(u?.permisos ?? roles.editor.permisos); pintar();
  abrirDialogo(u ? `Editar ${u.usuario}` : 'Nuevo usuario', h('form', { className: 'formulario', autocomplete: 'off', onsubmit: intentar(async () => {
    const datos = { nombre: nombre.value, rol: rol.value, permisos: rol.value === 'admin' ? [] : l.filter((x) => x.c.checked).map((x) => x.k) };
    const r = u ? await api(`usuarios/${u.id}`, 'PUT', { ...datos, activo: activo.checked, restablecer: otra.checked }) : await api('usuarios', 'POST', { ...datos, usuario: usuario.value });
    dialogo.close(); await volver(r.temporal && { usuario: r.usuario.usuario, clave: r.temporal }); avisar(u ? 'Usuario guardado' : 'Usuario creado');
  }) },
    h('div', { className: 'dos' }, campo('Usuario', usuario), campo('Nombre', nombre)), h('label', { className: 'campo' }, h('span', {}, 'Rol'), rol, detalle), casillas,
    propio && h('p', { className: 'nota' }, 'Su propio rol lo cambia otro administrador. Su contraseña se cambia en Mi cuenta.'),
    u && !propio && h('div', {}, h('label', { className: 'check' }, activo, 'Usuario activo'), h('label', { className: 'check' }, otra, 'Restablecer la contraseña y cerrar sus sesiones')),
    !u && h('p', { className: 'nota' }, 'Se crea una contraseña temporal, que la persona cambia al entrar.'),
    h('div', { className: 'acciones' }, h('button', { className: 'principal' }, u ? 'Guardar' : 'Crear usuario'), cancelar())));
}

// --- Auditoría ---
const filtro = { texto: '', tipo: '' };
export async function verAuditoria() {
  const pedir = (antes) => api(`auditoria?${new URLSearchParams({ texto: filtro.texto.trim(), tipo: filtro.tipo, ...(antes && { antes }) })}`);
  const cuerpo = h('tbody', {}), pie = h('div', { className: 'mas-registros' }), nada = h('p', { className: 'motivo sin-registros' }, 'Sin registros.');
  let ultimo, vuelta = 0, reloj;
  const fila = (r) => h('tr', {}, h('td', { className: 'fecha' }, momento(r.cuando)), h('td', { 'data-t': 'Usuario' }, r.usuario),
    h('td', { 'data-t': 'Acción', className: /fallido|Intentó/.test(r.accion) ? 'mal' : '' }, r.accion), h('td', { 'data-t': r.detalle ? 'Detalle' : null, className: 'detalle' }, r.detalle), h('td', { 'data-t': r.ip ? 'IP' : null, className: 'fecha' }, r.ip));
  const poner = (d, mas) => {
    if (mas) cuerpo.append(...d.registros.map(fila)); else cuerpo.replaceChildren(...d.registros.map(fila));
    ultimo = d.registros.at(-1)?.id; nada.hidden = cuerpo.children.length > 0;
    pie.replaceChildren(d.hayMas ? h('button', { onclick: intentar(async () => { const v = vuelta, x = await pedir(ultimo); if (v === vuelta) poner(x, true); }) }, 'Cargar más') : '');
  };
  const buscar = async () => { const v = ++vuelta, d = await pedir(); if (v === vuelta) poner(d); }; // una respuesta vieja no pisa a la nueva
  const d = await pedir();
  vista.replaceChildren(h('div', { className: 'encabezado' }, h('div', {}, h('h1', {}, PAGINAS.auditoria), h('p', { className: 'motivo' }, 'Cada ingreso, publicación y cambio, con quién lo hizo y cuándo.'))),
    h('div', { className: 'filtros' }, h('label', { className: 'buscador' }, icono('buscar'), h('input', { type: 'search', value: filtro.texto, placeholder: 'Filtrar por usuario, acción o tema', 'aria-label': 'Filtrar la auditoría', oninput: (ev) => { filtro.texto = ev.target.value; clearTimeout(reloj); reloj = setTimeout(intentar(buscar), 250); } })),
      h('select', { className: 'corto', 'aria-label': 'Tipo de acción', onchange: intentar(async (ev) => { filtro.tipo = ev.target.value; await buscar(); }) }, h('option', { value: '' }, 'Todas las acciones'), Object.entries(d.tipos).map(([k, t]) => h('option', { value: k, selected: k === filtro.tipo }, t)))),
    h('div', { className: 'panel' }, h('table', { className: 'tabla auditoria' }, h('thead', {}, h('tr', {}, ['Fecha', 'Usuario', 'Acción', 'Detalle', 'IP'].map((t) => h('th', { scope: 'col' }, t)))), cuerpo), nada, pie));
  poner(d);
}
