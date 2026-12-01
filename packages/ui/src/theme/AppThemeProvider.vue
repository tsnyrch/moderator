<script setup lang="ts">
import { theme } from './theme.config';
import './theme.css';
</script>
<template>
  <div class="app-theme" :style="theme"><slot /></div>
</template>
