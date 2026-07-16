import { createRoute, z } from "@hono/zod-openapi";
import { createCustomer, listCustomers, updateCustomer } from "../services/customers.js";
import { createApiApp } from "./openapi.js";
import { CustomerPageSchema, CustomerSchema } from "./schemas.js";

export const customersRouter = createApiApp();

const listCustomersRoute = createRoute({
  method: "get",
  path: "/customers",
  request: {
    query: z.object({
      search: z.string().optional(),
      limit: z.coerce.number().int().optional(),
      offset: z.coerce.number().int().optional(),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: CustomerPageSchema } },
      description: "A page of customers ordered by name, with the full match count",
    },
  },
});

customersRouter.openapi(listCustomersRoute, async (c) => {
  const { search, limit, offset } = c.req.valid("query");
  const page = await listCustomers({ search, limit, offset });
  return c.json(page, 200);
});

const createCustomerRoute = createRoute({
  method: "post",
  path: "/customers",
  request: {
    body: {
      content: {
        "application/json": { schema: z.object({ name: z.string(), email: z.string() }) },
      },
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: CustomerSchema } },
      description: "The created customer",
    },
  },
});

customersRouter.openapi(createCustomerRoute, async (c) => {
  const body = c.req.valid("json");
  const customer = await createCustomer(body);
  return c.json(customer, 201);
});

const updateCustomerRoute = createRoute({
  method: "patch",
  path: "/customers/{id}",
  request: {
    params: z.object({ id: z.coerce.number().int() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ name: z.string().optional(), email: z.string().optional() }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: CustomerSchema } },
      description: "The updated customer",
    },
  },
});

customersRouter.openapi(updateCustomerRoute, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const customer = await updateCustomer(id, body);
  return c.json(customer, 200);
});
