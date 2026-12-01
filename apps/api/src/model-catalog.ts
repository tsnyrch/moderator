import { z } from 'zod';
import { bridgeRequest, fail } from './shared';

const ModelCatalogSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        displayName: z.string().min(1).max(200),
        description: z.string().max(2000).optional(),
        isDefault: z.boolean(),
      }),
    )
    .max(500),
  defaultId: z.string().min(1).max(120).optional(),
});

type ReadCatalog = () => Promise<unknown>;

/** Catalog provenance is the authenticated bridge, never a hard-coded model list. */
export async function readModelCatalog(read: ReadCatalog = () => bridgeRequest('/models')) {
  const parsed = ModelCatalogSchema.safeParse(await read());
  if (!parsed.success) fail(503, 'Codex vrátil neplatný seznam modelů. Zkuste načtení znovu.');
  return parsed.data;
}

/** An explicit selection must be offered by the current subscription account. */
export async function validateModelSelection(model: string, read?: ReadCatalog) {
  const catalog = await readModelCatalog(read);
  if (!catalog.items.some((item) => item.id === model)) {
    fail(400, 'Vybraný model není dostupný pro připojený Codex účet. Obnovte seznam modelů.');
  }
  return model;
}
