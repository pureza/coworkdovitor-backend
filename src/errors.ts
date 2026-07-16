export abstract class AppError extends Error {
  abstract readonly status: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  readonly status = 400;
}

export class UnauthorizedError extends AppError {
  readonly status = 401;
}

export class NotFoundError extends AppError {
  readonly status = 404;
}

export class ConflictError extends AppError {
  readonly status = 409;
}

export class TooManyRequestsError extends AppError {
  readonly status = 429;
}

/**
 * Maps a caught Postgres error to an {@link AppError}. Repositories let Postgres errors bubble
 * up; the write services wrap the repo call and call this. Always throws — either a translated
 * `AppError`, or the original error rethrown when it isn't one we recognise.
 */
export function translatePgError(err: unknown): never {
  const code = (err as { code?: string }).code;
  const constraint = (err as { constraint?: string }).constraint;

  switch (code) {
    case "23P01": // exclusion violation — desk already booked for an overlapping range
      throw new ConflictError("That desk is already booked for the selected dates");
    case "23505": // unique violation — email already taken
      throw new ConflictError("That email address is already in use");
    case "23503": // FK violation — disambiguate by constraint name
      if (constraint === "reservations_desk_fk") throw new ValidationError("Unknown desk");
      if (constraint === "reservation_customers_customer_fk") {
        throw new ValidationError("Unknown customer");
      }
      throw err;
    case "23514": // check violation — reservations_end_after_start
      throw new ValidationError("Reservation end date must be on or after the start date");
    default:
      throw err;
  }
}
