import { sql } from '../../../packages/storage-postgres/src/index';
import { claimJob, processJob, pollTelegram } from './processor';

let stopping = false;
let lastWorkSuccess = Date.now();
let lastPollSuccess = Date.now();
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const server = Bun.serve({
  port: 3003,
  fetch: () => {
    const ok = Date.now() - lastWorkSuccess < 120000 && Date.now() - lastPollSuccess < 120000;
    return Response.json({ ok }, { status: ok ? 200 : 503 });
  },
});
async function work() {
  while (!stopping) {
    try {
      const job = await claimJob();
      if (job) await processJob(job);
      else await sleep(500);
      lastWorkSuccess = Date.now();
      // Heartbeat means a completed DB cycle, not merely that the process is alive.
      if (lastWorkSuccess - lastPollSuccess < 120000) {
        await Bun.write('/tmp/worker-heartbeat', String(lastWorkSuccess));
      }
    } catch {
      console.error('Worker database cycle failed; retry scheduled.');
      await sleep(2000);
    }
  }
}
async function poll() {
  while (!stopping) {
    try {
      await pollTelegram();
      lastPollSuccess = Date.now();
    } catch {
      console.error('Telegram polling database cycle failed; retry scheduled.');
    }
    await sleep(2000);
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}
console.info('TalkWarden worker ready (no provider credentials logged)');
await Promise.all([work(), poll()]);
server.stop();
await sql.end();
