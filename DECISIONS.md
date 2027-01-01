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
