import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { DATOS, EN_SERVIDOR } from './config.js';

/**
 * Lo que se configura desde la web vive en datos/credenciales.json, aparte de la base de datos.
 * Tiene prioridad sobre .env. Los secretos nunca vuelven al navegador: solo sus 4 últimos caracteres.
 */
const ARCHIVO = path.join(DATOS, 'credenciales.json');
const id = z.string().regex(/^\d{3,30}$/, 'El identificador debe tener solo números.');
const secreto = z.string().min(20, 'La clave o el token parece incompleto.').max(2000).regex(/^[\x21-\x7e]+$/, 'La clave o el token tiene espacios o caracteres no válidos.');

/** Del archivo JSON de Google solo se guarda lo necesario para firmar. */
function cuentaServicio(t, ctx) {
  try {
    const j = JSON.parse(t);
    if (/^[^@\s]+@[^@\s]+\.gserviceaccount\.com$/.test(j.client_email)) { crypto.createPrivateKey(j.private_key); return JSON.stringify({ client_email: j.client_email, private_key: j.private_key }); }
  } catch { /* se informa abajo */ }
  ctx.addIssue({ code: 'custom', message: 'Pegue el archivo JSON completo de la cuenta de servicio de Google.' });
  return z.NEVER;
}

export const GRUPOS = {
  ia: { ANTHROPIC_API_KEY: { regla: secreto, secreto: true }, MODELO: { regla: z.string().regex(/^claude-[a-z0-9-]{3,60}$/, 'El modelo no es válido.'), defecto: 'claude-opus-5-6' } },
  facebook: { FACEBOOK_PAGINA_ID: { regla: id }, FACEBOOK_PAGINA_TOKEN: { regla: secreto, secreto: true } },
  instagram: { INSTAGRAM_CUENTA_ID: { regla: id } },
  linkedin: { LINKEDIN_ORGANIZACION_ID: { regla: id }, LINKEDIN_TOKEN: { regla: secreto, secreto: true },
    LINKEDIN_VERSION: { regla: z.string().regex(/^20\d{2}(0[1-9]|1[0-2])$/, 'La versión es año y mes, por ejemplo 202611.'), defecto: '202611' } },
  buffer: { BUFFER_CLAVE: { regla: secreto, secreto: true } },
  buffer2: { BUFFER_CLAVE_2: { regla: secreto, secreto: true } },
  directus: { DIRECTUS_URL: { regla: z.string().regex(/^https?:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/, 'Escriba la dirección completa, por ejemplo https://directus.drago.pe').transform((u) => u.replace(/\/admin(\/.*)?$/, '').replace(/\/+$/, '')) },
    DIRECTUS_TOKEN: { regla: secreto, secreto: true } },
  google: { GA_PROPIEDAD_ID: { regla: id }, GOOGLE_CUENTA_SERVICIO: { regla: z.string().transform(cuentaServicio), secreto: true, final: (v) => { try { return JSON.parse(v).client_email; } catch { return 'dato no válido'; } } },
    SEARCH_CONSOLE_SITIO: { regla: z.string().regex(/^(sc-domain:[a-z0-9.-]+|https?:\/\/\S+\/)$/, 'Use sc-domain:drago.pe o la dirección completa terminada en /.'), opcional: true } },
  meta_ads: { META_ADS_CUENTA_ID: { regla: id }, META_ADS_TOKEN: { regla: secreto, secreto: true } },
};
const CAMPOS = Object.assign({}, ...Object.values(GRUPOS));

let guardado = {};
try { guardado = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); } catch (e) {
  if (e.code !== 'ENOENT') throw new Error(`No se pudo leer ${ARCHIVO}: ${e.message}`);
}
function escribir(nuevo) {
  fs.mkdirSync(DATOS, { recursive: true });
  const tmp = `${ARCHIVO}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(nuevo, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, ARCHIVO);
  guardado = nuevo;
}

export const cred = (k) => guardado[k] || process.env[k] || CAMPOS[k]?.defecto || '';

/** Datos que la plataforma recuerda y no se escriben a mano, como las cuentas leídas de Buffer. */
export const interno = { leer: (k) => guardado[k], guardar: (k, v) => escribir({ ...guardado, [k]: v }) };
/** Olvida lo leído de una cuenta de Buffer y las elecciones que apuntaban a ella; la otra cuenta no se toca. */
const olvidarBuffer = (d, grupo) => {
  const x = grupo === 'buffer' ? 'BUFFER' : 'BUFFER2', suyas = new Set((d[`${x}_CANALES`] ?? []).map((c) => c.id));
  if (d.BUFFER_ELEGIDOS) d.BUFFER_ELEGIDOS = Object.fromEntries(Object.entries(d.BUFFER_ELEGIDOS).filter(([, id]) => !suyas.has(id)));
  delete d[`${x}_CANALES`]; delete d[`${x}_CUPO`];
};
const olvidarDirectus = (d) => { delete d.DIRECTUS_COLECCIONES; delete d.DIRECTUS_NOMBRES; delete d.DIRECTUS_DESTINO; };
const mal = (m) => Object.assign(new Error(m), { status: 400 });

/** Un campo vacío conserva lo que había; para borrar está `quitar`. */
export function guardarGrupo(grupo, valores) {
  const nuevo = { ...guardado };
  for (const [k, c] of Object.entries(GRUPOS[grupo])) {
    const v = valores[k]?.trim();
    if (v) nuevo[k] = c.regla.parse(v);
  }
  if (grupo.startsWith('buffer')) {
    const [k] = Object.keys(GRUPOS[grupo]), otra = grupo === 'buffer' ? 'BUFFER_CLAVE_2' : 'BUFFER_CLAVE';
    if (nuevo[k] && nuevo[k] === cred(otra)) throw mal('Esa clave ya está en la otra conexión de Buffer. Cree una en su segunda cuenta.');
    if (nuevo[k] && nuevo[k] !== cred(k)) olvidarBuffer(nuevo, grupo); // otra clave puede ser otra cuenta
  }
  if (grupo === 'directus' && nuevo.DIRECTUS_URL !== guardado.DIRECTUS_URL) {
    // Un token guardado no se envía a una dirección nueva sin que la persona lo escriba otra vez.
    if (cred('DIRECTUS_TOKEN') && !valores.DIRECTUS_TOKEN?.trim()) throw mal('Cambió la dirección: escriba también el token de ese Directus.');
    olvidarDirectus(nuevo);
  }
  escribir(nuevo);
}
export function quitarGrupo(grupo) {
  const nuevo = { ...guardado };
  for (const k of Object.keys(GRUPOS[grupo])) delete nuevo[k];
  if (grupo.startsWith('buffer')) olvidarBuffer(nuevo, grupo);
  if (grupo === 'directus') olvidarDirectus(nuevo);
  escribir(nuevo);
}
export const describir = () => Object.fromEntries(Object.entries(GRUPOS).map(([g, campos]) => [g, Object.fromEntries(Object.entries(campos).map(([k, c]) => {
  const v = cred(k);
  return [k, { secreto: !!c.secreto, valor: c.secreto ? '' : v, final: c.secreto && v ? (c.final?.(v) ?? v.slice(-4)) : '', opcional: !!c.opcional, origen: guardado[k] ? 'web' : process.env[k] ? 'env' : null }];
}))]));

// --- Acceso a la web ---
export const derivar = (clave, sal) => crypto.scryptSync(clave, sal, 32).toString('hex');
export const iguales = (a, b) => { const h = (x) => crypto.createHash('sha256').update(x).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

/** Desde la web la clave se guarda derivada, no en texto. La de .env sigue valiendo si no hay otra. */
export const acceso = {
  activa: () => !!(guardado.CLAVE_HASH || process.env.ACCESO_CLAVE),
  /** Suficiente para abrir la web fuera de esta PC. */
  segura: () => !!guardado.CLAVE_HASH || (process.env.ACCESO_CLAVE ?? '').length >= 10,
  comprobar(clave) {
    if (guardado.CLAVE_HASH) return iguales(derivar(clave, guardado.CLAVE_SAL), guardado.CLAVE_HASH);
    return !!process.env.ACCESO_CLAVE && iguales(clave, process.env.ACCESO_CLAVE);
  },
  guardar(clave) { const s = crypto.randomBytes(16).toString('hex'); escribir({ ...guardado, CLAVE_SAL: s, CLAVE_HASH: derivar(clave, s) }); },
  red: () => (EN_SERVIDOR ? { host: '0.0.0.0', puerto: 4310 } : { host: guardado.HOST || process.env.HOST || '127.0.0.1', puerto: Number(guardado.PUERTO || process.env.PUERTO || 4310) }),
  guardarRed: ({ host, puerto }) => EN_SERVIDOR || escribir({ ...guardado, HOST: host, PUERTO: puerto }),
};
export const esLocal = (host) => ['127.0.0.1', 'localhost'].includes(host);
