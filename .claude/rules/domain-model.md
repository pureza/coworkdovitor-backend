---
description: TypeScript domain model for the Cowork Desk Manager backend — the interfaces under
  models/ (Customer, Reservation, Desk, User and their draft/patch variants) shared across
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
interface CustomerPage  { customers: Customer[]; total: number; limit: number; offset: number }  // GET /api/customers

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

// --- auth (see .claude/rules/data-model.md `users`) ---

interface User { id: number; name: string; email: string; createdAt: string }
//   The safe, client-facing shape (GET /api/auth/me, the login response). Never carries
//   passwordHash / tokenVersion / disabled — those stay server-side.

interface UserAuthRecord extends User {   // repo -> auth service only; never serialized to a client
  passwordHash: string;                   // Argon2id; verified in services/auth, then dropped
  tokenVersion: number;                   // compared against the JWT `ver` claim in requireAuth
  disabled: boolean;                      // login / requireAuth reject when true
}

interface UserDraft { name: string; email: string; password: string }   // pnpm create-staff (plaintext pw, hashed in the service)
```

> The JWT payload (`{ sub, email, ver, iat, exp }`) is an auth-transport shape, not a domain
> model — it lives with the sign/verify helpers in `src/auth/jwt.ts`, not under `models/`.
