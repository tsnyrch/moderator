import { CodexError } from './errors.mjs';

/** Read all picker-visible models from the signed-in app-server, never a static catalog. */
export async function listModels(rpc) {
  const items = new Map();
  const cursors = new Set();
  let cursor;
  const deadline = Date.now() + 5000;
  for (let page = 0; page < 20; page++) {
    if (Date.now() >= deadline) throw new CodexError('CODEX_REQUEST_TIMEOUT');
    const result = await rpc.request(
      'model/list',
      {
        limit: 100,
        includeHidden: false,
        ...(cursor ? { cursor } : {}),
      },
      Math.max(1, deadline - Date.now()),
    );
    if (!Array.isArray(result.data)) throw new CodexError('CODEX_PROTOCOL_ERROR');
    for (const entry of result.data) {
      if (entry.hidden || (entry.inputModalities && !entry.inputModalities.includes('text')))
        continue;
      const id = entry.model ?? entry.id;
      if (
        typeof id !== 'string' ||
        !id.length ||
        id.length > 100 ||
        typeof entry.displayName !== 'string'
      ) {
        throw new CodexError('CODEX_PROTOCOL_ERROR');
      }
      items.set(id, {
        id,
        displayName: entry.displayName,
        isDefault: entry.isDefault === true,
        ...(typeof entry.description === 'string'
          ? { description: entry.description.slice(0, 1000) }
          : {}),
      });
    }
    if (!result.nextCursor) {
      const models = [...items.values()];
      return { items: models, defaultId: models.find((model) => model.isDefault)?.id };
    }
    if (cursors.has(result.nextCursor)) throw new CodexError('CODEX_PROTOCOL_ERROR');
    cursor = result.nextCursor;
    cursors.add(cursor);
  }
  throw new CodexError('CODEX_PROTOCOL_ERROR');
}
