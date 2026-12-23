import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { cred } from './credenciales.js';
import { anotarConsumo } from './consumo.js';
import { trabajoActual, Cancelado } from './trabajos.js';

const modelo = () => cred('MODELO');

// Topes de tiempo y gasto. `max_uses` vuelve a cero en cada continuación (pause_turn), así que también se limitan estas.
// Cada pedido puede traer un cupo menor: lo leído y lo razonado es casi todo el costo.
const CUPO = { busquedas: 6, paginas: 8, presupuesto: 100000, tamano: 10000 }, VUELTAS = 3, MINUTOS = 8;
const avisoCupo = (c) => `\n\nCupo de investigación: hasta ${c.busquedas} búsquedas y ${c.paginas} páginas abiertas en total. Vaya primero a lo más útil, no busque ser exhaustivo y entregue el resultado con lo que haya comprobado.`;
// Sin user_location: la búsqueda no admite Perú (PE). Cada pedido ya dice que busque en Perú.
export const herramientas = (c = CUPO) => [
  { type: 'web_search_20260318', name: 'web_search', max_uses: c.busquedas },
  { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: c.paginas, max_content_tokens: c.tamano },
];

/** Solo el esquema: el lector automático del SDK falla con el texto que la IA escribe entre búsquedas. */
const formato = (esquema) => { const { type, schema } = zodOutputFormat(esquema); return { type, schema }; };

/** Motor de IA: un único método `pedir` que devuelve datos ya validados contra un esquema. */
export function crearMotorClaude() {
  let cliente, conClave;
  // La clave puede cambiar desde la web sin reiniciar. Sin clave, el SDK usa la sesión de `ant auth login`.
  const api = () => {
    const apiKey = cred('ANTHROPIC_API_KEY');
    if (!cliente || conClave !== apiKey) { cliente = apiKey ? new Anthropic({ apiKey }) : new Anthropic(); conClave = apiKey; }
    return cliente;
  };
  return {
    get nombre() { return modelo(); },
    async comprobar() {
      try {
        await api().models.retrieve(modelo(), undefined, { timeout: 8000, maxRetries: 0 });
        return { listo: true };
      } catch (e) {
        return { listo: false, detalle: explicar(e) };
      }
    },
    async pedir({ paso, sistema, mensaje, esquema, web = false, cupo, imagenPng, esfuerzo = 'medium' }) {
      const tope = { ...CUPO, ...cupo };
      const contenido = [{ type: 'text', text: web ? mensaje + avisoCupo(tope) : mensaje }];
      if (imagenPng) contenido.unshift({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: imagenPng.toString('base64') } });
      const messages = [{ role: 'user', content: contenido }];
      const trabajo = trabajoActual(), previos = trabajo?.tokens ?? 0, plazo = AbortSignal.timeout(MINUTOS * 60000);
      const signal = trabajo ? AbortSignal.any([trabajo.control.signal, plazo]) : plazo;
      let container, tokens = 0, enVuelo = null; // lo que lleva gastado la llamada abierta, por si se corta
      try {
        for (let vuelta = 0; vuelta < (web ? VUELTAS : 1); vuelta++) {
          const s = api().beta.messages.stream({
            model: modelo(),
            max_tokens: 64000,
            betas: ['server-side-fallback-2026-07-01', ...(web ? ['task-budgets-2026-03-13'] : [])],
            fallbacks: 'default',
            system: sistema,
            messages,
            output_config: { effort: esfuerzo, format: formato(esquema), ...(web && { task_budget: { type: 'tokens', total: tope.presupuesto } }) },
            ...(web && { tools: herramientas(tope), cache_control: { type: 'ephemeral' } }), // al continuar no se vuelve a pagar entero lo ya leído
            ...(container && { container }),
          }, { signal });
          enVuelo = { m: null, busquedas: 0 };
          s.on('streamEvent', (ev, m) => {
            enVuelo.m = m;
            const b = ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use' && ev.content_block.name;
            if (b === 'web_search') enVuelo.busquedas++;
            if (!trabajo) return;
            if (b === 'web_search') trabajo.busquedas++; else if (b === 'web_fetch') trabajo.paginas++;
            trabajo.tokens = previos + tokens + sumar(m.usage);
          });
          const r = await s.finalMessage();
          tokens += sumar(r.usage);
          anotarConsumo(paso, r.model, r.usage); enVuelo = null;
          if (trabajo) trabajo.tokens = previos + tokens;
          container = r.container?.id ?? container;
          if (r.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: r.content }); continue; }
          if (r.stop_reason !== 'end_turn') throw new Error(`La IA no terminó la respuesta (${r.stop_reason}).`);
          // Con herramientas web el JSON válido es el último bloque de texto.
          const texto = r.content.filter((b) => b.type === 'text').at(-1)?.text ?? '';
          return { datos: esquema.parse(JSON.parse(texto)), tokens };
        }
      } catch (e) {
        if (enVuelo?.m) anotarConsumo(paso, enVuelo.m.model, enVuelo.m.usage, { parcial: true, busquedas: enVuelo.busquedas });
        if (trabajo?.control.signal.aborted) throw new Cancelado();
        if (plazo.aborted) throw new Error(`La IA pasó de ${MINUTOS} minutos y se detuvo para no seguir gastando.`);
        throw e;
      }
      throw new Error('La investigación se alargó demasiado y se detuvo para no seguir gastando.');
    },
  };
}
const sumar = (u) => (u?.input_tokens ?? 0) + (u?.output_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);

export function explicar(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'La credencial de la IA no es válida o venció.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'La credencial de la IA no tiene permiso para este modelo.';
  if (e instanceof Anthropic.NotFoundError) return `El modelo ${modelo()} no está disponible para esta cuenta.`;
  if (e instanceof Anthropic.RateLimitError) return 'La IA está al límite de uso. Intente en unos minutos.';
  if (e instanceof Anthropic.APIConnectionError) return 'No hay conexión con la IA.';
  if (e instanceof Anthropic.APIError) return `La IA respondió con un error (${e.status ?? 'sin código'}): ${e.message}`;
  if (/authentication|api[_ ]?key|credential/i.test(e.message)) return 'Falta la credencial de la IA.';
  return e.message;
}
