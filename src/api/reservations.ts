import { createRoute, z } from "@hono/zod-openapi";
import { createReservation, deleteReservation, updateReservation } from "../services/reservations.js";
import { createApiApp } from "./openapi.js";

export const reservationsRouter = createApiApp();

const CreatedSchema = z.object({ id: z.string() });
const OkSchema = z.object({ ok: z.boolean() });
const IdParam = z.object({ id: z.uuid() });

const createReservationRoute = createRoute({
  method: "post",
  path: "/reservations",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            deskNumber: z.number().int().nullable(),
            start: z.string(),
            end: z.string().nullable().optional(),
            customerIds: z.array(z.number().int()),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: CreatedSchema } },
      description: "The id of the created reservation",
    },
  },
});

reservationsRouter.openapi(createReservationRoute, async (c) => {
  const body = c.req.valid("json");
  const created = await createReservation({
    deskNumber: body.deskNumber,
    start: body.start,
    end: body.end ?? null,
    customerIds: body.customerIds,
  });
  return c.json(created, 201);
});

const updateReservationRoute = createRoute({
  method: "patch",
  path: "/reservations/{id}",
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            deskNumber: z.number().int().nullable().optional(),
            customerIds: z.array(z.number().int()).optional(),
            start: z.string().optional(),
            end: z.string().nullable().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: OkSchema } },
      description: "The reservation was updated",
    },
  },
});

reservationsRouter.openapi(updateReservationRoute, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  await updateReservation(id, body);
  return c.json({ ok: true }, 200);
});

const deleteReservationRoute = createRoute({
  method: "delete",
  path: "/reservations/{id}",
  request: { params: IdParam },
  responses: {
    200: {
      content: { "application/json": { schema: OkSchema } },
      description: "The reservation was deleted",
    },
  },
});

reservationsRouter.openapi(deleteReservationRoute, async (c) => {
  const { id } = c.req.valid("param");
  await deleteReservation(id);
  return c.json({ ok: true }, 200);
});
