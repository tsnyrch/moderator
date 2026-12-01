<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ShieldCheck, ArrowRight, Check } from 'lucide-vue-next';
import { useAuth } from '../stores/auth';
import { errorMessage } from '../lib/api';

const localLogin = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const auth = useAuth(),
  router = useRouter(),
  email = ref(localLogin ? 'admin@demo.local' : ''),
  password = ref(''),
  busy = ref(false),
  error = ref('');

onMounted(async () => {
  if (!localLogin) return;
  const response = await fetch('/local-demo-password.txt', { cache: 'no-store' }).catch(() => null);
  if (!response?.ok || !response.headers.get('content-type')?.startsWith('text/plain')) return;
  const defaultPassword = await response.text();
  if (email.value === 'admin@demo.local' && !password.value) password.value = defaultPassword;
});

async function login() {
  busy.value = true;
  error.value = '';
  try {
    await auth.login(email.value, password.value);
    await router.push('/');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="login-page">
    <section class="login-story">
      <div class="brand"><ShieldCheck :size="30" />TalkWarden<span>.</span></div>
      <div>
        <span class="eyebrow">DISKUSE MÁ MÍT PROSTOR</span>
        <h1>Komunita mluví.<br />Vy máte přehled.</h1>
        <p>Moderace, která respektuje kontext.<br />Od první zprávy až po dohledatelný zásah.</p>
        <ul>
          <li><Check :size="18" /> Jasná pravidla pro každou komunitu</li>
          <li><Check :size="18" /> Schválení pod vaší kontrolou</li>
          <li><Check :size="18" /> Historie skutečně provedených akcí</li>
        </ul>
      </div>
      <small>Telegram pilot · lokální prototyp</small>
    </section>
    <section class="login-form">
      <form class="stack" @submit.prevent="login">
        <div>
          <span class="eyebrow">VÍTEJTE ZPĚT</span>
          <h2>Přihlášení do pracovního prostoru</h2>
        </div>
        <div v-if="error" class="notice error" role="alert">{{ error }}</div>
        <label class="field"
          >E-mail<input
            v-model="email"
            name="username"
            type="email"
            autocomplete="username"
            required /></label
        ><label class="field"
          >Heslo<input
            v-model="password"
            name="password"
            type="password"
            required
            autocomplete="current-password" /></label
        ><button class="btn primary" :disabled="busy">
          {{ busy ? 'Přihlašuji…' : 'Přihlásit se' }}<ArrowRight :size="16" />
        </button>
        <small class="muted">Přihlášení do TalkWarden je oddělené od připojení účtu Codex.</small>
      </form>
    </section>
  </div>
</template>
<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.login-story {
  background: var(--ink);
  color: var(--sidebar-text);
  padding: 48px 10%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 64px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 26px;
  font-weight: 500;
  letter-spacing: -1px;
}
.brand svg,
.brand span {
  color: var(--brand);
}
.brand span {
  margin-left: -8px;
}
.login-story .eyebrow {
  color: var(--sidebar-muted);
}
.login-story h1 {
  font-size: 44px;
  line-height: 1.18;
  margin: 24px 0;
}
.login-story p {
  color: var(--sidebar-muted);
  font-size: 16px;
  line-height: 26px;
}
.login-story ul {
  list-style: none;
  padding: 0;
  margin: 32px 0 0;
  display: grid;
  gap: 16px;
}
.login-story li {
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: 13px;
}
.login-story li svg {
  color: var(--brand);
}
.login-story > small {
  color: var(--sidebar-muted);
}
.login-form {
  display: grid;
  place-items: center;
  padding: 48px;
}
.login-form form {
  width: 100%;
  max-width: 400px;
}
.login-form h2 {
  font-size: 22px;
  line-height: 30px;
  font-weight: 400;
  margin: 12px 0;
}
@media (max-width: 768px) {
  .login-page {
    grid-template-columns: 1fr;
  }
  .login-story {
    padding: 28px 24px;
    gap: 24px;
  }
  .login-story > div:nth-child(2),
  .login-story > small {
    display: none;
  }
  .login-form {
    padding: 36px 24px;
  }
  .login-form form {
    max-width: 440px;
  }
}
</style>
