import { z } from "zod";

export const UserRoleSchema = z.enum(["USER", "ADMIN"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const SeatTierSchema = z.enum(["VIP", "GOLD", "STANDARD"]);
export type SeatTier = z.infer<typeof SeatTierSchema>;

export const SeatStatusSchema = z.enum(["AVAILABLE", "HELD", "BOOKED"]);
export type SeatStatus = z.infer<typeof SeatStatusSchema>;

export const HoldStatusSchema = z.enum([
  "ACTIVE",
  "CONVERTED",
  "EXPIRED",
  "RELEASED",
]);
export type HoldStatus = z.infer<typeof HoldStatusSchema>;

export const OrderStatusSchema = z.enum([
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const DemoLoginSchema = z.object({
  role: z.enum(["USER", "ADMIN"]).default("USER"),
});

export const CreateHoldSchema = z.object({
  eventId: z.string().uuid(),
  seatIds: z.array(z.string().uuid()).min(1).max(6),
  ttlSeconds: z.number().int().min(10).max(600).optional(),
});

export const CheckoutOrderSchema = z.object({
  holdId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(128),
  simulateOutcome: z.enum(["SUCCEED", "DECLINE"]).default("SUCCEED"),
});

export const PaymentWebhookSchema = z.object({
  eventKey: z.string().min(8).max(128),
  orderId: z.string().uuid(),
  status: z.enum(["PAID", "FAILED"]),
  paymentRef: z.string().min(4).max(120),
});

export const ConcurrencyLabRunSchema = z.object({
  eventId: z.string().uuid(),
  seatId: z.string().uuid(),
  concurrency: z.number().int().min(2).max(100).default(50),
  autoReleaseAfterMs: z.number().int().min(0).max(15000).default(0),
});

export const CreateEventSchema = z.object({
  title: z.string().trim().min(3).max(120),
  venue: z.string().trim().min(3).max(120),
  category: z.enum(["CONCERT", "CONFERENCE", "COMEDY", "SPORTS"]),
  startsAt: z.string().datetime(),
  description: z.string().trim().min(10).max(600),
  accentColor: z.enum(["indigo", "emerald", "amber", "rose"]).default("indigo"),
  vipPriceCents: z.number().int().min(1000).max(500000).default(24900),
  goldPriceCents: z.number().int().min(500).max(500000).default(14900),
  standardPriceCents: z.number().int().min(500).max(500000).default(7900),
});

export interface SeatDTO {
  id: string;
  eventId: string;
  section: string;
  rowLabel: string;
  seatNumber: number;
  label: string;
  tier: SeatTier;
  priceCents: number;
  status: SeatStatus;
  holdId: string | null;
  heldByUserId: string | null;
  heldUntil: string | null;
  version: number;
}

export interface EventSummaryDTO {
  id: string;
  slug: string;
  title: string;
  venue: string;
  category: string;
  startsAt: string;
  description: string;
  accentColor: string;
  stats: {
    total: number;
    available: number;
    held: number;
    booked: number;
    minPriceCents: number;
    maxPriceCents: number;
    vipPriceCents: number;
    goldPriceCents: number;
    standardPriceCents: number;
  };
}

export interface SeatRealtimeMessage {
  type: "seat.held" | "seat.released" | "seat.booked" | "event.reset";
  eventId: string;
  seatIds: string[];
  status?: SeatStatus;
  holdId?: string | null;
  heldByUserId?: string | null;
  heldUntil?: string | null;
  timestamp: string;
}

export interface ConcurrencyLabAttempt {
  requestIndex: number;
  virtualUser: string;
  statusCode: number;
  outcome: "WON_LOCK" | "REJECTED_REDIS_LOCK" | "REJECTED_DB_CONFLICT" | "ERROR";
  latencyMs: number;
  holdId?: string;
}

export interface ConcurrencyLabResult {
  seatId: string;
  seatLabel: string;
  concurrency: number;
  winners: number;
  conflicts: number;
  redisRejected: number;
  dbRejected: number;
  errors: number;
  doubleBookingsDetected: number;
  dbConfirmedActiveHoldsForSeat: number;
  durationMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  winnerHoldId: string | null;
  autoReleased: boolean;
  attempts: ConcurrencyLabAttempt[];
}

export function formatCurrency(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
