import { AsyncLocalStorage } from 'node:async_hooks';

/** Trabajos largos de la IA que se pueden seguir y cancelar. El motor sabe en cuál está sin que se lo pasen. */
const hilo = new AsyncLocalStorage(), activos = new Map();
export class Cancelado extends Error { constructor() { super('Lo canceló una persona.'); } }

/** `video`: lo que se dibuja es un video, para separar su costo. */
export function enTrabajo(clave, f, { video = false } = {}) {
  const t = { clave, video, control: new AbortController(), busquedas: 0, paginas: 0, tokens: 0 };
  activos.set(clave, t);
  t.fin = hilo.run(t, async () => f()).finally(() => { if (activos.get(clave) === t) activos.delete(clave); });
  return t.fin;
}
export const trabajoActual = () => hilo.getStore();
/** Entre un paso y otro: si se canceló, no se empieza el siguiente. */
export const seguir = () => { if (hilo.getStore()?.control.signal.aborted) throw new Cancelado(); };
export const avance = (clave) => { const t = activos.get(clave); return t ? { busquedas: t.busquedas, paginas: t.paginas, cancelando: t.control.signal.aborted } : null; };
/** Lo automático espera a que termine lo que esté en marcha: así no hay dos investigaciones a la vez. */
export const hayTrabajos = () => activos.size > 0;
/** Corta la conexión con la IA y espera a que el trabajo quede cerrado. */
export async function cancelar(clave) {
  const t = activos.get(clave);
  if (!t) return false;
  t.control.abort();
  await Promise.race([t.fin.catch(() => {}), new Promise((r) => setTimeout(r, 5000).unref())]);
  return true;
}
/** Lo que alcanzó a gastar, para decirlo al cancelar o terminar. */
export const gasto = () => { const n = hilo.getStore()?.tokens; return n ? ` Tokens usados: ${new Intl.NumberFormat('es-PE').format(n)}.` : ''; };
