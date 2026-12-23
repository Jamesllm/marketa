/**
 * Versión instalada, novedades y actualización desde la web.
 *
 * La web NO tiene acceso a Docker. Para actualizar deja una solicitud en una carpeta compartida
 * (MARKETA_CONTROL); un servicio del servidor (`marketa ui-update`) la detecta, ejecuta
 * `marketa upgrade` y escribe el estado en esa misma carpeta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

const leer = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const deImagen = (process.env.MARKETA_VERSION ?? '').trim().replace(/^v/, '');
export const VERSION = /^\d+\.\d+\.\d+$/.test(deImagen) ? deImagen : JSON.parse(leer(path.join(RAIZ, 'package.json'))).version;
const REPO = /^[\w.-]+\/[\w.-]+$/.test(process.env.MARKETA_REPO ?? '') ? process.env.MARKETA_REPO : 'Jamesllm/marketa';

/** Negativo si a es anterior a b, 0 si son iguales. */
export function comparar(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
const limpio = (s) => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
/** Notas en Markdown simple: "### título" y viñetas. */
export function leerNotas(md) {
  const l = [];
  for (const t of md.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    const titulo = /^#{3,4}\s+(.+)$/.exec(t);
    if (titulo) { l.push({ titulo: limpio(titulo[1]), puntos: [] }); continue; }
    if (!l.length) l.push({ titulo: 'Cambios', puntos: [] });
    l.at(-1).puntos.push(limpio(t.replace(/^[-*]\s+/, '')));
  }
  return l.filter((s) => s.puntos.length);
}
/** CHANGELOG.md: secciones "## 1.2.0 — 2026-11-26". */
export const leerCambios = (md) => md.split(/^## /m).slice(1).flatMap((p) => {
  const [cabeza, ...resto] = p.split(/\r?\n/), m = /^v?(\d+\.\d+\.\d+)\s*(?:[—–-]\s*(\d{4}-\d{2}-\d{2}))?/.exec(cabeza);
  return m ? [{ version: m[1], fecha: m[2] ?? null, notas: leerNotas(resto.join('\n')) }] : [];
}).sort((a, b) => comparar(b.version, a.version));
export const cambiosLocales = leerCambios(leer(path.join(RAIZ, 'CHANGELOG.md')));

// Se recuerda 30 minutos; si falla, 5. Con `ahora`, porque alguien lo pidió, se vuelve a preguntar pasados 20 segundos.
// No usa la API de GitHub: limita las consultas por IP y otras PCs de la misma red pueden agotarlas.
let visto = null;
export async function versionesNuevas(traer = fetch, ahora = false) {
  if (!visto || Date.now() > visto.vence || (ahora && Date.now() - visto.en > 2e4)) {
    const en = Date.now(), pedir = (url, mas) => traer(url, { headers: { 'User-Agent': 'Marketa' }, signal: AbortSignal.timeout(8000), ...mas });
    try {
      const r = await pedir(`https://github.com/${REPO}/releases/latest`, { redirect: 'manual' });
      if (r.status !== 302) throw new Error(String(r.status));
      const ultima = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(r.headers.get('location') ?? '')?.[1];
      let l = [];
      if (ultima && comparar(ultima, VERSION) > 0) {
        const c = await pedir(`https://raw.githubusercontent.com/${REPO}/v${ultima}/CHANGELOG.md`).then((x) => (x.ok ? x.text() : ''), () => '');
        l = leerCambios(c).filter((x) => comparar(x.version, ultima) <= 0);
        if (l[0]?.version !== ultima) l.unshift({ version: ultima, fecha: null, notas: [] }); // sin notas también se puede actualizar
      }
      visto = { en, vence: en + 18e5, l };
    } catch { visto = { en, vence: en + 3e5, l: visto?.l ?? [], error: 'No se pudo consultar las versiones publicadas. Vuelva a intentarlo en unos minutos.' }; }
  }
  return { nuevas: visto.l.filter((x) => comparar(x.version, VERSION) > 0), error: visto.error ?? null };
}

// --- La solicitud al servidor ---
const control = () => process.env.MARKETA_CONTROL || '';
export function conBoton() { try { fs.accessSync(control(), fs.constants.W_OK); return !!control(); } catch { return false; } }
/** Una actualización de más de 30 minutos se da por colgada y se puede repetir. */
export function estadoActualizacion() {
  if (!control()) return { estado: 'ninguna' };
  if (fs.existsSync(path.join(control(), 'update-request'))) return { estado: 'pedida' };
  const d = Object.fromEntries(leer(path.join(control(), 'status')).split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const e = { running: 'en curso', done: 'lista', failed: 'fallo' }[d.state] ?? 'ninguna', colgada = e === 'en curso' && Date.now() - Date.parse(d.started) > 18e5;
  const registro = leer(path.join(control(), 'update.log')).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(-15).join('\n');
  return { estado: colgada ? 'fallo' : e, de: d.from ?? '', a: d.to ?? '', inicio: d.started ?? '', registro };
}
export function pedirActualizacion() {
  const f = path.join(control(), 'update-request');
  fs.writeFileSync(`${f}.tmp`, `at=${new Date().toISOString()}\nfrom=${VERSION}\n`);
  fs.renameSync(`${f}.tmp`, f);
}
