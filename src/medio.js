import fs from 'node:fs';
import path from 'node:path';

/** La medida de la imagen que mejor se ve en cada red. Los videos son siempre verticales, 1080 x 1920. */
export const MEDIDAS = {
  normal: { ancho: 1080, alto: 1350, texto: '1080 x 1350, vertical' },
  horizontal: { ancho: 1600, alto: 900, texto: '1600 x 900, horizontal' },
  alta: { ancho: 1080, alto: 1920, texto: '1080 x 1920, pantalla completa' },
};
export const medidaDe = (red) => ({ x: 'horizontal', directus: 'horizontal', tiktok: 'alta' })[red] ?? 'normal';
export const formatosDe = (red) => (red === 'youtube' ? ['video'] : red === 'directus' ? ['imagen'] : ['imagen', 'video']); // el artículo de la web solo lleva imagen

export const carpetaDeRed = (pub, red) => path.join(pub.carpeta, 'redes', red);
/** Lo que sale en una red: su propia imagen o video si se le hizo uno; si no, lo general de la publicación. */
export function visualDe(pub, pieza) {
  const v = pieza.visual, carpeta = v ? carpetaDeRed(pub, pieza.red) : pub.carpeta, formato = v?.formato ?? (pieza.red === 'directus' ? 'imagen' : pub.formato);
  const web = !v && medidaDe(pieza.red) === 'horizontal' && carpeta && path.join(carpeta, 'web.jpg'), imagen = web && fs.existsSync(web) ? web : null;
  return { formato, carpeta, imagen, alt: v?.alt ?? pub.alt, contenido: v ? v.contenido : pub[formato],
    archivo: carpeta && (formato === 'video' ? path.join(carpeta, 'video.mp4') : imagen ?? path.join(carpeta, 'imagen.png')) };
}
