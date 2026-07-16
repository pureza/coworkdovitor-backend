---
description: Repository layer for the Cowork Desk Manager backend — the SQL-only functions
  under repositories/ (desks, reservations, customers, users), their one-statement design,
  json_agg read shaping, multi-CTE writes, and Postgres-error handling. Consult when writing or
  changing repository code. See data-model.md (tables), domain-model.md (types), rest-api.md.
---

# Repository layer (`repositories/`)

Repositories contain **DB access only** — no business logic. They import a single shared `pool`
from `db/pool.ts` and call `pool.query<Row>(...)`; unit tests mock that module. Raw snake_case
rows are mapped to the camelCase domain types (see `domain-model.md`) *inside* the repo, via
typed row interfaces — no `any`.

**Design principle: each repo function does its whole job in one SQL statement.** Reads nest
their children with `json_agg` (query-time output shaping only — nothing is stored as JSON;
storage stays relational). Writes use multi-CTE statements. A single statement is atomic, so
**no explicit transactions** remain in the repos (only `scripts/migrate.ts` uses one).

```ts
// repositories/desks.ts
listDesks(opts?: { deskNumber?: number; start?: string; end?: string }): Promise<Desk[]>
//   ONE query: every desk (or just :deskNumber) with reservations[] nested, each reservation
//   with customers[] nested — desks ⟕ reservations ⟕ reservation_customers ⟕ customers,
//   two levels of json_agg. Each level MUST guard the LEFT JOIN so a childless parent yields
//   [] not [null]: COALESCE(json_agg(...) FILTER (WHERE <child pk> IS NOT NULL), '[]').
//   Per-desk reservation filter:
//     - no start & no end -> active only: start <= :today AND ("end" IS NULL OR "end" >= :today)
//     - otherwise         -> daterange(start,COALESCE("end",'infinity'),'[]') && daterange($start,$end,'[]')
//   :today = (now() AT TIME ZONE $APP_TIMEZONE)::date. ORDER BY number; reservations ORDER BY start.
//   Serves GET /api/desks (desks part, no opts) AND GET /api/desks/:deskNumber ({deskNumber,start,end}).
//   deskNumber given + empty result -> desk doesn't exist -> 404.
listUnassignedReservations(): Promise<Reservation[]>
//   ONE query: desk_number IS NULL AND not-expired ("end" IS NULL OR "end" >= :today),
//   customers[] nested, ORDER BY start. (The queue half of GET /api/desks.)

// repositories/reservations.ts
createReservation(draft: ReservationDraft): Promise<{ id: string }>
//   ONE statement (CTE): WITH r AS (INSERT INTO reservations(...) VALUES(...) RETURNING id)
//   INSERT INTO reservation_customers SELECT r.id, cid FROM r, (SELECT DISTINCT unnest($ids))
//   ... RETURNING r.id.  Surfaces 23P01 overlap / 23503 desk FK / 23503 customer FK.
updateReservation(id: string, patch: ReservationPatch): Promise<boolean>
//   ONE statement (CTE) driven by presence flags — no dynamic SQL, no FOR UPDATE:
//     WITH upd AS (UPDATE reservations SET
//                    desk_number = CASE WHEN $setDesk  THEN $desk  ELSE desk_number END,
//                    start       = CASE WHEN $setStart THEN $start ELSE start       END,
//                    "end"       = CASE WHEN $setEnd   THEN $end   ELSE "end"       END
//                  WHERE id=$id RETURNING id),
//          del AS (DELETE FROM reservation_customers
//                  WHERE $setCustomers AND reservation_id IN (SELECT id FROM upd)
//                    AND customer_id <> ALL($ids)),        -- drop only ids NOT in the new set
//          ins AS (INSERT INTO reservation_customers(reservation_id,customer_id)
//                  SELECT (SELECT id FROM upd), cid FROM (SELECT DISTINCT unnest($ids) cid) s
//                  WHERE $setCustomers AND EXISTS (SELECT 1 FROM upd)
//                  ON CONFLICT (reservation_id, customer_id) DO NOTHING))  -- keep the overlap
//     SELECT id FROM upd;   -- 0 rows -> 404; 23P01->409; 23503 desk/customer; 23514 end<start
//   NB: del/ins must NOT touch the same key. Data-modifying CTEs run against one snapshot and
//   can't see each other, so "delete ALL links then re-insert the new set" trips the join PK
//   (23505) whenever the new set overlaps the old. Instead del removes only the ids being
//   dropped (customer_id <> ALL($ids)) and ins re-adds the set with ON CONFLICT DO NOTHING, so
//   an unchanged customer is simply left in place. Net effect is still "replace the set" in one
//   static statement, no dynamic SQL / no FOR UPDATE.
deleteReservation(id: string): Promise<boolean>   // DELETE ... WHERE id=$1 (joins cascade); rowCount>0

// repositories/customers.ts
listCustomers(opts: { search?: string; limit: number; offset: number }): Promise<{ customers: Customer[]; total: number }>
//   ONE query: SELECT ..., COUNT(*) OVER() AS total ... [WHERE name ILIKE $ OR email ILIKE $]
//   ORDER BY name LIMIT $limit OFFSET $offset. search non-empty -> ILIKE ('%'+escaped+'%',
//   wildcards escaped). total = full match count before limit/offset (0 when no rows).
insertCustomer(draft: CustomerDraft): Promise<Customer>   // INSERT ... RETURNING *; 23505 -> email taken
updateCustomer(id: number, patch: CustomerPatch): Promise<Customer | null>
//   UPDATE with CASE-WHEN-flag per field (static SQL), RETURNING *; 0 rows -> 404; 23505 -> email taken

// repositories/users.ts  (auth — see rest-api.md, data-model.md `users`)
findUserByEmail(email: string): Promise<UserAuthRecord | null>
//   SELECT id,name,email,password_hash,token_version,disabled,created_at WHERE email=$1
//   (service lowercases email first — matched exactly, no ILIKE). null if none. Full auth
//   record (incl. passwordHash) — for services/auth login only.
findUserById(id: number): Promise<UserAuthRecord | null>
//   Same columns WHERE id=$1. Used by requireAuth (ver + disabled check) and GET /api/auth/me.
insertUser(input: { name: string; email: string; passwordHash: string }): Promise<User>
//   INSERT ... RETURNING id,name,email,created_at (NO password_hash). 23505 -> email taken
//   (surfaces in the pnpm create-staff CLI; no HTTP path). Takes an already-hashed password.
bumpTokenVersion(id: number): Promise<boolean>
//   UPDATE users SET token_version = token_version + 1 WHERE id=$1; rowCount>0. (Logout /
//   revoke-all: invalidates every outstanding JWT for the user.)
updateUserPassword(id: number, passwordHash: string): Promise<boolean>
//   UPDATE SET password_hash=$2, token_version = token_version + 1 WHERE id=$1; rowCount>0.
//   (Password reset also kills old tokens in the same statement.)
setUserDisabled(id: number, disabled: boolean): Promise<boolean>
//   UPDATE SET disabled=$2, token_version = token_version + CASE WHEN $2 THEN 1 ELSE 0 END
//   WHERE id=$1; rowCount>0. (Disabling also revokes outstanding tokens.)
```

## Key decisions

- **One statement per function** — reads nest children via `json_agg(json_build_object(...))`
  (desk → reservations → customers, or reservation → customers) so there's no N+1 and no JS
  stitching; the DB returns the final nested shape. Writes use multi-CTE statements. This
  removes any JS-side grouping — the desks service just calls `listDesks()` +
  `listUnassignedReservations()` and returns `{desks, unassigned}` (the `Overview`).
- **Empty nested arrays, not `[null]`** — because the nesting is built over LEFT JOINs, a
  parent with no children (a desk with no active reservation today; in principle a reservation
  with no customers) makes `json_agg` emit `[null]`. Every level guards against this:
  `COALESCE(json_agg(json_build_object(...)) FILTER (WHERE <child pk> IS NOT NULL), '[]')`,
  so free desks return `reservations: []`. Applies to `listDesks`, `listUnassignedReservations`,
  and the shared reservation fragment.
- **Timestamp shaping — `created_at` (timestamptz) → ISO-8601 UTC string.** The pool parses
  only DATE (OID 1082) → `'YYYY-MM-DD'` and casts int8 → Number; it does **not** register a
  timestamptz parser. So on direct-select customer/user rows node-`pg` returns a JS `Date`, which
  the repo maps to a string with `.toISOString()`. For customers embedded via
  `json_build_object`, the SQL emits `created_at` pre-formatted to the same shape —
  `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` — so the nested
  and top-level paths produce the identical `createdAt` string without re-walking the JSON.
- **No repo transactions** — a single SQL statement is already atomic (overlap check + join
  writes commit or roll back together). Only `scripts/migrate.ts` opens an explicit tx.
- **Partial updates via CASE-WHEN-flag, not string building** — `updateReservation` /
  `updateCustomer` pass a `$set<Field>` boolean + the value per field; the SQL is static
  (`col = CASE WHEN $setX THEN $x ELSE col END`). No dynamic `SET` builder, no injection surface.
- **Postgres error codes bubble up** — repos don't catch them; services map by code **and, for
  `23503`, by constraint name**: `23P01` overlap → 409; `23505` duplicate email → 409; `23503`
  desk FK → 400 "unknown desk" / customer FK → 400 "unknown customer"; `23514` (end<start) →
  400. The join PK never trips `23505`: within a single write `customerIds` are deduped
  (`SELECT DISTINCT unnest`), and on the `updateReservation` replace the del/ins split +
  `ON CONFLICT DO NOTHING` keep del and ins off the same key (see `updateReservation` above).
- **Existence detection** — `updateReservation` returns 404 when its `upd` CTE yields 0 rows;
  `deleteReservation`/`updateCustomer` via `rowCount`/`RETURNING`. No read-then-write race.
- **Shared repo helpers** — the nested-`json_agg` reservation fragment (reused by `listDesks`
  and `listUnassignedReservations`) and the `ILIKE` escaper (`%`, `_`, `\`) for search.
- **Auth repo boundary** — the two reads (`findUserByEmail`/`findUserById`) return the full
  `UserAuthRecord` **including `passwordHash`**; that record goes only to `services/auth`, and
  the hash is never in what a service returns to `api/` (`insertUser` already `RETURNING`s the
  safe `User`). Any write that changes credentials or disables an account
  (`updateUserPassword`, `setUserDisabled`, `bumpTokenVersion`) increments `token_version` **in
  the same statement**, so outstanding JWTs are revoked atomically with the change. Email is
  matched **exactly** (`= $1`), never `ILIKE` — the service lowercases before calling.
