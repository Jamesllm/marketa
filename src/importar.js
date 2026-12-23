// Carga en la base en uso los datos de un respaldo: node src/importar.js datos/marketa.db (lo usa "marketa restore")
import fs from 'node:fs';
import { db, importarArchivo } from './db.js';

const archivo = process.argv[2];
if (!archivo || !fs.existsSync(archivo)) { console.error('Indique el archivo marketa.db del respaldo.'); process.exit(1); }
try { importarArchivo(archivo); console.log('Datos cargados en PostgreSQL.'); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { db.close(); }
