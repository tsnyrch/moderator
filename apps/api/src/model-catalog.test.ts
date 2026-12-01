import { expect, test } from 'bun:test';
import { readModelCatalog, validateModelSelection } from './model-catalog';

const catalog = {
  items: [{ id: 'fixture-model', displayName: 'Fixture model', isDefault: true }],
  defaultId: 'fixture-model',
};

test('model selection accepts only the authenticated bridge catalog', async () => {
  expect(await readModelCatalog(async () => catalog)).toEqual(catalog);
  expect(await validateModelSelection('fixture-model', async () => catalog)).toBe('fixture-model');
  await expect(validateModelSelection('unavailable-model', async () => catalog)).rejects.toThrow(
    'Vybraný model není dostupný',
  );
});

test('malformed or unavailable bridge catalog cannot validate a selection', async () => {
  await expect(readModelCatalog(async () => ({ items: [{ id: 17 }] }))).rejects.toThrow(
    'Codex vrátil neplatný seznam',
  );
  await expect(
    validateModelSelection('fixture-model', async () => {
      throw new Error('catalog unavailable');
    }),
  ).rejects.toThrow('catalog unavailable');
});
