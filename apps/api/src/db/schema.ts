import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["USER", "ADMIN"]);
export const seatTierEnum = pgEnum("seat_tier", ["VIP", "GOLD", "STANDARD"]);
export const seatStatusEnum = pgEnum("seat_status", [
  "AVAILABLE",
  "HELD",
  "BOOKED",
]);
export const holdStatusEnum = pgEnum("hold_status", [
  "ACTIVE",
  "CONVERTED",
  "EXPIRED",
  "RELEASED",
]);
export const orderStatusEnum = pgEnum("order_status", [
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELLED",
]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: varchar("email", { length: 120 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  role: userRoleEnum("role").notNull().default("USER"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const events = pgTable("events", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  title: varchar("title", { length: 140 }).notNull(),
  venue: varchar("venue", { length: 140 }).notNull(),
  category: varchar("category", { length: 40 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  description: text("description").notNull(),
  accentColor: varchar("accent_color", { length: 24 })
    .notNull()
    .default("indigo"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const holds = pgTable(
  "holds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: holdStatusEnum("status").notNull().default("ACTIVE"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("holds_event_status_idx").on(table.eventId, table.status),
    index("holds_user_idx").on(table.userId),
  ],
);

export const seats = pgTable(
  "seats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    section: varchar("section", { length: 32 }).notNull(),
    rowLabel: varchar("row_label", { length: 8 }).notNull(),
    seatNumber: integer("seat_number").notNull(),
    tier: seatTierEnum("tier").notNull(),
    priceCents: integer("price_cents").notNull(),
    status: seatStatusEnum("status").notNull().default("AVAILABLE"),
    holdId: uuid("hold_id").references(() => holds.id, {
      onDelete: "set null",
    }),
    heldByUserId: uuid("held_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    heldUntil: timestamp("held_until", { withTimezone: true }),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    uniqueIndex("seats_event_position_uidx").on(
      table.eventId,
      table.section,
      table.rowLabel,
      table.seatNumber,
    ),
    index("seats_event_status_idx").on(table.eventId, table.status),
    index("seats_hold_idx").on(table.holdId),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    holdId: uuid("hold_id")
      .notNull()
      .unique()
      .references(() => holds.id, { onDelete: "restrict" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    totalCents: integer("total_cents").notNull(),
    status: orderStatusEnum("status").notNull().default("PENDING"),
    idempotencyKey: varchar("idempotency_key", { length: 128 })
      .notNull()
      .unique(),
    paymentRef: varchar("payment_ref", { length: 128 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("orders_event_status_idx").on(table.eventId, table.status),
    index("orders_user_idx").on(table.userId),
  ],
);

export const orderSeats = pgTable(
  "order_seats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    seatId: uuid("seat_id")
      .notNull()
      .references(() => seats.id, { onDelete: "cascade" }),
    priceCents: integer("price_cents").notNull(),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    // DB-level double-booking guard: a seat can belong to at most ONE active/confirmed order
    uniqueIndex("order_seats_active_seat_uidx")
      .on(table.seatId)
      .where(sql`${table.isActive} = true`),
    index("order_seats_order_idx").on(table.orderId),
  ],
);

export const webhookEvents = pgTable("webhook_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  eventKey: varchar("event_key", { length: 128 }).notNull().unique(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 32 }).notNull(),
  payload: jsonb("payload").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id").references(() => events.id, {
      onDelete: "set null",
    }),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: varchar("action", { length: 64 }).notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("audit_logs_created_idx").on(table.createdAt)],
);
