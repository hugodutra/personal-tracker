# Decision Log

Chronological log of architectural and technical decisions for the Self-Hosted Offline-First Fitness Tracker PWA. Append new entries as decisions are made or superseded; see [ARCHITECTURE.md](./ARCHITECTURE.md) for the current system overview and cross-cutting contracts.

---

## Index

| ID | Date | Decision | Status |
| :--- | :--- | :--- | :--- |
| [DEC-001](#dec-001-sveltekit--nodejs-24-lts--typescript--pnpm) | 2027-01-01 | SvelteKit (`adapter-node`) + Node.js 24 LTS + TypeScript + `pnpm` | Accepted |
| [DEC-002](#dec-002-sqlite-better-sqlite3-wal--drizzle-orm--drizzle-kit) | 2027-01-01 | SQLite (`better-sqlite3`, WAL mode) + Drizzle ORM + Drizzle Kit | Accepted |
| [DEC-003](#dec-003-minimal-local-first-dexiejs--outbox--lww-sync) | 2027-01-01 | Minimal Local-First: Workbox SW + Dexie.js + Outbox + LWW Sync | Accepted |
| [DEC-004](#dec-004-better-auth-with-drizzle-sqlite-adapter) | 2027-01-01 | Better Auth (Drizzle SQLite adapter, single-user lockdown) | Accepted |
| [DEC-005](#dec-005-docker-compose-hosting-on-hugoslab) | 2027-01-01 | Docker Compose (Node app + Caddy) on `hugoslab` | Accepted |
| [DEC-006](#dec-006-lan-only-https-via-real-domain--lets-encrypt-dns-01--local-dns) | 2027-01-01 | LAN-only HTTPS via Real Domain + Let's Encrypt DNS-01 + Local DNS | Accepted |
| [DEC-007](#dec-007-automated-sqlite-online-backups--encrypted-off-host-sync-via-systemd-timer) | 2027-01-01 | Atomic `sqlite3 .backup` + Encrypted Off-Host Sync via `systemd` Timer | Accepted |
| [DEC-008](#dec-008-styling-layer-scss-sass--css-custom-properties) | 2027-01-01 | Styling Layer: SCSS (`sass`) + CSS Custom Properties | Accepted |
| [DEC-009](#dec-009-code-quality-formatting--unit-test-baseline) | 2027-01-01 | Code Quality, Formatting & Unit Test Baseline (ESLint, Prettier, Vitest unit-only) | Accepted |
| [DEC-010](#dec-010-design-tokens-designmd-srcstyles-lib-imports--offline-font-deferral) | 2027-01-01 | Design Tokens (`DESIGN.md`), `src/styles/`, `#lib/*` Imports & Offline Font Deferral | Accepted |
| [DEC-011](#dec-011-auth-factory-cli-seeding-public-origin-rate-limiting--security-headers) | 2027-01-02 | Auth Factory, CLI Seeding, Public Origin, Rate Limiting & Security Headers | Accepted |
| [DEC-012](#dec-012-pwa-v2-withpwa--single-user-offline-html-caching-trade-off) | 2027-01-02 | PWA v2 `withPwa` & Single-User Offline HTML Caching Trade-Off | Accepted |
| [DEC-013](#dec-013-sync-timestamps-persist-before-ack-invariant--secure-context) | 2027-01-02 | Sync Timestamps, Persist-Before-Ack Invariant & Secure Context | Accepted |

---

## Entries

### DEC-001: SvelteKit + Node.js 24 LTS + TypeScript + `pnpm`
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Need a simple, full-stack, type-safe foundation for an offline-first PWA running on a self-hosted Ubuntu server (`hugoslab`). Evaluated Node.js 24 LTS vs. Bun, and `pnpm` vs. `npm` vs. Yarn PnP.
- **Decision:** Use **SvelteKit (`@sveltejs/adapter-node`) + Node.js 24 LTS + TypeScript + `pnpm`**.
- **Rationale:**
  - Single full-stack codebase (UI + API routes + server hooks) with small bundle sizes and Svelte 5 runes.
  - First-party `@sveltejs/adapter-node` and predictable Vite/Workbox plugin behavior with minimal debugging friction.
  - Node `v24.11.1` and `pnpm 10.28.2` are already available locally; `pnpm` avoids Yarn PnP friction with native addons.
- **Alternatives Rejected:**
  - **Bun (`bun:sqlite`):** Eliminates native `better-sqlite3` C++ builds, but SvelteKit has no first-party `adapter-bun` and `bun:sqlite` requires running Vite under `--bun`, adding unnecessary ecosystem edge-case risk for a "simple and debuggable" stack.
  - **Yarn PnP:** Known compatibility friction with Vite, SvelteKit, and native C++ addons.
  - **Plain JavaScript:** Gives up end-to-end type safety across Drizzle, Better Auth, and Dexie.
- **Consequences:** `better-sqlite3` requires native build tools in Docker build stage and `pnpm.onlyBuiltDependencies` allowlisting in `pnpm` v10.

---

### DEC-002: SQLite (`better-sqlite3`, WAL) + Drizzle ORM + Drizzle Kit
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Single-user personal tracker hosted on a home laptop server (`hugoslab`) alongside Dockerized Jellyfin. Needs reliable persistence, easy migrations, and trivial backups.
- **Decision:** Use **SQLite via `better-sqlite3` (WAL mode)** with **Drizzle ORM** and **Drizzle Kit** SQL migrations.
- **Rationale:**
  - Single file on disk, zero extra database daemon or RAM overhead, sub-millisecond local reads/writes, trivial atomic backups.
  - Drizzle stays close to SQL, gives strong TypeScript schema types, generates inspectable `.sql` migrations, and ships no heavy engine binary.
- **Alternatives Rejected:**
  - **PostgreSQL:** Adds a separate container, memory overhead, and `pg_dump` management with no benefit for a single-user workload.
  - **Prisma:** Heavier runtime/codegen footprint than needed.
  - **Plain SQL / Kysely:** Either manual TypeScript result typing or separate migration wiring.
- **Consequences:** Connection initialization must enforce `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, and `synchronous = NORMAL`. Backups must use SQLite's online backup API (never raw `cp`).

---

### DEC-003: Minimal Local-First (Dexie.js + Outbox + LWW Sync)
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Because `hugoslab` is strictly LAN-only, the phone cannot reach the server while at the gym or outdoors. Also evaluated general local-first sync engines/CRDTs and Bluesky's AT Protocol (PDS) as learning options.
- **Decision:** Build a **minimal local-first architecture**: `@vite-pwa/sveltekit` (Workbox) app-shell precaching + **IndexedDB (`Dexie.js`)** local store + custom **Outbox sync queue** to `/api/sync`, using **client-generated UUIDs + soft deletes (`deleted_at`) + per-record Last-Write-Wins (`updated_at`)**.
- **Rationale:**
  - Reads and writes hit local IndexedDB immediately (0 ms latency, 100% functional offline at the gym).
  - Sync runs on app launch, `online`/`visibilitychange` events, and manual trigger—avoiding reliance on the Web Background Sync API.
  - Keeps the sync layer small, transparent, and debuggable while teaching core local-first primitives from first principles.
- **Alternatives Rejected:**
  - **Service Worker cache + Background Sync API only:** Fragile for structured multi-record workout logs and opaque to debug.
  - **Full CRDT / sync engine (Evolu, TinyBase, Automerge):** High learning value for multi-user collaborative apps, but adds WASM/sync-engine indirection unnecessary for one user.
  - **Self-hosted Bluesky PDS (AT Protocol):** Built for public, federated social repos (private health logs are not a first-class primitive) and is still online-first without an added phone cache/outbox.
  - **Manual conflict prompt UI:** Adds UI complexity for a near-zero-probability single-user edge case.
- **Consequences:** Every synced domain table must include `id` (UUIDv4), `updatedAt`, and `deletedAt` columns.

---

### DEC-004: Better Auth with Drizzle SQLite Adapter
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** LAN-only app still requires authentication. Needed to weigh a minimal custom session implementation against an auth library.
- **Decision:** Use **Better Auth** backed by the **Drizzle SQLite adapter**, with email/password enabled, long-lived sliding sessions (60 days), and open sign-up disabled (`disableSignUp: true`) after seeding the single user via CLI.
- **Rationale:**
  - Native Drizzle + SQLite + SvelteKit (`svelteKitHandler`) support.
  - Keeps the door open for adding **Passkeys (WebAuthn / fingerprint unlock on Android)** or a second household user later without rewriting authentication.
- **Alternatives Rejected:**
  - **Custom single-user session auth:** Lighter schema initially, but requires implementing passkeys or multi-user flows by hand if desired later.
- **Consequences:** Must enforce the Offline + Auth contract in the client: only HTTP `401 Unauthorized` triggers re-login; network errors while offline at the gym keep local IndexedDB usable without logging out or clearing queued mutations.

---

### DEC-005: Docker Compose Hosting on `hugoslab`
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** `hugoslab` (Dell Latitude 5520, Ubuntu Server) already runs Jellyfin in Docker and does not yet have a reverse proxy installed.
- **Decision:** Deploy via **Docker Compose** running the SvelteKit Node container and a Caddy reverse proxy container, with a host bind mount (`/srv/fitness-tracker/data:/data`) for SQLite persistence.
- **Rationale:**
  - Consistent with existing Dockerized Jellyfin operations on `hugoslab`.
  - Declarative `compose.yml`, clean restart policy (`unless-stopped`), isolated Node 24 runtime independent of Ubuntu host packages.
- **Alternatives Rejected:**
  - **Native `systemd` service + host reverse proxy:** Slightly lighter, but requires maintaining Node.js versions directly on the Ubuntu host.
- **Consequences:** Host backup scripts operate directly against `/srv/fitness-tracker/data/app.db` on the bind-mounted host directory.

---

### DEC-006: LAN-Only HTTPS via Real Domain + Let's Encrypt DNS-01 + Local DNS
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Primary client is **Android** (Chrome PWA / WebAPK). Service Workers, PWA installability, `Secure` cookies, and Passkeys require a trusted HTTPS Secure Context. Currently no domain, local DNS server, reverse proxy, or Tailscale is configured on the LAN.
- **Decision:** Use a **real domain + Let's Encrypt DNS-01 challenge (via Caddy) + Local DNS resolution on LAN**.
- **Rationale:**
  - Produces a real, publicly trusted TLS certificate with automatic renewal and **zero open router ports** (Caddy proves ownership via a scoped DNS provider API token).
  - Android Chrome / WebAPK installation works seamlessly with zero manual Root CA trust friction.
- **Alternatives Rejected:**
  - **Private Local CA (`Caddy internal` / `mkcert`):** Free and 100% local, but requires manual Root CA installation per device and can cause friction with Android Chrome/WebAPK PWA verification.
  - **Tailscale MagicDNS + HTTPS:** Convenient, but requires the Tailscale client running on phone/server and introduces a dependency on Tailscale's control plane.
- **Consequences:** Requires purchasing/configuring a domain on a Caddy-supported DNS provider (e.g., Cloudflare or Porkbun) and configuring a local LAN DNS mapping (router custom DNS or lightweight LAN DNS container) during Phase 4.

---

### DEC-007: Automated SQLite Online Backups + Encrypted Off-Host Sync via `systemd` Timer
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Protecting 6+ months of workout and body measurement history against accidental deletes, bad migrations, or hardware failure of the Dell Latitude 5520 SSD.
- **Decision:** Run a daily Ubuntu **`systemd` timer** (`Persistent=true`, `journalctl` logging) executing `sqlite3 .backup` with rolling local retention (14 daily + 8 weekly) + config backup + **encrypted off-host sync (`rclone`)**.
- **Rationale:**
  - `sqlite3 .backup` is atomic and WAL-safe while the app is running (no downtime, no torn files).
  - Off-host encrypted sync protects against single-machine SSD failure.
  - `systemd` timers catch up missed runs after downtime and integrate natively with Ubuntu `journalctl`.
- **Alternatives Rejected:**
  - **Local-only snapshots:** Leaves data vulnerable to laptop SSD loss.
  - **Plain `cron`:** Lacks built-in catch-up (`Persistent=true`) and unified `journalctl` logging.
- **Consequences:** Requires configuring an `rclone` encrypted remote (`rclone crypt`) or `rsync` target during Phase 4.

---

### DEC-008: Styling Layer: SCSS (`sass`) + CSS Custom Properties
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Needed a styling approach for SvelteKit 3 that integrates cleanly with the **Six Months** design tokens extracted from Stitch project `2171915992663490304`, supports light and dark themes, and stays simple and readable over the long term.
- **Decision:** Use **SCSS** via Dart Sass (`sass@^1.109.0` matching Vite 8's peer range) with `vitePreprocess()` configured in `vite.config.ts`, paired with compile-time variables in `src/styles/_variables.scss`, runtime **CSS custom properties** in `src/styles/tokens.scss`, and Svelte scoped `<style lang="scss">` blocks.
- **Rationale:**
  - Svelte scopes component styles natively without utility-class clutter in markup, keeping complex layouts (e.g., workout set tables and the 26-week consistency grid) readable and easy to inspect.
  - Splitting compile-time variables (`_variables.scss`) from runtime `:root` custom properties (`tokens.scss`) ensures components using `@use '../styles/variables' as *;` emit zero duplicate `:root` rules and zero unused-selector warnings.
  - Runtime CSS custom properties allow seamless light/dark theme switching (`prefers-color-scheme` + `[data-theme]` override) without duplicating component styles.
  - Pure-JS `sass@^1.109.0` satisfies Vite 8 peer requirements; its optional `@parcel/watcher` build script is explicitly denied (`false`) in `pnpm-workspace.yaml` `allowBuilds`.
- **Alternatives Rejected:**
  - **Tailwind CSS v4 (`sv add tailwindcss`):** Maps closely to Stitch prototype HTML, but adds a utility-class abstraction layer and verbose markup compared to semantic Svelte scoped styles.
  - **Plain CSS without SCSS:** Viable, but lacks SCSS variables/mixins for shared breakpoints and dark-theme token mixins.
- **Consequences:** Phase 5 UI components ported from Stitch prototypes will translate Stitch utility classes into scoped SCSS referencing `var(--...)` tokens from `src/styles/tokens.scss` and breakpoints from `src/styles/_variables.scss`.

---

### DEC-009: Code Quality, Formatting & Unit Test Baseline
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** Needed fast, zero-friction quality gates from day one of the codebase without prematurely adding heavy browser test runners before interactive screens exist.
- **Decision:** Scaffold **ESLint**, **Prettier**, and **Vitest (`usages:unit`)** via the official `sv add` CLI, paired with `svelte-check`. Ignore `*.md` in `.prettierignore` to preserve hand-formatted tables and Mermaid diagrams in living docs (`ARCHITECTURE.md`, `DECISIONS.md`, `DESIGN.md`).
- **Rationale:**
  - First-party SvelteKit 3 ESLint/Prettier/Vitest configuration stays maintainable and aligns with Svelte 5 runes.
  - Unit-only Vitest (`pnpm test` running `pnpm run test:unit --run`) runs in under a second with no Playwright browser binaries to download during Phase 2.
- **Alternatives Rejected:**
  - **Vitest browser/component mode + Playwright upfront:** Adds browser download and CI complexity before any interactive UI components exist; can be added later in Phase 5 if needed.
- **Consequences:** Every ticket and phase exit gate requires `pnpm check`, `pnpm lint`, `pnpm test`, and `pnpm build` to pass cleanly.

---

### DEC-010: Design Tokens (`DESIGN.md`), `src/styles/`, `#lib/*` Imports & Offline Font Deferral
- **Date:** 2027-01-01
- **Status:** Accepted
- **Context:** SvelteKit 3 / `sv` 1.13 scaffolds `vite.config.ts` (no `svelte.config.js`), `pnpm-workspace.yaml` (`engineStrict` + `allowBuilds`), `devEngines` in `package.json`, and Node subpath imports (`#lib` / `#lib/*`). Meanwhile, Stitch project `2171915992663490304` defines `Cormorant Garamond`, `DM Sans`, and `IBM Plex Mono`, and the app must remain 100% functional offline.
- **Decision:**
  - Store the canonical human-readable token specification in `DESIGN.md` at the repo root (mirroring `ARCHITECTURE.md` and `DECISIONS.md`).
  - Place global stylesheets in `src/styles/` (`_variables.scss`, `tokens.scss`, `global.scss`), imported once in `src/routes/+layout.svelte`.
  - Follow SvelteKit 3 defaults: configure plugins/adapter/preprocess in `vite.config.ts`, manage `pnpm` v10 build-script allowlists via `pnpm-workspace.yaml` `allowBuilds` (superseding the older `pnpm.onlyBuiltDependencies` phrasing noted in DEC-001), and use Node subpath imports (`#lib/<file>.ts`) with explicit extensions.
  - Omit external CDN font links in Phase 2 (using system font fallbacks until self-hosted `@fontsource` packages are added in Phase 5).
- **Rationale:**
  - Staying aligned with `sv` 1.13 / SvelteKit 3 native conventions avoids fighting generated tooling.
  - Guarantees the offline-first PWA never makes external third-party font network requests.
- **Alternatives Rejected:**
  - **Google Fonts `<link>` in `src/app.html`:** Breaks offline purity and introduces external network dependencies.
  - **Bundling `@fontsource` in Phase 2:** Unnecessary payload before feature screens exist; cleanly deferred to Phase 5.
- **Consequences:** `DESIGN.md` and `src/styles/tokens.scss` / `src/styles/_variables.scss` must be kept in sync whenever tokens evolve.

---

### DEC-011: Auth Factory, CLI Seeding, Public Origin, Rate Limiting & Security Headers
- **Date:** 2027-01-02
- **Status:** Accepted
- **Context:** Implementing Better Auth (`ADR-4`) in a SvelteKit 3 + Node 24 app surfaced five operational boundaries: keeping public sign-up locked down while allowing standalone CLI user seeding without SvelteKit virtual modules (`$app/*`), configuring public origin and cookie security behind Caddy, persisting auth rate limits across restarts, applying baseline HTTP security headers without duplicating reverse-proxy CSP, and locating Drizzle SQL migrations reliably inside a Phase 4 Docker container.
- **Decision:**
  - **Pure Auth Factory & CLI Seeding:** Separate Better Auth instantiation into a pure Node/TypeScript factory `createAuth(db, options)` in `src/lib/server/auth-config.ts` (zero `$app/*` imports) that defaults to `disableSignUp: true` and validates `BETTER_AUTH_SECRET` (rejecting empty, `<32`-char, `replace-with-*`, and Better Auth default fallback strings). Production wraps it via `getAuth()` (`src/lib/server/auth.ts`) with `allowSignUp: false` and `sveltekitCookies(getRequestEvent)`. Standalone CLI seeding (`pnpm auth:seed` → `node --env-file-if-exists=.env scripts/auth-seed.ts`) runs directly under Node 24 type stripping, executes pending Drizzle migrations, checks `user.email` idempotently in `seedInitialUser()` (`src/lib/server/seed-user.ts`), and only passes `allowSignUp: true` (with `rateLimitEnabled: false`) when creating the initial user.
  - **Canonical Public Origin:** Treat `BETTER_AUTH_URL` as the canonical public origin (falling back to `ORIGIN`, then `http://localhost:3000`). Derive `advanced.useSecureCookies` from `baseURL.startsWith('https://')` and populate `trustedOrigins` from `baseURL` plus `ORIGIN` (matching SvelteKit `adapter-node`'s `ORIGIN` behind Caddy in Phase 4).
  - **Database-Backed Rate Limiting:** Enable Better Auth's built-in `rateLimit` with `storage: 'database'` (global `window: 60` / `max: 100`, plus `/sign-in/email` override `window: 60` / `max: 10`), backed by the `rate_limit` table in `src/lib/server/db/auth-schema.ts` and `drizzle/0000_mean_starjammers.sql`.
  - **Baseline Security Headers:** Attach `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: DENY` to every SvelteKit response via `applySecurityHeaders()` in `src/hooks.server.ts` (`src/lib/server/route-guard.ts`). Content-Security-Policy (CSP) is intentionally deferred to Phase 4 Caddy alongside TLS termination.
  - **Migrations Path Contract:** Support a `MIGRATIONS_DIR` environment override in `resolveMigrationsFolder()` (`src/lib/server/db/index.ts`), falling back to `<cwd>/drizzle` and then the package-relative `drizzle/` folder. Phase 4 Docker images must either `COPY drizzle ./drizzle` into the runtime working directory or set `MIGRATIONS_DIR`.
- **Rationale:**
  - Keeps production open sign-up permanently disabled while letting `pnpm auth:seed` and Vitest exercise the exact same Better Auth hashing and schema logic without a running HTTP server or bundler.
  - Deriving `useSecureCookies` from `BETTER_AUTH_URL` allows local HTTP smoke tests to work out of the box while automatically enforcing `Secure` cookies over Phase 4 HTTPS.
  - SQLite-backed `rate_limit` persists throttle counters across container restarts without adding Redis, and keeps `/api/health` and public PWA assets short-circuited before any `getSession` SQLite query.
- **Alternatives Rejected:**
  - **Importing `$app/server` directly in `auth-config.ts`:** Prevents running `scripts/auth-seed.ts` under plain Node 24 without a Vite/SvelteKit runner.
  - **Direct SQL password insertion in the seed script:** Couples seeding to Better Auth's internal scrypt hash format and risks drift on upgrades.
  - **In-memory rate limiting:** Resets on every restart and cannot be verified consistently against the SQLite store.
  - **Hardcoding CSP inside `hooks.server.ts` in Phase 3:** Premature before Phase 4 Caddy headers and Phase 5 inline/asset requirements are finalized.
- **Consequences:** Phase 4 must set matching `ORIGIN` and `BETTER_AUTH_URL` (`https://fit.<domain>`), configure CSP in Caddy, and include `COPY drizzle ./drizzle` (or `MIGRATIONS_DIR`) in the production Dockerfile.

---

### DEC-012: PWA v2 `withPwa` & Single-User Offline HTML Caching Trade-Off
- **Date:** 2027-01-02
- **Status:** Accepted
- **Context:** Configuring offline app-shell caching (`ADR-3`) on SvelteKit 3 + Vite 8 + `@sveltejs/adapter-node` required aligning with `@vite-pwa/sveltekit` v2 (`^2.0.6`), which exposes `withPwa` and Workbox v8 build integration rather than the v1 plugin API. Because the app uses pure server-side rendering (`adapter-node`, no prerendered HTML routes) and protects `/` behind Better Auth sessions, Workbox's default precache glob and SPA `navigateFallback` assumptions do not apply cleanly.
- **Decision:**
  - Configure `withPwa(kitConfig, ...)` in `vite.config.ts` (bypassed under `VITEST`) with `strategies: 'generateSW'`, `registerType: 'autoUpdate'`, `injectRegister: false` (registered client-side in `src/routes/+layout.svelte` via `virtual:pwa-register`), `generateSW.navigateFallback: null`, `globStrict: false` (avoiding build failure from v2's auto-appended `prerendered/**/*.{html,json}` pattern when no routes are prerendered), and `globPatterns: ['client/**/*.{js,css,ico,png,svg,webp,woff,woff2,webmanifest}']`.
  - Add `magicast` (`^0.5.5`) as an explicit devDependency so Workbox v8 / `@unplugin-pwa/vite` succeeds cleanly under Vite 8 during `vite build`.
  - Configure Workbox `runtimeCaching`:
    - `NetworkOnly` for all `/api/*` routes (auth endpoints, `/api/health`, `/api/sync` are never served from SW cache).
    - `NetworkFirst` (`cacheName: 'six-months-pages'`, `networkTimeoutSeconds: 3`, `cacheableResponse: { statuses: [200] }`) for document navigations (`request.mode === 'navigate'`) excluding `/api/*` and `/login`.
- **Rationale:**
  - Restricting `six-months-pages` to `statuses: [200]` ensures unauthenticated `303` redirects to `/login` are never cached as app shell responses.
  - `NetworkFirst` with a 3-second timeout keeps online pages fresh on home Wi-Fi while serving the last authenticated HTML shell immediately when offline at the gym.
  - Explicit `magicast` installation eliminates a transitive peer-dependency build break in Vite 8 without pinning outdated Vite/SvelteKit versions.
- **Alternatives Rejected:**
  - **Prerendering a static `/offline` or SPA shell fallback:** Requires duplicating or stubbing SSR layout/auth behavior and still requires hydrating authenticated state from IndexedDB.
  - **Custom `injectManifest` Service Worker in Phase 3:** More boilerplate to maintain when `generateSW` runtime caching rules cover all Phase 3–4 needs cleanly.
  - **Caching `/api/*` responses in the Service Worker:** Duplicates IndexedDB (`Dexie.js`), risks serving stale auth/session state, and complicates the Offline + Auth contract.
- **Consequences:**
  - **Accepted single-user LAN trade-off (`ADR-4`):** Caching authenticated HTML in `six-months-pages` assumes a single-user personal device; cached HTML remains in Cache Storage on that device until refreshed or evicted.
  - **Phase 5+ multi-user trigger:** If multi-user or shared-device support is ever enabled, the sign-out flow must explicitly purge `caches.delete('six-months-pages')` (and clear local IndexedDB stores) before navigating to `/login`.

---

### DEC-013: Sync Timestamps, Persist-Before-Ack Invariant & Secure Context
- **Date:** 2027-01-02
- **Status:** Accepted
- **Context:** Implementing the Phase 3 offline outbox (`Dexie.js`) and `POST /api/sync` LWW endpoint (`ADR-3`) required locking down the wire timestamp format, defining safe acknowledgment semantics before Phase 5 domain tables exist, and deciding whether client UUID generation needs a non-Secure-Context fallback.
- **Decision:**
  - **UTC Millisecond Epoch Integers:** Standardize `updatedAt` (`number`) and `deletedAt` (`number | null`)—as well as `lastPulledAt`, `lastSyncedAt`, and `serverTime`—as non-negative safe integer UTC millisecond timestamps (`Date.now()`).
  - **Strict Persist-Before-Ack Invariant:** `POST /api/sync` (`src/routes/api/sync/+server.ts` + `processSyncRequest()` in `src/lib/server/sync/lww.ts`) only appends a mutation's `id` to `acceptedIds` after a registered `SyncEntityHandler` durably persists (or resolves via `shouldAcceptIncoming`) that mutation and returns `true`. In Phase 3, no domain entity handlers are registered (`processSyncRequest(parsed, {})`), so `POST /api/sync` validates payloads strictly and returns `acceptedIds: []`. On the client (`runSync()` in `src/lib/offline/sync-client.ts`), only IDs both sent in the current request and echoed in `acceptedIds` are removed from Dexie's `outbox`.
  - **`crypto.randomUUID()` & Secure Context Alignment:** Generate client outbox mutation IDs directly with `crypto.randomUUID()` (`src/lib/offline/outbox.ts`) without a custom fallback, relying on `ADR-6` (production HTTPS via Caddy Let's Encrypt DNS-01 and local dev on `localhost`).
- **Rationale:**
  - Integer UTC millisecond timestamps match Better Auth's SQLite `timestamp_ms` columns, avoid ISO-8601 string parsing and fractional-second normalization pitfalls, and compare/index directly in both SQLite and IndexedDB.
  - Returning `acceptedIds: []` for unhandled entities prevents a Phase 3 stub from ever silently discarding queued client writes; any unacknowledged mutation stays safely in IndexedDB until a real handler persists it.
  - `crypto.randomUUID()` is native in all modern browsers and Node 24 inside a Secure Context, which Service Workers, `Secure` cookies, and Android WebAPK installation already require (`ADR-6`).
- **Alternatives Rejected:**
  - **ISO-8601 UTC timestamp strings:** Larger wire/storage representation and vulnerable to subtle lexical ordering bugs if milliseconds or offsets vary.
  - **Echoing all incoming mutation IDs in `acceptedIds` during Phase 3:** Would violate durability by telling clients to delete outbox entries that were never persisted to SQLite.
  - **Bundling a `uuid` package or `Math.random()` fallback for plain HTTP LAN access:** Plain HTTP breaks Service Workers and `Secure` cookies anyway, so supporting non-Secure-Context UUID generation would mask a broken deployment rather than fix it.
- **Consequences:** Phase 5 domain tables must store `updated_at` and `deleted_at` as SQLite integer UTC millisecond timestamps and register typed `SyncEntityHandler` implementations with `processSyncRequest()`. Any attempt to run the app over plain HTTP on a non-localhost LAN IP is intentionally unsupported (`ADR-6`).
