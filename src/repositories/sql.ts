/**
 * The `customers[]` aggregation for a reservation, over the `reservation_customers` / `customers`
 * joins. Guards the LEFT JOIN so a reservation with no customers yields `[]`, not `[null]`.
 * `created_at` is pre-formatted to the same ISO-8601 UTC shape the repos emit for direct selects.
 * Assumes the reservation is aliased `r` and the joins below are in scope.
 */
export const CUSTOMERS_JSON = `
  COALESCE(
    json_agg(
      json_build_object(
        'id', c.id,
        'name', c.name,
        'email', c.email,
        'createdAt', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
    ) FILTER (WHERE c.id IS NOT NULL),
    '[]'
  )`;

/** The joins that bring a reservation's customers into scope for {@link CUSTOMERS_JSON}. */
export const CUSTOMER_JOINS = `
  LEFT JOIN reservation_customers rc ON rc.reservation_id = r.id
  LEFT JOIN customers c ON c.id = rc.customer_id`;

/**
 * Escapes the LIKE/ILIKE wildcards `%`, `_`, and the escape char `\` so a search term matches
 * literally. Pair with the default backslash `ESCAPE`, wrapping the result as `%<term>%`.
 */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
