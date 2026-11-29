# PayPulse

> [!IMPORTANT]
> ### SIMULATOR ENVIRONMENT — NO REAL MONEY INVOLVED
> **PayPulse is a full-stack payments systems simulator and educational fintech prototype.**
> All digital wallets, rupee balances (`₹`, stored as whole-rupee integers), transaction records, bank accounts, and merchant settlements are **virtual mock representations** for architecture exploration and testing.
> - **Zero real financial institutions** or actual payment gateways are connected.
> - **Zero real money** is debited, transferred, or credited.
> - **No real credit/debit cards or banking credentials** should ever be entered into the system.

PayPulse is a full-stack digital payments monorepo (Turborepo, Next.js, TypeScript, Prisma/PostgreSQL, Redis/BullMQ) modeling consumer wallets, peer-to-peer transfers, simulated external banking gateways, merchant dynamic QR checkout, and asynchronous outbox/worker settlement.

**Repository:** [https://github.com/Darshit9696/PaytmAdvanced](https://github.com/Darshit9696/PaytmAdvanced)

---

## Demo Accounts (Pre-Seeded)

Pre-seeded accounts are included for local exploration (`npm run db:seed`), and both login portals provide one-click demo credential autofill.

### Consumer Wallet App (`http://localhost:3000/login`)

| User Name | Mobile Number | Password | Starting Wallet | Linked Bank Account |
| :--- | :--- | :--- | :--- | :--- |
| **Aryan Patel** *(Primary)* | `9876543210` | `demo123` | **₹18,500** | HDFC (`ACC123456789012`, ₹50,000) |
| **Neha Sharma** *(Peer)* | `8765432109` | `demo123` | **₹12,400** | ICICI (`ACC987654321098`, ₹40,000) |
| **Rahul Verma** *(Peer)* | `7654321098` | `demo123` | **₹8,500** | SBI (`ACC112233445566`, ₹30,000) |
| **Priya Mehta** *(Peer)* | `6543210987` | `demo123` | **₹9,500** | Axis (`ACC445566778899`, ₹25,000) |

### Merchant Business Portal (`http://localhost:3002/login`)

| Business Name | Owner Name | Email | Password | Starting Balance |
| :--- | :--- | :--- | :--- | :--- |
| **Apex Electronics & Retail** | Rajesh Keshwala | `merchant@paypulse.demo` | `demo123` | **₹25,000** |
| **Campus Cafe & Lounge** | Priya Mehta | `cafe@paypulse.demo` | `demo123` | **₹15,000** |

```bash
npm run db:seed
```

---

## Architecture

```mermaid
flowchart TD
    subgraph Apps["Applications (apps/)"]
        UserApp["user-app (:3000)<br/>Wallet, P2P Transfers, QR Pay, Analytics"]
        BankApp["bank-app (:3001)<br/>Simulated NetBanking Gateway"]
        MerchantApp["merchant-app (:3002)<br/>Merchant Portal, Dynamic QR, Revenue Charts"]
        Workers["workers<br/>Outbox Relay, Notification Worker, Webhook Worker"]
        DocsApp["docs (:3003)<br/>Monorepo Documentation"]
    end

    subgraph Packages["Shared Packages (packages/)"]
        RepoDB["@repo/db<br/>Prisma Schema, Migrations, Client, Transfer Engine"]
        RepoQueue["@repo/queue<br/>IORedis Connection & BullMQ Queues"]
        RepoUI["@repo/ui<br/>Shared UI Components"]
        RepoStore["@repo/store<br/>Shared Zustand Package (unused)"]
    end

    subgraph Infra["Backing Infrastructure"]
        Postgres[("PostgreSQL 16<br/>Wallets, Transactions, OutBox")]
        Redis[("Redis 7<br/>BullMQ Queues & Retries")]
    end

    UserApp --> RepoDB
    BankApp --> RepoDB
    MerchantApp --> RepoDB
    Workers --> RepoDB
    Workers --> RepoQueue
    RepoDB --> Postgres
    RepoQueue --> Redis

    UserApp -- "1. Token redirect (/pay)" --> BankApp
    BankApp -- "2. ONRAMP_SETTLED via OutBox" --> Postgres
    Workers -- "3. Webhook POST (/api/webhook)" --> UserApp
    BankApp -- "Off-ramp confirmation (/api/offramp-webhook)" --> UserApp
    MerchantApp -- "QR URL (transactionId)" --> UserApp
```

---

## Core Payment Flows

### 1. Peer-to-Peer (P2P) Transfer (Idempotency + Outbox)

Implemented in [packages/db/src/transfer.ts](packages/db/src/transfer.ts) and [apps/user-app/app/api/transfer/route.ts](apps/user-app/app/api/transfer/route.ts).

```text
Client
  -> POST /api/transfer (Idempotency-Key header + Zod-validated body)
  -> performTransfer():
       1. Fast-path lookup on (senderId, idempotencyKey)
       2. prisma.$transaction (maxWait: 10s, timeout: 15s):
            - Lock/update wallets in ascending userId order (sId < rId) to prevent deadlocks
            - Conditional sender debit: balance >= amount
            - Receiver wallet increment
            - Insert Transaction row (unique on [senderId, idempotencyKey])
            - Insert OutBox row (type: "TRANSFER_COMPLETED")
       3. Catch P2002 race on concurrent identical Idempotency-Key retries and return the committed Transaction
  -> apps/workers/src/outbox-relay.ts publishes TRANSFER_COMPLETED -> notificationQueue
  -> apps/workers/src/notification-worker.ts inserts TRANSFER_SENT and TRANSFER_RECEIVED notifications
```

### 2. Bank On-Ramp (Transactional Outbox + BullMQ Webhook Worker)

Implemented in [apps/user-app/app/api/onramp/route.ts](apps/user-app/app/api/onramp/route.ts), [apps/bank-app/lib/bank-pay.ts](apps/bank-app/lib/bank-pay.ts), [apps/workers/src/outbox-relay.ts](apps/workers/src/outbox-relay.ts), [apps/workers/src/webhook-worker.ts](apps/workers/src/webhook-worker.ts), and [apps/user-app/lib/onramp-webhook.ts](apps/user-app/lib/onramp-webhook.ts).

```text
User initiates deposit
  -> POST user-app /api/onramp (Zod-validated positive integer amount)
  -> Insert OnRampTransaction (status: "Processing") -> redirect to bank-app /pay?token=...
User authorizes at bank gateway
  -> POST bank-app /api/pay -> processBankOnrampPayment(token):
       - If sufficient bank balance:
           prisma.$transaction:
             ├── Claim Processing -> Success (updateMany)
             ├── Conditional BankAccount decrement (balance >= amount)
             └── Insert OutBox row (type: "ONRAMP_SETTLED", payload: { token })
       - If insufficient bank balance:
           Transition Processing -> Failure and create PAYMENT_FAILED Notification
           (Only Processing -> Success or Processing -> Failure transitions are allowed)
Outbox & BullMQ delivery
  -> outbox-relay.ts polls unpublished OutBox rows every 2s
  -> Routes ONRAMP_SETTLED -> webhookQueue (job name "onramp-webhook", jobId = event.id)
  -> webhook-worker.ts POSTs { token } with x-webhook-secret header to USER_APP_WEBHOOK_URL
       - Non-2xx throws so BullMQ retries (5 attempts, exponential backoff starting at 2s)
       - Failed jobs are retained in Redis (removeOnFail: false)
  -> POST user-app /api/webhook -> settleOnrampWebhook(token):
       - Verifies x-webhook-secret via timingSafeEqual
       - Guards wallet credit in prisma.$transaction with unique Notification(eventId, userId)
```

### 3. Bank Off-Ramp (Withdrawal)

Implemented in [apps/user-app/app/api/off-ramp/route.ts](apps/user-app/app/api/off-ramp/route.ts), [apps/bank-app/app/api/payout/route.ts](apps/bank-app/app/api/payout/route.ts), and [apps/user-app/app/api/offramp-webhook/route.ts](apps/user-app/app/api/offramp-webhook/route.ts).

- `POST /api/off-ramp` validates the request with Zod and creates a `Processing` `OffRampTransaction`.
- `POST bank-app /api/payout` atomically decrements `Wallet` (`balance >= amount`), increments `BankAccount`, and transitions `Processing -> Success` inside one `prisma.$transaction`, then sends a confirmation POST to `/api/offramp-webhook` (read-only status verification).

### 4. Merchant QR Checkout (Claim-First Race Protection)

Implemented in [apps/merchant-app/app/api/merchant/transaction/route.ts](apps/merchant-app/app/api/merchant/transaction/route.ts) and [apps/user-app/lib/checkout.ts](apps/user-app/lib/checkout.ts).

```text
Merchant creates charge request
  -> POST merchant-app /api/merchant/transaction (requires MERCHANT session + Zod validation)
  -> Creates MerchantTransaction (status: PENDING) -> renders checkout QR URL
Customer scans/uploads QR and authorizes
  -> POST user-app /api/payment (Zod-validated) -> executeMerchantCheckout():
       prisma.$transaction:
         1. FIRST claim MerchantTransaction: updateMany({ where: { transactionId, status: "PENDING" }, data: { status: "SUCCESS", customerId } })
            (throws if count !== 1 so parallel requests cannot double-charge)
         2. Conditional user Wallet debit: updateMany({ where: { userId, balance: { gte: amount } }, data: { balance: { decrement: amount } } })
         3. Increment Merchant balance
         4. Create corresponding Transaction passbook entry
```

---

## Workers

Background processing lives in `apps/workers` (`@repo/workers`) and uses BullMQ queues defined in [packages/queue/src/queues.ts](packages/queue/src/queues.ts) (`attempts: 5`, exponential backoff `2000ms`, `removeOnComplete: 1000`, `removeOnFail: false`).

- `apps/workers/src/outbox-relay.ts`: Polls `outbox_events` (`publishedAt IS NULL`) every 2s and routes `TRANSFER_COMPLETED` to `notificationQueue` and `ONRAMP_SETTLED` to `webhookQueue` (`jobId = event.id`).
- `apps/workers/src/notification-worker.ts`: Consumes `"notifications"` jobs and inserts `TRANSFER_SENT` / `TRANSFER_RECEIVED` rows (`skipDuplicates: true`).
- `apps/workers/src/webhook-worker.ts`: Consumes `"webhooks"` jobs and POSTs `{ token }` to `USER_APP_WEBHOOK_URL` with `x-webhook-secret`.
- `apps/workers/src/index.ts`: Starts all three workers in a single process.

Run workers locally:

```bash
# Run all workers together (loads ../../.env)
npm run dev --workspace=@repo/workers

# Or run individual processes
npm run relay --workspace=@repo/workers
npm run worker --workspace=@repo/workers

# Production entrypoint (expects env vars in environment)
npm run start --workspace=@repo/workers
```

---

## Validation & Engineering Practices

- **Zod Request Validation**: Shared schemas in [apps/user-app/lib/schemas.ts](apps/user-app/lib/schemas.ts) and [apps/merchant-app/lib/schemas.ts](apps/merchant-app/lib/schemas.ts) enforce whole-rupee positive integers (`1` to `1,000,000`) and string length bounds on `/api/transfer`, `/api/onramp`, `/api/off-ramp`, `/api/payment`, `/api/signup` (user and merchant), and `/api/merchant/transaction`, returning HTTP `400` on invalid input.
- **Role & Session Separation**: User sessions (`USER`) and merchant sessions (`MERCHANT`) use separate cookies (`next-auth.user-session-token` and `next-auth.merchant-session-token`). `/api/merchant/transaction` rejects unauthenticated (`401`) and non-merchant (`403`) requests.
- **Whole-Rupee Integer Accounting**: All stored balances and transaction amounts are whole-rupee integers (`Int`).

---

## Tests & Load Benchmark

### Automated Test Suite

The test runner ([tests/run-all.ts](tests/run-all.ts)) executes all `*.test.ts` files in `tests/`:

1. [tests/concurrency.test.ts](tests/concurrency.test.ts): Tests 10 parallel transfers sharing one `Idempotency-Key` (asserting 1 DB row and 1 debit/credit) and 200 concurrent alternating transfers between 2 wallets (asserting zero balance drift, non-negative balances, and only `"Insufficient balance"` rejections allowed).
2. [tests/checkout-race.test.ts](tests/checkout-race.test.ts): Fires 10 parallel merchant checkouts against one `PENDING` `MerchantTransaction`, asserting exactly 1 succeeds, user wallet decreases once, merchant balance increases once, and 1 `Transaction` row exists.
3. [tests/onramp-retry.test.ts](tests/onramp-retry.test.ts): Verifies `Processing -> Failure` + `PAYMENT_FAILED` notification on insufficient bank balance, plus end-to-end `OutBox` -> `outbox-relay` -> BullMQ `webhookQueue` -> `webhook-worker` retry behavior where the webhook endpoint returns HTTP 500 for the first 2 attempts and succeeds on attempt 3, crediting the wallet once.

> [!CAUTION]
> **Remote Database Guard**: [tests/test-db-guard.ts](tests/test-db-guard.ts) refuses to run tests or load scripts against remote databases (such as Neon). Set `TEST_DATABASE_URL` (or `DATABASE_URL`) to a `localhost`, `127.0.0.1`, or CI service container Postgres instance before running tests.

```bash
# Example using local Postgres (with explicit pool and connect timeout settings for concurrency tests)
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/paypulse?sslmode=disable&connection_limit=50&pool_timeout=30&connect_timeout=30" npm test

# Run an individual test file
npx tsx tests/checkout-race.test.ts
npx tsx tests/onramp-retry.test.ts
```

### Observed Transfer Load & Concurrency Numbers

Measured with [scripts/load-transfers.ts](scripts/load-transfers.ts) and [tests/concurrency.test.ts](tests/concurrency.test.ts) using `packages/db/src/transfer.ts` (`maxWait: 10000`, `timeout: 15000`).

#### 1. Local Windows PostgreSQL 18.3 (`127.0.0.1:5433`, `connection_limit=50&pool_timeout=30&connect_timeout=30`)

| Workload | Succeeded | Failed | Latency (p50 / p95 / p99) | Wall Time | Wallet Drift |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `load-transfers.ts` — 200 concurrent, 2 wallets | `178 / 200` | `22 / 200` (`[P2028]` unable to start tx within 10s) | `302.2 / 10056.5 / 10057.0 ms` | `10058.1 ms` | `₹0` |
| `load-transfers.ts` — 200 concurrent, 20 wallets | `184 / 200` | `16 / 200` (`[P2028]` unable to start tx within 10s) | `234.9 / 10081.2 / 10082.7 ms` | `10085.4 ms` | `₹0` |
| `concurrency.test.ts` — 200 concurrent, 2 wallets | `187 / 200` | `13 / 200` (`Transaction API error: Unable to start a transaction in the given time.`) | — | — | `₹0` (test fails per strict assertion) |

*Note on local `P2028`*: Setting `connect_timeout=30` eliminated all `P1001` connect errors (`35/200 -> 0/200`), and `p50` dropped to `234.9–302.2 ms`. However, firing 200 simultaneous interactive `$transaction` calls from a cold 50-connection pool on Windows PostgreSQL 18 still leaves `13–22` queued callers exceeding `maxWait: 10000` ms (`p95/p99 ~10.06–10.08 s`).

#### 2. Remote / Free-Tier Neon WAN (`ap-southeast-1`, `connection_limit=20&pool_timeout=180`)

| Workload | Succeeded | Failed | Latency (p50 / p95 / p99) | Wall Time | Wallet Drift |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `load-transfers.ts` — 200 concurrent, 2 wallets | `27 / 200` | `173 / 200` (`166x P2028` unable to start tx within 10s, `7x P2028` tx closed > 15s) | `10233.1 / 15933.7 / 16992.1 ms` | `16994.9 ms` | `₹0` |
| `load-transfers.ts` — 200 concurrent, 20 wallets | `73 / 200` | `127 / 200` (`127x P2028` unable to start tx within 10s) | `10381.3 / 11073.7 / 12966.0 ms` | `13668.8 ms` | `₹0` |

*Explanation of remote/free-tier Neon `P2028`*: Each interactive `$transaction` performs multiple sequential query round-trips over WAN latency to `ap-southeast-1` while `.env` caps `connection_limit=20`. Under 200 simultaneous requests, queued callers hit `maxWait: 10000` (`Unable to start a transaction in the given time`), and in the 2-wallet scenario, row-lock serialization on the same 2 wallet rows pushes some in-flight transactions past `timeout: 15000`.

---

## Implementation Status & Roadmap

### Implemented
- [x] Turborepo monorepo (`user-app`, `bank-app`, `merchant-app`, `workers`, `docs`, `@repo/db`, `@repo/queue`, `@repo/ui`)
- [x] Dual-portal NextAuth JWT auth with separate user/merchant cookies and role guards
- [x] P2P transfers with ascending user-ID row-lock ordering (`sId < rId`), conditional debit, `Idempotency-Key` + `P2002` handling, and transactional `OutBox`
- [x] Bank on-ramp settlement via `OutBox` (`ONRAMP_SETTLED`), BullMQ `webhooks` worker with exponential backoff, and idempotent `/api/webhook` (`Notification(eventId, userId)` unique constraint)
- [x] Bank on-ramp `Processing -> Failure` state transition and `PAYMENT_FAILED` notification on insufficient bank balance
- [x] Merchant checkout claim-first concurrency protection (`PENDING -> SUCCESS` before moving funds)
- [x] Zod validation on mutation routes and strict `MERCHANT` session checks on `/api/merchant/transaction`
- [x] Automated tests (`concurrency.test.ts`, `checkout-race.test.ts`, `onramp-retry.test.ts`) + `load-transfers.ts` benchmark script
- [x] GitHub Actions CI workflow (`.github/workflows/ci.yml`) and Docker Compose / multi-stage Dockerfiles

### Not Yet Implemented (Roadmap)
- [ ] **HMAC-SHA256 Webhook Signatures**: Replace shared-secret header with signed payloads and replay-window timestamp validation
- [ ] **Redis-Backed Distributed Rate Limiting**: Share rate-limit counters across instances instead of process-local memory
- [ ] **Dead-Letter Queue (DLQ)**: Route exhausted BullMQ jobs to a dedicated DLQ/alerting pipeline (currently retained in BullMQ's failed set via `removeOnFail: false`)
- [ ] **Shared Zustand Store Adoption (`@repo/store`)**: Package exists but UI pages currently fetch directly via route handlers and server components
- [ ] **Deployed Live Demo**: Hosting and production environment provisioning

---

## Known Limitations

- **In-memory rate limiter**: `lib/rate-limit.ts` in each app tracks sliding windows in a process-local `Map`, so limits are per-instance and reset on server restart.
- **Shared-secret webhooks (not HMAC)**: Webhook authentication uses a static `x-webhook-secret` header compared with `timingSafeEqual` rather than per-request HMAC-SHA256 signatures and timestamps.
- **Single outbox relay poller**: `apps/workers/src/outbox-relay.ts` polls `outbox_events` every 2s without distributed locking (`FOR UPDATE SKIP LOCKED`), so only one relay instance should run at a time.
- **No dead-letter queue**: BullMQ retains failed jobs (`removeOnFail: false`) after 5 attempts; there is no automated DLQ consumer or replay UI.
- **High-burst interactive transaction queueing**: Under 200 simultaneous cold requests, ~7–11% of queued transactions exceed `maxWait: 10000` ms (`P2028`) on local Windows PostgreSQL 18 (`connection_limit=50&pool_timeout=30&connect_timeout=30`), and WAN latency + `connection_limit=20` triggers `P2028` timeouts on remote free-tier Neon.

---

## Getting Started

### Prerequisites

- Node.js `>= 20` (CI uses Node 20)
- npm `10.9.2`
- PostgreSQL 16 and Redis 7 (local or via Docker)

### Local Setup (Without Docker)

```bash
npm install
cp .env.example .env
# Edit .env with your DATABASE_URL, DIRECT_URL, TEST_DATABASE_URL, REDIS_URL, and secrets

npx prisma generate --schema=packages/db/prisma/schema.prisma
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
npm run db:seed

# Start Next.js apps (ports 3000, 3001, 3002, 3003)
npm run dev

# In a separate terminal, start the BullMQ workers & outbox relay
npm run dev --workspace=@repo/workers
```

### Docker Compose Setup

```bash
cp .env.example .env
docker compose up --build -d
# Apply migrations to the containerized Postgres instance:
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
```

| Service | Port | Description |
| :--- | :--- | :--- |
| `user-app` | `3000` | Consumer wallet, P2P transfers, QR scan & pay, analytics |
| `bank-app` | `3001` | Simulated HDFC NetBanking gateway |
| `merchant-app` | `3002` | Merchant dashboard, QR checkout creation, revenue metrics |
| `workers` | — | Outbox relay, notification worker, and webhook worker |
| `postgres` | `5432` | PostgreSQL 16 database |
| `redis` | `6379` | Redis 7 backing BullMQ queues |

---

## Deployment

> *Deployment placeholder:* Production deployment URLs and cloud provider configs are not yet provisioned. When deploying, run `user-app`, `bank-app`, `merchant-app`, and `@repo/workers` against managed PostgreSQL (`DATABASE_URL` + `DIRECT_URL`) and TCP Redis (`REDIS_URL`), with matching `NEXTAUTH_SECRET`, `BANK_WEBHOOK_SECRET`, and internal/public service URLs.

---

## License

This project is licensed under the [ISC License](LICENSE).
