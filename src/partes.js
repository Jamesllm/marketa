import express from 'express';
import crypto from 'node:crypto';

/**
 * Un proxy delante de Marketa suele rechazar pedidos grandes (nginx, más de 1 MB si nadie lo cambió).
 * Por eso el navegador manda lo grande en partes y luego hace el pedido de siempre con la cabecera X-Partes.
 */
const MAX = 150 * 1048576, EN_ESPERA = 2 * MAX, VENCE = 10 * 6e4;
const subidas = new Map();
const falla = (status, texto) => Object.assign(new Error(texto), { status });
const limpiar = () => { for (const [id, s] of subidas) if (Date.now() - s.visto > VENCE) subidas.delete(id); };

export function rutasPartes(app) {
  app.post('/api/partes', (req, res) => {
    if (!req.yo.permisos.length) throw falla(403, 'Su usuario no puede subir archivos.');
    limpiar();
    const mias = [...subidas].filter(([, s]) => s.de === req.yo.usuario);
    if (mias.length >= 3) subidas.delete(mias[0][0]); // quedaron a medias
    const id = crypto.randomUUID();
    subidas.set(id, { de: req.yo.usuario, partes: [], visto: Date.now() });
    setTimeout(limpiar, VENCE + 1000).unref();
    res.status(201).json({ id });
  });
  app.post('/api/partes/:id', express.raw({ type: 'application/octet-stream', limit: '1mb' }), (req, res) => {
    const s = subidas.get(req.params.id), n = Number(req.query.n);
    if (s?.de !== req.yo.usuario) throw falla(404, 'La subida venció. Inténtelo de nuevo.');
    if (!Buffer.isBuffer(req.body) || !Number.isInteger(n) || n < 0 || n > 2000) throw falla(400, 'La parte no es válida.');
    s.partes[n] = req.body; s.visto = Date.now();
    const pesa = (x) => x.partes.reduce((a, b) => a + b.length, 0);
    if (pesa(s) > MAX) { subidas.delete(req.params.id); throw falla(413, 'El archivo pesa demasiado.'); }
    if ([...subidas.values()].reduce((a, x) => a + pesa(x), 0) > EN_ESPERA) { subidas.delete(req.params.id); throw falla(503, 'Hay otros archivos subiendo. Inténtelo en un minuto.'); }
    res.json({ ok: true });
  });
}
/** Lee el JSON del pedido, venga entero o en partes. */
export function jsonGrande(limite) {
  const entero = express.json({ limit: limite * 1048576 });
  return (req, res, next) => entero(req, res, (e) => {
    const [id, total] = (req.get('X-Partes') ?? '').split(':');
    if (e || !id) return next(e);
    const s = subidas.get(id);
    if (s?.de !== req.yo.usuario) return next(falla(404, 'La subida venció. Inténtelo de nuevo.'));
    subidas.delete(id);
    if (s.partes.length !== Number(total) || Array.from(s.partes).some((p) => !p)) return next(falla(400, 'El archivo llegó incompleto. Inténtelo de nuevo.'));
    const todo = Buffer.concat(s.partes);
    if (todo.length > limite * 1048576) return next(falla(413, 'El archivo pesa demasiado.'));
    try { req.body = JSON.parse(todo.toString('utf8')); } catch { return next(falla(400, 'El archivo llegó dañado. Inténtelo de nuevo.')); }
    next();
  });
}

/**
 * Publicar un video o esperar a la IA puede tardar más de lo que un proxy espera (nginx, 60 s).
 * Mientras tanto se mandan espacios, que no alteran el JSON. Como el estado ya salió, un fallo va en `fallo`.
 */
export function mantenerViva(req, res, cada) {
  const enviar = res.json.bind(res);
  const t = setInterval(() => {
    if (!req.complete || res.writableEnded) return;
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.write(' ');
  }, cada);
  res.on('close', () => clearInterval(t));
  res.json = (r) => {
    clearInterval(t);
    if (!res.headersSent) return enviar(r);
    res.end(JSON.stringify(res.statusCode >= 400 ? { ...r, fallo: res.statusCode } : r));
    return res;
  };
}
