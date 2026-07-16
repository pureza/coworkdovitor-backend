import { authRouter } from "./auth.js";
import { customersRouter } from "./customers.js";
import { desksRouter } from "./desks.js";
import { createApiApp } from "./openapi.js";
import { reservationsRouter } from "./reservations.js";

export const api = createApiApp();

api.route("/", authRouter);
api.route("/", desksRouter);
api.route("/", customersRouter);
api.route("/", reservationsRouter);
