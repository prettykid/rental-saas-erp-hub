<script setup lang="ts">
defineProps<{ title: string; error?: string }>()
</script>

<template>
  <UDashboardPanel>
    <template #header>
      <UDashboardNavbar>
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #title><h1 class="truncate text-base font-bold">{{ title }}</h1></template>
        <template #right><slot name="actions" /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <main class="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-exclamation-point" :title="error" />
        <slot />
      </main>
    </template>
  </UDashboardPanel>
</template>
