import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATOS = process.env.DATOS_DIR || path.join(RAIZ, 'datos');
export const SALIDA = process.env.SALIDA_DIR || path.join(RAIZ, 'publicaciones');
/** Instalada en un servidor con Docker: el puerto y el acceso los decide la instalación. */
export const EN_SERVIDOR = process.env.MARKETA_SERVIDOR === '1';
/** Dentro de un contenedor el navegador no puede crear su propio aislamiento; ya lo da el contenedor. */
export const ARGS_NAVEGADOR = EN_SERVIDOR ? ['--no-sandbox', '--disable-dev-shm-usage'] : [];
export const ZONA = 'America/Lima';

export const REDES = {
  linkedin: { nombre: 'LinkedIn', abrir: 'https://www.linkedin.com/company/dragogrupo/' },
  facebook: { nombre: 'Facebook', abrir: 'https://web.facebook.com/corporacion.grupo.drago' },
  instagram: { nombre: 'Instagram', abrir: 'https://www.instagram.com/dragogrupo_/' },
  x: { nombre: 'X', abrir: 'https://x.com/compose/post' },
  threads: { nombre: 'Threads', abrir: 'https://www.threads.com/' },
  tiktok: { nombre: 'TikTok', abrir: 'https://www.tiktok.com/tiktokstudio/upload' },
  youtube: { nombre: 'YouTube', abrir: 'https://studio.youtube.com/', soloVideo: true },
  directus: { nombre: 'Directus' }, // el artículo de la web; su dirección está en Conexiones
};

/** Las redes que admiten el formato: YouTube solo recibe videos. */
export const admiten = (redes, formato) => redes.filter((r) => formato === 'video' || !REDES[r].soloVideo);

export const SERVICIOS = [
  'IoT y monitoreo',
  'Inteligencia artificial',
  'Datos y analítica',
  'Software a medida',
  'Gestión de equipos y ciberseguridad',
];

/** Fecha, hora y día de la semana en Perú, sin depender de la zona de la PC. */
export function ahoraLima(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONA, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return {
    fecha: `${p.year}-${p.month}-${p.day}`,
    hora: `${p.hour}:${p.minute}`,
    dia: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday),
  };
}

export function rutaNavegador() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find((x) => x && fs.existsSync(x));
  if (!c) throw new Error('No se encontró Chrome ni Edge. Indique la ruta en CHROME_PATH.');
  return c;
}
