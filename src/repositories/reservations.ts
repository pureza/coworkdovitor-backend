import { pool } from "../db/pool.js";
import type { ReservationDraft, ReservationPatch } from "../models/reservation.js";

/**
 * Insert a reservation and its (deduped) customer links in one statement. The join insert's
 * `RETURNING` yields the new reservation id (repeated per customer — all identical). Surfaces
 * `23P01` (desk overlap), `23503` (unknown desk / customer FK) and `23514` (end < start).
 */
export async function createReservation(draft: ReservationDraft): Promise<{ id: string }> {
  const sql = `
    WITH r AS (
      INSERT INTO reservations (desk_number, start, "end")
      VALUES ($1::int, $2::date, $3::date)
      RETURNING id
    )
    INSERT INTO reservation_customers (reservation_id, customer_id)
    SELECT r.id, cid
    FROM r, (SELECT DISTINCT unnest($4::bigint[]) AS cid) s
    RETURNING reservation_id AS id`;
  const params = [draft.deskNumber, draft.start, draft.end, draft.customerIds];
  const { rows } = await pool.query<{ id: string }>(sql, params);
  return { id: rows[0]!.id };
}

/**
 * Partial update in one flag-driven CTE (static SQL — no dynamic `SET`, no `FOR UPDATE`). When
 * `customerIds` is present it replaces the set: `del` removes the links no longer wanted and
 * `ins` adds the new ones (`ON CONFLICT DO NOTHING` keeps the unchanged overlap — the two
 * modifying CTEs can't see each other, so they must not touch the same key). Returns `false`
 * when no reservation has that id (→ 404). Surfaces `23P01` / `23503` / `23514`.
 */
export async function updateReservation(id: string, patch: ReservationPatch): Promise<boolean> {
  const setDesk = patch.deskNumber !== undefined;
  const setStart = patch.start !== undefined;
  const setEnd = patch.end !== undefined;
  const setCustomers = patch.customerIds !== undefined;

  const sql = `
    WITH upd AS (
      UPDATE reservations SET
        desk_number = CASE WHEN $2::boolean THEN $3::int  ELSE desk_number END,
        start       = CASE WHEN $4::boolean THEN $5::date ELSE start       END,
        "end"       = CASE WHEN $6::boolean THEN $7::date ELSE "end"       END
      WHERE id = $1
      RETURNING id
    ),
    del AS (
      DELETE FROM reservation_customers
      WHERE $8::boolean
        AND reservation_id IN (SELECT id FROM upd)
        AND customer_id <> ALL($9::bigint[])
    ),
    ins AS (
      INSERT INTO reservation_customers (reservation_id, customer_id)
      SELECT (SELECT id FROM upd), cid
      FROM (SELECT DISTINCT unnest($9::bigint[]) AS cid) s
      WHERE $8::boolean AND EXISTS (SELECT 1 FROM upd)
      ON CONFLICT (reservation_id, customer_id) DO NOTHING
    )
    SELECT id FROM upd`;
  const params = [
    id,
    setDesk,
    patch.deskNumber ?? null,
    setStart,
    patch.start ?? null,
    setEnd,
    patch.end ?? null,
    setCustomers,
    patch.customerIds ?? [],
  ];
  const { rows } = await pool.query<{ id: string }>(sql, params);
  return rows.length > 0;
}

/** Delete a reservation (join rows cascade). Returns `false` when no row had that id (→ 404). */
export async function deleteReservation(id: string): Promise<boolean> {
  const { rowCount } = await pool.query("DELETE FROM reservations WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}
