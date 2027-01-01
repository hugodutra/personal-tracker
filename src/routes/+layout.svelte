<script lang="ts">
  import { onMount } from 'svelte';
  import { browser } from '$app/env';
  import { pwaInfo } from 'virtual:pwa-info';
  import favicon from '#lib/assets/favicon.svg';
  import '../styles/tokens.scss';
  import '../styles/global.scss';
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();

  onMount(async () => {
    if (browser && pwaInfo) {
      const { registerSW } = await import('virtual:pwa-register');
      registerSW({
        immediate: true
      });
    }
  });
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  {#if pwaInfo?.webManifest}
    <link
      rel="manifest"
      href={pwaInfo.webManifest.href}
      crossorigin={pwaInfo.webManifest.useCredentials ? 'use-credentials' : undefined}
    />
  {/if}
</svelte:head>

{@render children()}
