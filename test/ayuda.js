// Cada archivo de pruebas corre en su propio proceso, con datos temporales propios.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marketa-'));
process.env.DATOS_DIR = path.join(tmp, 'datos');
process.env.SALIDA_DIR = path.join(tmp, 'salida');
process.env.MARCA_DIR = path.join(tmp, 'marca');
fs.cpSync(new URL('../marca-inicial', import.meta.url), process.env.MARCA_DIR, { recursive: true }); // lo del equipo no entra a las pruebas
fs.writeFileSync(path.join(process.env.MARCA_DIR, 'clientes-reservados.json'), '["CLIENTE UNO"]');
// MARKETA_PRUEBA_PG='{"host":...}' corre las mismas pruebas en PostgreSQL, cada archivo en su propio esquema.
if (process.env.MARKETA_PRUEBA_PG) {
  fs.mkdirSync(process.env.DATOS_DIR);
  fs.writeFileSync(path.join(process.env.DATOS_DIR, 'base.json'), JSON.stringify({ ...JSON.parse(process.env.MARKETA_PRUEBA_PG), esquema: `p${process.pid}_${Date.now()}` }));
}
export { tmp };

let serie = 0;
/** Palabras distintas en cada llamada: así los textos de cada red no se repiten entre sí. */
export const relleno = (n) => { const s = ++serie; return Array.from({ length: n }, (_, i) => `dato${s}n${i}`).join(' '); };
export const redaccion = (extra = {}) => ({
  textos: {
    linkedin: `${relleno(100)}\n\ndrago.pe/contacto #IoT`,
    facebook: `${relleno(55)} ¿Le ha pasado?\nWhatsApp 980 547 955`,
    instagram: `${relleno(60)}\nWhatsApp 980 547 955`,
  },
  imagen: { plantilla: 'lista', titulo: 'Tres datos de cada parada', bajada: 'Una frase', puntos: ['a', 'b', 'c'], foto: '', dato: '', dato_etiqueta: '' },
  alt: 'Lista de tres datos', ...extra,
});
export const investigacion = (extra = {}) => ({ tema: 'Paradas de bombas', servicio: 'IoT y monitoreo', tipo: 'caso', motivo: 'm', angulo: 'a',
  hechos: [{ afirmacion: '445 paradas', clase: 'dato_drago', fuentes: ['https://drago.pe/casos'] }],
  fuentes: [{ url: 'https://drago.pe/casos', medio: 'DRAGO', titulo: 'Casos', fecha: 'sin fecha', oficial: true }], ...extra });
export const verificacion = (...resultados) => ({ puntos: resultados.map((r, i) => ({ punto: `Punto ${i}`, resultado: r, sustento: 's' })) });

/** Motor falso: por cada paso entrega las respuestas en orden y repite la última. */
export function motorFalso(guion) {
  const usos = {}, pedidos = [];
  return { nombre: 'falso', pedidos, comprobar: async () => ({ listo: true }),
    async pedir(o) {
      pedidos.push(o);
      const l = [guion[o.paso]].flat(), n = usos[o.paso] = (usos[o.paso] ?? -1) + 1;
      const r = l[Math.min(n, l.length - 1)];
      if (r instanceof Error) throw r;
      return { datos: o.esquema.parse(structuredClone(r)), tokens: 10 };
    } };
}
export const guionBase = () => ({ investigacion: investigacion(), redaccion: redaccion(), verificacion: verificacion('APROBADO', 'POR CONFIRMAR'), adaptacion: { texto: 'Una bomba parada se nota tarde. Registre la hora, la duración y el equipo de cada parada, y sabrá cuál revisar primero.\n\ndrago.pe/contacto' }, imagen: { correcta: true, problemas: [] }, visual: { contenido: { ...redaccion().imagen, titulo: 'Otro titular' }, alt: 'Otra lista' } });
export const renderFalso = async (_, c) => { for (const f of ['imagen.png', 'imagen.jpg', 'imagen.html']) fs.writeFileSync(path.join(c, f), 'x'); return []; };
