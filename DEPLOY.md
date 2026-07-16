# Deployment

The API deploys as a standalone Node web service on **Render** (or any equivalent Node host),
backed by **Neon** Postgres. `render.yaml` is a Render Blueprint that declares the service; the
steps below are the full runbook.

## Prerequisites

- A Neon project with a **pooled** connection string (`?sslmode=require`).
- The deployed SPA origin(s) for CORS.
- Node 24 (pinned via `.node-version`; pnpm via the `packageManager` field + corepack).

## One-time setup (Render Blueprint)

1. **Rotate secrets first.** The original `DATABASE_URL` was once committed to git history, so
   rotate it in Neon before using it anywhere. `JWT_SECRET` is generated fresh by Render
   (`generateValue: true`) — never reuse an old signing key.
2. In Render: **New → Blueprint**, point it at this repo. Render reads `render.yaml`.
3. Set the two dashboard-only secrets (declared `sync: false`):
   - `DATABASE_URL` — the rotated Neon pooled string.
   - `CORS_ORIGIN` — the deployed SPA origin (comma-separated for multiple).
4. Deploy. The pipeline is:
   - **Build:** `corepack enable && pnpm install --frozen-lockfile && pnpm build` (→ `dist/`).
   - **Pre-deploy:** `pnpm migrate` — applies `migrations/*.sql` (incl. the 20 reference desks
     and the `users` table) against the live DB before the new version serves. _(Render runs
     `preDeployCommand` only on paid plans; on the free plan, run `pnpm migrate` once from a
     one-off shell instead — see below.)_
   - **Start:** `node dist/src/index.js`. Render injects `PORT`; the app reads it.
   - **Health check:** `GET /health` (`SELECT 1`).

## Provision staff accounts

There is no public signup. After the first deploy, create each operator from a Render shell
(**Service → Shell**) — the password is read from a hidden prompt, never a flag:

```
pnpm create-staff add --name "Jane Operator" --email jane@company.com
```

`create-staff` also does `reset-password`, `disable`, and `enable` (by `--email` or `--id`).

## Environment variables

| Var              | Source           | Notes                                            |
| ---------------- | ---------------- | ------------------------------------------------ |
| `NODE_ENV`       | `render.yaml`    | `production` — also disables `GET /doc`          |
| `DATABASE_URL`   | dashboard secret | Neon **pooled**, `?sslmode=require`, **rotated** |
| `CORS_ORIGIN`    | dashboard secret | deployed SPA origin(s), comma-separated          |
| `JWT_SECRET`     | Render-generated | fresh/strong; never a value from git history     |
| `JWT_EXPIRES_IN` | `render.yaml`    | token lifetime, default `12h`                    |
| `APP_TIMEZONE`   | `render.yaml`    | IANA zone for the space-local "today"            |
| `PORT`           | Render-injected  | the app listens on it automatically              |

Bearer tokens (not cookies) mean CORS needs no credentials — just the `CORS_ORIGIN` allowlist and
the `Authorization` header (both configured in `app.ts`).

## Free-tier alternative to `preDeployCommand`

If the service is on Render's free plan (no `preDeployCommand`), remove that line from
`render.yaml` and run migrations once from a one-off shell after each schema change:

```
pnpm migrate
```

Migrations are idempotent and checksum-guarded, so re-running is safe.

## Post-deploy smoke test

```
curl https://<service>.onrender.com/health                 # {"status":"ok"}
curl -X POST https://<service>.onrender.com/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"jane@company.com","password":"…"}'          # {token,user}
curl https://<service>.onrender.com/api/desks \
  -H "Authorization: Bearer <token>"                        # the board
```

## Graceful shutdown

`src/index.ts` handles `SIGTERM`/`SIGINT` by closing the HTTP server and calling `pool.end()`, so
Render rolling deploys drain in-flight requests and release DB connections cleanly.
