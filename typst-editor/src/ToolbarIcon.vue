<template>
  <svg class="te-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <path :d="ICONS[name]" />
  </svg>
</template>

<script setup lang="ts">
import {ICONS, type IconName} from './icons';

defineProps<{name: IconName}>();
</script>

<style scoped>
.te-icon {
  display: block;
  flex: none;
  width: 18px;
  height: 18px;
}
</style>
