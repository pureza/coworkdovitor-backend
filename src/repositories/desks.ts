import { getEnv } from "../config/env.js";
import { pool } from "../db/pool.js";
import type { Desk } from "../models/desk.js";
import type { Reservation } from "../models/reservation.js";
import { CUSTOMER_JOINS, CUSTOMERS_JSON } from "./sql.js";

export interface ListDesksOptions {
  deskNumber?: number;
  start?: string;
  end?: string;
}

interface DeskRow {
  number: number;
  reservations: Reservation[];
}

/**
 * Every desk (or just `deskNumber`) with its reservations nested, each reservation carrying its
 * customers — the whole nested shape built in the DB via two levels of `json_agg`. Both the board
 * (`GET /api/desks`) and the desk detail (`GET /api/desks/:deskNumber`) call this.
 *
 * With neither `start` nor `end` the per-desk filter is "active today" (spans the space-local
 * day); otherwise it is an inclusive date-range overlap, where a missing bound is unbounded.
 */
export async function listDesks(opts: ListDesksOptions = {}): Promise<Desk[]> {
  const { deskNumber, start, end } = opts;
  const activeMode = start === undefined && end === undefined;
  const tz = getEnv().APP_TIMEZONE;

  const sql = `
    SELECT d.number,
      COALESCE(
        json_agg(
          json_build_object(
            'id', res.id,
            'deskNumber', res.desk_number,
            'start', res.start,
            'end', res."end",
            'customers', res.customers
          ) ORDER BY res.start
        ) FILTER (WHERE res.id IS NOT NULL),
        '[]'
      ) AS reservations
    FROM desks d
    LEFT JOIN (
      SELECT r.id, r.desk_number, r.start, r."end",
        ${CUSTOMERS_JSON} AS customers
      FROM reservations r
      ${CUSTOMER_JOINS}
      WHERE r.desk_number IS NOT NULL
        AND CASE WHEN $2::boolean
          THEN r.start <= (now() AT TIME ZONE $1)::date
            AND (r."end" IS NULL OR r."end" >= (now() AT TIME ZONE $1)::date)
          ELSE daterange(r.start, COALESCE(r."end", 'infinity'::date), '[]')
            && daterange($3::date, $4::date, '[]')
        END
      GROUP BY r.id
    ) res ON res.desk_number = d.number
    WHERE ($5::int IS NULL OR d.number = $5::int)
    GROUP BY d.number
    ORDER BY d.number`;

  const params = [tz, activeMode, start ?? null, end ?? null, deskNumber ?? null];
  const { rows } = await pool.query<DeskRow>(sql, params);
  return rows.map((row) => ({ number: row.number, reservations: row.reservations }));
}

/**
 * The unassigned queue: reservations with no desk that have not yet expired (open-ended or
 * ending on/after today), customers nested, ordered by start. The queue half of `GET /api/desks`.
 */
export async function listUnassignedReservations(): Promise<Reservation[]> {
  const tz = getEnv().APP_TIMEZONE;

  const sql = `
    SELECT r.id, r.desk_number AS "deskNumber", r.start, r."end",
      ${CUSTOMERS_JSON} AS customers
    FROM reservations r
    ${CUSTOMER_JOINS}
    WHERE r.desk_number IS NULL
      AND (r."end" IS NULL OR r."end" >= (now() AT TIME ZONE $1)::date)
    GROUP BY r.id
    ORDER BY r.start`;

  const { rows } = await pool.query<Reservation>(sql, [tz]);
  return rows;
}
