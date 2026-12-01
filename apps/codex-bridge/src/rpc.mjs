import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { CodexError } from './errors.mjs';

/** Owns the private stdio channel. No arbitrary RPC methods are exposed over HTTP. */
export class CodexRpc {
  pending = new Map();
  listeners = new Set();
  sequence = 0;
  alive = true;
  unavailableListeners = new Set();

  constructor() {
    const disabled = [
      'shell_tool',
      'browser_use',
      'browser_use_external',
      'in_app_browser',
      'apps',
      'multi_agent',
      'multi_agent_v2',
      'image_generation',
      'view_image',
      'code_mode',
      'code_mode_host',
      'skill_search',
      'skill_mcp_dependency_install',
      'shell_snapshot',
      'tool_suggest',
      'sleep_tool',
    ];
    const args = [
      'app-server',
      '--listen',
      'stdio://',
      '-c',
      'web_search="disabled"',
      '-c',
      'cli_auth_credentials_store="file"',
      '-c',
      'history.persistence="none"',
      '-c',
      'analytics.enabled=false',
      '-c',
      'hide_agent_reasoning=true',
      '-c',
      'default_permissions="talkwarden"',
      '-c',
      'permissions.talkwarden.filesystem={"/empty"="read"}',
      '-c',
      'permissions.talkwarden.network.enabled=false',
      // This classifier supplies fixed instructions and never reads repository
      // AGENTS/skills. Avoid triggering a nested filesystem helper at startup.
      '-c',
      'project_doc_max_bytes=0',
      '--enable',
      'skip_host_skill_discovery',
      ...disabled.flatMap((name) => ['--disable', name]),
    ];
    this.process = spawn('codex', args, {
      cwd: '/empty',
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH, HOME: '/tmp', CODEX_HOME: '/codex' },
    });
    createInterface({ input: this.process.stdout }).on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.id !== undefined && !message.method) {
        const request = this.pending.get(message.id);
        if (!request) return;
        this.pending.delete(message.id);
        clearTimeout(request.timer);
        // Provider errors can include account details: callers receive a bounded generic failure.
        if (message.error)
          request.reject(
            new CodexError('CODEX_PROTOCOL_ERROR', {
              stage: request.method,
              rpcCode: message.error.code,
              definitive: true,
            }),
          );
        else request.resolve(message.result);
      } else if (message.id !== undefined) {
        // A classifier never grants tools or permission escalation, even if upstream asks.
        this.process.stdin.write(
          JSON.stringify({
            id: message.id,
            error: { code: -32601, message: 'Tools are disabled for moderation' },
          }) + '\n',
        );
      } else {
        for (const listener of this.listeners) listener(message);
      }
    });
    this.process.on('exit', () => this.markUnavailable());
    this.process.on('error', () => this.markUnavailable());
    this.process.stdin.on('error', () => this.markUnavailable());
  }

  markUnavailable() {
    if (!this.alive) return;
    this.alive = false;
    this.rejectAll();
    for (const listener of this.unavailableListeners) listener();
  }
  terminate() {
    this.markUnavailable();
    this.process.kill('SIGKILL');
  }
  rejectAll() {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new CodexError('CODEX_PROCESS_UNAVAILABLE'));
    }
    this.pending.clear();
  }

  request(method, params = {}, timeoutMs = 20_000) {
    if (!this.alive) return Promise.reject(new CodexError('CODEX_PROCESS_UNAVAILABLE'));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new CodexError('CODEX_REQUEST_TIMEOUT', { stage: method }));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.process.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  async initialize() {
    await this.request('initialize', {
      capabilities: { experimentalApi: true },
      clientInfo: {
        name: 'talkwarden_local_pilot',
        title: 'TalkWarden local pilot',
        version: '0.1.0',
      },
    });
    this.process.stdin.write(JSON.stringify({ method: 'initialized', params: {} }) + '\n');
    const profiles = await this.request('permissionProfile/list', { cwd: '/empty' });
    if (!profiles.data?.some((profile) => profile.id === 'talkwarden' && profile.allowed)) {
      throw new CodexError('CODEX_PROFILE_INVALID');
    }
  }
}
