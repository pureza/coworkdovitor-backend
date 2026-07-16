/**
 * Idempotent demo data for local development / staging — never production. Run with `pnpm seed`;
 * safe to run repeatedly (`ON CONFLICT DO NOTHING` for customers/users, `WHERE NOT EXISTS` for
 * reservations so the desk-overlap exclusion constraint isn't re-triggered on a second run).
 *
 * This is deliberately NOT a numbered migration: `pnpm migrate` must never insert fictional people
 * into production. The 20 reference desks come from `002_desks.sql` (a real migration) instead.
 */

const DEMO_CUSTOMERS: ReadonlyArray<{ name: string; email: string }> = [
  { name: "Ada Lovelace", email: "ada@example.com" },
  { name: "Grace Hopper", email: "grace@example.com" },
  { name: "Alan Turing", email: "alan@example.com" },
  { name: "Katherine Johnson", email: "katherine@example.com" },
  { name: "Margaret Hamilton", email: "margaret@example.com" },
];

interface DemoReservation {
  id: string;
  deskNumber: number | null;
  start: string;
  end: string | null;
  customerEmails: string[];
}

// Fixed ids so re-seeding is a no-op. Dates are relative to the app's "today" of 2026-07-17.
const DEMO_RESERVATIONS: readonly DemoReservation[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    deskNumber: 1,
    start: "2026-07-01",
    end: "2026-07-31",
    customerEmails: ["ada@example.com"],
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    deskNumber: 2,
    start: "2026-07-10",
    end: null, // open-ended, active
    customerEmails: ["grace@example.com"],
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    deskNumber: 5,
    start: "2026-09-01",
    end: "2026-09-10", // future — stored, but not "active today"
    customerEmails: ["alan@example.com"],
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    deskNumber: null, // unassigned queue
    start: "2026-07-20",
    end: "2026-07-25",
    customerEmails: ["katherine@example.com", "margaret@example.com"],
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    deskNumber: 3,
    start: "2026-06-01",
    end: "2026-06-15", // past — reads as free today
    customerEmails: ["ada@example.com"],
  },
];

const DEMO_STAFF = { name: "Demo Operator", email: "demo@example.com", password: "demo-password-1234" };

async function main(): Promise<void> {
  await import("dotenv/config");
  const { getEnv } = await import("../src/config/env.js");
  if (getEnv().NODE_ENV === "production") {
    console.error("Refusing to seed: NODE_ENV=production. Demo data is for dev/staging only.");
    process.exit(1);
  }

  const { pool } = await import("../src/db/pool.js");
  const { hashPassword } = await import("../src/auth/password.js");

  try {
    for (const c of DEMO_CUSTOMERS) {
      await pool.query("INSERT INTO customers (name, email) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING", [
        c.name,
        c.email,
      ]);
    }

    for (const r of DEMO_RESERVATIONS) {
      await pool.query(
        `INSERT INTO reservations (id, desk_number, start, "end")
         SELECT $1::uuid, $2::int, $3::date, $4::date
         WHERE NOT EXISTS (SELECT 1 FROM reservations WHERE id = $1::uuid)`,
        [r.id, r.deskNumber, r.start, r.end],
      );
      for (const email of r.customerEmails) {
        await pool.query(
          `INSERT INTO reservation_customers (reservation_id, customer_id)
           SELECT $1::uuid, id FROM customers WHERE email = $2
           ON CONFLICT DO NOTHING`,
          [r.id, email],
        );
      }
    }

    const passwordHash = await hashPassword(DEMO_STAFF.password);
    await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING`,
      [DEMO_STAFF.name, DEMO_STAFF.email, passwordHash],
    );

    console.log(
      `Seeded ${DEMO_CUSTOMERS.length} customers, ${DEMO_RESERVATIONS.length} reservations, ` +
        `and demo staff <${DEMO_STAFF.email}> (idempotent).`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
