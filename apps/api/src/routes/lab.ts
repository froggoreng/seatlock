import { ConcurrencyLabRunSchema } from "@seatlock/shared";
import type { FastifyInstance } from "fastify";
import { optionalAuth } from "../plugins/auth.js";
import { runConcurrencyLab } from "../services/lockingService.js";

export async function labRoutes(app: FastifyInstance) {
  app.post(
    "/api/lab/concurrency",
    {
      preHandler: [optionalAuth],
      config: {
        rateLimit: {
          max: 25,
          timeWindow: "1 minute",
        },
      },
    },
    async (request) => {
      const body = ConcurrencyLabRunSchema.parse(request.body);
      const result = await runConcurrencyLab({
        eventId: body.eventId,
        seatId: body.seatId,
        concurrency: body.concurrency,
        autoReleaseAfterMs: body.autoReleaseAfterMs,
        actorUserId: request.user?.id,
      });

      return result;
    },
  );
}
