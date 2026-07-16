import { createRoute, z } from "@hono/zod-openapi";
import { getDesk, getOverview } from "../services/desks.js";
import { createApiApp } from "./openapi.js";
import { DeskSchema, OverviewSchema } from "./schemas.js";

export const desksRouter = createApiApp();

const getDesksRoute = createRoute({
  method: "get",
  path: "/desks",
  responses: {
    200: {
      content: { "application/json": { schema: OverviewSchema } },
      description: "The board: every desk with its active reservations, plus the unassigned queue",
    },
  },
});

desksRouter.openapi(getDesksRoute, async (c) => {
  const overview = await getOverview();
  return c.json(overview, 200);
});

const getDeskRoute = createRoute({
  method: "get",
  path: "/desks/{deskNumber}",
  request: {
    params: z.object({ deskNumber: z.coerce.number().int() }),
    query: z.object({ start: z.string().optional(), end: z.string().optional() }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: DeskSchema } },
      description: "A single desk with the reservations selected by the optional date range",
    },
  },
});

desksRouter.openapi(getDeskRoute, async (c) => {
  const { deskNumber } = c.req.valid("param");
  const { start, end } = c.req.valid("query");
  const desk = await getDesk(deskNumber, { start, end });
  return c.json(desk, 200);
});
