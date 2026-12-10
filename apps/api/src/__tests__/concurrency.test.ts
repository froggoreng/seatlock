import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../createApp.js";
import { db, events, orderSeats, pool, seats, users } from "../db/index.js";
import { runSeed } from "../db/seed.js";
import { closeRedisConnections, redis } from "../lib/redis.js";
import {
  holdSeats,
  releaseHold,
  runConcurrencyLab,
} from "../services/lockingService.js";

describe("SeatLock Concurrency, Expiry & Webhook Idempotency", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let eventId: string;
  let buyerId: string;
  let buyerToken: string;

  beforeAll(async () => {
    await runSeed();
    app = await buildApp({ enableWorker: true, logger: false });
    await app.ready();

    const event = await db.query.events.findFirst({
      where: eq(events.slug, "neon-horizon-world-tour-2026"),
    });
    if (!event) throw new Error("Seeded event missing");
    eventId = event.id;

    const buyer = await db.query.users.findFirst({
      where: eq(users.email, "buyer@seatlock.dev"),
    });
    if (!buyer) throw new Error("Seeded buyer missing");
    buyerId = buyer.id;

    const loginRes = await app.inject({
      method: "POST",
      url: "/api/auth/demo",
      payload: { role: "USER" },
    });
    expect(loginRes.statusCode).toBe(200);
    buyerToken = loginRes.json().token;
  });

  afterAll(async () => {
    await app.close();
    await closeRedisConnections();
    await pool.end();
  });

  async function pickAvailableSeat() {
    const [seat] = await db
      .select()
      .from(seats)
      .where(and(eq(seats.eventId, eventId), eq(seats.status, "AVAILABLE")))
      .limit(1);
    if (!seat) throw new Error("No available seat found for test");
    return seat;
  }

  it("allows exactly 1 winner out of 50 concurrent Redis+DB hold requests with zero double-bookings", async () => {
    const targetSeat = await pickAvailableSeat();

    const result = await runConcurrencyLab({
      eventId,
      seatId: targetSeat.id,
      concurrency: 50,
      autoReleaseAfterMs: 0,
      actorUserId: buyerId,
    });

    expect(result.winners).toBe(1);
    expect(result.conflicts).toBe(49);
    expect(result.errors).toBe(0);
    expect(result.doubleBookingsDetected).toBe(0);
    expect(result.dbConfirmedActiveHoldsForSeat).toBe(1);
    expect(result.autoReleased).toBe(true);
  });

  it("guarantees zero double-bookings at the PostgreSQL SELECT FOR UPDATE layer even if Redis locks are bypassed", async () => {
    const targetSeat = await pickAvailableSeat();

    const outcomes = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        holdSeats({
          eventId,
          seatIds: [targetSeat.id],
          userId: buyerId,
          ttlSeconds: 30,
          bypassRedisLock: true,
        }),
      ),
    );

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o) => o.status === "rejected");

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(19);

    const winnerHold = (
      fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof holdSeats>>>
    ).value.hold;

    await releaseHold({
      holdId: winnerHold.id,
      reason: "RELEASED",
      isSystem: true,
    });
  });

  it("deduplicates replayed HMAC payment webhooks and rejects tampered signatures", async () => {
    const targetSeat = await pickAvailableSeat();

    // 1. Hold seat via HTTP API
    const holdRes = await app.inject({
      method: "POST",
      url: "/api/holds",
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { eventId, seatIds: [targetSeat.id], ttlSeconds: 120 },
    });
    expect(holdRes.statusCode).toBe(201);
    const holdId = holdRes.json().hold.id as string;

    // 2. Checkout with idempotency key
    const idempotencyKey = `test-idem-${randomUUID()}`;
    const checkoutRes = await app.inject({
      method: "POST",
      url: "/api/orders/checkout",
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { holdId, idempotencyKey, simulateOutcome: "SUCCEED" },
    });
    expect(checkoutRes.statusCode).toBe(201);
    const checkoutJson = checkoutRes.json();
    expect(checkoutJson.order.status).toBe("PAID");

    // 3. Replaying checkout with the same idempotency key returns same order
    const replayCheckout = await app.inject({
      method: "POST",
      url: "/api/orders/checkout",
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { holdId, idempotencyKey, simulateOutcome: "SUCCEED" },
    });
    expect(replayCheckout.statusCode).toBe(200);
    expect(replayCheckout.json().idempotentReplay).toBe(true);
    expect(replayCheckout.json().order.id).toBe(checkoutJson.order.id);

    // 4. Replaying the exact signed webhook returns deduplicated=true without mutating state
    const webhookRes = await app.inject({
      method: "POST",
      url: "/api/webhooks/payments",
      headers: {
        "content-type": "application/json",
        "x-seatlock-signature": checkoutJson.webhookDebug.signature,
      },
      payload: checkoutJson.webhookDebug.rawBody,
    });
    expect(webhookRes.statusCode).toBe(200);
    expect(webhookRes.json().deduplicated).toBe(true);

    // 5. Tampered signature is rejected with 401
    const badSigRes = await app.inject({
      method: "POST",
      url: "/api/webhooks/payments",
      headers: {
        "content-type": "application/json",
        "x-seatlock-signature": "0000000000000000000000000000000000000000000000000000000000000000",
      },
      payload: checkoutJson.webhookDebug.rawBody,
    });
    expect(badSigRes.statusCode).toBe(401);

    // Cleanup test order seat back to available so seeded venue stays fresh
    await db
      .update(orderSeats)
      .set({ isActive: false })
      .where(eq(orderSeats.orderId, checkoutJson.order.id));
    await db
      .update(seats)
      .set({
        status: "AVAILABLE",
        holdId: null,
        heldByUserId: null,
        heldUntil: null,
      })
      .where(eq(seats.id, targetSeat.id));
    await redis?.del(`seatlock:lock:seat:${targetSeat.id}`);
  });

  it("automatically expires a hold via the BullMQ delayed worker and frees the seat", async () => {
    const targetSeat = await pickAvailableSeat();

    const { hold } = await holdSeats({
      eventId,
      seatIds: [targetSeat.id],
      userId: buyerId,
      ttlSeconds: 1,
    });

    // Wait briefly for BullMQ delayed job (1s TTL + worker processing buffer)
    await new Promise((r) => setTimeout(r, 2500));

    const [reloaded] = await db
      .select()
      .from(seats)
      .where(eq(seats.id, targetSeat.id));

    expect(reloaded?.status).toBe("AVAILABLE");
    expect(reloaded?.holdId).toBeNull();
    expect(hold.id).toBeTruthy();
  });
});
