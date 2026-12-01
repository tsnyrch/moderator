import { createServer } from 'node:http';
import { CodexRpc } from './rpc.mjs';
import { AuthSession } from './auth-session.mjs';
import { createHandler } from './http-handler.mjs';

const rpc = new CodexRpc();
const auth = new AuthSession(rpc);
let ready = false;
let shuttingDown = false;
rpc.unavailableListeners.add(() => {
  ready = false;
  // Compose restarts this private service; credentials remain in its own volume.
  // A dead child must never leave a healthy HTTP facade behind.
  if (!shuttingDown) setTimeout(() => process.exit(1), 50);
});
await rpc.initialize();
ready = true;

const server = createServer(
  createHandler({ rpc, auth, isReady: () => ready, model: process.env.CODEX_MODEL }),
);
server.listen(3002, '0.0.0.0', () => console.info('Local Codex bridge ready'));
process.on('SIGTERM', () => {
  shuttingDown = true;
  ready = false;
  server.close();
  rpc.terminate();
  process.exit(0);
});
