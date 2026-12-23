import { z } from 'zod';
import { SERVICIOS } from './config.js';

export const Investigacion = z.object({
  tema: z.string().describe('Tema concreto, en una frase corta'),
  servicio: z.enum(SERVICIOS),
  tipo: z.enum(['noticia', 'consejo', 'caso']),
  motivo: z.string().describe('Por qué este tema hoy y para quién es útil, en 1 o 2 frases'),
  angulo: z.string().describe('Idea central y puntos que debe desarrollar la publicación'),
  hechos: z.array(z.object({
    afirmacion: z.string(),
    clase: z.enum(['noticia', 'dato_drago', 'criterio_tecnico']),
    fuentes: z.array(z.string()).describe('URL abiertas y leídas hoy; vacío si es criterio técnico'),
  })),
  fuentes: z.array(z.object({
    url: z.string(), medio: z.string(), titulo: z.string(),
    fecha: z.string().describe('Fecha de publicación AAAA-MM-DD, o "sin fecha"'),
    oficial: z.boolean(),
  })),
});

export const ContenidoImagen = z.object({
  plantilla: z.enum(['lista', 'foto']),
  titulo: z.string().describe('Máximo 10 palabras'),
  bajada: z.string().describe('Una frase corta de apoyo, máximo 18 palabras'),
  puntos: z.array(z.string()).describe('Solo para lista: de 3 a 5 puntos de máximo 12 palabras. Vacío en foto'),
  foto: z.string().describe('Solo para foto: el id de la foto. Vacío en lista'),
  dato: z.string().describe('Solo para foto, opcional: una cifra confirmada, por ejemplo "445". Vacío si no hay'),
  dato_etiqueta: z.string().describe('Qué mide la cifra. Vacío si no hay dato'),
});

export const ContenidoVideo = z.object({
  escenas: z.array(z.object({ titulo: z.string().describe('Máximo 9 palabras'), texto: z.string().describe('Máximo 16 palabras') })).describe('De 3 a 5 escenas; la primera debe captar el interés sola. El cierre con el contacto se agrega aparte'),
  foto: z.string().describe('Id de la foto para la primera escena, o vacío'),
});

export const Redaccion = (redes = ['linkedin', 'facebook', 'instagram'], video = false) => z.object({
  textos: z.object(Object.fromEntries(redes.map((r) => [r, z.string()]))),
  imagen: ContenidoImagen,
  ...(video && { video: ContenidoVideo }),
  alt: z.string().describe('Texto alternativo de la imagen, máximo 120 caracteres'),
});

export const RevisionImagen = z.object({
  correcta: z.boolean(),
  problemas: z.array(z.string()),
});

export const Verificacion = z.object({
  puntos: z.array(z.object({
    punto: z.string(),
    resultado: z.enum(['APROBADO', 'POR CONFIRMAR', 'FALLA']),
    sustento: z.string().describe('Qué se comprobó y dónde, con la URL si aplica'),
  })),
});
