import type { Customer } from "./customer.js";

export interface Reservation {
  id: string;
  deskNumber: number | null;
  start: string;
  end: string | null;
  customers: Customer[];
}

export interface ReservationDraft {
  deskNumber: number | null;
  start: string;
  end: string | null;
  customerIds: number[];
}

export interface ReservationPatch {
  deskNumber?: number | null;
  customerIds?: number[];
  start?: string;
  end?: string | null;
}
