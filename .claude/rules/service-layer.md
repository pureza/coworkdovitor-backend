---
description: Service layer for the Cowork Desk Manager backend — the business-logic functions
  under services/ (desks, reservations, customers, auth, users), validation, auth building
  blocks (password/JWT/requireAuth), and the domain-error / Postgres-error-translation strategy.
  Consult when writing or changing service code, auth, error handling, or validation. See
  repository-layer.md (DB), rest-api.md (contract), domain-model.md.
---

# Service layer (`services/`)

Services hold validation, orchestration, and DB-error → domain-error translation. Layering:
`api/` does request-shape parsing (types, param coercion) and delegates to services; services do
semantic validation and call `repositories/`. There are no meaningful cross-service calls in
this domain (reservations rely on the DB FK for customer existence, not the customers service).

```ts
// services/desks.ts
getOverview(): Promise<Overview>                                  // listDesks() + listUnassignedReservations()
getDesk(deskNumber: number, range: { start?: string; end?: string }): Promise<Desk>
//   validate dates (YYYY-MM-DD; start<=end if both); listDesks({deskNumber,...}); empty -> NotFound

// services/reservations.ts
createReservation(input: ReservationDraft): Promise<{ id: string }>   // validate; repo; translatePgError
updateReservation(id: string, patch: ReservationPatch): Promise<void> // validate ≥1 field; repo; false -> NotFound
deleteReservation(id: string): Promise<void>                          // repo; false -> NotFound

// services/customers.ts
listCustomers(opts: { search?; limit?; offset? }): Promise<CustomerPage>
//   trim search; validate limit/offset are non-neg ints (else ValidationError); clamp limit to
//   1..100 (default 50), offset default 0; delegate; return { customers, total, limit, offset }.
createCustomer(draft: CustomerDraft): Promise<Customer>          // validate; repo; 23505 -> Conflict
updateCustomer(id: number, patch: CustomerPatch): Promise<Customer>   // validate ≥1 field; null -> NotFound; 23505

// services/auth.ts  (session; uses repositories/users.ts + src/auth/{password,jwt}.ts)
login(email: string, password: string): Promise<{ token: string; user: User }>
//   isEmail(email) + non-empty password (else ValidationError); lowercase email;
//   findUserByEmail; ALWAYS run verifyPassword once — when !user, verify against a fixed dummy
//   Argon2 hash (a module constant) so the no-user and wrong-password paths take ~equal time
//   (constant-time: no email enumeration via response latency). Then if !user || user.disabled
//   || !passwordOk -> throw UnauthorizedError('Invalid credentials')  // one error for all: no enum
//   sign JWT {sub:id, email, ver:tokenVersion}; return { token, user } (safe User, no hash).
authenticate(token: string): Promise<User>
//   verifyJwt(token) -> claims or UnauthorizedError (bad sig / expired / malformed);
//   findUserById(claims.sub); if !user || user.disabled || claims.ver !== user.tokenVersion
//   -> UnauthorizedError. Returns the safe User. Called per-request by requireAuth (one
//   indexed lookup — fine at this scale; gives immediate disable/logout-everywhere).
logout(userId: number): Promise<void>                 // bumpTokenVersion (revokes all tokens)

// services/users.ts  (account management — pnpm create-staff CLI only; no HTTP route)
createUser(draft: UserDraft): Promise<User>
//   validate name (non-empty, trimmed) + isEmail + password policy; lowercase email;
//   hashPassword(draft.password); insertUser({name,email,passwordHash}); 23505 -> Conflict.
resetPassword(id: number, newPassword: string): Promise<void>   // policy; hash; repo; false -> NotFound
setDisabled(id: number, disabled: boolean): Promise<void>       // repo; false -> NotFound
```

## Error signaling — domain error classes

A small `AppError` hierarchy in `src/errors.ts`: `ValidationError` (400), `UnauthorizedError`
(401), `NotFoundError` (404), `ConflictError` (409), `TooManyRequestsError` (429), each carrying
an HTTP `status` + message. Services **throw** these; a central Hono `app.onError` handler
renders `{ error: message }` with the status (unknown errors → 500). Services never import Hono
— mapping lives in one place. `UnauthorizedError` always uses a **generic** message
(`'Invalid credentials'` / `'Not authenticated'`) — it must not reveal whether an email exists,
which check failed, or that an account is disabled.

Only an `AppError`'s message is client-safe. `onError` **must not echo `e.message` for unknown
errors** — a raw `pg`/driver/runtime message can leak SQL, constraint details, or connection
info. For a non-`AppError`: log the real error server-side and return a generic
`{ error: 'Internal error' }` with `500`.

```ts
class NotFoundError extends AppError { status = 404 }
// service:  if (!desk) throw new NotFoundError('Desk not found')
// app.ts:   app.onError((e, c) => {
//             if (e instanceof AppError) return c.json({ error: e.message }, e.status)
//             console.error(e)                                   // full detail stays server-side
//             return c.json({ error: 'Internal error' }, 500)    // generic body to the client
//           })
```

## `translatePgError(err)` (in `src/errors.ts`)

Wraps the repo call in the write services; maps a caught Postgres error to an `AppError`:

| Code | → | Domain error |
|---|---|---|
| `23P01` | overlap | `ConflictError` (409) |
| `23505` | email taken | `ConflictError` (409) |
| `23503` | unknown FK — by constraint name: `reservations_desk_fk` vs `reservation_customers_customer_fk` | `ValidationError` (400, "unknown desk" / "unknown customer") |
| `23514` | end < start | `ValidationError` (400) |
| other | — | rethrow |

## Auth building blocks

- **`src/auth/password.ts`** — `hashPassword(plain)` / `verifyPassword(hash, plain)` over
  `@node-rs/argon2` (Argon2id, recommended params). Async; the only place hashing happens.
- **`src/auth/jwt.ts`** — `signJwt(payload)` / `verifyJwt(token)` using `JWT_SECRET` +
  `JWT_EXPIRES_IN` (default `12h`), HS256. `verifyJwt` **must pin the algorithm**
  (`algorithms: ['HS256']`) so a token with a swapped or `none` alg is rejected — no
  algorithm-confusion. It throws on bad signature / expiry / wrong alg; the claims type
  `{ sub, email, ver, iat, exp }` lives here (not in `models/`). No secret or token logic leaks
  into services beyond these two calls.
- **`requireAuth` middleware** lives in the **api layer** (it needs the Hono context), not a
  service: it reads `Authorization: Bearer <token>`, calls `services/auth.authenticate(token)`,
  and on success stashes the `User` on the context (`c.set('user', …)`) for handlers and
  `GET /api/auth/me`. It throws `UnauthorizedError` (→ `onError` → 401) on a missing/blank
  header or any failure from `authenticate`. Mounted on `/api/*` except `POST /api/auth/login`.
- **Login rate limiting** is enforced in `api/auth.ts` (it needs the client IP): a small
  in-memory limiter that counts failures **per-IP and per-email independently** and trips if
  **either** exceeds the threshold (default **5 failures / 15 min**) — a compound `email+IP` key
  would let one IP cycle through many emails unthrottled. On trip the route throws
  `TooManyRequestsError` (429) before calling `login`; a successful login resets the counters.
  ⚠️ In-memory state isn't shared across instances — fine on one Render instance; move to a
  Postgres/Redis-backed counter if the service scales out.

## Pure validators (`src/validation.ts`)

Unit-tested, no DB: `isEmail` (the pragmatic regex `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), `isIsoDate`
(`YYYY-MM-DD`), and a date-range check (`end >= start`). Reused across `createReservation`,
`updateReservation`, `getDesk`, the customer services, and auth (`login`/`createUser` reuse
`isEmail`; `createUser`/`resetPassword` apply the password policy via `isValidPassword` —
**minimum 12 characters, no composition rules**, length-only/NIST-aligned). `customerIds` are
validated as a non-empty integer array (dedupe happens in the repo via `SELECT DISTINCT unnest`).
