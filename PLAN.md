# Backend for the Cowork Desk Manager

## Context

`../prototype` is a **staff-facing React SPA for managing desk reservations** in a 20-desk
coworking space. Today it is frontend-only: all state lives in memory, seeded from
`src/data/seed.ts`. It needs a real backend so reservations persist and double-booking is
prevented atomically (not just in the UI).

This plan builds a **fresh** REST API from scratch. A previous implementation exists in
git (`c900ffd`) but per the decision to rewrite, it is disregarded — its files are already
deleted from the working tree, so we start clean. The new code follows the structure
mandated by `backend/CLAUDE.md` (`models/` → `repositories/` → `services/` → `api/`).

**Scope:** REST API + Neon database/migrations + **authentication** + deployment. Auth is
staff-only and self-contained: local email + password, stateless Bearer JWT, flat access
(every authenticated user can do everything), no public signup — accounts are created via a
`pnpm create-staff` CLI. All `/api/*` routes are guarded except `POST /api/auth/login`. Frontend
wiring is out of scope (the SPA will be pointed at the API separately). See the auth details in
`.claude/rules/rest-api.md` (contract), `data-model.md` (`users`), and `service-layer.md`.

**Outcome:** a deployed Hono API on Neon Postgres that the prototype can call to replace
its in-memory data, with DB-enforced conflict prevention.

## Tech stack

Node 24, TypeScript (strict), Hono + `@hono/node-server`, `zod` + `@hono/zod-openapi`
(request shape validation **and** a generated OpenAPI document), `pg`, `dotenv`, `vitest`.
Auth: `@node-rs/argon2` (Argon2id hashing) + `jose` (HS256 JWT sign/verify). Neon
serverless Postgres. Dev via `tsx watch`, build via `tsc`, tests via `vitest`. Recent
versions of everything (via pnpm's `minimumReleaseAge: 7 days`, so not necessarily the
absolute latest) except `@types/node` (pinned to latest v24.x). `zod` major chosen to fall
within `@hono/zod-openapi`'s peer range.

## Data model

The full schema — DDL, keys, constraints, and their rationale — lives as a **project rule** at
`.claude/rules/data-model.md` (exact content in **Appendix A**). Creating that file is the
**first implementation step** (it can't be written while in plan mode). `001_init.sql` is the
executable mirror of that rule. In brief, five tables (extensions `pgcrypto` + `btree_gist`):

- **desks** — `number integer PRIMARY KEY` (display number identifies the desk; no surrogate id).
- **customers** — durable people keyed by unique `email`; reused across reservations.
- **reservations** — `id uuid`, `desk_number` (NULL = unassigned queue), `start`, `"end"` (NULL
  = open-ended). A GiST exclusion constraint enforces **one active reservation per desk over
  any date range** (violations → `23P01` → 409).
- **reservation_customers** — M:N join; composite PK also blocks the same customer twice on one
  reservation.
- **users** — staff accounts for auth: unique lowercased `email`, Argon2id `password_hash`,
  `token_version` (bump to revoke JWTs), `disabled` flag. Standalone; added by
  `migrations/003_users.sql` (runs in every env; no accounts seeded — created via the CLI).

**Desks are reference data, not demo data.** The 20 desks (numbers 1–20) are required for the
app to function anywhere — `reservations.desk_number` FKs to `desks`, and `GET /api/desks`
assumes all 20 exist — so they ship in a real migration (`migrations/002_desks.sql`,
`INSERT ... ON CONFLICT (number) DO NOTHING`) that runs in **every** environment including
production. Demo customers/reservations are **dev-only**: an idempotent `scripts/seed.ts`
(run via `pnpm seed`, `ON CONFLICT DO NOTHING`), **not** a numbered migration, so `pnpm migrate`
never inserts fictional people into production.

**Customer lifecycle:** customers are managed only through the customer endpoints (list / add /
edit). Reservations attach existing customers by id — there is **no implicit customer creation**
in the reservation flow.

## File layout (per `backend/CLAUDE.md`)

```
backend/
  package.json, tsconfig.json, tsconfig.build.json, vitest.config.ts, .env.example
  migrations/            001_init.sql, 002_desks.sql, 003_users.sql   (schema + 20 desks + users)
  scripts/               migrate.ts (+ .test.ts), seed.ts (dev-only demo data),
                         create-staff.ts (add/reset-password/disable; password via a hidden
                         interactive prompt — never a CLI arg)
  src/
    index.ts             bootstrap: load+validate env, serve() the app, SIGTERM/SIGINT ->
                         server close + pool.end() (graceful drain on Render redeploys)
    app.ts               createApp(): Hono instance, hono/logger, bodyLimit (cap request size),
                         CORS, /health (SELECT 1 readiness), /doc (OpenAPI, dev-only — off when
                         NODE_ENV=production), mount /api (requireAuth on all but /auth/login),
                         onError (AppError message -> JSON; unknown -> generic 500 + server log)
    config/env.ts        pure parseEnv(src) + validated env singleton; rejects an APP_TIMEZONE
                         not in Intl.supportedValuesOf('timeZone') (fail fast, not per-query)
    db/pool.ts           pg Pool (modest max, e.g. 10 — the Neon pooled endpoint already
                         fronts PgBouncer); DATE (OID 1082) parser -> 'YYYY-MM-DD' string;
                         bigint (int8) cast -> Number. No timestamptz parser: created_at ->
                         ISO string via .toISOString() in the repo (nested json_build_object
                         emits the same shape in SQL — see repository-layer.md).
    errors.ts            AppError hierarchy (Validation/Unauthorized/NotFound/Conflict/
                         TooManyRequests) + translatePgError
    validation.ts        pure validators (isEmail, isIsoDate, date-range, isValidPassword
                         [min 12 chars]); unit-tested
    auth/                password.ts (Argon2id hash/verify), jwt.ts (HS256 sign/verify + claims)
    models/              desk.ts, reservation.ts, customer.ts, user.ts  (types only)
    repositories/        desks.ts, reservations.ts, customers.ts, users.ts  (SQL only — nothing else)
    services/            desks.ts, reservations.ts, customers.ts, auth.ts (login/logout/
                         authenticate), users.ts (create/reset/disable — CLI)  (business logic +
                         validation + 23P01/23505/23503 -> HTTP mapping; call repositories)
    api/                 desks.ts, reservations.ts, customers.ts, auth.ts, requireAuth
                         middleware, index.ts (router mount)
```

Layering rule from CLAUDE.md: `api/` validates request shape then delegates to `services/`;
`services/` hold business logic and call `repositories/`; `repositories/` contain only DB
access. Every function signature annotated, no `any`. Unit tests colocated as `*.test.ts`.

## Domain types (`models/`)

The TypeScript domain model lives as a **project rule** at `.claude/rules/domain-model.md`
(exact content in **Appendix B**; created on exit). In brief: `Customer` / `CustomerDraft` /
`CustomerPatch` / `CustomerPage` (paginated list envelope), `Reservation` / `ReservationDraft` /
`ReservationPatch`, `Desk`, `Overview`, `User` (safe shape) / `UserAuthRecord` (repo→auth only,
carries `passwordHash`) / `UserDraft` — types only, camelCase, mapped from snake_case in the repo.

## Repository layer (DB access)

The repository layer lives as a **project rule** at `.claude/rules/repository-layer.md`
(function signatures, SQL sketches, and key decisions). In brief: SQL-only functions importing
a shared `pool`; **one statement per function** (reads nest children with `json_agg`, writes
use multi-CTE statements, so no repo transactions); Postgres error codes bubble up for the
services to map. Functions: `listDesks(opts?)` + `listUnassignedReservations()` (desks);
`createReservation` / `updateReservation` / `deleteReservation`; `listCustomers({search,limit,
offset})` (paginated, `COUNT(*) OVER()` for total) / `insertCustomer` / `updateCustomer`;
`users.ts` for auth — `findUserByEmail` / `findUserById`
(return `UserAuthRecord`), `insertUser` (returns safe `User`), `bumpTokenVersion` /
`updateUserPassword` / `setUserDisabled` (credential/disable writes bump `token_version`).

## Services layer (business logic)

The service layer lives as a **project rule** at `.claude/rules/service-layer.md` (function
signatures, error strategy, validators). In brief: `services/desks.ts` (`getOverview`,
`getDesk`), `services/reservations.ts` (`createReservation`, `updateReservation`,
`deleteReservation`), `services/customers.ts` (`listCustomers`, `createCustomer`,
`updateCustomer`), `services/auth.ts` (`login`, `authenticate`, `logout`), `services/users.ts`
(`createUser`, `resetPassword`, `setDisabled` — CLI). Errors via a domain-error hierarchy
(`AppError` → Validation/Unauthorized/NotFound/Conflict/TooManyRequests) in `src/errors.ts`
with a `translatePgError` helper and a central Hono `app.onError`; pure validators in
`src/validation.ts`. Auth building blocks: `src/auth/{password,jwt}.ts`; `requireAuth`
middleware and login rate-limiting live in the api layer (they need the Hono context / client IP).

## API

The full REST API contract — endpoints, request/response shapes, `GET /api/desks` grouping &
the "active" rule, customer lifecycle, validation, and the Postgres-error-to-HTTP mapping —
lives as a **project rule** at `.claude/rules/rest-api.md`. In brief:

- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/desks`,
  `GET /api/desks/:deskNumber`, `GET|POST /api/customers`, `PATCH /api/customers/:id`,
  `POST /api/reservations`, `PATCH|DELETE /api/reservations/:id`, and `GET /health` + `GET /doc`.
- **Auth guard:** `requireAuth` (Bearer JWT) protects all `/api/*` except `POST /api/auth/login`;
  failures → `401` (generic message, no user enumeration), login brute-force → `429` (limited
  per-IP and per-email). `/health` is open; `/doc` is dev-only (off in production). No
  self-service change-password endpoint — password changes are a `create-staff` CLI operation.
- `GET /api/desks/:deskNumber` → `200 Desk` (`{number, reservations[]}`, reservations carry
  `customers[]`), `404` if the desk number doesn't exist, `400` on bad dates. Reservation set
  depends on optional `?start` / `?end` (both `YYYY-MM-DD`):
  - **neither** → only the *active* reservation (spans today, space-local — see `APP_TIMEZONE`) — the desk detail view.
  - **both** → reservations overlapping `[start, end]` (started within, ended within, or
    spanning); `400` if `start > end`.
  - **`?start` only** → overlapping `[start, ∞)` (active on that date or later).
  - **`?end` only** → overlapping `(-∞, end]` (active on/before that date).
  Implemented as `daterange(start, COALESCE("end",'infinity'),'[]') && daterange($start,$end,'[]')`
  where a missing bound is passed as NULL (unbounded on that side).
- `GET /api/customers` accepts an optional `?search=<term>` — case-insensitive substring
  match on name OR email (ordered by name); blank/absent → all. Wildcards (`%`, `_`, `\`) in
  the term are escaped to match literally. **Paginated** via `?limit` (default 50, 1..100) /
  `?offset` (default 0); returns `{customers, total, limit, offset}` (`total` from
  `COUNT(*) OVER()`).

- `PATCH /api/reservations/:id` accepts any of `deskNumber` (number = assign/move, `null` =
  unassign to queue), `customerIds` (replace set), `start`, `end` — ≥1 present. Date changes
  re-run the overlap check.
- Reservations attach existing customers via `customerIds` (no implicit creation).
- Services map by Postgres code + constraint name: `23P01`→409 overlap; `23505`→409 email
  taken; `23503` desk FK→400 unknown desk / customer FK→400 unknown customer; `23514`→400
  (end<start); missing row→404. `customerIds` deduped before insert.

### API layer (routers)

Routers in `api/` built with `@hono/zod-openapi` — `index.ts` mounts `desks.ts` / `customers.ts`
/ `reservations.ts`; `app.ts` does `app.route('/api', apiRouter)`. Each route is a `createRoute`
with request/response zod schemas: **parse + shape-validate → call service → shape response**.
All semantic validation and error mapping stay in services + `onError`.

- **Shape validation with `zod` + `@hono/zod-openapi`** (`OpenAPIHono` + `createRoute`),
  **shape-only**: body field *types* (`customerIds: z.array(z.number().int())`, `deskNumber:
  z.number().int().nullable()`, dates `z.string()`), integer coercion for `:deskNumber`/`:id`
  and for `?limit`/`?offset`, optional `?search`/`?start`/`?end` query. A schema failure
  auto-returns `400`. Services still own email format, `end >= start`, ≥1-field, non-empty
  `customerIds`, and limit/offset clamping (no double validation).
- Reservation `:id` is a UUID string (pass-through; unknown → repo → 404); desk/customer ids
  coerce to int (non-int → 400).
- Response codes: `201` for creates, `200` otherwise; `{ error }` bodies come from `onError`.
- **Generated contract:** the same route schemas serve `GET /doc` (OpenAPI JSON), from which
  the SPA gets a typed client instead of hand-maintained fetch types. The domain shapes in
  `models/` and the zod schemas must stay in lockstep (schemas are the wire-level source).

> **Rules synced** for the earlier gap fixes (PATCH start/end + nullable deskNumber;
> `23503`/`23514` mapping; explicit FK names; `APP_TIMEZONE` "today"). At build time,
> `001_init.sql` must mirror the data-model DDL verbatim (named FKs included), and the
> `GET /api/desks` "grouping" wording in `rest-api.md` should be refreshed to say the DB nests
> reservations per desk directly (desks and the unassigned queue come from two single queries).

## Configuration (`.env` / `.env.example`)

`DATABASE_URL` (Neon pooled, `?sslmode=require`), `PORT` (default 8787), `CORS_ORIGIN`
(frontend origin, comma-separated), `APP_TIMEZONE` (IANA zone, e.g. `Europe/Lisbon`, default
`UTC` — defines the space-local day boundary for the "active today" calculation via
`(now() AT TIME ZONE $APP_TIMEZONE)::date`), `JWT_SECRET` (HS256 signing key — a fresh, strong
random value), `JWT_EXPIRES_IN` (token lifetime, default `12h`), optional `TEST_DATABASE_URL`
(integration tier). With Bearer tokens (not cookies) CORS needs no `credentials` — just a strict
`CORS_ORIGIN` allowlist and the `Authorization` header allowed.

> ⚠️ The real `.env` was **committed** in `bcd793a` with a live `DATABASE_URL` and a
> `JWT_SECRET`. Remediation done: `.gitignore` added, `git rm --cached .env` (kept on disk),
> `.env.example` (placeholders) committed. **Still outstanding, both because they're in history:**
> the Neon `DATABASE_URL` must be **rotated** out-of-band, and the reintroduced `JWT_SECRET`
> must be a **brand-new** value — never the one from `bcd793a` (a leaked signing key lets anyone
> forge tokens). If the repo is ever pushed, scrub history too. Only `.env.example` is committed.

## Neon database + migrations

1. Create a Neon project; copy the **pooled** connection string into `.env`'s `DATABASE_URL`.
2. `scripts/migrate.ts`: take a session-level `pg_advisory_lock` first (so two instances
   booting during a Render rolling deploy can't migrate concurrently), create a
   `schema_migrations` table if absent, then apply each `migrations/*.sql` not yet recorded, in
   filename order, each inside a transaction that rolls back on error. Record a **checksum**
   (e.g. sha256) of each applied file in `schema_migrations`; on later runs, if a recorded
   migration's file no longer matches its checksum, **fail loudly** (a migration was edited
   after being applied) rather than silently skipping it. Release the lock at the end. Run:
   `pnpm migrate`. `002_desks.sql` seeds the 20 reference desks and `003_users.sql` creates the
   `users` table here (both run in every env; no accounts are seeded).
3. Demo data is **not** a migration: `pnpm seed` (`scripts/seed.ts`) inserts fictional
   customers/reservations idempotently, for dev/staging only — never run against production.
4. Create staff accounts out of band with `pnpm create-staff` (`scripts/create-staff.ts`) —
   add / reset-password / disable; it reads the password from a hidden interactive prompt
   (never a CLI arg, so it can't leak into shell history) and enforces the 12-char minimum.
   There is no signup endpoint; run it once per real operator (dev seed may add one demo
   staffer for local login).

## Deployment

Deploy the API as a standalone web service (Render or equivalent):
- Build: `pnpm install && pnpm build` (tsc → `dist/`). Start: `node dist/src/index.js`.
- Env vars in the platform dashboard: `DATABASE_URL` (Neon pooled), `CORS_ORIGIN` (deployed
  SPA origin), `JWT_SECRET` (fresh, strong — **not** the `bcd793a` value), `JWT_EXPIRES_IN`,
  `NODE_ENV=production`.
- Run `pnpm migrate` once against the production Neon DB (release step or one-off shell), then
  `pnpm create-staff` once per real operator to provision production accounts.
- `/health` endpoint for the platform's health check.

## CI

Minimal GitHub Actions workflow (`.github/workflows/ci.yml`) on push/PR: set up pnpm + Node 24
(with cache), `pnpm install --frozen-lockfile`, then `pnpm compile`, `pnpm lint`, `pnpm test`.
Unit-only for now (no DB service) — the real-Postgres integration job is deferred (see Testing).

## Testing

- **Unit** (no DB): pure functions (`parseEnv`, `APP_TIMEZONE` validation, the email regex, the
  `ILIKE` escaper, password policy, migration ordering/checksum) plus services with a mocked
  `pg` Pool for the **error-code→HTTP mapping**. **Auth:** `hashPassword`/`verifyPassword`
  roundtrip; `signJwt`/`verifyJwt` incl. expiry, bad signature, and `ver` mismatch; `requireAuth`
  401 paths (missing/malformed header, invalid/expired token, disabled user); `login` returns
  the same generic `401` for wrong-email / wrong-password / disabled (no enumeration); the login
  rate limiter trips to `429`. Note: asserting exact SQL strings against the mock is brittle and
  can't validate the `json_agg` nesting / exclusion constraint / CTEs — treat it as a stopgap.
  `pnpm test` must pass with no database.
- **Integration (planned primary net for repos, deferred):** because correctness lives in SQL,
  a real-Postgres tier is where repos are truly verified — exclusion constraint → 409 on
  overlap, `[]`-not-`[null]` nesting, `23503`/`23514` mappings, deduped `customerIds`, unassign,
  assignment/deletion, plus the **auth flow** (login → token → protected route; disabled/`ver`
  bump → 401). Intended to run in CI against a **Postgres service container** (stock image ships
  `btree_gist` + `pgcrypto`), gated on `TEST_DATABASE_URL`, skipped when unset. **Deferred** per
  decision — build after the API is functional.

## Verification (end-to-end)

1. `pnpm compile` (clean), `pnpm lint`, `pnpm test` (all green, no DB).
2. Point `DATABASE_URL` at a Neon branch, `pnpm migrate`, then `pnpm create-staff` to add a
   test account.
3. `pnpm dev`, then exercise with `curl`:
   - **Auth:** `GET /api/desks` with no token → `401`. `POST /api/auth/login {email,password}` → `200 {token,user}`; wrong password (and unknown email) → `401` with the *same* generic message; hammering login → `429`. `GET /api/auth/me` with `Authorization: Bearer <token>` → `200 User`; with a garbage/expired token → `401`. `POST /api/auth/logout` then reuse the old token → `401` (token_version bumped). All calls below carry a valid `Authorization: Bearer <token>`.
   - `GET /api/desks` → 20 desks (only today's active reservations nested, with customers) + the not-expired unassigned queue. A desk with only a future-dated reservation reads as free.
   - `GET /api/desks/3` → the desk with only its active reservation; unknown desk → `404`. With `?start=&end=` → reservations overlapping the window (incl. spanning ones); `?start` only → that date onward; `?end` only → up to that date; `start > end` → `400`.
   - `POST /api/customers {name,email}` → `201`; same email again → `409`; bad email (`a@b`) → `400`.
   - `GET /api/customers` → `{customers, total, limit, offset}` ordered by name; `?search=<term>` narrows by name/email substring (case-insensitive); a literal `%` in the term matches literally (not as a wildcard); `?limit=1&offset=1` pages the results and `total` reflects the full match count; `?limit=-1` → `400`. `PATCH /api/customers/:id {name}` → `200` updated; unknown id → `404`; changing email to one already taken → `409`.
   - `POST /api/reservations {..., customerIds:[<id>]}` twice with overlapping dates on the same desk → `201` then `409`; an unknown customerId → `400` ("unknown customer"); an unknown `deskNumber` → `400` ("unknown desk"); the same id twice in `customerIds` → still `201` (deduped, not `409`).
   - `PATCH /api/reservations/:id {deskNumber}` assigns an unassigned reservation; conflicting assign → `409`. `{deskNumber:null}` moves it back to the queue.
   - `PATCH /api/reservations/:id {customerIds:[...]}` replaces the customer set; unknown id → `400`; unknown reservation → `404`.
   - `PATCH /api/reservations/:id {start,end}` shifts the dates; a shift that now overlaps another reservation on the desk → `409`; `end < start` → `400`.
   - Set `APP_TIMEZONE` to a zone where local "today" differs from UTC and confirm the active/board filter uses the space-local day.
   - `DELETE /api/reservations/:id` → `200`; deleting again → `404`.
4. Confirm the prototype (pointed at the API via its dev proxy) loads desks and can
   create/assign/cancel reservations end-to-end.

## Appendix A — `.claude/rules/data-model.md` (already created; live file is canonical)

> Note: `.claude/rules/data-model.md` now exists and is the source of truth (it also carries
> the explicit FK constraint names). The snapshot below is historical — refer to the live file.

````markdown
---
description: Data model for the Cowork Desk Manager backend — the desks, customers,
  reservations, and reservation_customers tables plus their keys and invariants. Consult
  when writing migrations, repositories, services, or reasoning about how reservations,
  desks, and customers relate.
---

# Data model

The backend persists four tables in Neon Postgres. `migrations/001_init.sql` is the
executable source of truth; this rule explains the shape and the invariants.

## Tables

- **desks** — `number integer PRIMARY KEY`. The display number (1–20) identifies a desk
  directly; there is no surrogate id.
- **customers** — durable people records: `id bigint IDENTITY PK`, `name text NOT NULL`,
  `email text NOT NULL UNIQUE`, `created_at timestamptz`. `email` is the identity; a customer
  is reused across many reservations.
- **reservations** — `id uuid PK`, `desk_number integer NULL` (NULL = unassigned queue),
  `start date NOT NULL`, `"end" date NULL` (NULL = open-ended).
- **reservation_customers** — many-to-many join between reservations and customers.

## Relationships & invariants

- A reservation has **many** customers; a customer has **many** reservations (M:N via
  `reservation_customers`, composite PK `(reservation_id, customer_id)` — which also prevents
  attaching the same customer to a reservation twice).
- **One active reservation per desk over any date range.** Enforced in the database by a GiST
  exclusion constraint on `(desk_number, daterange(start, end))`; a conflicting write raises
  Postgres error `23P01`, which the service maps to HTTP 409.
- **Date ranges are inclusive** (`'[]'`) and open-ended reservations extend to `'infinity'`,
  matching the prototype's `overlap()` semantics.
- **Unassigned reservations** (`desk_number IS NULL`) are exempt from the overlap constraint,
  so the queue can hold many at once.
- `"end"`, when present, must be `>= start` (CHECK constraint).
- **Deletes:** removing a reservation cascades to its join rows; a customer with reservations
  cannot be deleted (`ON DELETE RESTRICT`) to protect history for future billing.

## DDL

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- integer '=' inside a GiST exclusion constraint

CREATE TABLE desks (
  number integer PRIMARY KEY
);

CREATE TABLE customers (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL,
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reservations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  desk_number integer REFERENCES desks (number) ON DELETE CASCADE,
  start       date NOT NULL,
  "end"       date,
  CONSTRAINT reservations_end_after_start CHECK ("end" IS NULL OR "end" >= start),
  CONSTRAINT reservations_no_overlap EXCLUDE USING gist (
    desk_number WITH =,
    daterange(start, COALESCE("end", 'infinity'::date), '[]') WITH &&
  ) WHERE (desk_number IS NOT NULL)
);
CREATE INDEX reservations_desk_number_idx ON reservations (desk_number);

CREATE TABLE reservation_customers (
  reservation_id uuid   NOT NULL REFERENCES reservations (id) ON DELETE CASCADE,
  customer_id    bigint NOT NULL REFERENCES customers (id)    ON DELETE RESTRICT,
  PRIMARY KEY (reservation_id, customer_id)
);
CREATE INDEX reservation_customers_customer_id_idx ON reservation_customers (customer_id);
```
````

## Appendix B — `.claude/rules/domain-model.md` (already created; live file is canonical)

> Note: `.claude/rules/domain-model.md` now exists and is the source of truth. The snapshot
> below is historical and predates the auth work — the live file additionally carries the
> `User` / `UserAuthRecord` / `UserDraft` types. Refer to the live file.

````markdown
---
description: TypeScript domain model for the Cowork Desk Manager backend — the interfaces under
  models/ (Customer, Reservation, Desk and their draft/patch variants) shared across
  repositories, services, and api. Consult when adding or changing these shared types.
---

# Domain model (`models/`)

Types only, no logic. snake_case DB columns are mapped to these camelCase shapes inside the
repository layer. See `.claude/rules/data-model.md` for the tables and
`.claude/rules/rest-api.md` for how they appear on the wire.

```ts
interface Customer      { id: number; name: string; email: string; createdAt: string }
interface CustomerDraft { name: string; email: string }            // POST /api/customers
interface CustomerPatch { name?: string; email?: string }          // PATCH /api/customers/:id

interface Reservation {
  id: string; deskNumber: number | null;
  start: string; end: string | null;      // 'YYYY-MM-DD'
  customers: Customer[];
}
interface ReservationDraft {               // POST /api/reservations
  deskNumber: number | null; start: string; end: string | null;
  customerIds: number[];                   // references existing customers
}
interface ReservationPatch {               // PATCH /api/reservations/:id (≥1 field present)
  deskNumber?: number | null;              // number = assign/move; null = unassign to queue; absent = unchanged
  customerIds?: number[];                  // replaces the customer set (non-empty)
  start?: string;                          // change start date (re-runs overlap check)
  end?: string | null;                     // change end (null = open-ended); absent = unchanged
}

interface Desk       { number: number; reservations: Reservation[] }   // reservations nested by the DB
interface Overview { desks: Desk[]; unassigned: Reservation[] }         // GET /api/desks response
```
````
