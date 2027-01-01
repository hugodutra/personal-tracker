# Architecture & Decisions

> **Guiding Motto:** *"We overrate how much result we can get in 6 weeks but underrate how much result we can get in 6 months."*

This document captures the living architecture, system topology, and cross-cutting contracts for the self-hosted, offline-first Fitness Tracker PWA. For the chronological decision log (including dates, rationale, and rejected alternatives), see [DECISIONS.md](./DECISIONS.md).

---

## 1. Context & Constraints

- **Purpose:** Replace a manual Google Sheet workout tracker with a fast, reliable, frictionless personal tracker that stays usable at the gym with zero server connectivity.
- **Target Host:** `hugoslab` — Dell Latitude 5520 running Ubuntu Server (already running Jellyfin in Docker).
- **Primary Client:** Android phone (Chrome PWA / WebAPK).
- **Network Scope:** Strictly **LAN-only** (no router port forwarding, no public internet exposure), with authentication enabled.
- **Design Source:** Google Stitch project `2171915992663490304` (design tokens extracted in Phase 2 into `DESIGN.md`).
- **Engineering Philosophy:** Simple, robust, debuggable. Avoid premature abstraction or unnecessary infrastructure.

---

## 2. System Topology

```mermaid
flowchart LR
    subgraph Phone["Android Phone (PWA)"]
        UI["SvelteKit UI"]
        SW["Service Worker (Workbox App Shell)"]
        IDB["IndexedDB (Dexie.js + Outbox)"]
        UI <--> IDB
        SW -. precaches .-> UI
    end

    subgraph LAN["Home LAN Only (Zero Public Ports)"]
        DNS["Local DNS (fit.<domain> -> hugoslab LAN IP)"]
        Caddy["Caddy Reverse Proxy (DNS-01 Let's Encrypt TLS)"]
    end

    subgraph Host["hugoslab (Ubuntu Server + Docker Compose)"]
        App["SvelteKit Node Container (Better Auth + Drizzle + /api/sync)"]
        DB[("SQLite WAL (/srv/fitness-tracker/data/app.db)")]
        Backup["systemd Timer (sqlite3 .backup + retention)"]
        App <--> DB
        Backup -. online backup .-> DB
    end

    OffHost["Encrypted Off-Host Backup (rclone / rsync)"]

    Phone -- "HTTPS on Home Wi-Fi" --> Caddy
    DNS -. resolves .-> Caddy
    Caddy -- "HTTP :3000 (Docker network)" --> App
    Backup -- "encrypted sync" --> OffHost
```

---

## 3. Architecture Decision Records

### ADR-1: Runtime & Stack
- **Decision:** **SvelteKit (`@sveltejs/adapter-node`) + Node.js 24 LTS + TypeScript + `pnpm`**.
- **Rationale:**
  - Single cohesive full-stack repository (UI + API routes + server hooks) with small client bundles and Svelte 5 reactivity.
  - Node 24 LTS gives first-party SvelteKit adapter support and predictable Vite/Workbox plugin behavior with minimal debugging risk.
  - `pnpm` is fast, strict, and reliable with native addons (`better-sqlite3` allowlisted via `pnpm.onlyBuiltDependencies` in `pnpm` v10).
- **Alternatives Considered:**
  - *Bun (`bun:sqlite`)*: Avoids native C++ SQLite builds, but lacks a first-party SvelteKit adapter and requires running Vite under `--bun` with higher ecosystem edge-case risk.
  - *Yarn PnP*: Frequent compatibility friction with Vite, SvelteKit, and native Node modules.

### ADR-2: Database & Query Layer
- **Decision:** **SQLite (`better-sqlite3`, WAL mode) + Drizzle ORM + Drizzle Kit (plain SQL migrations)**.
- **Rationale:**
  - Zero extra database daemon to maintain, sub-millisecond local I/O, single-file storage on a bind-mounted host directory, trivial atomic online backups.
  - Drizzle provides TypeScript schema safety and generates plain, inspectable `.sql` migrations without a heavy query-engine binary.
- **Standard SQLite Pragmas (applied on connection open):**
  - `journal_mode = WAL`
  - `foreign_keys = ON`
  - `busy_timeout = 5000`
  - `synchronous = NORMAL`
- **Alternatives Considered:**
  - *PostgreSQL*: Unnecessary daemon/memory/backup overhead for a single-user app.
  - *Prisma*: Heavier binary/codegen footprint.
  - *Plain SQL / Kysely*: Either manual typing or extra migration wiring.

### ADR-3: Offline / Local-First Strategy & Conflict Resolution
- **Decision:** **Minimal Local-First** — Service Worker app-shell precaching (`@vite-pwa/sveltekit` / Workbox) + IndexedDB (`Dexie.js`) + custom Outbox sync queue.
- **Conflict Resolution:** Client-generated UUIDs (`crypto.randomUUID()`) + soft deletes (`deleted_at`) + per-record **Last-Write-Wins (LWW)** via `updated_at`.
- **Rationale:**
  - Because `hugoslab` is LAN-only, the phone has **no server connectivity while at the gym**. UI reads and writes must hit local IndexedDB immediately so logging never stalls.
  - Sync runs opportunistically on app launch, `online` / `visibilitychange` events, and via a manual "Sync now" action. (Does not rely on the Web Background Sync API, avoiding browser-specific blind spots.)
  - Hand-rolling the minimal outbox + cursor sync keeps the full protocol small, inspectable, and debuggable while teaching core local-first mechanics.
- **Alternatives Considered:**
  - *SW caching + Background Sync only*: Fragile for structured workout logs and hard to inspect queued mutations.
  - *CRDT / full sync engine (Evolu, TinyBase, Automerge)*: Adds WASM/sync-engine indirection unnecessary for a single-user personal tracker.
  - *Self-hosted AT Protocol PDS*: Designed for public/federated records; awkward for private health logs and still requires an offline phone layer.

### ADR-4: Authentication
- **Decision:** **Better Auth** configured with the **Drizzle SQLite adapter**.
- **Configuration Rules:**
  - Email + password authentication enabled; **open sign-up disabled (`disableSignUp: true`)** so no other device on the LAN can create an account.
  - Initial single user provisioned via an idempotent CLI seed script (`pnpm auth:seed`).
  - Long-lived sliding sessions (60 days) with `HttpOnly; Secure; SameSite=Lax` cookies so the Android PWA stays signed in across gym sessions.
  - Keeps the path open for adding **Passkeys (WebAuthn)** or a second household user later without rewriting auth.
- **Alternatives Considered:**
  - *Custom session auth*: Slightly fewer tables, but requires building passkey/multi-user flows manually if wanted later.

### ADR-5: Hosting & Service Management on `hugoslab`
- **Decision:** **Docker Compose** running the SvelteKit Node app container + a **Caddy** reverse proxy container, alongside the existing Dockerized Jellyfin installation.
- **Persistence:** SQLite data stored on a host bind mount (`/srv/fitness-tracker/data:/data`) with `restart: unless-stopped` and container healthchecks.
- **Alternatives Considered:**
  - *Native `systemd` + host reverse proxy*: Viable, but Docker Compose matches Jellyfin's existing setup on `hugoslab` and keeps Node.js isolated from Ubuntu host packages.

### ADR-6: LAN-Only HTTPS & Local DNS
- **Decision:** **Real domain + Let's Encrypt DNS-01 challenge (via Caddy) + Local DNS resolution on LAN**.
- **Rationale:**
  - Browsers require a trusted **Secure Context (HTTPS)** for Service Workers, PWA installation, `Secure` cookies, and WebAuthn/Passkeys.
  - Android Chrome / WebAPK installation is strict about user-installed private CAs; a real Let's Encrypt certificate eliminates all mobile cert friction and auto-renews silently.
  - Using the **DNS-01 challenge** lets Caddy obtain valid public TLS certificates via a scoped DNS provider API token **without opening any inbound ports on the home router**.
  - Local DNS (router custom DNS or a lightweight LAN DNS resolver) maps `fit.<domain>` → `hugoslab`'s static LAN IP.
- **Alternatives Considered:**
  - *Private Local CA (`Caddy internal` / `mkcert`)*: Requires manual Root CA trust on every device and can cause friction with Android WebAPK/Chrome PWA checks.
  - *Tailscale MagicDNS + HTTPS*: Convenient, but depends on an external coordination plane and requires the Tailscale client running on the phone.

### ADR-7: Backup Strategy
- **Decision:** **Atomic SQLite online backups (`sqlite3 .backup`) with rolling retention (14 daily + 8 weekly) + encrypted off-host sync (`rclone`), scheduled via an Ubuntu `systemd` timer**.
- **Rationale:**
  - Raw `cp` on an active WAL-mode SQLite file risks corruption; `sqlite3 .backup` produces an atomic, consistent snapshot without stopping the app.
  - Off-host encrypted sync protects months of workout history against a Latitude SSD failure.
  - `systemd` timers support `Persistent=true` (catching up missed runs after downtime) and log directly to `journalctl`.
- **Backup Scope:** SQLite database snapshot + deployment config (`compose.yml`, `Caddyfile`, `.env`).

---

## 4. Cross-Cutting Contracts

### Offline + Auth Interaction Contract
When the phone is away from home Wi-Fi, requests to `hugoslab` will fail with network errors. The client **must strictly separate network failure from authentication failure**:

| Condition | Client Behavior |
| :--- | :--- |
| **Network error / timeout / `navigator.onLine === false`** | Mark sync state `offline`. Keep cached UI and IndexedDB fully usable. Queue writes in `outbox`. **Never clear local data or redirect to `/login`.** |
| **HTTP `401 Unauthorized` from `/api/*`** | Server explicitly rejected the session (expired or revoked). Pause sync, mark state `unauthorized`, and prompt re-login on `/login` **without wiping unsynced `outbox` items**. |
| **HTTP `200 OK`** | Apply pulled deltas to IndexedDB, acknowledge pushed outbox entries, update `lastSyncedAt`. |

### Sync Protocol Contract (Baseline for Phase 3+)
- Every domain record created on client or server carries:
  - `id`: UUIDv4 string (`crypto.randomUUID()`)
  - `updatedAt`: UTC millisecond epoch integer (or ISO-8601 UTC string, monotonic comparison)
  - `deletedAt`: nullable timestamp (soft delete tombstone so deletions sync reliably)
- Writes commit locally to IndexedDB first and append an operation to `outbox`.
- `POST /api/sync` accepts `{ clientMutations, lastPulledAt }`, applies mutations idempotently using per-record LWW (`incoming.updatedAt >= existing.updatedAt`), and returns `{ acceptedIds, serverChanges, serverTime }`.

### LAN Security Boundary
- **Zero exposed internet ports:** Router forwards nothing to `hugoslab`.
- **Reverse proxy boundary:** Only Caddy binds host ports `80`/`443` on LAN; the SvelteKit container binds port `3000` only on the internal Docker bridge network.
- **Secrets management:** `BETTER_AUTH_SECRET` and the scoped DNS API token live only in host `.env` (excluded via `.gitignore`), never in Git.
- **Route protection (`hooks.server.ts`):** All routes require a valid Better Auth session except `/login`, `/api/auth/*`, `/api/health`, and public PWA static assets (`/manifest.webmanifest`, `/sw.js`, icons).

---

## 5. Phased Execution Roadmap

1. **Phase 1 — Architecture & Decision Alignment:** Complete (`ARCHITECTURE.md`).
2. **Phase 2 — Repository & Codebase Bootstrap:** SvelteKit + TS + `pnpm` scaffold, lint/format, `.env.example`, baseline `DESIGN.md` from Stitch project `2171915992663490304`.
3. **Phase 3 — Database, Auth & Offline-First Foundation:** SQLite + Drizzle + `/api/health`, Better Auth + seed script + login/guard, `@vite-pwa/sveltekit` + Dexie outbox + `/api/sync` stub.
4. **Phase 4 — `hugoslab` Deployment & Networking:** Docker Compose, Caddy DNS-01 HTTPS, Local DNS walkthrough, `systemd` backup timer + off-host sync, end-to-end Android LAN verification.
5. **Phase 5 — Feature Planning Handoff:** Pause and begin UX/data modeling for workouts, measurements, and the weekly consistency grid.
