/** `rechazada` = la red respondió que no publicó. Cualquier otro fallo deja la duda y no se reintenta solo. */
export class Rechazo extends Error { rechazada = true; }

export async function llamar(url, opciones, limite = 60000) {
  const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(limite) });
  const t = await r.text();
  let j = {};
  try { j = t ? JSON.parse(t) : {}; } catch { /* respuesta sin JSON */ }
  if (!r.ok) {
    const m = j.errors?.[0]?.message || j.error?.message || j.error_description || j.message || `código ${r.status}`;
    throw Object.assign(r.status < 500 ? new Rechazo(m) : new Error(m), { status: r.status, cabeceras: r.headers, codigo: j.errors?.[0]?.extensions?.code });
  }
  return { j, r };
}
/** Los pasos previos a publicar no dejan nada visible: si fallan, se puede reintentar. */
export const previo = async (p) => { try { return await p; } catch (e) { throw e.rechazada ? e : new Rechazo(e.message); } };
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
