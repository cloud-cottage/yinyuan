<template>
  <div class="app-marketing">
    <MarketingHeader v-if="!bare" />
    <main>
      <router-view />
    </main>
    <MarketingFooter v-if="!bare" />
    <ToastHost />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MarketingHeader from '@/components/MarketingHeader.vue'
import MarketingFooter from '@/components/MarketingFooter.vue'
import ToastHost from '@/components/ToastHost.vue'

/** 裸页（仅内测页 `/test`，路由 meta.noChrome）：不挂站点头/脚，只留页面本体。 */
const route = useRoute()
const bare = computed(() => route.meta.noChrome === true)
</script>
