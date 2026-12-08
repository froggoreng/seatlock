import {
  CheckoutOrderSchema,
  CreateHoldSchema,
  PaymentWebhookSchema,
} from "@seatlock/shared";
import { desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db, events, orderSeats, orders, seats } from "../db/index.js";
import { requireAuth } from "../plugins/auth.js";
import {
  createCheckoutOrder,
  holdSeats,
  processPaymentWebhook,
  releaseHold,
} from "../services/lockingService.js";

export async function bookingRoutes(app: FastifyInstance) {
  app.post(
    "/api/holds",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const body = CreateHoldSchema.parse(request.body);
      const result = await holdSeats({
        eventId: body.eventId,
        seatIds: body.seatIds,
        userId: request.user.id,
        ttlSeconds: body.ttlSeconds,
      });

      return reply.code(201).send({
        hold: {
          id: result.hold.id,
          eventId: result.hold.eventId,
          status: result.hold.status,
          expiresAt: result.hold.expiresAt.toISOString(),
        },
        seats: result.seats.map((s) => ({
          id: s.id,
          label: `${s.rowLabel}${s.seatNumber}`,
          section: s.section,
          tier: s.tier,
          priceCents: s.priceCents,
          status: s.status,
          heldUntil: s.heldUntil?.toISOString() ?? null,
        })),
      });
    },
  );

  app.delete(
    "/api/holds/:holdId",
    { preHandler: [requireAuth] },
    async (request) => {
      const { holdId } = request.params as { holdId: string };
      const released = await releaseHold({
        holdId,
        actorUserId: request.user.id,
        actorRole: request.user.role,
        reason: "RELEASED",
      });
      return { released: Boolean(released), holdId };
    },
  );

  app.post(
    "/api/orders/checkout",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const body = CheckoutOrderSchema.parse(request.body);
      const result = await createCheckoutOrder({
        holdId: body.holdId,
        userId: request.user.id,
        idempotencyKey: body.idempotencyKey,
        simulateOutcome: body.simulateOutcome,
      });

      return reply.code(result.idempotentReplay ? 200 : 201).send(result);
    },
  );

  app.get("/api/orders/me", { preHandler: [requireAuth] }, async (request) => {
    const userOrders = await db
      .select({
        id: orders.id,
        eventId: orders.eventId,
        eventTitle: events.title,
        eventSlug: events.slug,
        venue: events.venue,
        startsAt: events.startsAt,
        totalCents: orders.totalCents,
        status: orders.status,
        paymentRef: orders.paymentRef,
        idempotencyKey: orders.idempotencyKey,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .where(eq(orders.userId, request.user.id))
      .orderBy(desc(orders.createdAt));

    const orderIds = userOrders.map((o) => o.id);
    const seatRows =
      orderIds.length > 0
        ? await db
            .select({
              orderId: orderSeats.orderId,
              seatId: orderSeats.seatId,
              priceCents: orderSeats.priceCents,
              section: seats.section,
              rowLabel: seats.rowLabel,
              seatNumber: seats.seatNumber,
              tier: seats.tier,
            })
            .from(orderSeats)
            .innerJoin(seats, eq(orderSeats.seatId, seats.id))
            .where(inArray(orderSeats.orderId, orderIds))
        : [];

    const seatsByOrder = new Map<string, typeof seatRows>();
    for (const row of seatRows) {
      const list = seatsByOrder.get(row.orderId) ?? [];
      list.push(row);
      seatsByOrder.set(row.orderId, list);
    }

    return {
      orders: userOrders.map((o) => ({
        ...o,
        startsAt: o.startsAt.toISOString(),
        createdAt: o.createdAt.toISOString(),
        seats: (seatsByOrder.get(o.id) ?? []).map((s) => ({
          id: s.seatId,
          label: `${s.rowLabel}${s.seatNumber}`,
          section: s.section,
          tier: s.tier,
          priceCents: s.priceCents,
        })),
      })),
    };
  });

  app.post("/api/webhooks/payments", async (request) => {
    const payload = PaymentWebhookSchema.parse(request.body);
    const rawBody =
      (request as unknown as { rawBody?: string }).rawBody ??
      JSON.stringify(request.body);
    const signature = request.headers["x-seatlock-signature"] as
      | string
      | undefined;

    const result = await processPaymentWebhook({
      rawBody,
      signature,
      payload,
    });

    return {
      received: true,
      deduplicated: result.deduplicated,
      orderId: result.order.id,
      status: result.order.status,
    };
  });
}
