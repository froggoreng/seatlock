import { sql } from "drizzle-orm";
import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { ensureDatabaseSchema } from "./db/bootstrap.js";
import { db, events, pool } from "./db/index.js";
import { runSeed } from "./db/seed.js";
import { closeRedisConnections } from "./lib/redis.js";

async function start() {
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

  // Disable persistent BullMQ polling loop on serverless Vercel Functions;
  // stale holds are still lazily expired inside PostgreSQL transactions & reads.
  const app = await buildApp({ enableWorker: !env.IS_VERCEL });

  if (!env.IS_VERCEL) {
    const shutdown = async () => {
      app.log.info("Shutting down SeatLock API gracefully...");
      await app.close();
      await closeRedisConnections();
      await pool.end();
      process.exit(0);
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }

  await app.listen({ port: env.EFFECTIVE_PORT, host: env.API_HOST });
  app.log.info(
    `SeatLock API running on http://localhost:${env.EFFECTIVE_PORT} (Swagger docs at /docs)`,
  );
  return app;
}

const appPromise = start().catch((err) => {
  console.error(err);
  process.exit(1);
});

export default appPromise;
