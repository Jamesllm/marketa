// Crea una clave de acceso nueva y la muestra una sola vez. Después hay que reiniciar Marketa.
import crypto from 'node:crypto';
import { acceso } from './credenciales.js';

const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';
const clave = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join('')).join('-');
acceso.guardar(clave);
console.log(`Clave: ${clave}`);
