import { NotFoundError, ValidationError, translatePgError } from "../errors.js";
import type { ReservationDraft, ReservationPatch } from "../models/reservation.js";
import * as repo from "../repositories/reservations.js";
import { isEndOnOrAfterStart, isIsoDate, isNonEmptyIntegerArray } from "../validation.js";

function assertValidDate(value: string, field: string): void {
  if (!isIsoDate(value)) throw new ValidationError(`${field} must be a valid YYYY-MM-DD date`);
}

export async function createReservation(input: ReservationDraft): Promise<{ id: string }> {
  if (!isNonEmptyIntegerArray(input.customerIds)) {
    throw new ValidationError("customerIds must be a non-empty array of integers");
  }
  assertValidDate(input.start, "start");
  if (input.end !== null) {
    assertValidDate(input.end, "end");
    if (!isEndOnOrAfterStart(input.start, input.end)) {
      throw new ValidationError("end must be on or after start");
    }
  }

  try {
    return await repo.createReservation(input);
  } catch (err) {
    translatePgError(err);
  }
}

export async function updateReservation(id: string, patch: ReservationPatch): Promise<void> {
  const setDesk = patch.deskNumber !== undefined;
  const setCustomers = patch.customerIds !== undefined;
  const setStart = patch.start !== undefined;
  const setEnd = patch.end !== undefined;

  if (!setDesk && !setCustomers && !setStart && !setEnd) {
    throw new ValidationError("at least one field must be provided");
  }
  if (setCustomers && !isNonEmptyIntegerArray(patch.customerIds)) {
    throw new ValidationError("customerIds must be a non-empty array of integers");
  }
  if (patch.start !== undefined) assertValidDate(patch.start, "start");
  if (patch.end !== undefined && patch.end !== null) assertValidDate(patch.end, "end");
  // Cross-field check only when both bounds are in the patch; mixing a new bound with the stored
  // one is left to the DB CHECK (23514 -> 400).
  if (
    patch.start !== undefined &&
    patch.end !== undefined &&
    patch.end !== null &&
    !isEndOnOrAfterStart(patch.start, patch.end)
  ) {
    throw new ValidationError("end must be on or after start");
  }

  let updated = false;
  try {
    updated = await repo.updateReservation(id, patch);
  } catch (err) {
    translatePgError(err);
  }
  if (!updated) throw new NotFoundError("Reservation not found");
}

export async function deleteReservation(id: string): Promise<void> {
  const deleted = await repo.deleteReservation(id);
  if (!deleted) throw new NotFoundError("Reservation not found");
}
