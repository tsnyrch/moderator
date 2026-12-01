import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.env.BASE_URL || 'http://localhost:19100';
const artifactDir = 'artifacts/browser';
const required = [
  'BROWSER_TEST_EMAIL',
  'BROWSER_TEST_PASSWORD',
  'BROWSER_TEST_PROJECT_XY',
  'BROWSER_TEST_PROJECT_ABC',
  'BROWSER_TEST_CONTENT_ID',
  'BROWSER_TEST_XY_NAME',
  'BROWSER_TEST_ABC_NAME',
];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing isolated browser fixture: ${key}`);
}
const [email, password, projectXY, projectABC, contentId, nameXY, nameABC] = required.map(
  (key) => process.env[key],
);
const runId = `browser-${Date.now()}`;
await mkdir(artifactDir, { recursive: true });

// The nginx proxy keeps the same loopback origin used by the browser app.
const browser = await chromium.launch({
  headless: true,
  proxy: { server: process.env.BROWSER_PROXY || 'http://dashboard:80' },
  args: ['--proxy-bypass-list=<-loopback>'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const report = { runId, base, checks: [], consoleErrors: [], screenshots: [], passed: false };
const redact = (value) => value.replaceAll(password, '[redacted]').replaceAll(email, '[redacted]');
page.on('pageerror', (error) => report.consoleErrors.push(redact(error.message)));

async function check(name, operation) {
  await operation();
  report.checks.push({ name, passed: true });
  console.info(`PASS ${name}`);
}

async function screenshot(name) {
  const path = `${artifactDir}/${name}.png`;
  await page.screenshot({
    path,
    fullPage: !name.startsWith('mobile'),
    animations: 'disabled',
    maskColor: '#101113',
    mask: [
      page.getByText(email, { exact: true }),
      page.getByLabel('E-mail'),
      page.getByLabel('Heslo'),
    ],
  });
  report.screenshots.push(path);
}

const projectSelector = page.getByLabel('Aktivní projekt');
const categoryDistribution = page.locator('.distribution').filter({
  has: page.getByRole('heading', { name: 'Kategorie zpráv', exact: true }),
});
const reportHeading = page.getByRole('heading', { name: 'Výsledky projektu', exact: true });
const feedbackSelect = page.getByLabel('Kategorie podle moderátora');
const feedbackSave = page.getByRole('button', { name: 'Uložit hodnocení' });

async function switchProject(projectId, name) {
  await projectSelector.selectOption(projectId);
  await expect(page.locator('.project-title')).toHaveText(name);
  await expect(reportHeading).toBeVisible();
}

try {
  await check('real session lists the two projects with distinct roles', async () => {
    await page.goto(`${base}/login`);
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Heslo').fill(password);
    await page.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
    await page.waitForURL((url) => url.pathname !== '/login');
    await page.getByRole('link', { name: 'Projekty', exact: true }).click();
    const projects = page.getByRole('region', { name: 'Dostupné projekty' });
    const xy = projects
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: nameXY, exact: true }) });
    const abc = projects
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: nameABC, exact: true }) });
    await expect(xy).toContainText('Administrátor');
    await expect(abc).toContainText('Pozorovatel');
    await expect(xy.locator('time')).toHaveAttribute('datetime', '2026-01-01T12:00:00.000Z');
    await expect(abc.getByText('Dosud žádná')).toBeVisible();
    await screenshot('desktop-projects');
    await xy.getByRole('button', { name: `Otevřít projekt ${nameXY}` }).click();
    await expect(projectSelector).toHaveValue(projectXY);
  });

  await check(
    'project report uses real category and daily counts with period controls',
    async () => {
      await expect(
        page.getByRole('heading', { name: 'Přehled moderace', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.metric').first().locator('.metric-value')).toHaveText('1');
      const queue = page.getByRole('region', { name: 'Fronta klasifikace' });
      await expect(queue.locator('dd')).toHaveText(['0', '0', '0']);
      await expect(categoryDistribution.getByText('Spam', { exact: true })).toBeVisible();
      await expect(categoryDistribution.getByText('Běžná diskuse', { exact: true })).toHaveCount(0);
      const table = page.getByRole('table');
      await page.getByText('Tabulka po dnech', { exact: true }).click();
      await expect(table).toBeVisible();
      await expect(table.locator('tbody tr')).toHaveCount(30);
      for (const days of [7, 90]) {
        await page.getByLabel('Období').selectOption(String(days));
        await page.getByText('Tabulka po dnech', { exact: true }).click();
        await expect(table).toBeVisible();
        await expect(table.locator('tbody tr')).toHaveCount(days);
        await expect(queue.locator('dd')).toHaveText(['0', '0', '0']);
      }
      await page.getByText('Tabulka po dnech', { exact: true }).click();
      await screenshot('desktop-report');
    },
  );

  await check('project switch isolates report and hides viewer mutations', async () => {
    await switchProject(projectABC, nameABC);
    await expect(categoryDistribution.getByText('Běžná diskuse', { exact: true })).toBeVisible();
    await expect(categoryDistribution.getByText('Spam', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Členové projektu', exact: true })).toHaveCount(0);
    await page.goto(`${base}/members`);
    await expect(reportHeading).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Členové projektu', exact: true })).toHaveCount(
      0,
    );
    await page.locator('.activity-row').first().click();
    await expect(page.getByRole('heading', { name: 'Hodnocení klasifikace' })).toBeVisible();
    await expect(page.getByText('Moderátor tuto zprávu zatím neposoudil.')).toBeVisible();
    await expect(feedbackSave).toHaveCount(0);
    await page.getByRole('link', { name: 'Pravidla', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pravidla', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nové pravidlo' })).toHaveCount(0);
    await page.goto(`${base}/inbox/${encodeURIComponent(contentId)}`);
    await expect(page.getByRole('alert')).toContainText('Obsah nenalezen');
  });

  await check(
    'live-kind inbox filters and human category are saved through the real API',
    async () => {
      await switchProject(projectXY, nameXY);
      await page.getByRole('link', { name: 'Inbox', exact: true }).click();
      const message = page.locator('.message').filter({ hasText: 'Spam' });
      await page.getByLabel('Závažnost od').selectOption('8');
      await expect(
        page.getByRole('heading', { name: 'Žádná zpráva pro tento výběr' }),
      ).toBeVisible();
      await page.getByLabel('Závažnost od').selectOption('7');
      await expect(message).toHaveCount(1);
      await message.click();
      await expect(page.getByRole('heading', { name: 'Hodnocení klasifikace' })).toBeVisible();
      await expect(feedbackSave).toBeDisabled();
      await feedbackSelect.selectOption('normal');
      await feedbackSave.click();
      await expect(page.getByText('Hodnocení bylo uloženo.', { exact: true })).toBeVisible();
      await page.reload();
      await expect(feedbackSelect).toHaveValue('normal');
      await expect(page.getByText('Uložená kategorie', { exact: true })).toBeVisible();
      await screenshot('desktop-feedback');
      await page.getByRole('link', { name: 'Přehled', exact: true }).click();
      const quality = page.locator('.quality');
      await expect(quality.getByText('Pokrytí lidským hodnocením')).toBeVisible();
      await expect(quality.getByText('1 z 1', { exact: true })).toHaveCount(2);
      await expect(quality.getByText('0 z 1', { exact: true })).toBeVisible();
    },
  );

  await check('daily digest retries a failed request and shows real message intake', async () => {
    const digestError = 'Souhrn je dočasně nedostupný.';
    await page.route(
      '**/api/digest',
      (route) => route.fulfill({ status: 503, json: { error: digestError } }),
      { times: 1 },
    );
    await page.getByRole('link', { name: 'Denní souhrn', exact: true }).click();
    const error = page.getByRole('alert').filter({ hasText: digestError });
    await expect(error).toBeVisible();
    await expect(page.getByText('Připravuji souhrn…', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Obnovit náhled', exact: true }).click();
    const intake = page
      .locator('.count')
      .filter({ has: page.getByText('Přijaté zprávy', { exact: true }) });
    await expect(intake.locator('strong')).toHaveText('1');
    await expect(error).toHaveCount(0);
  });

  await check(
    'operator recovery queues classification and records a separate Telegram finding',
    async () => {
      const failedId = 'recovery-failed-fixture';
      const unknownId = 'recovery-unknown-fixture';
      const actionId = 'recovery-action-fixture';
      const routePattern = /\/api\/content\/recovery-(?:failed|unknown)-fixture(?:\/[^?]+)?$/;
      const changes = [];
      let queued = false;
      let verification = null;
      const fixture = (route) => {
        const request = route.request();
        const [, , , id, endpoint] = new URL(request.url()).pathname.split('/');
        const failed = id === failedId;
        const status = failed ? (queued ? 'queued' : 'failed') : 'unknown';

        if (endpoint === 'recovery') {
          return route.fulfill({
            json: {
              canRetryClassification: failed && !queued,
              classificationRetryReason: null,
              classificationFailure:
                failed && !queued ? 'Model neodpověděl v časovém limitu.' : null,
              unknownDeletion: failed
                ? null
                : { actionId, canRecordVerification: true, verification },
            },
          });
        }
        if (endpoint === 'retry-classification' || endpoint === 'verify-deletion') {
          changes.push({ endpoint, method: request.method(), payload: request.postDataJSON() });
          if (endpoint === 'retry-classification') {
            if (changes.length === 1) {
              return route.fulfill({
                status: 409,
                json: { error: 'Opakování klasifikace je dočasně nedostupné.' },
              });
            }
            queued = true;
          } else {
            verification = {
              status: request.postDataJSON().status,
              checkedAt: '2026-11-23T12:00:00.000Z',
              checkedBy: 'moderator@fixture.test',
            };
          }
          return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({
          json: {
            item: {
              id,
              kind: 'live',
              platform: 'telegram',
              text: 'Ukázková zpráva k prověření',
              status,
              sourceName: 'Ukázková skupina',
              platformState: 'visible',
              author: 'Autor testu',
              externalId: '42',
              revision: 1,
              createdAt: '2026-11-23T11:00:00.000Z',
              classification: null,
              decision: null,
            },
            actions: failed
              ? []
              : [
                  {
                    id: actionId,
                    action: 'delete',
                    status: 'unknown',
                    ruleVersion: 1,
                    contentRevision: 1,
                  },
                ],
            audit: [],
          },
        });
      };
      await page.route(routePattern, fixture);
      try {
        await page.goto(`${base}/inbox/${failedId}`);
        const recovery = page.getByRole('region', { name: 'Prověření zprávy' });
        const retry = recovery.getByRole('button', { name: 'Znovu vyhodnotit zprávu' });
        await expect(recovery.getByText('Model neodpověděl v časovém limitu.')).toBeVisible();
        await retry.click();
        await expect(recovery.getByRole('alert')).toContainText('dočasně nedostupné');
        await retry.click();
        await expect(page.getByText('Klasifikace byla zařazena do fronty.')).toBeVisible();
        await expect(page.getByText('Ve frontě', { exact: true })).toBeVisible();
        await expect(retry).toHaveCount(0);

        await page.goto(`${base}/inbox/${unknownId}`);
        const save = recovery.getByRole('button', { name: 'Uložit ruční kontrolu' });
        await expect(save).toBeDisabled();
        await recovery.getByLabel('Co jste zjistili v Telegramu?').selectOption('still_visible');
        await save.click();
        await expect(page.getByText('Ruční kontrola byla zaznamenána.')).toBeVisible();
        const finding = recovery.locator('.verification');
        await expect(finding).toContainText('Zpráva je stále viditelná');
        await expect(finding).toContainText('moderator@fixture.test');
        await expect(finding.locator('time')).toHaveAttribute(
          'datetime',
          '2026-11-23T12:00:00.000Z',
        );
        await expect(page.locator('.action-entry')).toContainText('Neznámý výsledek');
        await expect(page.getByRole('button', { name: /^Schválit:/ })).toHaveCount(0);
        await page.reload();
        await expect(finding).toContainText('Zpráva je stále viditelná');
        expect(changes).toEqual([
          { endpoint: 'retry-classification', method: 'POST', payload: null },
          { endpoint: 'retry-classification', method: 'POST', payload: null },
          {
            endpoint: 'verify-deletion',
            method: 'POST',
            payload: { actionId, status: 'still_visible' },
          },
        ]);
      } finally {
        await page.unroute(routePattern, fixture);
      }
    },
  );

  await check('audit JSON export remains scoped to the active project', async () => {
    await page.getByRole('link', { name: 'Audit', exact: true }).click();
    await expect(page.getByText('classification.feedback', { exact: true })).toBeVisible();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const download = await pending;
    const file = await download.path();
    const payload = JSON.parse(await readFile(file, 'utf8'));
    await download.delete();
    expect(
      payload.items.some(
        (item) => item.event === 'classification.feedback' && item.contentId === contentId,
      ),
    ).toBe(true);
    expect(payload.items.every((item) => item.tenantId === projectXY)).toBe(true);
  });

  await check(
    'project membership list shows the current administrator in the XY project',
    async () => {
      await page.getByRole('link', { name: 'Členové projektu', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: 'Členové projektu', exact: true }),
      ).toBeVisible();
      const members = page.getByRole('region', { name: 'Seznam členů' }).getByRole('listitem');
      await expect(members).toHaveCount(1);
      await expect(members).toContainText('Váš účet · Administrátor');
      await expect(members.getByText(email, { exact: true })).toBeVisible();
      await expect(members.getByRole('button')).toHaveCount(0);
    },
  );

  await check(
    'unconfigured billing shows no order or portal, including on Checkout return',
    async () => {
      await page.getByRole('link', { name: 'Předplatné', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Předplatné', exact: true })).toBeVisible();
      await page.goto(`${base}/billing?stripe=success&project=${encodeURIComponent(projectXY)}`);
      await expect(page.getByRole('heading', { name: 'Platby nejsou nastavené' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Přejít k objednávce' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Spravovat ve Stripe' })).toHaveCount(0);
      await expect(page.getByText('Aktivní', { exact: true })).toHaveCount(0);
      await screenshot('desktop-billing-unconfigured');
    },
  );

  await check('billing admin starts hosted Checkout without marking the project paid', async () => {
    const destination = 'https://checkout.stripe.com/c/pay/cs_test_talkwarden_fixture';
    const requests = [];
    const checkout = (route) => {
      requests.push({
        method: route.request().method(),
        project: route.request().headers()['x-project-id'],
      });
      return route.fulfill({ json: { url: destination } });
    };
    const summary = (route) =>
      route.fulfill({
        json: {
          configured: true,
          mode: 'test',
          plan: { amount: 49000, currency: 'czk', interval: 'month', intervalCount: 1 },
          billing: null,
          canManage: true,
          canStartCheckout: true,
          canOpenPortal: false,
        },
      });
    await page.route('**/api/billing', summary);
    await page.route('**/api/billing/checkout', checkout);
    await page.route(destination, (route) =>
      route.fulfill({ body: '<h1>Hosted Checkout fixture</h1>', contentType: 'text/html' }),
    );
    try {
      await page.goto(`${base}/billing?stripe=success&project=${encodeURIComponent(projectXY)}`);
      await expect(page.getByText('Testovací prostředí Stripe')).toBeVisible();
      await expect(page.getByText('Bez předplatného', { exact: true })).toBeVisible();
      await expect(page.getByText(/Po potvrzení od Stripe/)).toBeVisible();
      await Promise.all([
        page.waitForURL(destination),
        page.getByRole('button', { name: 'Přejít k objednávce' }).click(),
      ]);
      await expect(page.getByRole('heading', { name: 'Hosted Checkout fixture' })).toBeVisible();
      expect(requests).toEqual([{ method: 'POST', project: projectXY }]);
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
      await page.goto(`${base}/billing`);
    }
  });

  await check('benchmark stays blind until a separate human assessment is saved', async () => {
    await page.getByRole('link', { name: 'Benchmark', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Benchmark', exact: true })).toBeVisible();
    await page.getByLabel('Název benchmarku').fill(`${runId}-benchmark`);
    await page.getByLabel('Nejvyšší počet zpráv ve vzorku').fill('1');
    await page.getByRole('button', { name: 'Vytvořit náhodný vzorek' }).click();
    const sample = page.getByRole('region', { name: 'Zpráva k posouzení' });
    await expect(sample.getByText('Podezřelá testovací nabídka XY')).toBeVisible();
    await expect(sample.getByText('Výsledek modelu', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/Výsledky se zobrazí po dokončení zpráv/)).toBeVisible();
    const save = sample.getByRole('button', { name: 'Uložit posouzení' });
    await expect(save).toBeDisabled();
    await sample.getByLabel('Kategorie zprávy').selectOption('normal');
    await sample.getByLabel('Moderátorský verdikt').selectOption('allow');
    await save.click();
    await expect(sample.getByRole('heading', { name: 'Vaše posouzení' })).toBeFocused();
    await expect(sample.getByRole('heading', { name: 'Výsledek modelu' })).toBeVisible();
    await expect(sample.getByText('Spam · závažnost 7 / 10')).toBeVisible();
    await expect(save).toHaveCount(0);
    const quality = page.getByRole('region', { name: 'Metriky: Náhodný vzorek' });
    await expect(quality.getByRole('row', { name: /Shoda kategorií/ })).toContainText('0 / 1');
    await expect(page.getByRole('heading', { name: 'Hraniční případy' })).toBeVisible();
    await page.getByText('Přidat hraniční případ', { exact: true }).click();
    await page.getByLabel('Interní ID zprávy').fill(contentId);
    await page.getByRole('button', { name: 'Přidat zprávu' }).click();
    await expect(page.getByRole('alert')).toContainText('Zpráva už v benchmarku je');
    await screenshot('desktop-benchmark');
  });

  await check('new project starts empty with a separate overview', async () => {
    const name = `${runId}-nový projekt`;
    await page.getByRole('link', { name: 'Projekty', exact: true }).click();
    await page.getByLabel('Název projektu').fill(name);
    await page.getByRole('button', { name: 'Vytvořit projekt', exact: true }).click();
    await expect(page.locator('.project-title')).toHaveText(name);
    await expect(page.locator('.metric-value')).toHaveText(['0', '0', '0', '0']);
    await expect(page.getByText('V tomto období projekt nepřijal žádné zprávy.')).toBeVisible();
    await expect(page.getByText('Projekt zatím nemá připojený zdroj.')).toBeVisible();
    await expect(page.getByText('Bez vzorku', { exact: true })).toHaveCount(3);
  });

  await check(
    '390px report and inbox fit the viewport and navigation supports keyboard focus',
    async () => {
      await switchProject(projectXY, nameXY);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByRole('heading', { name: 'Příjem a klasifikace zpráv' })).toBeVisible();
      const dimensions = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client);
      await screenshot('mobile-report');
      const menu = page.getByRole('button', { name: 'Otevřít navigaci' });
      await menu.click();
      await expect(page.getByRole('navigation', { name: 'Hlavní navigace' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
      await menu.click();
      await page.getByRole('link', { name: 'Inbox', exact: true }).click();
      await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
      await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
      await expect(page.getByLabel('Závažnost od')).toBeVisible();
      await screenshot('mobile-inbox');
    },
  );

  expect(report.consoleErrors).toEqual([]);
  report.passed = true;
} catch (error) {
  report.error = redact(error instanceof Error ? (error.stack ?? error.message) : String(error));
  console.error(report.error);
  await screenshot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(`${artifactDir}/report.json`, JSON.stringify(report, null, 2));
  await browser.close();
  console.info(JSON.stringify(report, null, 2));
}
