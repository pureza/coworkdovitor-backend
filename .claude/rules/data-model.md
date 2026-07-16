---
description: Data model for the Cowork Desk Manager backend — the desks, customers,
  reservations, reservation_customers, and users tables plus their keys and invariants.
  Consult when writing migrations, repositories, services, auth, or reasoning about how
  reservations, desks, customers, and staff accounts relate.
---

# Data model

The backend persists five tables in Neon Postgres. `migrations/001_init.sql` is the
executable source of truth for the booking tables; `migrations/003_users.sql` adds the auth
table (see the auth plan). This rule explains the shape and the invariants.

## Tables

- **desks** — `number integer PRIMARY KEY`. The display number (1–20) identifies a desk
  directly; there is no surrogate id.
- **customers** — durable people records: `id bigint IDENTITY PK`, `name text NOT NULL`,
  `email text NOT NULL UNIQUE`, `created_at timestamptz`. `email` is the identity; a customer
  is reused across many reservations.
- **reservations** — `id uuid PK`, `desk_number integer NULL` (NULL = unassigned queue),
  `start date NOT NULL`, `"end" date NULL` (NULL = open-ended).
- **reservation_customers** — many-to-many join between reservations and customers.
- **users** — staff accounts that authenticate to the API: `id bigint IDENTITY PK`,
  `name text NOT NULL`, `email text NOT NULL UNIQUE` (login identity, stored lowercased),
  `password_hash text NOT NULL` (Argon2id), `token_version integer NOT NULL DEFAULT 0`,
  `disabled boolean NOT NULL DEFAULT false`, `created_at timestamptz`. Standalone — no FK to
  the booking tables; staff are the operators, not entities in the booking graph.

## Relationships & invariants

- A reservation has **many** customers; a customer has **many** reservations (M:N via
  `reservation_customers`, composite PK `(reservation_id, customer_id)` — which also prevents
  attaching the same customer to a reservation twice).
- **One active reservation per desk over any date range.** Enforced in the database by a GiST
  exclusion constraint on `(desk_number, daterange(start, end))`; a conflicting write raises
  Postgres error `23P01`, which the service maps to HTTP 409.
- **Date ranges are inclusive** (`'[]'`) and open-ended reservations extend to `'infinity'`,
  matching the prototype's `overlap()` semantics. Note `date` is a discrete type, so Postgres
  canonicalizes `daterange(s, e, '[]')` to the half-open `[s, e+1)` — harmless because the
  **same** `'[]'` construction is used in every place ranges are compared (the exclusion
  constraint, the `GET /api/desks` board filter, and the desk-detail range filter). Do not
  switch any single site to `'[)'`: that would silently drop a day at the boundary and make the
  overlap check disagree with the constraint.
- **Unassigned reservations** (`desk_number IS NULL`) are exempt from the overlap constraint,
  so the queue can hold many at once.
- `"end"`, when present, must be `>= start` — the `reservations_end_after_start` CHECK; a
  violation raises `23514`, mapped to HTTP 400.
- **Named FK constraints** — `reservations_desk_fk` (→ desks) and
  `reservation_customers_customer_fk` (→ customers) are named explicitly so the service can tell
  the two `23503` FK violations apart (unknown desk vs unknown customer). Do not rename without
  updating the error mapping in the customers/reservations services.
- **Deletes:** removing a reservation cascades to its join rows; a customer with reservations
  cannot be deleted (`ON DELETE RESTRICT`) to protect history for future billing.
- **User email is the login identity** — normalized to lowercase in the service before
  insert/lookup, `UNIQUE` (a duplicate raises `23505`, surfaced when creating accounts via the
  `pnpm create-staff` CLI). There is no public signup.
- **`password_hash` never leaves the repository layer** — it is not part of the `User` domain
  type returned to callers and never appears in an API response.
- **`token_version`** is bumped to revoke every outstanding JWT for a user at once (logout, or
  disabling an account); `requireAuth` compares the token's `ver` claim against this column.
- **`disabled`** is a soft switch — login and `requireAuth` reject disabled users. Users are
  never hard-deleted (preserves an audit trail, mirroring the customer no-delete rule).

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
  desk_number integer,
  start       date NOT NULL,
  "end"       date,
  CONSTRAINT reservations_desk_fk FOREIGN KEY (desk_number)
    REFERENCES desks (number) ON DELETE CASCADE,
  CONSTRAINT reservations_end_after_start CHECK ("end" IS NULL OR "end" >= start),
  CONSTRAINT reservations_no_overlap EXCLUDE USING gist (
    desk_number WITH =,
    daterange(start, COALESCE("end", 'infinity'::date), '[]') WITH &&
  ) WHERE (desk_number IS NOT NULL)
);
CREATE INDEX reservations_desk_number_idx ON reservations (desk_number);

CREATE TABLE reservation_customers (
  reservation_id uuid   NOT NULL,
  customer_id    bigint NOT NULL,
  PRIMARY KEY (reservation_id, customer_id),
  CONSTRAINT reservation_customers_reservation_fk FOREIGN KEY (reservation_id)
    REFERENCES reservations (id) ON DELETE CASCADE,
  CONSTRAINT reservation_customers_customer_fk FOREIGN KEY (customer_id)
    REFERENCES customers (id) ON DELETE RESTRICT
);
CREATE INDEX reservation_customers_customer_id_idx ON reservation_customers (customer_id);

-- migrations/003_users.sql (auth; see the auth plan)
CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,          -- login identity, stored lowercased
  password_hash text NOT NULL,                 -- Argon2id
  token_version integer NOT NULL DEFAULT 0,    -- bump to revoke all of a user's JWTs
  disabled      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
```
