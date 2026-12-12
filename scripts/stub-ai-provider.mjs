#!/usr/bin/env node
// Stub OpenAI-compatible para medir el TTFB del Home sin depender de un proveedor real.
// Uso:
//   STUB_DELAY_MS=3000 node scripts/stub-ai-provider.mjs [puerto]
//   AI_PROVIDER=openai-compatible AI_API_KEY=stub AI_BASE_URL=http://127.0.0.1:3199/v1 npm start
//
// Responde POST /v1/chat/completions con el JSON que espera
// `generateDynamicDaySuggestions` (lib/ai/openai.ts):
//   choices[0].message.content = "{\"suggestions\": [ ... 5 strings ... ]}"
// Cada string debe medir entre 10 y 80 caracteres para que el cliente lo acepte.

import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? process.env.STUB_PORT ?? 3199);
const delayMs = Number(process.env.STUB_DELAY_MS ?? 3000);
const suggestions = [
  '💃 Salsa para principiantes en Miraflores',
  '🕺 Bachata hoy en Barranco',
  '🧘 Soltar el estrés bailando',
  '👧 Clases de baile para niños el sábado',
  '✨ Contemporáneo desde cero esta semana',
];

let requestCount = 0;

const server = createServer((req, res) => {
  if (req.method !== 'POST' || !req.url?.startsWith('/v1/chat/completions')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'not found' } }));
    return;
  }

  let body = '';
  req.on('data', chunk => {
    body += chunk;
  });
  req.on('end', () => {
    requestCount += 1;
    const call = requestCount;
    console.log(`[stub] call #${call} delay=${delayMs}ms bytes=${body.length}`);
    setTimeout(() => {
      if (res.destroyed) return;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: `chatcmpl-stub-${call}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: 'stub-model',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify({ suggestions }) },
            finish_reason: 'stop',
          },
        ],
      }));
    }, delayMs);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[stub] escuchando en http://127.0.0.1:${port}/v1 (delay ${delayMs}ms)`);
});
