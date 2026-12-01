import { createApp } from 'vue';
import { createPinia } from 'pinia';
import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import App from './App.vue';
import { router } from './router';
createApp(App).use(createPinia()).use(router).mount('#app');
