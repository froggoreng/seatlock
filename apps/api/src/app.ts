import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { sql } from "drizzle-orm";
import Fastify from "fastify";
import { ZodError } from "zod";
import { env } from "./config/env.js";
import { db } from "./db/index.js";
import { initRealtimeBus } from "./lib/realtime.js";
import { redis } from "./lib/redis.js";
import { startHoldExpiryWorker } from "./queues/holdExpiryQueue.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { bookingRoutes } from "./routes/bookings.js";
import { eventRoutes } from "./routes/events.js";
import { labRoutes } from "./routes/lab.js";
import { AppError, releaseHold } from "./services/lockingService.js";

export async function buildApp(options?: {
  enableWorker?: boolean;
  logger?: boolean;
}) {
  const app = Fastify({
    logger: options?.logger ?? env.NODE_ENV !== "test",
  });

  // Preserve exact raw JSON body for HMAC webhook verification
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (request, body, done) => {
      const str = typeof body === "string" ? body : body.toString("utf8");
      (request as unknown as { rawBody?: string }).rawBody = str;
      if (str.trim() === "") {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(str));
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  await app.register(cors, {
    origin: (origin, cb) => {
      if (
        !origin ||
        env.ALLOWED_ORIGINS.includes(origin) ||
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:")
      ) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  await app.register(cookie);

  await app.register(jwt, {
    secret: env.JWT_SECRET,
    cookie: {
      cookieName: "seatlock_token",
      signed: false,
    },
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    ...(redis ? { redis } : {}),
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: "SeatLock API",
        description:
          "High-concurrency event ticketing & distributed seat-locking engine with Redis NX locks, PostgreSQL FOR UPDATE transactions, BullMQ expiry workers, SSE real-time updates, and HMAC-signed idempotent payment webhooks.",
        version: "1.0.0",
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: "/docs",
  });

  await initRealtimeBus();

  // Health & readiness probe
  app.get("/api/health", async (_request, reply) => {
    try {
      await db.execute(sql`select 1`);
      let redisStatus = "not_configured (postgres-lock fallback)";
      if (redis) {
        const pong = await redis.ping();
        redisStatus = pong === "PONG" ? "connected" : pong;
      }
      return {
        status: "ok",
        postgres: "connected",
        redis: redisStatus,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      return reply.code(503).send({
        status: "degraded",
        error: err instanceof Error ? err.message : "Healthcheck failed",
      });
    }
  });

  await app.register(authRoutes);
  await app.register(eventRoutes);
  await app.register(bookingRoutes);
  await app.register(labRoutes);
  await app.register(adminRoutes);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          meta: error.meta,
        },
      });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          issues: error.flatten().fieldErrors,
        },
      });
    }

    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;

    if (statusCode >= 500) {
      app.log.error(error);
    }

    return reply.code(statusCode).send({
      error: {
        code: statusCode === 429 ? "RATE_LIMITED" : "INTERNAL_ERROR",
        message:
          statusCode === 500
            ? "An unexpected error occurred."
            : error instanceof Error
              ? error.message
              : "Request failed.",
      },
    });
  });

  let stopWorker: (() => Promise<void>) | null = null;
  if (options?.enableWorker !== false) {
    const started = startHoldExpiryWorker(async (holdId) => {
      await releaseHold({
        holdId,
        reason: "EXPIRED",
        isSystem: true,
      });
    });
    stopWorker = started.stop;
  }

  app.addHook("onClose", async () => {
    if (stopWorker) {
      await stopWorker();
    }
  });

  return app;
}
