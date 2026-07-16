# Implementation Roadmap

Incremental, dependency-ordered steps to build the backend described in `PLAN.md` and the
`.claude/rules/*` files. Principles:

- **Small steps.** Each checkbox is roughly one PR / commit.
- **Always green.** Every step ends with `pnpm compile`, `pnpm lint`, `pnpm test` passing.
- **Bottom-up, but prove the stack early.** Foundations first, then a thin vertical read slice
  (Phase 4) to exercise pool → repo → service → api before fanning out.
- **Auth is layered on after core CRUD works** (it's additive middleware), so the domain can be
  curl-tested openly first.
- Rules are the source of truth for shapes/SQL/contracts — this file only orders the work.

> **Pre-flight (do now, out of band):** the live Neon `DATABASE_URL` is in git history
> (`bcd793a`) — rotate it before using it anywhere real. Use a throwaway Neon dev branch for
> local work. (See the ⚠️ note in `PLAN.md` → Configuration.)

---

## Phase 0 — Scaffolding ✅

Goal: an empty project that compiles, lints, and tests.

- [x] `package.json` + pnpm config (`minimumReleaseAge: 7 days`), scripts: `dev`, `build`,
      `compile`, `lint`, `test`, `migrate`, `seed`, `create-staff`
- [x] `tsconfig.json` (strict) + `tsconfig.build.json`, `vitest.config.ts`, linter config
- [x] Confirm `.gitignore` / `.env.example` (already present)
- [x] **Green gate:** `pnpm compile && pnpm lint && pnpm test` pass on an empty tree.

> **Toolchain notes (decisions made during Phase 0):**
>
> - **pnpm pinned to `11.13.1`** via `packageManager` + corepack — the repo's `pnpm` (10.10)
>   predates `minimumReleaseAge` support. Run pnpm through corepack (`corepack enable`).
> - **`minimumReleaseAge`** lives in `pnpm-workspace.yaml` as `10080` (minutes = 7 days), with
>   `allowBuilds: { esbuild: true }` (pnpm 11 blocks build scripts by default).
> - **TypeScript pinned to `~6.0` (6.0.3), not 7.** `typescript@latest` is the native port
>   (7.0.2), which `typescript-eslint@8.63` doesn't support (peer `>=4.8.4 <6.1.0`; lint
>   crashes). 6.0.x is the last JS-based `tsc` line and the newest the linter accepts. `~6.0`
>   caps at `<6.1.0` to match that peer ceiling — bump to 6.1/7 only when the linter widens its
>   range.
> - Node loaded via `nvm use 24` (Node 24.18).

## Phase 1 — Pure foundations (no HTTP, no DB) ✅

Goal: unit-tested building blocks everything else imports.

- [x] `src/config/env.ts` — `parseEnv(src)` + validated singleton; reject bad `APP_TIMEZONE` (+ tests)
- [x] `src/errors.ts` — `AppError` hierarchy (Validation/Unauthorized/NotFound/Conflict/
      TooManyRequests) + `translatePgError` (+ tests)
- [x] `src/validation.ts` — `isEmail`, `isIsoDate`, date-range, `isValidPassword` (≥12) (+ tests)
- [x] `src/db/pool.ts` — `pg` Pool (modest max), DATE(1082)→string parser, int8→Number cast
- [x] **Green gate:** unit tests for all pure functions (49 tests, 3 files).

## Phase 2 — Schema & migrations ✅

Goal: a migrated dev database matching `data-model.md`.

- [x] `migrations/001_init.sql` — booking schema (verbatim mirror of the data-model DDL, named FKs)
- [x] `migrations/002_desks.sql` — 20 desks (`ON CONFLICT (number) DO NOTHING`)
- [x] `migrations/003_users.sql` — `users` table
- [x] `scripts/migrate.ts` — advisory lock, `schema_migrations`, per-file checksum, fail-loud on
      drift (+ tests for ordering/checksum)
- [x] **Green gate:** `pnpm migrate` against a Neon dev branch; all five tables + constraints exist.

## Phase 3 — Domain models ✅

Goal: shared types (`models/*.ts`) so layers above are typed.

- [x] `models/{customer,reservation,desk,user}.ts` — exact shapes from `domain-model.md`
      (`Customer`/`Draft`/`Patch`/`Page`, `Reservation`/`Draft`/`Patch`, `Desk`, `Overview`,
      `User`/`UserAuthRecord`/`UserDraft`)
- [x] **Green gate:** `pnpm compile` clean.

## Phase 4 — First vertical slice: the board (read-only) ✅

Goal: prove pool → repo(`json_agg`) → service → api → wire end-to-end.

- [x] `src/app.ts` skeleton — Hono, `hono/logger`, `bodyLimit`, CORS, `/health` (`SELECT 1`),
      `onError` (AppError→JSON, unknown→generic 500 + log)
- [x] `src/index.ts` — load/validate env, `serve()`, SIGTERM/SIGINT → close + `pool.end()`
- [x] `repositories/desks.ts` — `listDesks(opts?)` + `listUnassignedReservations()`
      (nested `json_agg` with the `FILTER … '[]'` guard) (+ tests)
- [x] `services/desks.ts` — `getOverview`, `getDesk` (date validation, empty→NotFound) (+ tests)
- [x] `api/desks.ts` + `api/index.ts` router mount — `GET /api/desks`, `GET /api/desks/:deskNumber`
- [x] **Green gate:** `pnpm dev` + curl `GET /api/desks` returns the board (20 desks,
      `reservations: []` not `[null]`); unknown desk → 404; bad param/date → 400.

## Phase 5 — Customers ✅

- [x] `repositories/customers.ts` — paginated `listCustomers` (`COUNT(*) OVER()`, ILIKE escaper),
      `insertCustomer`, `updateCustomer` (+ tests)
- [x] `services/customers.ts` — list (trim/clamp paging), create, update (23505→Conflict) (+ tests)
- [x] `api/customers.ts` — `GET` (search + limit/offset envelope), `POST`, `PATCH`
- [x] **Green gate:** curl create/list/search/paginate/update; duplicate email → 409; `?limit=-1` → 400.

## Phase 6 — Reservations ✅

- [x] `repositories/reservations.ts` — `createReservation` (CTE), `updateReservation` (flag-driven
      CTE), `deleteReservation` (+ tests)
- [x] `services/reservations.ts` — create/update/delete + `translatePgError` (+ tests)
- [x] `api/reservations.ts` — `POST`, `PATCH`, `DELETE`
- [x] **Green gate:** curl overlap → 409; unknown desk/customer → 400; dup `customerIds` → still 201
      (deduped); unassign (`deskNumber:null`); delete then delete → 200 then 404.

> **CTE note (customer-set replace):** the original `repository-layer.md` sketch deleted _all_
> join rows then re-inserted the new set; because data-modifying CTEs can't see each other's
> effects, that trips the join PK (`23505`) when the new set overlaps the old. `updateReservation`
> instead has `del` remove only ids **not** in the new set (`customer_id <> ALL($ids)`) and `ins`
> use `ON CONFLICT (reservation_id, customer_id) DO NOTHING` — still one static statement; the
> `[1] → [1,3]` overlap case returns `200` with both customers attached. **`repository-layer.md`
> has been updated to match** (this is now the documented approach, not a deviation).

## Phase 7 — Authentication ✅

Goal: guard `/api/*`, issue/verify Bearer JWTs, provision accounts.

- [x] `src/auth/password.ts` — Argon2id hash/verify (+ tests)
- [x] `src/auth/jwt.ts` — sign/verify, **pin `HS256`** (+ tests: expiry, bad sig, wrong alg, ver)
- [x] `repositories/users.ts` — find by email/id, insert, `bumpTokenVersion`,
      `updateUserPassword`, `setUserDisabled` (+ tests)
- [x] `services/auth.ts` — `login` (constant-time dummy verify), `authenticate`, `logout` (+ tests)
- [x] `services/users.ts` — `createUser`, `resetPassword`, `setDisabled` (+ tests)
- [x] `api/auth.ts` — `POST /login` (+ per-IP & per-email rate limit → 429), `GET /me`, `POST /logout`
- [x] `requireAuth` middleware; mount on `/api/*` except `POST /api/auth/login`
- [x] `scripts/create-staff.ts` — hidden interactive password prompt (add/reset/disable/enable)
- [x] **Green gate:** unauth `/api/*` → 401; login → token; `/me` with token → 200; logout invalidates
      old token; wrong creds → generic 401; brute-force → 429.

> **`@node-rs/argon2` `Algorithm` enum** is an _ambient const enum_, unusable under
> `verbatimModuleSyntax`. `password.ts` omits the option and relies on the library default
> (Argon2id — verified by the `$argon2id$` hash prefix in tests).
> **`create-staff` piped input:** the hidden prompt uses TTY raw-mode masking; when stdin is not a
> TTY it reads all of stdin once and serves lines in order (a per-prompt readline interface raced
> on the piped stream).

## Phase 8 — Dev seed & API doc ✅

- [x] `scripts/seed.ts` — idempotent demo customers/reservations (+ one demo staff login); dev only
- [x] `GET /doc` — OpenAPI JSON from the route schemas, **dev-only** (off when `NODE_ENV=production`)
- [x] **Green gate:** `pnpm seed` twice is idempotent (reservations stayed at 5); `/doc` 200 in dev
      with all `/api/*` paths, 404 in prod mode (`/health` still 200).

> **Seed idempotency:** customers/users use `ON CONFLICT (email) DO NOTHING`; reservations use
> fixed uuids + `INSERT … SELECT … WHERE NOT EXISTS` (an `ON CONFLICT (id)` would still trip the
> desk-overlap exclusion constraint `23P01` on re-insert). Guarded against `NODE_ENV=production`.
> **`/doc`:** `OpenAPIHono.doc()` on the root app collects the nested sub-router routes through the
> two-level `route()` mounting, so the document lists all eight `/api/*` operations with the prefix.

## Phase 9 — CI ✅ (file done; PR run pending a push)

- [x] `.github/workflows/ci.yml` — pnpm (`pnpm/action-setup@v6`, version from `packageManager`) +
      Node 24 via `actions/setup-node@v7` (with pnpm cache), `actions/checkout@v7`,
      `install --frozen-lockfile`, `compile`, `lint`, `test` (unit-only for now). Triggers on push
      to `master` and all PRs. (Action majors verified latest as of 2026-07.)
- [~] **Green gate:** CI green on a PR — validated locally to the extent possible (valid YAML;
  frozen install in sync; `compile`/`lint`/`test` (157) all pass with DB/JWT env vars unset,
  confirming no `.env` dependency). The actual GitHub Actions run is **deferred**: the user
  opted to keep all Phase 1–8 work uncommitted and handle git/push themselves.

## Phase 10 — Deployment ✅ (artifacts done; live deploy pending user)

- [x] `render.yaml` Blueprint: web service, `runtime: node`, build
      `corepack enable && pnpm install --frozen-lockfile && pnpm build`, start
      `node dist/src/index.js`, `healthCheckPath: /health`, `preDeployCommand: pnpm migrate`.
      `.node-version` pins Node 24.
- [x] Platform env vars declared: `NODE_ENV=production`, `DATABASE_URL` (rotated, dashboard
      secret), `CORS_ORIGIN` (dashboard secret), `JWT_SECRET` (`generateValue: true` — fresh),
      `JWT_EXPIRES_IN`, `APP_TIMEZONE`; `PORT` is Render-injected and read by `env.ts`.
- [x] Release step documented in `DEPLOY.md`: `pnpm migrate` (via `preDeployCommand`, or a manual
      one-off shell on the free tier) then `pnpm create-staff` per operator.
- [x] **Green gate (verified locally against the built `dist/`):** `pnpm build` clean; booting
      `node dist/src/index.js` with `NODE_ENV=production` → `/health` 200, `/doc` 404, demo-staff
      login issues a token, authed `GET /api/desks` returns the board (2 seeded desks occupied).
- [~] The actual Render deploy + prod smoke test is **deferred** to the user (needs their Render
  account and a rotated Neon `DATABASE_URL`). Runbook + smoke-test commands are in `DEPLOY.md`.

## Phase 11 — Integration test tier ✅ (suite written + CI-wired; run pending a real Postgres)

Goal: the real-Postgres safety net for the SQL-heavy layer.

- [x] Vitest integration specs (`test/integration/api.test.ts`) gated on `TEST_DATABASE_URL`
      (`setup.ts` mirrors it into `DATABASE_URL` so the dev DB is never touched). Via `app.request`
      end-to-end against a real DB: auth flow (unauth→401, login, `/me`, logout revokes,
      disabled→401), `[]`-not-`[null]` board nesting, exclusion overlap → 409, unknown desk/customer
      → 400, `end<start` DB CHECK (23514) → 400 on a partial patch, `customerIds` dedupe, unassign.
- [x] Separate `vitest.integration.config.ts` (+ `pnpm test:integration`); `tsconfig` includes
      `test/` for type-checking. Migrations run once in `beforeAll`; `TRUNCATE … RESTART IDENTITY`
      per test.
- [x] Added the `integration` job to CI — `postgres:17` service container (ships `btree_gist` +
      `pgcrypto`), `TEST_DATABASE_URL` pointed at it, runs `pnpm test:integration`.
- [x] **Green gate:** ran **10/10 green against a real Postgres** (Docker `postgres:17` on
      `localhost:5433`). Unit `pnpm test` (161) does not run the integration specs; with no
      `TEST_DATABASE_URL` the suite **skips cleanly** (10 skipped); `compile`/`lint` clean; CI YAML
      valid (2 jobs). Will also run in CI against the service container.

> **Bug caught by the integration run:** `getClientIp` called `getConnInfo(c)`, which throws
> (`Cannot read properties of undefined`) under an in-process `app.request` (no Node socket) —
> that 500'd `POST /api/auth/login` whenever `X-Forwarded-For` was absent. Fixed to fall back to
> `'unknown'` (try/catch) so the rate limiter degrades instead of crashing login; covered by new
> `client-ip.test.ts` (4 unit tests). This is exactly the kind of SQL/wiring defect the mocked
> unit tier can't surface.

## Phase 12 — Frontend wiring (out of scope here; final milestone)

- [ ] Point the SPA at the API (dev proxy / typed client from `/doc`); replace in-memory seed
- **Green gate:** prototype loads desks and can create/assign/cancel reservations end-to-end.

---

### Suggested sequencing notes

- Phases 0–4 are strictly sequential (each depends on the prior). 5 and 6 can be done in either
  order once 4 lands; 6 is the richer test of the DB constraints.
- Phase 7 (auth) is independent of 5/6 except for the final "mount `requireAuth` on `/api/*`"
  step — do that last in the phase so earlier endpoints stay curl-testable while you build.
- Phase 11 is the biggest deferred item; pull it earlier if repo bugs start slipping through the
  mocked-pool unit tests (they can't validate `json_agg`/CTE/constraint behaviour).
