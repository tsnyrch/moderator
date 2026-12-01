import { classify } from './classifier.mjs';
import { listModels } from './models.mjs';
import { CodexError, publicErrorCode } from './errors.mjs';

async function readBody(request) {
  let body = '';
  const timer = setTimeout(() => request.destroy(new Error('Request body timed out')), 3000);
  try {
    for await (const chunk of request) {
      body += chunk;
      if (Buffer.byteLength(body) > 32_000) throw new Error('Request too large');
    }
    return body ? JSON.parse(body) : {};
  } finally {
    clearTimeout(timer);
  }
}

export function createHandler({ rpc, auth, isReady, model }) {
  let busy = false;
  return async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    const send = (code, value) => {
      if (response.destroyed || response.writableEnded) return;
      response.writeHead(code);
      response.end(JSON.stringify(value));
    };
    try {
      if (request.url === '/health')
        return send(isReady() && rpc.alive ? 200 : 503, { ready: isReady() && rpc.alive });
      if (!isReady() || !rpc.alive) return send(503, { error: 'Codex se restartuje.' });
      if (request.url === '/status' && request.method === 'GET')
        return send(200, await auth.status());
      if (request.url === '/models' && request.method === 'GET') {
        if ((await auth.status()).status !== 'connected') {
          return send(401, { error: 'Codex není přihlášen.', code: 'CODEX_AUTH_REQUIRED' });
        }
        return send(200, await listModels(rpc));
      }
      if (request.url === '/login' && request.method === 'POST') {
        if (busy) return send(409, { error: 'Vyhodnocení právě probíhá.' });
        return send(200, await auth.start());
      }
      if (request.url === '/logout' && request.method === 'POST') {
        if (busy)
          return send(409, { error: 'Vyhodnocení právě probíhá. Zkus odpojení za chvíli.' });
        busy = true;
        try {
          return send(200, await auth.logout());
        } finally {
          busy = false;
        }
      }
      if (request.url === '/classify' && request.method === 'POST') {
        if (busy)
          return send(429, { error: 'Codex právě zpracovává jinou zprávu.', code: 'CODEX_BUSY' });
        // Acquire before the first await, including a slow/partial body. Account
        // logout cannot race the classification's authenticated lifecycle.
        busy = true;
        try {
          const input = await readBody(request);
          if (
            typeof input.text !== 'string' ||
            !input.text.trim() ||
            input.text.length > 12_000 ||
            (input.context !== undefined &&
              (typeof input.context !== 'string' || input.context.length > 4000)) ||
            (input.model !== null &&
              input.model !== undefined &&
              (typeof input.model !== 'string' || !input.model.length || input.model.length > 100))
          ) {
            return send(400, { error: 'Neplatný vstup klasifikace.' });
          }
          if ((await auth.status()).status !== 'connected')
            return send(401, { error: 'Codex není přihlášen.', code: 'CODEX_AUTH_REQUIRED' });
          // Explicit null is the account default, including when a legacy
          // deployment-level CODEX_MODEL override exists.
          const selectedModel = input.model === undefined ? model : (input.model ?? undefined);
          if (selectedModel) {
            const catalog = await listModels(rpc);
            if (!catalog.items.some((item) => item.id === selectedModel)) {
              throw new CodexError('CODEX_MODEL_UNAVAILABLE');
            }
          }
          return send(200, await classify(rpc, input, selectedModel));
        } finally {
          busy = false;
        }
      }
      send(404, { error: 'Not found' });
    } catch (error) {
      const code = publicErrorCode(error);
      console.warn(JSON.stringify({ event: 'codex.request.failed', code }));
      send(502, {
        error: 'Codex není dostupný. Ověř přihlášení, dostupnost služby a limity předplatného.',
        code,
      });
    }
  };
}
