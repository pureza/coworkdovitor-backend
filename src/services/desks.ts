import { NotFoundError, ValidationError } from "../errors.js";
import type { Desk, Overview } from "../models/desk.js";
import { listDesks, listUnassignedReservations } from "../repositories/desks.js";
import { isEndOnOrAfterStart, isIsoDate } from "../validation.js";

export interface DeskRange {
  start?: string;
  end?: string;
}

/** The whole board: all desks (with today's active reservations) plus the unassigned queue. */
export async function getOverview(): Promise<Overview> {
  const [desks, unassigned] = await Promise.all([listDesks(), listUnassignedReservations()]);
  return { desks, unassigned };
}

/**
 * A single desk with the reservations selected by `range`. An empty date string is treated as
 * absent. Throws {@link ValidationError} on a malformed date or `start > end`, and
 * {@link NotFoundError} when the desk number does not exist.
 */
export async function getDesk(deskNumber: number, range: DeskRange): Promise<Desk> {
  const start = range.start === "" ? undefined : range.start;
  const end = range.end === "" ? undefined : range.end;

  if (start !== undefined && !isIsoDate(start)) {
    throw new ValidationError("start must be a valid YYYY-MM-DD date");
  }
  if (end !== undefined && !isIsoDate(end)) {
    throw new ValidationError("end must be a valid YYYY-MM-DD date");
  }
  if (start !== undefined && end !== undefined && !isEndOnOrAfterStart(start, end)) {
    throw new ValidationError("start must be on or before end");
  }

  const desks = await listDesks({ deskNumber, start, end });
  const desk = desks[0];
  if (!desk) throw new NotFoundError("Desk not found");
  return desk;
}
