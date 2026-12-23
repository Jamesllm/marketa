// Copia todo lo del equipo en un solo archivo, también con Marketa encendida: npm run respaldo
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DATOS, RAIZ, SALIDA } from './config.js';
import { CARPETA } from './marca.js';
import { copiarEnArchivo, db } from './db.js';

const destino = process.env.RESPALDOS_DIR || path.join(RAIZ, 'respaldos'), auto = process.argv[2] === 'auto';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marketa-respaldo-'));
try {
  fs.mkdirSync(path.join(tmp, 'datos'));
  copiarEnArchivo(path.join(tmp, 'datos/marketa.db')); // también si los datos están en PostgreSQL
  if (fs.existsSync(path.join(DATOS, 'credenciales.json'))) fs.copyFileSync(path.join(DATOS, 'credenciales.json'), path.join(tmp, 'datos/credenciales.json'));
  for (const [de, a] of [[CARPETA, 'marca'], [SALIDA, 'publicaciones']]) if (fs.existsSync(de)) fs.cpSync(de, path.join(tmp, a), { recursive: true }); else fs.mkdirSync(path.join(tmp, a));
  fs.mkdirSync(destino, { recursive: true });
  const nombre = `${auto ? 'auto' : 'marketa'}-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.tar.gz`;
  // Se escribe con otro nombre y se cambia al final: un respaldo a medias nunca parece completo. Sin rutas con "C:", que tar confunde con otra PC.
  const r = spawnSync('tar', ['-czf', 'copia.tar.gz', 'datos', 'marca', 'publicaciones'], { cwd: tmp, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`No se pudo crear el respaldo. ${r.stderr || r.error?.message || ''}`);
  const archivo = path.join(destino, nombre);
  fs.copyFileSync(path.join(tmp, 'copia.tar.gz'), `${archivo}.tmp`); fs.chmodSync(`${archivo}.tmp`, 0o600); fs.renameSync(`${archivo}.tmp`, archivo);
  // De los que se hacen solos antes de actualizar se conservan los 5 últimos; los demás no se borran nunca.
  if (auto) for (const f of fs.readdirSync(destino).filter((x) => /^auto-\d{8}-\d{6}\.tar\.gz$/.test(x)).sort().slice(0, -5)) fs.rmSync(path.join(destino, f));
  console.log(`Respaldo: ${nombre} (${(fs.statSync(archivo).size / 1048576).toFixed(1)} MB)`);
} finally { db.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
