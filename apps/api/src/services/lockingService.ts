import { randomUUID } from "node:crypto";
import type {
  ConcurrencyLabAttempt,
  ConcurrencyLabResult,
} from "@seatlock/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { env } from "../config/env.js";
import {
  auditLogs,
  db,
  holds,
  orderSeats,
  orders,
  seats,
  users,
  webhookEvents,
} from "../db/index.js";
import { signWebhookPayload, verifyWebhookSignature } from "../lib/crypto.js";
import { publishSeatUpdate } from "../lib/realtime.js";
import { acquireSeatLocks, releaseSeatLocks } from "../lib/redis.js";
import {
  cancelHoldExpiry,
  scheduleHoldExpiry,
} from "../queues/holdExpiryQueue.js";

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public meta?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class SeatConflictError extends AppError {
  constructor(
    public source: "REDIS_LOCK" | "DB_CONFLICT",
    message: string,
    meta?: Record<string, unknown>,
  ) {
    super(409, source, message, meta);
    this.name = "SeatConflictError";
  }
}

export interface HoldSeatsInput {
  eventId: string;
  seatIds: string[];
  userId: string;
  ttlSeconds?: number;
  bypassRedisLock?: boolean;
}

export async function holdSeats(input: HoldSeatsInput) {
  const uniqueSeatIds = [...new Set(input.seatIds)].sort();
  if (uniqueSeatIds.length === 0) {
    throw new AppError(400, "INVALID_SEATS", "Select at least one seat.");
  }

  const ttlSeconds = input.ttlSeconds ?? env.HOLD_TTL_SECONDS;
  const ttlMs = ttlSeconds * 1000;
  const lockToken = randomUUID();

  // Layer 1: Fast-path Redis distributed lock (NX + PX) absorbs burst contention
  if (!input.bypassRedisLock) {
    const lockResult = await acquireSeatLocks(uniqueSeatIds, lockToken, ttlMs);
    if (!lockResult.acquired) {
      throw new SeatConflictError(
        "REDIS_LOCK",
        "Seat is currently locked by another buyer.",
        { conflictedSeatId: lockResult.conflictedSeatId },
      );
    }
  }

  try {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    // Layer 2: Authoritative PostgreSQL transaction with SELECT ... FOR UPDATE
    const result = await db.transaction(async (tx) => {
      const lockedSeats = await tx
        .select()
        .from(seats)
        .where(
          and(
            eq(seats.eventId, input.eventId),
            inArray(seats.id, uniqueSeatIds),
          ),
        )
        .orderBy(asc(seats.id))
        .for("update");

      if (lockedSeats.length !== uniqueSeatIds.length) {
        throw new AppError(
          404,
          "SEAT_NOT_FOUND",
          "One or more selected seats do not exist for this event.",
        );
      }

      const expiredHoldIds = new Set<string>();
      for (const seat of lockedSeats) {
        if (seat.status === "BOOKED") {
          throw new SeatConflictError(
            "DB_CONFLICT",
            `Seat ${seat.rowLabel}${seat.seatNumber} is already booked.`,
            { seatId: seat.id },
          );
        }
        if (seat.status === "HELD") {
          const isExpired =
            seat.heldUntil !== null && seat.heldUntil.getTime() <= now.getTime();
          if (!isExpired) {
            throw new SeatConflictError(
              "DB_CONFLICT",
              `Seat ${seat.rowLabel}${seat.seatNumber} is currently held.`,
              { seatId: seat.id, heldUntil: seat.heldUntil },
            );
          }
          if (seat.holdId) expiredHoldIds.add(seat.holdId);
        }
      }

      // Lazily mark any expired holds whose seats we just reclaimed
      if (expiredHoldIds.size > 0) {
        await tx
          .update(holds)
          .set({ status: "EXPIRED", updatedAt: now })
          .where(
            and(
              inArray(holds.id, [...expiredHoldIds]),
              eq(holds.status, "ACTIVE"),
            ),
          );
      }

      const [hold] = await tx
        .insert(holds)
        .values({
          eventId: input.eventId,
          userId: input.userId,
          status: "ACTIVE",
          expiresAt,
        })
        .returning();

      if (!hold) {
        throw new AppError(500, "HOLD_CREATE_FAILED", "Could not create hold.");
      }

      const updatedSeats = await tx
        .update(seats)
        .set({
          status: "HELD",
          holdId: hold.id,
          heldByUserId: input.userId,
          heldUntil: expiresAt,
          version: sql`${seats.version} + 1`,
        })
        .where(inArray(seats.id, uniqueSeatIds))
        .returning();

      await tx.insert(auditLogs).values({
        eventId: input.eventId,
        actorId: input.userId,
        action: "SEAT_HELD",
        metadata: {
          holdId: hold.id,
          seatIds: uniqueSeatIds,
          seatLabels: updatedSeats.map((s) => `${s.rowLabel}${s.seatNumber}`),
          expiresAt: expiresAt.toISOString(),
        },
      });

      return { hold, seats: updatedSeats };
    });

    // Schedule delayed BullMQ cleanup job (when worker runs) & broadcast live update
    if (!env.IS_VERCEL) {
      await scheduleHoldExpiry(result.hold.id, ttlMs);
    }
    await publishSeatUpdate({
      type: "seat.held",
      eventId: input.eventId,
      seatIds: uniqueSeatIds,
      status: "HELD",
      holdId: result.hold.id,
      heldByUserId: input.userId,
      heldUntil: result.hold.expiresAt.toISOString(),
      timestamp: new Date().toISOString(),
    });

    return result;
  } catch (error) {
    if (!input.bypassRedisLock) {
      await releaseSeatLocks(uniqueSeatIds, lockToken);
    }
    throw error;
  }
}

export async function releaseHold(params: {
  holdId: string;
  actorUserId?: string;
  actorRole?: "USER" | "ADMIN";
  reason: "RELEASED" | "EXPIRED";
  isSystem?: boolean;
}) {
  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const [hold] = await tx
      .select()
      .from(holds)
      .where(eq(holds.id, params.holdId))
      .for("update");

    if (!hold) {
      if (params.isSystem) return null;
      throw new AppError(404, "HOLD_NOT_FOUND", "Hold not found.");
    }

    if (hold.status !== "ACTIVE") {
      return null;
    }

    if (
      !params.isSystem &&
      params.actorRole !== "ADMIN" &&
      hold.userId !== params.actorUserId
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You do not have permission to release this hold.",
      );
    }

    // For expiry worker: double-check hold actually expired (guards against premature run)
    if (
      params.reason === "EXPIRED" &&
      hold.expiresAt.getTime() > now.getTime() + 500
    ) {
      return null;
    }

    await tx
      .update(holds)
      .set({ status: params.reason, updatedAt: now })
      .where(eq(holds.id, hold.id));

    const releasedSeats = await tx
      .update(seats)
      .set({
        status: "AVAILABLE",
        holdId: null,
        heldByUserId: null,
        heldUntil: null,
        version: sql`${seats.version} + 1`,
      })
      .where(and(eq(seats.holdId, hold.id), eq(seats.status, "HELD")))
      .returning();

    await tx.insert(auditLogs).values({
      eventId: hold.eventId,
      actorId: params.actorUserId ?? null,
      action: params.reason === "EXPIRED" ? "HOLD_EXPIRED" : "HOLD_RELEASED",
      metadata: {
        holdId: hold.id,
        seatIds: releasedSeats.map((s) => s.id),
      },
    });

    return {
      holdId: hold.id,
      eventId: hold.eventId,
      seatIds: releasedSeats.map((s) => s.id),
    };
  });

  if (!txResult) return null;

  await releaseSeatLocks(txResult.seatIds);
  if (params.reason === "RELEASED" && !env.IS_VERCEL) {
    await cancelHoldExpiry(txResult.holdId);
  }

  if (txResult.seatIds.length > 0) {
    await publishSeatUpdate({
      type: "seat.released",
      eventId: txResult.eventId,
      seatIds: txResult.seatIds,
      status: "AVAILABLE",
      holdId: null,
      heldByUserId: null,
      heldUntil: null,
      timestamp: new Date().toISOString(),
    });
  }

  return txResult;
}

export async function createCheckoutOrder(params: {
  holdId: string;
  userId: string;
  idempotencyKey: string;
  simulateOutcome: "SUCCEED" | "DECLINE";
}) {
  // Fast idempotency check
  const existing = await db.query.orders.findFirst({
    where: eq(orders.idempotencyKey, params.idempotencyKey),
  });

  if (existing) {
    if (existing.userId !== params.userId) {
      throw new AppError(
        409,
        "IDEMPOTENCY_KEY_CONFLICT",
        "Idempotency key belongs to another user.",
      );
    }
    const existingSeats = await db
      .select({
        seatId: orderSeats.seatId,
        priceCents: orderSeats.priceCents,
        section: seats.section,
        rowLabel: seats.rowLabel,
        seatNumber: seats.seatNumber,
        tier: seats.tier,
      })
      .from(orderSeats)
      .innerJoin(seats, eq(orderSeats.seatId, seats.id))
      .where(eq(orderSeats.orderId, existing.id));

    return {
      order: existing,
      seats: existingSeats,
      idempotentReplay: true,
      webhookDebug: buildSignedWebhookPayload(
        existing.id,
        existing.status === "FAILED" ? "FAILED" : "PAID",
        existing.paymentRef ?? `pay_${existing.id.slice(0, 12)}`,
        `wh_${params.idempotencyKey}`,
      ),
    };
  }

  const now = new Date();
  const created = await db.transaction(async (tx) => {
    const [hold] = await tx
      .select()
      .from(holds)
      .where(eq(holds.id, params.holdId))
      .for("update");

    if (!hold) {
      throw new AppError(404, "HOLD_NOT_FOUND", "Seat hold not found.");
    }
    if (hold.userId !== params.userId) {
      throw new AppError(403, "FORBIDDEN", "This hold belongs to another user.");
    }
    if (hold.status !== "ACTIVE" || hold.expiresAt.getTime() <= now.getTime()) {
      throw new AppError(
        410,
        "HOLD_EXPIRED",
        "Your seat hold has expired. Please select seats again.",
      );
    }

    const heldSeats = await tx
      .select()
      .from(seats)
      .where(and(eq(seats.holdId, hold.id), eq(seats.status, "HELD")))
      .orderBy(asc(seats.id))
      .for("update");

    if (heldSeats.length === 0) {
      throw new AppError(
        409,
        "NO_HELD_SEATS",
        "No active seats remain on this hold.",
      );
    }

    const totalCents = heldSeats.reduce((acc, s) => acc + s.priceCents, 0);
    const paymentRef = `pay_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    const [order] = await tx
      .insert(orders)
      .values({
        holdId: hold.id,
        eventId: hold.eventId,
        userId: params.userId,
        totalCents,
        status: "PENDING",
        idempotencyKey: params.idempotencyKey,
        paymentRef,
      })
      .returning();

    if (!order) {
      throw new AppError(500, "ORDER_CREATE_FAILED", "Could not create order.");
    }

    // Protected by partial unique index order_seats_active_seat_uidx
    await tx.insert(orderSeats).values(
      heldSeats.map((s) => ({
        orderId: order.id,
        seatId: s.id,
        priceCents: s.priceCents,
        isActive: true,
      })),
    );

    await tx.insert(auditLogs).values({
      eventId: hold.eventId,
      actorId: params.userId,
      action: "ORDER_CREATED",
      metadata: {
        orderId: order.id,
        holdId: hold.id,
        totalCents,
        idempotencyKey: params.idempotencyKey,
      },
    });

    return { order, heldSeats, paymentRef };
  });

  // Dispatch signed simulated payment webhook through the exact same webhook pipeline
  const webhookPayload = buildSignedWebhookPayload(
    created.order.id,
    params.simulateOutcome === "SUCCEED" ? "PAID" : "FAILED",
    created.paymentRef,
    `wh_${params.idempotencyKey}`,
  );

  const webhookResult = await processPaymentWebhook({
    rawBody: webhookPayload.rawBody,
    signature: webhookPayload.signature,
    payload: webhookPayload.body,
  });

  return {
    order: webhookResult.order,
    seats: created.heldSeats.map((s) => ({
      seatId: s.id,
      priceCents: s.priceCents,
      section: s.section,
      rowLabel: s.rowLabel,
      seatNumber: s.seatNumber,
      tier: s.tier,
    })),
    idempotentReplay: false,
    webhookDebug: webhookPayload,
  };
}

export function buildSignedWebhookPayload(
  orderId: string,
  status: "PAID" | "FAILED",
  paymentRef: string,
  eventKey: string,
) {
  const body = { eventKey, orderId, status, paymentRef };
  const rawBody = JSON.stringify(body);
  const signature = signWebhookPayload(rawBody, env.WEBHOOK_SECRET);
  return { body, rawBody, signature };
}

export async function processPaymentWebhook(params: {
  rawBody: string;
  signature: string | undefined;
  payload: {
    eventKey: string;
    orderId: string;
    status: "PAID" | "FAILED";
    paymentRef: string;
  };
}) {
  const valid = verifyWebhookSignature(
    params.rawBody,
    params.signature,
    env.WEBHOOK_SECRET,
  );
  if (!valid) {
    throw new AppError(
      401,
      "INVALID_WEBHOOK_SIGNATURE",
      "Webhook HMAC signature verification failed.",
    );
  }

  const now = new Date();
  const txOutcome = await db.transaction(async (tx) => {
    // Atomic deduplication via UNIQUE(event_key)
    const insertedEvents = await tx
      .insert(webhookEvents)
      .values({
        eventKey: params.payload.eventKey,
        orderId: params.payload.orderId,
        status: params.payload.status,
        payload: params.payload,
      })
      .onConflictDoNothing({ target: webhookEvents.eventKey })
      .returning();

    if (insertedEvents.length === 0) {
      const existingOrder = await tx.query.orders.findFirst({
        where: eq(orders.id, params.payload.orderId),
      });
      if (!existingOrder) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.");
      }
      return {
        deduplicated: true,
        order: existingOrder,
        eventId: existingOrder.eventId,
        seatIds: [] as string[],
        holdId: existingOrder.holdId,
        broadcastType: null as null | "seat.booked" | "seat.released",
      };
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, params.payload.orderId))
      .for("update");

    if (!order) {
      throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.");
    }

    const linkedOrderSeats = await tx
      .select()
      .from(orderSeats)
      .where(eq(orderSeats.orderId, order.id));
    const seatIds = linkedOrderSeats.map((os) => os.seatId);

    if (params.payload.status === "PAID") {
      const [updatedOrder] = await tx
        .update(orders)
        .set({
          status: "PAID",
          paymentRef: params.payload.paymentRef,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id))
        .returning();

      await tx
        .update(holds)
        .set({ status: "CONVERTED", updatedAt: now })
        .where(eq(holds.id, order.holdId));

      await tx
        .update(seats)
        .set({
          status: "BOOKED",
          heldUntil: null,
          version: sql`${seats.version} + 1`,
        })
        .where(inArray(seats.id, seatIds));

      await tx.insert(auditLogs).values({
        eventId: order.eventId,
        actorId: order.userId,
        action: "ORDER_PAID_WEBHOOK",
        metadata: {
          orderId: order.id,
          eventKey: params.payload.eventKey,
          paymentRef: params.payload.paymentRef,
          seatCount: seatIds.length,
          totalCents: order.totalCents,
        },
      });

      return {
        deduplicated: false,
        order: updatedOrder!,
        eventId: order.eventId,
        seatIds,
        holdId: order.holdId,
        broadcastType: "seat.booked" as const,
      };
    } else {
      const [updatedOrder] = await tx
        .update(orders)
        .set({
          status: "FAILED",
          paymentRef: params.payload.paymentRef,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id))
        .returning();

      // Deactivate order_seats so partial unique index frees these seats immediately
      await tx
        .update(orderSeats)
        .set({ isActive: false })
        .where(eq(orderSeats.orderId, order.id));

      await tx
        .update(holds)
        .set({ status: "RELEASED", updatedAt: now })
        .where(eq(holds.id, order.holdId));

      await tx
        .update(seats)
        .set({
          status: "AVAILABLE",
          holdId: null,
          heldByUserId: null,
          heldUntil: null,
          version: sql`${seats.version} + 1`,
        })
        .where(inArray(seats.id, seatIds));

      await tx.insert(auditLogs).values({
        eventId: order.eventId,
        actorId: order.userId,
        action: "ORDER_FAILED_WEBHOOK",
        metadata: {
          orderId: order.id,
          eventKey: params.payload.eventKey,
          seatCount: seatIds.length,
        },
      });

      return {
        deduplicated: false,
        order: updatedOrder!,
        eventId: order.eventId,
        seatIds,
        holdId: order.holdId,
        broadcastType: "seat.released" as const,
      };
    }
  });

  if (!txOutcome.deduplicated) {
    if (!env.IS_VERCEL) {
      await cancelHoldExpiry(txOutcome.holdId);
    }
    await releaseSeatLocks(txOutcome.seatIds);

    if (txOutcome.broadcastType && txOutcome.seatIds.length > 0) {
      await publishSeatUpdate({
        type: txOutcome.broadcastType,
        eventId: txOutcome.eventId,
        seatIds: txOutcome.seatIds,
        status: txOutcome.broadcastType === "seat.booked" ? "BOOKED" : "AVAILABLE",
        holdId: txOutcome.broadcastType === "seat.booked" ? txOutcome.holdId : null,
        heldByUserId:
          txOutcome.broadcastType === "seat.booked"
            ? txOutcome.order.userId
            : null,
        heldUntil: null,
        timestamp: new Date().toISOString(),
      });
    }
  }

  return {
    deduplicated: txOutcome.deduplicated,
    order: txOutcome.order,
  };
}

function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1),
  );
  return Number((sortedValues[idx] ?? 0).toFixed(2));
}

export async function runConcurrencyLab(params: {
  eventId: string;
  seatId: string;
  concurrency: number;
  autoReleaseAfterMs: number;
  actorUserId?: string;
}): Promise<ConcurrencyLabResult> {
  const [targetSeat] = await db
    .select()
    .from(seats)
    .where(and(eq(seats.id, params.seatId), eq(seats.eventId, params.eventId)));

  if (!targetSeat) {
    throw new AppError(404, "SEAT_NOT_FOUND", "Target seat not found.");
  }
  if (targetSeat.status !== "AVAILABLE") {
    throw new AppError(
      409,
      "SEAT_NOT_AVAILABLE",
      `Seat ${targetSeat.rowLabel}${targetSeat.seatNumber} must be AVAILABLE before starting a race test.`,
    );
  }

  // Resolve a valid actor user so holds satisfy FK constraint
  let actorId = params.actorUserId;
  if (!actorId) {
    const demoUser = await db.query.users.findFirst({
      where: eq(users.email, "buyer@seatlock.dev"),
    });
    if (!demoUser) {
      throw new AppError(500, "MISSING_DEMO_USER", "Demo user not seeded.");
    }
    actorId = demoUser.id;
  }

  const startedAt = performance.now();

  // Launch N genuinely simultaneous hold attempts against the exact same seat
  const attempts: ConcurrencyLabAttempt[] = await Promise.all(
    Array.from({ length: params.concurrency }, async (_, idx) => {
      const reqStart = performance.now();
      const virtualUser = `VirtualBuyer-${String(idx + 1).padStart(2, "0")}`;
      try {
        const res = await holdSeats({
          eventId: params.eventId,
          seatIds: [params.seatId],
          userId: actorId!,
          ttlSeconds: 45,
        });
        return {
          requestIndex: idx + 1,
          virtualUser,
          statusCode: 201,
          outcome: "WON_LOCK" as const,
          latencyMs: Number((performance.now() - reqStart).toFixed(2)),
          holdId: res.hold.id,
        };
      } catch (err) {
        const latencyMs = Number((performance.now() - reqStart).toFixed(2));
        if (err instanceof SeatConflictError) {
          return {
            requestIndex: idx + 1,
            virtualUser,
            statusCode: 409,
            outcome:
              err.source === "REDIS_LOCK"
                ? ("REJECTED_REDIS_LOCK" as const)
                : ("REJECTED_DB_CONFLICT" as const),
            latencyMs,
          };
        }
        return {
          requestIndex: idx + 1,
          virtualUser,
          statusCode: 500,
          outcome: "ERROR" as const,
          latencyMs,
        };
      }
    }),
  );

  const durationMs = Number((performance.now() - startedAt).toFixed(2));

  // Authoritative PostgreSQL verification: count active holds pointing to this seat
  const [dbCheck] = await db
    .select({
      activeSeatCount: sql<number>`count(*)::int`,
    })
    .from(seats)
    .where(and(eq(seats.id, params.seatId), eq(seats.status, "HELD")));

  const winners = attempts.filter((a) => a.outcome === "WON_LOCK");
  const redisRejected = attempts.filter(
    (a) => a.outcome === "REJECTED_REDIS_LOCK",
  ).length;
  const dbRejected = attempts.filter(
    (a) => a.outcome === "REJECTED_DB_CONFLICT",
  ).length;
  const errors = attempts.filter((a) => a.outcome === "ERROR").length;
  const winnerHoldId = winners[0]?.holdId ?? null;
  const doubleBookingsDetected = Math.max(0, winners.length - 1);

  const sortedLatencies = attempts
    .map((a) => a.latencyMs)
    .sort((a, b) => a - b);

  let autoReleased = false;
  if (winnerHoldId && params.autoReleaseAfterMs >= 0) {
    if (params.autoReleaseAfterMs === 0) {
      await releaseHold({
        holdId: winnerHoldId,
        reason: "RELEASED",
        isSystem: true,
      });
      autoReleased = true;
    } else {
      setTimeout(() => {
        releaseHold({
          holdId: winnerHoldId,
          reason: "RELEASED",
          isSystem: true,
        }).catch(() => {});
      }, params.autoReleaseAfterMs).unref();
    }
  }

  await db.insert(auditLogs).values({
    eventId: params.eventId,
    actorId: actorId ?? null,
    action: "CONCURRENCY_LAB_RUN",
    metadata: {
      seatId: params.seatId,
      seatLabel: `${targetSeat.rowLabel}${targetSeat.seatNumber}`,
      concurrency: params.concurrency,
      winners: winners.length,
      redisRejected,
      dbRejected,
      doubleBookingsDetected,
      durationMs,
      p95Ms: percentile(sortedLatencies, 95),
    },
  });

  return {
    seatId: targetSeat.id,
    seatLabel: `${targetSeat.rowLabel}${targetSeat.seatNumber}`,
    concurrency: params.concurrency,
    winners: winners.length,
    conflicts: redisRejected + dbRejected,
    redisRejected,
    dbRejected,
    errors,
    doubleBookingsDetected,
    dbConfirmedActiveHoldsForSeat: dbCheck?.activeSeatCount ?? 0,
    durationMs,
    p50Ms: percentile(sortedLatencies, 50),
    p95Ms: percentile(sortedLatencies, 95),
    maxMs: sortedLatencies[sortedLatencies.length - 1] ?? 0,
    winnerHoldId,
    autoReleased,
    attempts,
  };
}
