import type { IncomingMessage, ServerResponse } from "node:http";
import { sql } from "drizzle-orm";
import { buildApp } from "./createApp.js";
import { env } from "./config/env.js";
import { ensureDatabaseSchema } from "./db/bootstrap.js";
import { db, events, pool } from "./db/index.js";
import { runSeed } from "./db/seed.js";
import { closeRedisConnections } from "./lib/redis.js";

let appPromise: Promise<Awaited<ReturnType<typeof buildApp>>> | null = null;

async function getReadyApp() {
  if (!appPromise) {
    appPromise = (async () => {
      if (env.AUTO_SEED === "true") {
        try {
          await ensureDatabaseSchema();
          const [row] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(events);
          if ((row?.count ?? 0) === 0) {
            await runSeed();
            console.log("Auto-seeded initial SeatLock venues and demo accounts.");
          }
        } catch (err) {
          console.warn(
            "Auto-bootstrap/seed skipped:",
            err instanceof Error ? err.message : err,
          );
        }
      }

      const app = await buildApp({ enableWorker: !env.IS_VERCEL });
      await app.ready();
      return app;
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

if (!env.IS_VERCEL) {
  getReadyApp()
    .then(async (app) => {
      const shutdown = async () => {
        app.log.info("Shutting down SeatLock API gracefully...");
        await app.close();
        await closeRedisConnections();
        await pool.end();
        process.exit(0);
      };

      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);

      await app.listen({ port: env.EFFECTIVE_PORT, host: env.API_HOST });
      app.log.info(
        `SeatLock API running on http://localhost:${env.EFFECTIVE_PORT} (Swagger docs at /docs)`,
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const app = await getReadyApp();
  app.server.emit("request", req, res);
}
