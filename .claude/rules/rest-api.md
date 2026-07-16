---
description: REST API contract for the Cowork Desk Manager backend — the /api endpoints
  (desks, customers, reservations), their request/response shapes, validation rules, and
  Postgres-error-to-HTTP-status mapping. Consult when adding or changing endpoints, request
  validation, or error handling in the api/ and services/ layers.
---

# REST API

All endpoints are JSON under the `/api` prefix. **All `/api/*` routes require authentication
except `POST /api/auth/login`** — see [Authentication](#authentication). `GET /health` is
outside the guard; `GET /doc` (the OpenAPI document) is served **in development only** (gated on
`NODE_ENV`, disabled in production — the SPA's typed client is generated at build time). See
`.claude/rules/data-model.md` for the underlying tables and invariants.

## Authentication

Staff-only, self-contained: local email + password, stateless **Bearer JWT**, flat access
(every authenticated user can do everything). No public signup — accounts are created out of
band via the `pnpm create-staff` CLI (which also resets passwords and disables accounts). There
is **intentionally no self-service change-password endpoint** for now; a password change is a
CLI operation.

- **Login** exchanges credentials for a signed JWT (HS256, `JWT_SECRET`); the client sends it
  as `Authorization: Bearer <token>` on every other call.
- **`requireAuth` middleware** guards all `/api/*` routes (except `POST /api/auth/login`):
  it verifies the signature + expiry, then checks the token's `ver` claim against the user's
  `token_version` column and that the user isn't `disabled`. Any failure → **`401`** (no body
  leaking which check failed). Missing/malformed header → `401`.
- **Token lifetime** `JWT_EXPIRES_IN` (default `12h`); no refresh token — re-login on expiry.
- **Logout** bumps `token_version`, invalidating every outstanding token for that user.
- **Payload** `{ sub: userId, email, ver: tokenVersion, iat, exp }`.

> Bearer tokens live in the SPA's JS and are therefore XSS-exposed (a deliberate tradeoff vs an
> httpOnly cookie) — keep the token in memory, not `localStorage`, and ship a strict CSP.

## Endpoints

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/api/auth/login` | `{email, password}` | `200 {token, user: User}` | 400 validation, 401 bad credentials / disabled, 429 rate-limited |
| GET | `/api/auth/me` | — | `200 User` | 401 |
| POST | `/api/auth/logout` | — | `200 {ok:true}` | 401 |
| GET | `/api/desks` | — | `200 {desks: Desk[], unassigned: Reservation[]}` | 401 |
| GET | `/api/desks/:deskNumber` | `?start? &end?` (query, `YYYY-MM-DD`) | `200 Desk` | 400 bad dates, 401, 404 unknown desk |
| GET | `/api/customers` | `?search? &limit? &offset?` (query) | `200 {customers: Customer[], total, limit, offset}` (ordered by name) | 400 bad paging, 401 |
| POST | `/api/customers` | `{name, email}` | `201 Customer` | 400 validation, 401, 409 email taken |
| PATCH | `/api/customers/:id` | `{name?, email?}` (≥1 field) | `200 Customer` | 400 validation, 401, 404, 409 email taken |
| POST | `/api/reservations` | `{deskNumber:number\|null, start, end, customerIds:[number,...]}` | `201 {id}` | 400 validation / unknown desk or customer, 401, 409 overlap |
| PATCH | `/api/reservations/:id` | `{deskNumber?:number\|null, customerIds?:[number,...], start?, end?}` (≥1 field) | `200 {ok:true}` | 400 validation / unknown desk or customer, 401, 404, 409 overlap |
| DELETE | `/api/reservations/:id` | — | `200 {ok:true}` | 401, 404 |

`GET /health` (liveness/readiness, `SELECT 1`) is outside `/api` and unauthenticated. `GET /doc`
(OpenAPI JSON) is dev-only (disabled when `NODE_ENV=production`).

## Resource shapes

```ts
Customer    = { id: number; name: string; email: string; createdAt: string }
Reservation = { id: string; deskNumber: number | null; start: string; end: string | null;
                customers: Customer[] }            // dates are 'YYYY-MM-DD'
Desk        = { number: number; reservations: Reservation[] }
User        = { id: number; name: string; email: string; createdAt: string }   // never includes passwordHash
CustomerPage = { customers: Customer[]; total: number; limit: number; offset: number }  // GET /api/customers
```

## GET /api/desks

Returns the whole board, grouped server-side: all 20 desks with their reservations nested,
plus the unassigned queue. Grouping splits the board reservation set by `deskNumber` — `null`
rows go to `unassigned`, the rest nest under their desk.

**"Active" (desks only, to start with):** a desk reservation is included only when it **spans
today** — `start <= :today AND ("end" IS NULL OR "end" >= :today)`. Each desk shows at most its
current occupant; a desk whose only reservations are past/future reads as free. Past/future
desk reservations are still stored, just omitted here.

`:today` is the **space-local** current date, `(now() AT TIME ZONE $APP_TIMEZONE)::date` — not
the DB's UTC `CURRENT_DATE` — so the day boundary matches the coworking space. `APP_TIMEZONE`
is an IANA zone (e.g. `Europe/Lisbon`), configured via env.

**Unassigned queue:** not filtered to "active" — returns unassigned reservations that are
open-ended or `end >= :today` (not yet expired), so upcoming bookings still appear for
the assign-a-desk flow.

## GET /api/desks/:deskNumber

Returns a single `Desk` (`{number, reservations[]}`, reservations carry `customers[]`), or
`404` if the desk number doesn't exist. The reservation set depends on optional `?start` /
`?end` query params (both `YYYY-MM-DD`):

- **neither** → only the desk's *active* reservation (spans `:today`) — the detail view.
- **both** → reservations overlapping `[start, end]` (started within, ended within, or spanning
  the whole window); `400` if `start > end`.
- **`?start` only** → overlapping `[start, ∞)` — active on that date or later.
- **`?end` only** → overlapping `(-∞, end]` — active on/before that date.

The range cases are one predicate:
`daterange(start, COALESCE("end",'infinity'::date),'[]') && daterange($start, $end, '[]')`,
where a missing bound is passed as `NULL` (unbounded on that side).

## GET /api/customers — search & pagination

Optional `?search=<term>`: case-insensitive **substring** match on **name OR email**
(`WHERE name ILIKE $1 OR email ILIKE $1`), ordered by name. Absent or blank → all customers.
Wildcard characters (`%`, `_`, `\`) in the term are escaped so they match literally.

**Paginated** (the list grows without bound over time): `?limit` (default `50`, clamped to
`1..100`) and `?offset` (default `0`, `>= 0`). The response is an envelope
`{ customers: Customer[], total, limit, offset }` where `total` is the full match count
(before `limit`/`offset`) so the client can page. `total` is computed in the same statement via
`COUNT(*) OVER()` — no second query.

## Customer lifecycle

Customers are managed only through the customer endpoints (list / add / edit). There is **no
delete** (protects history for future billing; enforced by `ON DELETE RESTRICT`). Reservations
attach **existing** customers by id via `customerIds` — there is **no implicit customer
creation** in the reservation flow. `PATCH /api/reservations/:id` with `customerIds` **replaces**
the reservation's entire customer set (still existing customers, still ≥1).

**PATCH /api/reservations/:id** accepts any combination (≥1) of: `deskNumber` (a number =
assign/move desk; `null` = unassign back to the queue; key absent = unchanged), `customerIds`
(replace the set), `start`, and `end` (`end: null` = open-ended). Changing `deskNumber`/`start`/
`end` re-runs the desk overlap check. Duplicate ids in `customerIds` are deduped server-side.

## Validation (services layer; mirrors the prototype's `lib/dates.ts`)

- **Reservations (create)** — `customerIds` a non-empty array of integers (deduped); `start` a
  valid `YYYY-MM-DD`; `end` optional but if present a valid date `>= start`.
- **Reservations (patch)** — at least one of `deskNumber` / `customerIds` / `start` / `end`
  present; `customerIds` (if present) a non-empty integer array (deduped, replaces the set);
  `start`/`end` valid dates. Cross-field `end >= start` (mixing new + stored values) is also
  enforced by the DB CHECK (`23514` → 400).
- **Customers** (create/edit) — `name` non-empty (trimmed); `email` valid. On PATCH, at least
  one of `name`/`email` provided; only supplied fields are updated.
- **Login** — `email` valid (same regex) and normalized to lowercase; `password` non-empty.
  A wrong email, wrong password, and a disabled account are **indistinguishable** to the caller
  (all `401`, generic message) so the endpoint doesn't reveal which emails exist. Failures are
  rate-limited **per-IP and per-email independently** (trip if either exceeds ~5 / 15 min) →
  `429`. (Password strength — min 12 chars — is enforced only at account creation/reset, not at
  login.)
- **Desk detail query** — `?start` / `?end`, when present, must be valid `YYYY-MM-DD`; if both
  are present, `start <= end` (else `400`).
- **Customer list query** — `?limit` / `?offset`, when present, must be non-negative integers
  (else `400`); `limit` is clamped to `1..100` (default `50`), `offset` defaults to `0`.
- **email** — one pragmatic regex, no RFC rabbit hole: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`
  (non-empty local part, `@`, domain with a dot). Rejects loose cases like `a@b`.

Validation failures → `400` with a user-facing message.

## Postgres error → HTTP status mapping (services layer)

Repositories let Postgres errors bubble up; services translate them:

| Postgres code | Meaning | HTTP |
|---|---|---|
| `23P01` | exclusion violation (desk overlap) | `409` |
| `23505` | unique violation (customer email taken) | `409` |
| `23503` on the **desk** FK | unknown `deskNumber` | `400` ("unknown desk") |
| `23503` on the **customer** FK | unknown `customerId` | `400` ("unknown customer") |
| `23514` | check violation (`end < start`) | `400` |
| — (`rowCount === 0` / null `RETURNING`) | row not found | `404` |
| — (missing/invalid/expired token, `ver` mismatch, disabled) | not authenticated | `401` |
| — (bad login credentials / disabled at login) | authentication failed | `401` |
| — (too many failed logins) | rate limited | `429` |

`23505` also covers the `users.email` UNIQUE constraint, but that surfaces in the
`pnpm create-staff` CLI (no public signup), not on an HTTP path.

`23503` is disambiguated by the **FK constraint name** — `reservations` references both `desks`
and `customers`, so the two cases must be told apart to return the right message. Requires the
FK constraints to be explicitly named in the schema (see `data-model.md`). Duplicate
`customerIds` are deduped before insert, so the join's composite PK never raises `23505`.
