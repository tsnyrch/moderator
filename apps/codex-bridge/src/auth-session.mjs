/** Owns one official device-login attempt. Login IDs never leave this service. */
export class AuthSession {
  state = { status: 'disconnected' };
  loginId;
  starting;
  cancelling = false;
  earlyCompletions = new Map();

  constructor(rpc) {
    this.rpc = rpc;
    rpc.listeners.add((message) => {
      if (message.method !== 'account/login/completed') return;
      const event = message.params;
      if (this.cancelling) return;
      if (event.loginId === this.loginId && this.loginId) this.complete(event);
      else if (this.starting && event.loginId) {
        // Upstream may emit completion before the start response is delivered.
        if (this.earlyCompletions.size < 4) this.earlyCompletions.set(event.loginId, event);
      }
    });
  }

  complete(event) {
    this.loginId = undefined;
    this.state = event.success
      ? { status: 'connected' }
      : { status: 'error', message: 'Přihlášení se nezdařilo nebo vypršelo. Zkus ho znovu.' };
  }

  async status() {
    if (this.cancelling) return { status: 'disconnected' };
    const { account } = await this.rpc.request('account/read', { refreshToken: false }, 3000);
    if (account?.type === 'chatgpt') return { status: 'connected' };
    return this.state.status === 'connected' ? { status: 'disconnected' } : this.state;
  }

  start() {
    if (this.cancelling) return Promise.reject(new Error('Login cancellation in progress'));
    if (this.starting) return this.starting;
    this.starting = this.begin().finally(() => {
      this.starting = undefined;
      this.earlyCompletions.clear();
    });
    return this.starting;
  }

  async begin() {
    if ((await this.status()).status === 'connected') return { status: 'connected' };
    if (this.state.status === 'pending') return this.state;
    let login;
    try {
      login = await this.rpc.request('account/login/start', { type: 'chatgptDeviceCode' }, 7000);
    } catch (error) {
      // An unanswered start may still own a polling login upstream. Restart the
      // private process rather than leave an attempt we cannot address by ID.
      this.rpc.terminate();
      throw error;
    }
    if (!login.loginId || typeof login.userCode !== 'string') {
      this.rpc.terminate();
      throw new Error('Invalid device login response');
    }
    this.loginId = login.loginId;
    let url;
    try {
      url = new URL(login.verificationUrl);
      if (url.protocol !== 'https:' || !['auth.openai.com', 'chatgpt.com'].includes(url.hostname)) {
        throw new Error('Unrecognized verification URL');
      }
    } catch {
      await this.cancelPending();
      throw new Error('Unrecognized verification URL');
    }
    if (this.cancelling) return { status: 'disconnected' };
    this.state = { status: 'pending', verificationUri: url.href, userCode: login.userCode };
    const completed = this.earlyCompletions.get(login.loginId);
    if (completed) this.complete(completed);
    return this.state;
  }

  async cancelPending() {
    const loginId = this.loginId;
    this.loginId = undefined;
    if (!loginId) return;
    try {
      await this.rpc.request('account/login/cancel', { loginId }, 1500);
    } catch (error) {
      this.rpc.terminate();
      throw error;
    }
  }

  async logout() {
    this.cancelling = true;
    this.state = { status: 'disconnected' };
    try {
      // Wait for a concurrent start to reveal its ID, then cancel that exact
      // attempt. Stale completion notifications cannot reconnect the session.
      await this.starting?.catch(() => {});
      await this.cancelPending();
      await this.rpc.request('account/logout', {}, 3000);
      return this.state;
    } finally {
      this.cancelling = false;
    }
  }
}
