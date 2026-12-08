import { CreateEventSchema } from "@seatlock/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  auditLogs,
  db,
  events,
  holds,
  orders,
  seats,
  webhookEvents,
} from "../db/index.js";
import { buildVenueSeats } from "../db/seed.js";
import { requireAdmin } from "../plugins/auth.js";
import { releaseHold } from "../services/lockingService.js";

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60);
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

export async function adminRoutes(app: FastifyInstance) {
  app.get(
    "/api/admin/overview",
    { preHandler: [requireAdmin] },
    async () => {
      const [revenueRow] = await db
        .select({
          totalRevenueCents: sql<number>`coalesce(sum(${orders.totalCents}) filter (where ${orders.status} = 'PAID'), 0)::int`,
          paidOrders: sql<number>`count(*) filter (where ${orders.status} = 'PAID')::int`,
          failedOrders: sql<number>`count(*) filter (where ${orders.status} = 'FAILED')::int`,
        })
        .from(orders);

      const [seatRow] = await db
        .select({
          totalSeats: sql<number>`count(*)::int`,
          bookedSeats: sql<number>`count(*) filter (where ${seats.status} = 'BOOKED')::int`,
          heldSeats: sql<number>`count(*) filter (where ${seats.status} = 'HELD' and ${seats.heldUntil} > now())::int`,
        })
        .from(seats);

      const [webhookRow] = await db
        .select({
          processedWebhooks: sql<number>`count(*)::int`,
        })
        .from(webhookEvents);

      const perEvent = await db
        .select({
          eventId: events.id,
          title: events.title,
          slug: events.slug,
          venue: events.venue,
          startsAt: events.startsAt,
          totalSeats: sql<number>`count(${seats.id})::int`,
          bookedSeats: sql<number>`count(${seats.id}) filter (where ${seats.status} = 'BOOKED')::int`,
          heldSeats: sql<number>`count(${seats.id}) filter (where ${seats.status} = 'HELD' and ${seats.heldUntil} > now())::int`,
          revenueCents: sql<number>`coalesce(sum(${seats.priceCents}) filter (where ${seats.status} = 'BOOKED'), 0)::int`,
        })
        .from(events)
        .leftJoin(seats, eq(seats.eventId, events.id))
        .groupBy(events.id);

      const recentLogs = await db
        .select({
          id: auditLogs.id,
          eventId: auditLogs.eventId,
          action: auditLogs.action,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(25);

      const totalSeats = seatRow?.totalSeats ?? 0;
      const bookedSeats = seatRow?.bookedSeats ?? 0;

      return {
        kpis: {
          totalRevenueCents: revenueRow?.totalRevenueCents ?? 0,
          paidOrders: revenueRow?.paidOrders ?? 0,
          failedOrders: revenueRow?.failedOrders ?? 0,
          totalSeats,
          bookedSeats,
          heldSeats: seatRow?.heldSeats ?? 0,
          occupancyPct:
            totalSeats > 0
              ? Number(((bookedSeats / totalSeats) * 100).toFixed(1))
              : 0,
          processedWebhooks: webhookRow?.processedWebhooks ?? 0,
        },
        events: perEvent.map((e) => ({
          ...e,
          startsAt: e.startsAt.toISOString(),
        })),
        recentLogs: recentLogs.map((l) => ({
          ...l,
          createdAt: l.createdAt.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/api/admin/events",
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const body = CreateEventSchema.parse(request.body);
      const slug = slugify(body.title);

      const [created] = await db
        .insert(events)
        .values({
          slug,
          title: body.title,
          venue: body.venue,
          category: body.category,
          startsAt: new Date(body.startsAt),
          description: body.description,
          accentColor: body.accentColor,
        })
        .returning();

      const generatedSeats = buildVenueSeats(created!.id, {
        vip: body.vipPriceCents,
        gold: body.goldPriceCents,
        standard: body.standardPriceCents,
      });

      await db.insert(seats).values(generatedSeats);

      await db.insert(auditLogs).values({
        eventId: created!.id,
        actorId: request.user.id,
        action: "EVENT_CREATED",
        metadata: { title: created!.title, seatCount: generatedSeats.length },
      });

      return reply.code(201).send({
        event: {
          ...created!,
          startsAt: created!.startsAt.toISOString(),
        },
        seatCount: generatedSeats.length,
      });
    },
  );

  app.post(
    "/api/admin/events/:eventId/release-holds",
    { preHandler: [requireAdmin] },
    async (request) => {
      const { eventId } = request.params as { eventId: string };
      const activeHolds = await db
        .select({ id: holds.id })
        .from(holds)
        .where(and(eq(holds.eventId, eventId), eq(holds.status, "ACTIVE")));

      let releasedCount = 0;
      for (const h of activeHolds) {
        const res = await releaseHold({
          holdId: h.id,
          actorUserId: request.user.id,
          actorRole: "ADMIN",
          reason: "RELEASED",
        });
        if (res) releasedCount++;
      }

      return { releasedHolds: releasedCount };
    },
  );
}
