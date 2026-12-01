import { Elysia } from 'elysia';
import { sql } from '../../../packages/storage-postgres/src';
import { TelegramError } from '../../../packages/connectors/src';
import { HttpError } from './shared';
import { authRoutes } from './auth';
import { routes as contentRoutes } from './content-routes';
import { routes as configurationRoutes } from './configuration-routes';
import { routes as reportRoutes } from './report-routes';
import { routes as settingsRoutes } from './settings-routes';
import { routes as analyticsRoutes } from './analytics-routes';
import { routes as billingRoutes } from './billing-routes';
import { routes as recoveryRoutes } from './recovery-routes';
import { routes as benchmarkRoutes } from './benchmark-routes';
import { routes as projectModelRoutes } from './project-model-routes';

export const app = new Elysia({ serve: { maxRequestBodySize: 64 * 1024 } })
  .onError(({ error, code, set }) => {
    // Provider bodies and credentials must never escape through an HTTP error.
    set.status =
      error instanceof HttpError
        ? error.status
        : error instanceof TelegramError
          ? 400
          : code === 'NOT_FOUND'
            ? 404
            : 500;
    return {
      error:
        error instanceof HttpError
          ? error.message
          : error instanceof TelegramError
            ? 'Telegram ověření selhalo: ' + error.code
            : code === 'NOT_FOUND'
              ? 'Cesta nebyla nalezena.'
              : 'Operaci se nepodařilo dokončit.',
    };
  })
  .get('/api/health', async () => {
    await sql`select 1`;
    return { ok: true };
  })
  .use(authRoutes)
  .use(contentRoutes)
  .use(configurationRoutes)
  .use(reportRoutes)
  .use(settingsRoutes)
  .use(analyticsRoutes)
  .use(recoveryRoutes)
  .use(benchmarkRoutes)
  .use(projectModelRoutes)
  .use(billingRoutes);

export type App = typeof app;
if (import.meta.main) app.listen(Number(process.env.PORT ?? 3000));
