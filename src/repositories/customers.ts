import { pool } from "../db/pool.js";
import type { Customer, CustomerDraft, CustomerPatch } from "../models/customer.js";
import { escapeLike } from "./sql.js";

interface CustomerRow {
  id: number;
  name: string;
  email: string;
  created_at: Date;
}

interface CustomerListRow extends CustomerRow {
  total: number;
}

function toCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at.toISOString(),
  };
}

export interface ListCustomersOptions {
  search?: string;
  limit: number;
  offset: number;
}

/**
 * One query: the page of customers ordered by name plus the full match count via
 * `COUNT(*) OVER()`. A non-empty `search` matches its (wildcard-escaped) substring on name OR
 * email, case-insensitively. `total` is 0 when nothing matches.
 */
export async function listCustomers(opts: ListCustomersOptions): Promise<{ customers: Customer[]; total: number }> {
  const pattern = opts.search !== undefined ? `%${escapeLike(opts.search)}%` : null;

  const sql = `
    SELECT id, name, email, created_at, COUNT(*) OVER() AS total
    FROM customers
    WHERE ($1::text IS NULL OR name ILIKE $1 OR email ILIKE $1)
    ORDER BY name
    LIMIT $2 OFFSET $3`;

  const { rows } = await pool.query<CustomerListRow>(sql, [pattern, opts.limit, opts.offset]);
  return { customers: rows.map(toCustomer), total: rows[0]?.total ?? 0 };
}

export async function insertCustomer(draft: CustomerDraft): Promise<Customer> {
  const sql = `
    INSERT INTO customers (name, email)
    VALUES ($1, $2)
    RETURNING id, name, email, created_at`;
  const { rows } = await pool.query<CustomerRow>(sql, [draft.name, draft.email]);
  return toCustomer(rows[0]!);
}

/** Partial update via static CASE-WHEN-flag SQL. Returns `null` when no row has that id. */
export async function updateCustomer(id: number, patch: CustomerPatch): Promise<Customer | null> {
  const sql = `
    UPDATE customers SET
      name  = CASE WHEN $2::boolean THEN $3 ELSE name  END,
      email = CASE WHEN $4::boolean THEN $5 ELSE email END
    WHERE id = $1
    RETURNING id, name, email, created_at`;
  const params = [id, patch.name !== undefined, patch.name ?? null, patch.email !== undefined, patch.email ?? null];
  const { rows } = await pool.query<CustomerRow>(sql, params);
  const row = rows[0];
  return row ? toCustomer(row) : null;
}
