import { chromium, expect } from '@playwright/test';

// Browser fixture test: every account/settings request is intercepted. This
// verifies draft handling and submitted DTOs without touching pilot credentials.
const browser = await chromium.launch({
  proxy: { server: process.env.BROWSER_PROXY || 'http://dashboard:80' },
  args: ['--proxy-bypass-list=<-loopback>'],
});
const page = await browser.newPage();
const base = process.env.BASE_URL || 'http://localhost:19100';
let settings = { classifier: 'codex', model: null, codex: { status: 'connected' } };
let role = 'admin';
let tenantId = 'fixture-project';
let canManageCodex = true;
let modelRequests = 0;
let rejectModels = false;
const saved = [];
await page.route('**/api/auth/me', (route) =>
  route.fulfill({
    json: {
      user: { id: 'fixture-admin', email: 'fixture@example.invalid', role, tenantId },
      csrf: 'fixture-csrf',
      projects: [
        {
          id: tenantId,
          name: 'Fixture project',
          role,
          pending: 0,
          sourceCount: 0,
          sourceErrors: 0,
          lastSyncAt: null,
        },
      ],
    },
  }),
);
await page.route('**/api/settings', async (route) => {
  if (route.request().method() === 'PUT') {
    const body = route.request().postDataJSON();
    saved.push(body);
    settings = { ...settings, ...body };
    return route.fulfill({ json: { ok: true } });
  }
  return route.fulfill({ json: { ...settings, canManageCodex } });
});
await page.route('**/api/codex/models', async (route) => {
  modelRequests++;
  if (rejectModels)
    return route.fulfill({ status: 503, json: { error: 'Fixture catalog unavailable' } });
  return route.fulfill({
    json: {
      items: [
        { id: 'fixture-default', displayName: 'Fixture default', isDefault: true },
        {
          id: 'fixture-alternate',
          displayName: 'Fixture alternate',
          description: 'Second fixture model',
          isDefault: false,
        },
      ],
      defaultId: 'fixture-default',
    },
  });
});
try {
  await page.goto(`${base}/settings`);
  const select = page.getByLabel('Model pro vyhodnocování');
  await expect(select).toBeEnabled();
  expect(modelRequests).toBe(1);
  await select.selectOption('fixture-alternate');
  await page.getByRole('button', { name: 'Obnovit stav', exact: true }).click();
  await expect(select).toHaveValue('fixture-alternate');
  await expect(page.getByText('Výběr zatím není uložený.')).toBeVisible();
  await page.getByRole('button', { name: 'Uložit klasifikátor a model' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toEqual({ classifier: 'codex', model: 'fixture-alternate' });
  await select.selectOption({ label: 'Výchozí model účtu · fixture-default' });
  await page.getByRole('button', { name: 'Uložit klasifikátor a model' }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toEqual({ classifier: 'codex', model: null });
  rejectModels = true;
  await page.getByRole('button', { name: 'Obnovit modely' }).click();
  await expect(page.getByRole('alert')).toContainText('Fixture catalog unavailable');
  const requestsBeforeViewer = modelRequests;
  role = 'viewer';
  canManageCodex = false;
  await page.reload();
  await expect(
    page.getByText('Model vybírá vlastník připojení Codexu.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByLabel('Model pro vyhodnocování')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vypnout klasifikaci' })).toHaveCount(0);
  expect(modelRequests).toBe(requestsBeforeViewer);
  role = 'admin';
  tenantId = 'fixture-shared-project';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Vypnout klasifikaci' })).toBeVisible();
  await expect(page.getByLabel('Model pro vyhodnocování')).toHaveCount(0);
  expect(modelRequests).toBe(requestsBeforeViewer);
  await page.getByRole('button', { name: 'Vypnout klasifikaci' }).click();
  await expect.poll(() => saved.length).toBe(3);
  expect(saved[2]).toEqual({ classifier: 'off' });
  await expect(page.getByText('Klasifikace je vypnutá.', { exact: false })).toBeVisible();
  console.info(
    'PASS model catalog, unsaved draft preservation, explicit/default DTO save, catalog error, role/tenant UI boundary (browser fixtures; no real settings changed)',
  );
} finally {
  await browser.close();
}
