# PayPulse

A simulated multi-portal digital payments monorepo modeling consumer wallets, P2P transfers, simulated bank on/off-ramps, merchant QR checkouts, and asynchronous outbox settlement.

> [!NOTE]
> **Simulator Only:** PayPulse handles zero real money or external bank connections. All balances (stored as whole-rupee `Int` values) and gateways are virtual test fixtures.

**Repository:** [https://github.com/Darshit9696/PaytmAdvanced](https://github.com/Darshit9696/PaytmAdvanced)

---

## Screenshots / Demo

> *Screenshots and a live deployment URL are currently unavailable.*

Replace the `TODO` placeholders below once screenshots are captured (e.g., under `docs/screenshots/`):

- **TODO — Consumer Dashboard & Analytics:** `user-app` (`/dashboard`)
- **TODO — P2P Transfer Flow:** `user-app` (`/dashboard/transfer`)
- **TODO — Merchant Dashboard & Revenue Chart:** `merchant-app` (`/dashboard`)
- **TODO — Merchant QR Checkout:** `merchant-app` QR modal and `user-app` (`/pay`)

---

## Key Features

- **Consumer Wallet & P2P Transfers:** Real-time wallet transfers with idempotent request handling and transactional notification dispatch.
- **Merchant Accounts & QR Checkout:** Dynamic payment-request QR generation (`qrcode.react`) with camera (`html5-qrcode`) and image-upload (`jsqr`) scanning.
- **Simulated Bank On-Ramp & Off-Ramp:** Separate bank gateway application modeling tokenized deposit and withdrawal authorizations.
- **Asynchronous Background Processing:** Transactional outbox relay and Redis/BullMQ workers for notifications and webhook delivery retries.
- **Webhook Settlement:** Shared-secret authenticated webhook endpoints with database-enforced idempotency.
- **Session & Portal Isolation:** Independent Next.js applications and role-scoped NextAuth JWT cookies for users and merchants.

---

## Architecture

PayPulse separates trust boundaries into three Next.js applications (`user-app`, `bank-app`, `merchant-app`), a `docs` app, and a `@repo/workers` service backed by shared workspace packages (`@repo/db`, `@repo/queue`, `@repo/ui`), PostgreSQL, and Redis.

```mermaid
flowchart LR
    subgraph Apps["Applications"]
        User["user-app (:3000)"]
        Merchant["merchant-app (:3002)"]
        Bank["bank-app (:3001)"]
        Workers["@repo/workers"]
    end

    subgraph Infra["Data & Queues"]
        DB[("PostgreSQL")]
        Redis[("Redis / BullMQ")]
    end

    Merchant -- "QR transactionId" --> User
    User -- "On/off-ramp token" --> Bank
    User --> DB
    Merchant --> DB
    Bank -- "ONRAMP_SETTLED OutBox" --> DB
    Workers -- "Poll OutBox" --> DB
    Workers --> Redis
    Redis --> Workers
    Workers -- "POST /api/webhook" --> User
    Bank -- "POST /api/offramp-webhook" --> User
```

---

## Core Payment Flows

### 1. Peer-to-Peer (P2P) Transfer
`POST /api/transfer` validates input with Zod, requires an `Idempotency-Key` header, and calls `performTransfer()` ([packages/db/src/transfer.ts](packages/db/src/transfer.ts)). Inside `prisma.$transaction` (`maxWait: 10s`, `timeout: 15s`), wallets are updated in ascending `userId` order (`sId < rId`) with a conditional sender debit (`balance >= amount`), followed by `Transaction` and `OutBox` (`TRANSFER_COMPLETED`) inserts.
- **Key decision:** Ascending lock order prevents deadlocks under bidirectional concurrency, while `(senderId, idempotencyKey)` uniqueness handles parallel duplicate submissions via `P2002` recovery.

### 2. Bank On-Ramp (Deposit)
`POST /api/onramp` creates a `Processing` `OnRampTransaction` and redirects to `bank-app` (`/pay`). On authorization, `processBankOnrampPayment()` ([apps/bank-app/lib/bank-pay.ts](apps/bank-app/lib/bank-pay.ts)) atomically transitions `Processing -> Success`, debits `BankAccount` (`balance >= amount`), and writes an `ONRAMP_SETTLED` `OutBox` row. If bank balance is insufficient, it transitions `Processing -> Failure` and creates a `PAYMENT_FAILED` notification.
- **Key decision:** Removing the direct HTTP webhook call from `/api/pay` and routing `ONRAMP_SETTLED` through `outbox-relay` -> BullMQ `webhookQueue` -> `webhook-worker` prevents stuck funds when `user-app` is transiently unreachable.

```mermaid
sequenceDiagram
    participant Bank as bank-app
    participant DB as PostgreSQL
    participant Relay as outbox-relay
    participant Worker as webhook-worker
    participant User as user-app

    Bank->>DB: Commit Processing to Success, debit BankAccount, insert ONRAMP_SETTLED
    Relay->>DB: Poll unpublished OutBox (2s)
    Relay->>Worker: Enqueue webhookQueue onramp-webhook
    Worker->>User: POST token + x-webhook-secret (5 retries, exponential backoff)
    User->>DB: Commit Notification eventId + increment Wallet
```

### 3. Bank Off-Ramp (Withdrawal)
`POST /api/off-ramp` creates a `Processing` `OffRampTransaction`. `POST bank-app /api/payout` atomically decrements `Wallet` (`balance >= amount`), increments `BankAccount`, and sets `OffRampTransaction` to `Success` in a single `prisma.$transaction`, then sends a read-only confirmation POST to `/api/offramp-webhook`.
- **Key decision:** Both balance mutations commit atomically inside `payout`; `/api/offramp-webhook` only verifies status.

### 4. Merchant QR Payment
`POST /api/merchant/transaction` (requires a `MERCHANT` session) creates a `PENDING` `MerchantTransaction` encoded into a QR URL. When paid via `POST /api/payment`, `executeMerchantCheckout()` ([apps/user-app/lib/checkout.ts](apps/user-app/lib/checkout.ts)) runs `prisma.$transaction`: it **first** claims the request (`updateMany` where `status: "PENDING"` -> `"SUCCESS"`), throws if `count !== 1`, then conditionally debits the user wallet (`balance >= amount`), credits the merchant, and creates a `Transaction` record.
- **Key decision:** Claiming the `PENDING` row before moving balances prevents concurrent double-charges on the same QR code.

---

## Engineering Highlights

- **Transaction Boundaries & Consistency:** Interactive `prisma.$transaction` blocks wrap multi-table mutations, while conditional `updateMany` predicates (`balance >= amount`, `status: "PENDING"`, `status: "Processing"`) enforce non-negative balances and valid state transitions at the row level (transactions alone under Postgres `READ COMMITTED` do not prevent read-then-write overdrafts without conditional writes or locks).
- **Idempotency & Race Handling:** P2P transfers enforce `(senderId, idempotencyKey)` uniqueness and reject mismatched payload retries (`422`); on-ramp webhook credits rely on a unique constraint on `Notification(eventId, userId)` so re-delivered webhooks never double-credit.
- **Session Isolation & Role-Based Authorization:** `user-app` (`next-auth.user-session-token`, role `USER`) and `merchant-app` (`next-auth.merchant-session-token`, role `MERCHANT`) isolate NextAuth JWT sessions, while API routes explicitly authorize `session.user.role` (e.g., `/api/merchant/transaction` returns `401` unauthenticated, `403` non-merchant).
- **Webhook Authentication & Retries:** Webhook endpoints authenticate callers separately from idempotency using `x-webhook-secret` compared via `crypto.timingSafeEqual` on SHA-256 digests ([apps/user-app/lib/webhook-auth.ts](apps/user-app/lib/webhook-auth.ts)). Non-2xx responses cause `webhook-worker` to throw so BullMQ retries (5 attempts, 2s exponential backoff; failed jobs retained via `removeOnFail: false`).
- **Input Validation:** Shared Zod schemas ([apps/user-app/lib/schemas.ts](apps/user-app/lib/schemas.ts), [apps/merchant-app/lib/schemas.ts](apps/merchant-app/lib/schemas.ts)) validate integer amounts (`1`–`1,000,000`) and string bounds across financial and signup routes.
- **Prisma Pooling:** [packages/db/src/index.ts](packages/db/src/index.ts) caches `PrismaClient` on `globalThis` in development to prevent connection exhaustion across Next.js Fast Refresh reloads.
- **Rate Limiting:** Sliding-window limits protect auth, financial, merchant, and bank routes via process-local `Map` storage (`lib/rate-limit.ts`).

### Concurrency Benchmark (`scripts/load-transfers.ts`, `maxWait: 10s`, `timeout: 15s`)

| Environment | Workload (200 concurrent) | Succeeded | Failed | Latency (p50 / p95 / p99) | Drift |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Local Windows PostgreSQL 18.3 (`connection_limit=50`, `pool_timeout=30`, `connect_timeout=30`) | 2 wallets | `178 / 200` | `22` (`[P2028]` unable to start tx within 10s) | `302.2 / 10056.5 / 10057.0 ms` | `₹0` |
| Local Windows PostgreSQL 18.3 (`connection_limit=50`, `pool_timeout=30`, `connect_timeout=30`) | 20 wallets | `184 / 200` | `16` (`[P2028]` unable to start tx within 10s) | `234.9 / 10081.2 / 10082.7 ms` | `₹0` |
| Remote Neon Free-Tier WAN (`ap-southeast-1`, `connection_limit=20`, `pool_timeout=180`) | 2 wallets | `27 / 200` | `173` (`166x P2028` start > 10s, `7x P2028` tx > 15s) | `10233.1 / 15933.7 / 16992.1 ms` | `₹0` |
| Remote Neon Free-Tier WAN (`ap-southeast-1`, `connection_limit=20`, `pool_timeout=180`) | 20 wallets | `73 / 200` | `127` (`127x P2028` unable to start tx within 10s) | `10381.3 / 11073.7 / 12966.0 ms` | `₹0` |

`P2028` occurs when Prisma's interactive `$transaction` queue wait exceeds `maxWait: 10s` or in-flight execution exceeds `timeout: 15s`. Locally (`127.0.0.1`), sub-millisecond RTT yields `~235–302 ms` median latency with `16–22` queued callers hitting the 10s start timeout under a cold 200-way burst; over remote Neon WAN, multi-query round-trips per transaction plus `connection_limit=20` and hot 2-row lock serialization push median latency past `10s`.

---

## Known Limitations & Roadmap

- **In-memory rate limiting:** Counters reside in a per-process `Map`, resetting on restart and not shared across instances. *Planned: Redis-backed rate limiter.*
- **Shared-secret webhooks:** Uses static `x-webhook-secret` rather than HMAC-SHA256 signatures with replay-window timestamps. *Planned: HMAC-SHA256 signing.*
- **Single outbox poller:** `outbox-relay.ts` polls every 2s without `FOR UPDATE SKIP LOCKED`; only one relay instance should run. *Planned: Multi-worker safe claiming.*
- **No dead-letter queue (DLQ):** Exhausted BullMQ jobs stay in the failed set (`removeOnFail: false`) without a separate DLQ processor. *Planned: DLQ & replay tooling.*
- **Bank display mismatch:** `onramp`/`off-ramp` routes default `provider` to `"HDFC"` and `bank-app` UI labels show `"HDFC Bank"` even when seeded peer accounts list ICICI/SBI/Axis.
- **Unused `@repo/store` & high-burst timeouts:** `@repo/store` is not wired into the apps; 200-way cold bursts hit `P2028` `maxWait` timeouts locally (`16–22` of `200` in `load-transfers.ts`, `13` of `200` in `concurrency.test.ts`, which exits `1` strictly on non-balance errors) and more over Neon WAN. *Planned: Live deployment & query/pool tuning.*

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Lucide React, `qrcode.react`, `html5-qrcode`, `jsqr` |
| **Backend** | Next.js Route Handlers, Zod, `bcrypt` |
| **Database** | PostgreSQL 16, Prisma ORM 6 (`@repo/db`) |
| **Queue / Workers** | Redis 7, BullMQ, `ioredis` (`@repo/queue`, `@repo/workers`) |
| **Authentication** | NextAuth.js v4 (JWT strategy, isolated user/merchant cookies) |
| **Monorepo / Tooling** | Turborepo, npm workspaces, ESLint 9, `tsx`, Docker, GitHub Actions |

---

## Repository Structure

```
paytm-advanced-app/
├── .github/workflows/ci.yml
├── apps/
│   ├── bank-app/
│   ├── docs/
│   ├── merchant-app/
│   ├── user-app/
│   └── workers/
├── packages/
│   ├── db/
│   ├── eslint-config/
│   ├── queue/
│   ├── store/
│   ├── typescript-config/
│   └── ui/
├── scripts/load-transfers.ts
├── tests/
├── Dockerfile
└── docker-compose.yml
```

---

## Getting Started

**Prerequisites:** Node.js `>= 20`, npm `10.9.2`, PostgreSQL 16, Redis 7 (local or Docker).

```bash
git clone https://github.com/Darshit9696/PaytmAdvanced.git
cd PaytmAdvanced
npm install
cp .env.example .env
# Update .env with local PostgreSQL, Redis, and secret values

npx prisma generate --schema=packages/db/prisma/schema.prisma
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
npm run db:seed

# Start Next.js apps (user: 3000, bank: 3001, merchant: 3002, docs: 3003)
npm run dev

# In a separate terminal, start outbox-relay, notification-worker, and webhook-worker
npm run dev --workspace=@repo/workers
```

**Docker Compose:** `docker compose up --build -d` starts `postgres`, `redis`, `user-app`, `bank-app`, `merchant-app`, and `workers` using `.env`.

**Tests & Verification:** [tests/test-db-guard.ts](tests/test-db-guard.ts) blocks execution against non-local databases (`TEST_DATABASE_URL` or `DATABASE_URL` must point to `localhost`, `127.0.0.1`, or a CI container).

```bash
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/paypulse?sslmode=disable&connection_limit=50&pool_timeout=30&connect_timeout=30" npm test
npm run check-types
npm run lint
```

**Demo Accounts (`demo123`):** Consumer `9876543210` (primary, ₹18,500 wallet / ₹50,000 HDFC) and `8765432109` (peer); Merchant `merchant@paypulse.demo` (Apex Electronics, ₹25,000).

---

## Environment Variables

| Variable | Purpose | Status |
| :--- | :--- | :--- |
| `DATABASE_URL` | Primary PostgreSQL connection string | Required |
| `DIRECT_URL` | Non-pooled PostgreSQL URL for Prisma migrations | Required |
| `TEST_DATABASE_URL` | Local/CI Postgres URL enforced by test guard | Required for tests |
| `NEXTAUTH_SECRET` | JWT signing secret for user & merchant NextAuth sessions | Required |
| `NEXTAUTH_URL` | Canonical origin per Next.js app (`http://localhost:3000` / `3002`) | Required (prod/per-app) |
| `REDIS_URL` | TCP Redis URL for BullMQ queues & workers | Required for workers |
| `BANK_WEBHOOK_SECRET` | Shared secret sent in `x-webhook-secret` header | Required for webhooks |
| `USER_APP_WEBHOOK_URL` | On-ramp settlement callback URL (`http://localhost:3000/api/webhook`) | Required for workers |
| `USER_APP_OFFRAMP_WEBHOOK_URL` | Off-ramp confirmation URL (`http://localhost:3000/api/offramp-webhook`) | Required for bank-app |
| `BANK_APP_URL` | Server-side bank gateway URL (`http://localhost:3001`) | Optional in dev |
| `NEXT_PUBLIC_USER_APP_URL` | Public `user-app` URL for redirects & QR checkout links | Optional in dev |
| `NEXT_PUBLIC_MERCHANT_APP_URL` | Public `merchant-app` URL for portal links | Optional in dev |

---

## License

No repository-wide `LICENSE` file is currently present in the root directory. Individual workspace packages declare `ISC` (`packages/db/package.json`) and `MIT` (`packages/typescript-config/package.json`); add a root `LICENSE` file if a uniform monorepo license is intended.
