import "dotenv/config";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { getEnv } from "./config/env.js";
import { pool } from "./db/pool.js";

const env = getEnv();
const app = createApp();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`cowork-backend listening on http://localhost:${info.port}`);
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(`Received ${signal}, shutting down`);
  server.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
