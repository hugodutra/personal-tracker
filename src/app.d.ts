// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import '@unplugin-pwa/core/svelte';
import '@unplugin-pwa/core/vanillajs';
import '@unplugin-pwa/core/info';
import '@unplugin-pwa/vite/hmr-entry-point';
import type { AppAuth } from '#lib/server/auth-config.ts';

type AuthSessionData = AppAuth['$Infer']['Session'];
type AuthUser = AuthSessionData['user'];
type AuthSession = AuthSessionData['session'];

declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      user: AuthUser | null;
      session: AuthSession | null;
    }
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {};
