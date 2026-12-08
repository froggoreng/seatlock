import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db, events, holds, seats } from "../db/index.js";
import { subscribeEventStream } from "../lib/realtime.js";
import { optionalAuth } from "../plugins/auth.js";
import { AppError } from "../services/lockingService.js";

export async function eventRoutes(app: FastifyInstance) {
  app.get("/api/events", async () => {
    const allEvents = await db
      .select()
      .from(events)
      .orderBy(asc(events.startsAt));

    const seatStats = await db
      .select({
        eventId: seats.eventId,
        total: sql<number>`count(*)::int`,
        available: sql<number>`count(*) filter (where ${seats.status} = 'AVAILABLE' or (${seats.status} = 'HELD' and ${seats.heldUntil} <= now()))::int`,
        held: sql<number>`count(*) filter (where ${seats.status} = 'HELD' and ${seats.heldUntil} > now())::int`,
        booked: sql<number>`count(*) filter (where ${seats.status} = 'BOOKED')::int`,
        minPriceCents: sql<number>`coalesce(min(${seats.priceCents}), 0)::int`,
        maxPriceCents: sql<number>`coalesce(max(${seats.priceCents}), 0)::int`,
        vipPriceCents: sql<number>`coalesce(min(${seats.priceCents}) filter (where ${seats.tier} = 'VIP'), 0)::int`,
        goldPriceCents: sql<number>`coalesce(min(${seats.priceCents}) filter (where ${seats.tier} = 'GOLD'), 0)::int`,
        standardPriceCents: sql<number>`coalesce(min(${seats.priceCents}) filter (where ${seats.tier} = 'STANDARD'), 0)::int`,
      })
      .from(seats)
      .groupBy(seats.eventId);

    const statsMap = new Map(seatStats.map((s) => [s.eventId, s]));

    return {
      events: allEvents.map((ev) => ({
        id: ev.id,
        slug: ev.slug,
        title: ev.title,
        venue: ev.venue,
        category: ev.category,
        startsAt: ev.startsAt.toISOString(),
        description: ev.description,
        accentColor: ev.accentColor,
        stats: statsMap.get(ev.id) ?? {
          total: 0,
          available: 0,
          held: 0,
          booked: 0,
          minPriceCents: 0,
          maxPriceCents: 0,
          vipPriceCents: 0,
          goldPriceCents: 0,
          standardPriceCents: 0,
        },
      })),
    };
  });

  app.get(
    "/api/events/:slug",
    { preHandler: [optionalAuth] },
    async (request) => {
      const { slug } = request.params as { slug: string };
      const event = await db.query.events.findFirst({
        where: eq(events.slug, slug),
      });
      if (!event) {
        throw new AppError(404, "EVENT_NOT_FOUND", "Event not found.");
      }

      const now = Date.now();
      const eventSeats = await db
        .select()
        .from(seats)
        .where(eq(seats.eventId, event.id))
        .orderBy(asc(seats.rowLabel), asc(seats.seatNumber));

      const normalizedSeats = eventSeats.map((s) => {
        const isExpiredHold =
          s.status === "HELD" &&
          s.heldUntil !== null &&
          s.heldUntil.getTime() <= now;
        return {
          id: s.id,
          eventId: s.eventId,
          section: s.section,
          rowLabel: s.rowLabel,
          seatNumber: s.seatNumber,
          label: `${s.rowLabel}${s.seatNumber}`,
          tier: s.tier,
          priceCents: s.priceCents,
          status: isExpiredHold ? ("AVAILABLE" as const) : s.status,
          holdId: isExpiredHold ? null : s.holdId,
          heldByUserId: isExpiredHold ? null : s.heldByUserId,
          heldUntil: isExpiredHold ? null : s.heldUntil?.toISOString() ?? null,
          version: s.version,
        };
      });

      let activeHold = null;
      if (request.user) {
        const userHolds = await db
          .select()
          .from(holds)
          .where(
            and(
              eq(holds.eventId, event.id),
              eq(holds.userId, request.user.id),
              eq(holds.status, "ACTIVE"),
            ),
          );
        const validHold = userHolds.find((h) => h.expiresAt.getTime() > now);
        if (validHold) {
          const holdSeatIds = normalizedSeats
            .filter((s) => s.holdId === validHold.id)
            .map((s) => s.id);
          activeHold = {
            id: validHold.id,
            expiresAt: validHold.expiresAt.toISOString(),
            seatIds: holdSeatIds,
          };
        }
      }

      return {
        event: {
          id: event.id,
          slug: event.slug,
          title: event.title,
          venue: event.venue,
          category: event.category,
          startsAt: event.startsAt.toISOString(),
          description: event.description,
          accentColor: event.accentColor,
        },
        seats: normalizedSeats,
        activeHold,
      };
    },
  );

  // Real-time Server-Sent Events stream backed by Redis Pub/Sub
  app.get("/api/events/:eventId/stream", async (request, reply) => {
    const { eventId } = request.params as { eventId: string };

    const origin = request.headers.origin;
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...(origin
        ? {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
          }
        : {}),
    });

    reply.raw.write(
      `event: connected\ndata: ${JSON.stringify({ eventId, ts: new Date().toISOString() })}\n\n`,
    );

    const unsubscribe = subscribeEventStream(eventId, (message) => {
      reply.raw.write(
        `event: seat-update\ndata: ${JSON.stringify(message)}\n\n`,
      );
    });

    const heartbeat = setInterval(() => {
      reply.raw.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20_000);

    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    return reply;
  });
}
