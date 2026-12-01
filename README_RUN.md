# NetAmplify — Local Run Guide

## Prerequisites

- Node.js >= 22.12
- pnpm 10.6.1 (`npm install -g pnpm@10.6.1`)
- PostgreSQL 16+ running on localhost:5432
- Redis 7+ running on localhost:6379

## Setup

```bash
# Clone + install
git clone https://github.com/marshal0004/NetAmplify.git
cd NetAmplify
git checkout phase2-port   # the Phase 2 port branch
pnpm install

# Database
createdb netamplify
pnpm prisma-db-push

# Environment
cp .env.example .env
# Edit .env — set DATABASE_URL, REDIS_URL, JWT_SECRET, TOKEN_ENCRYPTION_KEY
# For Instagram publishing: set STORAGE_PROVIDER=s3 + S3_* (Supabase/B2/R2)
```

## Run (Vite frontend — the working product)

```bash
# Terminal 1: backend
pnpm dev:backend    # http://localhost:3000

# Terminal 2: frontend (Vite)
pnpm dev:frontend   # http://localhost:4200
```

Visit http://localhost:4200 → login → dashboard.

## Run (Next.js app — Phase 2 migration in progress)

```bash
# Terminal 3: Next.js app (stop Vite first — both use port 4200)
cd apps/web
pnpm dev   # http://localhost:4200
```

The Next.js app has: login, signup, placeholder dashboard, Postiz theme tokens, PlatformIcon.
The full Postiz calendar/composer port is in progress (see STATE.json).

## Test accounts

The seed script is TODO (M0 environment bring-up). For now, sign up via the UI.

## Tests

```bash
pnpm test              # full vitest suite (604 tests)
pnpm test:watch        # watch mode
```

## Environment variables (key ones)

| Variable | Required | Purpose |
|---|---|---|
| DATABASE_URL | Yes | PostgreSQL connection string |
| REDIS_URL | Yes | Redis connection string |
| JWT_SECRET | Yes | JWT signing secret |
| TOKEN_ENCRYPTION_KEY | Yes | AES-256-GCM key for OAuth tokens |
| STORAGE_PROVIDER | Yes | `local` or `s3` (for Instagram publishing) |
| S3_ENDPOINT | If s3 | Supabase/B2/R2 S3 endpoint |
| S3_ACCESS_KEY_ID | If s3 | S3 access key |
| S3_SECRET_ACCESS_KEY | If s3 | S3 secret key |
| S3_BUCKET | If s3 | Bucket name (case-sensitive!) |
| S3_PUBLIC_URL | If s3 | Public URL base for the bucket |
| PUBLIC_APP_URL | For OAuth | HTTPS tunnel URL (ngrok/cloudflared) |
| INSTAGRAM_APP_ID | For IG | Meta App ID |
| INSTAGRAM_APP_SECRET | For IG | Meta App Secret |
