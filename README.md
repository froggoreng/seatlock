# SeatLock — High-Concurrency Event Ticketing & Distributed Seat-Locking Engine

[![SeatLock CI](https://github.com/froggoreng/seatlock/actions/workflows/ci.yml/badge.svg)](https://github.com/froggoreng/seatlock/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-10B981)

**SeatLock** is a full-stack TypeScript monorepo built to solve the hardest real-world problem in ticketing and booking platforms: **preventing double-bookings under high-concurrency traffic spikes** while delivering real-time live seat updates, automatic 5-minute hold expiration, and HMAC-verified idempotent payment settlement.

> Ready to deploy publicly on a **$0 free-tier cloud stack** (Vercel + Render + Neon + Upstash) — see [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## Product Showcase

### 1. Live Event Marketplace (Warm Light Theme)
Real-time open seat counts, category tabs, live venue search, and database-driven tier pricing (`VIP / Gold / Standard`).

![SeatLock Discover Marketplace](./docs/screenshots/discover-light.png)

### 2. Interactive Venue Seat Map & Live SSE Sync (Warm Obsidian Dark Theme)
Multi-tier arena layout synced instantaneously across browser tabs via Redis Pub/Sub → Server-Sent Events, paired with 5-minute exclusive seat holds and duplicate-receipt replay testing.

![SeatLock Interactive Seat Map](./docs/screenshots/seat-map-dark.png)

### 3. Interactive Stress Test Lab (50 Simultaneous Buyers → 0 Double-Bookings)
Launch 10–100 parallel virtual buyers targeting the exact same seat at the same millisecond, audit active holds directly against PostgreSQL, and inspect per-request latency distribution.

![SeatLock Stress Test Lab](./docs/screenshots/stress-test-lab.png)

### 4. Organizer Console & Activity Ledger (Dual Light / Dark Support)
RBAC-protected revenue & venue occupancy KPIs, 134-seat venue provisioning, hold management, and plain-English activity history with collapsible technical payloads.

![SeatLock Organizer Console](./docs/screenshots/organizer-dark.png)

---

## System Architecture

```mermaid
flowchart LR
    Web["Next.js Web App (:3000)"] -->|REST + JWT Cookie / Bearer| API["Fastify API (:4000)"]
    Web <-->|SSE Live Seat Updates| API
    Lab["Stress Test Lab / k6"] -->|Parallel Hold Stampede| API

    API -->|Layer 1: SET NX PX + Lua Unlock| Redis["Redis 7 (:6380)"]
    API -->|Layer 2: SELECT FOR UPDATE Tx| PG["PostgreSQL 16 (:5435)"]
    API -->|Delayed Hold Expiry Job| Queue["BullMQ Queue"]
    Queue --> Worker["Hold Expiry Worker"]
    Worker -->|Atomic Seat Release| PG
    Worker -->|Publish seat.released| PubSub["Redis Pub/Sub"]
    API -->|Publish seat.held / seat.booked| PubSub
    PubSub -->|Real-Time Fan-Out| API

    Pay["Simulated Payment Gateway"] -->|HMAC-SHA256 Signed Webhook| API
```

---

## Core Engineering Highlights

1. **3-Layer Zero Double-Booking Pipeline**
   - **Layer 1 — Redis Distributed Lock (`SET NX PX` + Atomic Lua Unlock):** Deterministically sorts multi-seat lock keys to prevent deadlocks and sheds burst stampede traffic in milliseconds before hitting PostgreSQL.
   - **Layer 2 — PostgreSQL Pessimistic Row Locking (`SELECT ... FOR UPDATE`):** Authoritative transaction enforces strict `AVAILABLE -> HELD -> BOOKED` transitions with lazy reclamation of expired holds — verified by automated tests even when Redis locks are completely bypassed.
   - **Layer 3 — Partial Unique Index (`order_seats_active_seat_uidx`):** `UNIQUE(seat_id) WHERE is_active = true` makes duplicate active bookings mathematically impossible at the database constraint level.
2. **Timed Holds & Automatic Expiry (BullMQ + Safety Sweep)**
   - Locking seats grants a 5-minute exclusive hold (`held_until`) and enqueues a deterministic delayed BullMQ cleanup job (`jobId: hold-{id}`).
   - Abandoned holds are atomically released and broadcast live; a periodic 15-second sweep guarantees recovery across restarts.
3. **HMAC-SHA256 Verified, Idempotent Payment Webhooks**
   - Checkout supports instant approval, simulated decline (auto-releasing seats), and **live duplicate receipt replay**.
   - Verifies `X-SeatLock-Signature` using `crypto.timingSafeEqual` and atomically deduplicates callbacks via `UNIQUE(webhook_events.event_key)` + `UNIQUE(orders.idempotency_key)`.
4. **Horizontally Scalable Real-Time Updates (Redis Pub/Sub → SSE)**
   - Every seat hold, expiry, release, or purchase publishes to Redis Pub/Sub and fans out over Server-Sent Events to all connected viewers.
5. **Cloud-Ready Deployment & Automated CI**
   - Supports TLS Redis (`rediss://` for Upstash), SSL PostgreSQL (Neon/Render), cross-domain cookies + Bearer fallback, automatic first-boot seeding, multi-stage Docker packaging, and GitHub Actions CI running Postgres 16 + Redis 7 service containers.

---

## Measured Concurrency Benchmarks

Reproduced locally via `npm run bench` (5 consecutive HTTP stampede rounds × 50 simultaneous buyers targeting the exact same seat = **250 contended HTTP `POST /api/holds` requests**):

| Metric | Measured Result |
|---|---|
| Total Contended Hold Requests | `250` (5 rounds × 50 simultaneous buyers) |
| Lock Winners (`HTTP 201 Created`) | `5` (strictly 1 per round) |
| Clean Rejections (`HTTP 409 Conflict`) | `245` |
| Unhandled Server Errors (`HTTP 5xx`) | `0` |
| **Double-Bookings Detected** | **`0`** |
| HTTP p50 Latency | `89.85 ms` |
| HTTP p95 Latency | `177.32 ms` |
| HTTP p99 Latency | `183.38 ms` |
| Contended Burst Throughput | `265.8 req/s` |

In-process Stress Test Lab burst (50 parallel buyers via `POST /api/lab/concurrency`): **1 winner, 49 Redis NX rejections, 0 double-bookings, p50 ~5–10 ms / p95 ~7–19 ms**.

---

## Project Structure

```text
seatlock/
├── apps/
│   ├── api/                 # Fastify REST API, SSE stream, BullMQ worker, Drizzle schema & Vitest suite
│   └── web/                 # Next.js 15 App Router UI (Marketplace, Seat Map, Lab, Tickets, Organizer)
├── packages/
│   └── shared/              # Shared Zod validation schemas, TypeScript DTOs & currency utilities
├── loadtests/
│   ├── concurrency-bench.mjs# Zero-dependency Node HTTP stampede benchmark (`npm run bench`)
│   └── k6-seat-race.js      # k6 50-VU stampede load test with strict 1-winner threshold
├── docs/screenshots/        # Live Light & Dark UI captures
├── .github/workflows/ci.yml # GitHub Actions CI (Postgres 16 + Redis 7 + Vitest + builds)
├── docker-compose.yml       # Local PostgreSQL 16 (:5435) + Redis 7 (:6380)
├── render.yaml              # Render Docker Blueprint for 1-click API deploy
└── DEPLOYMENT.md            # 5-minute $0 free-tier deployment guide (Vercel + Render + Neon + Upstash)
```

---

## Local Quick Start

### 1. Start PostgreSQL 16 & Redis 7
```bash
docker compose up -d --wait
```

### 2. Configure environment, install, push schema & seed venues
```bash
cp .env.example .env
npm install
npm run build:shared
npm run db:push
npm run db:seed
```

### 3. Start API & Web App
```bash
npm run dev:api   # Fastify API + BullMQ worker on http://localhost:4000 (Swagger UI: /docs)
npm run dev:web   # Next.js storefront on http://localhost:3000
```

### 4. Run Automated Verification & Benchmarks
```bash
npm run typecheck                 # Strict TypeScript check across all 3 workspaces
npm test                          # Vitest: 50x Redis+PG race, 20x PG-only FOR UPDATE, HMAC replay, BullMQ expiry
npm run bench                     # Live HTTP 5x50 stampede benchmark (API running on :4000)
k6 run loadtests/k6-seat-race.js  # Optional k6 threshold load test
```

### Demo Accounts (also available via 1-click buttons in the UI)
- **Buyer:** `buyer@seatlock.dev` / `demo1234`
- **Organizer Admin:** `admin@seatlock.dev` / `admin1234`

---

## License

MIT — see [LICENSE](./LICENSE).
