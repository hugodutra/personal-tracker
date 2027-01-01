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
