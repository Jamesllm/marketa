import fs from 'node:fs';
import path from 'node:path';
import { RAIZ, SERVICIOS, ahoraLima } from './config.js';
import { db } from './db.js';

export const CARPETA = process.env.MARCA_DIR || path.join(RAIZ, 'marca');
// La primera vez se parte de los archivos de marca-inicial; lo que ya existe no se toca.
fs.mkdirSync(CARPETA, { recursive: true });
for (const f of fs.readdirSync(path.join(RAIZ, 'marca-inicial'))) if (!fs.existsSync(path.join(CARPETA, f))) fs.copyFileSync(path.join(RAIZ, 'marca-inicial', f), path.join(CARPETA, f));
const leer = (f) => { try { return fs.readFileSync(path.join(CARPETA, f), 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };
export const historialImportado = () => leer('historial.md');

/** Reemplaza marca.md o historial.md y conserva la versión anterior en marca/anteriores. */
export function guardarDocumento(archivo, texto) {
  const f = `${archivo}.md`, previo = leer(f);
  if (previo === texto) return;
  fs.mkdirSync(path.join(CARPETA, 'anteriores'), { recursive: true });
  if (previo) fs.writeFileSync(path.join(CARPETA, 'anteriores', `${archivo}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`), previo);
  const tmp = path.join(CARPETA, `${f}.tmp`);
  fs.writeFileSync(tmp, texto, 'utf8');
  fs.renameSync(tmp, path.join(CARPETA, f));
}

export const rutaLogo = () => { const f = path.join(CARPETA, 'logo.png'); return fs.existsSync(f) ? f : null; };
/** Guarda el logo, o lo quita si no recibe datos. El anterior pasa a marca/anteriores. */
export function guardarLogo(datos) {
  const f = path.join(CARPETA, 'logo.png'), tmp = `${f}.tmp`;
  if (datos) fs.writeFileSync(tmp, datos);
  if (fs.existsSync(f)) {
    fs.mkdirSync(path.join(CARPETA, 'anteriores'), { recursive: true });
    fs.renameSync(f, path.join(CARPETA, 'anteriores', `logo-${new Date().toISOString().replace(/[:.]/g, '-')}.png`));
  }
  if (datos) fs.renameSync(tmp, f);
}

/** Lee líneas "fecha | tema | servicio | plantilla", sueltas, con viñeta o en tabla. */
export function leerHistorial(texto) {
  const temas = [], ignoradas = [];
  for (const l of texto.split(/\r?\n/)) {
    const c = l.replace(/^\s*[-*|]\s*/, '').split('|').map((x) => x.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(c[0]) && c.length >= 3) temas.push({ fecha: c[0], tema: c[1], servicio: c[2], plantilla: c[3] ?? '' });
    else if (l.includes('|') && /\d/.test(l)) ignoradas.push(l.trim());
  }
  return { temas, ignoradas };
}
export const guiaDeMarca = () => leer('marca.md');
export const fotos = () => JSON.parse(leer('fotos.json'));
export const clientesReservados = () => JSON.parse(leer('clientes-reservados.json'));
export function guardarReservados(l) {
  const f = path.join(CARPETA, 'clientes-reservados.json');
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(l, null, 2)); fs.renameSync(`${f}.tmp`, f);
}

/** Temas de los últimos 30 días: los de la plataforma y los de marca/historial.md (agente anterior). */
export function historial(hoy = ahoraLima().fecha) {
  const desde = new Date(Date.parse(hoy) - 30 * 864e5).toISOString().slice(0, 10);
  const previos = leerHistorial(historialImportado()).temas;
  const propios = db.prepare(`SELECT fecha, tema, servicio, plantilla FROM publicaciones WHERE estado = 'lista'`).all();
  return [...previos, ...propios].filter((x) => x.fecha >= desde && x.fecha <= hoy).sort((a, b) => b.fecha.localeCompare(a.fecha));
}
export const servicioAnterior = (h) => (h[0] && SERVICIOS.includes(h[0].servicio) ? h[0].servicio : null);
