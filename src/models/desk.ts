import type { Reservation } from "./reservation.js";

export interface Desk {
  number: number;
  reservations: Reservation[];
}

export interface Overview {
  desks: Desk[];
  unassigned: Reservation[];
}
