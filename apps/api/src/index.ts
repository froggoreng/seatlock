import { sql } from "drizzle-orm";
import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { db, events, pool } from "./db/index.js";
import { runSeed } from "./db/seed.js";
import { closeRedisConnections } from "./lib/redis.js";

if (env.AUTO_SEED === "true") {
  try {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(events);
    if ((row?.count ?? 0) === 0) {
      await runSeed();
      console.log("Auto-seeded initial SeatLock venues and demo accounts.");
    }
  } catch (err) {
    console.warn(
      "Auto-seed skipped (ensure db:push has been run):",
      err instanceof Error ? err.message : err,
    );
  }
}

const app = await buildApp({ enableWorker: true });

const shutdown = async () => {
  app.log.info("Shutting down SeatLock API gracefully...");
  await app.close();
  await closeRedisConnections();
  await pool.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

try {
  await app.listen({ port: env.EFFECTIVE_PORT, host: env.API_HOST });
  app.log.info(
    `SeatLock API running on http://localhost:${env.EFFECTIVE_PORT} (Swagger docs at /docs)`,
  );
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
