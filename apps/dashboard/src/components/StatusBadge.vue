<script setup lang="ts">
import { computed } from 'vue';
import { statusLabels } from '../lib/api';
const props = defineProps<{ status: string }>();
const tone = computed(() =>
  ['succeeded', 'done'].includes(props.status)
    ? 'success'
    : ['failed', 'unknown'].includes(props.status)
      ? 'danger'
      : ['pending', 'review', 'approved', 'executing'].includes(props.status)
        ? 'warning'
        : '',
);
</script>
<template>
  <span :class="['badge', tone]">{{ statusLabels[status] || status }}</span>
</template>
