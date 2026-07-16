import { z } from "@hono/zod-openapi";

export const CustomerSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  createdAt: z.string(),
});

export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  createdAt: z.string(),
});

export const CustomerPageSchema = z.object({
  customers: z.array(CustomerSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const ReservationSchema = z.object({
  id: z.string(),
  deskNumber: z.number().nullable(),
  start: z.string(),
  end: z.string().nullable(),
  customers: z.array(CustomerSchema),
});

export const DeskSchema = z.object({
  number: z.number(),
  reservations: z.array(ReservationSchema),
});

export const OverviewSchema = z.object({
  desks: z.array(DeskSchema),
  unassigned: z.array(ReservationSchema),
});
