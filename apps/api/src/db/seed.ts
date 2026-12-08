import path from "node:path";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { hashPassword } from "../lib/crypto.js";
import {
  auditLogs,
  db,
  events,
  holds,
  orderSeats,
  orders,
  pool,
  seats,
  users,
} from "./index.js";

export interface VenueSeatBlueprint {
  section: string;
  tier: "VIP" | "GOLD" | "STANDARD";
  rows: string[];
  seatsPerRow: number;
  priceCents: number;
}

export function buildVenueSeats(
  eventId: string,
  prices: { vip: number; gold: number; standard: number },
) {
  const blueprint: VenueSeatBlueprint[] = [
    {
      section: "VIP Floor",
      tier: "VIP",
      rows: ["A", "B", "C"],
      seatsPerRow: 10,
      priceCents: prices.vip,
    },
    {
      section: "Gold Lower Bowl",
      tier: "GOLD",
      rows: ["D", "E", "F", "G"],
      seatsPerRow: 12,
      priceCents: prices.gold,
    },
    {
      section: "Standard Balcony",
      tier: "STANDARD",
      rows: ["H", "J", "K", "L"],
      seatsPerRow: 14,
      priceCents: prices.standard,
    },
  ];

  const rowsToInsert: Array<typeof seats.$inferInsert> = [];
  for (const sec of blueprint) {
    for (const rowLabel of sec.rows) {
      for (let num = 1; num <= sec.seatsPerRow; num++) {
        rowsToInsert.push({
          eventId,
          section: sec.section,
          rowLabel,
          seatNumber: num,
          tier: sec.tier,
          priceCents: sec.priceCents,
          status: "AVAILABLE",
        });
      }
    }
  }
  return rowsToInsert;
}

const SEED_EVENTS = [
  {
    slug: "neon-horizon-world-tour-2026",
    title: "Neon Horizon World Tour — Live in KL",
    venue: "Axiata Arena, Bukit Jalil",
    category: "CONCERT",
    startsAt: new Date("2027-02-14T20:00:00+08:00"),
    description:
      "Full 360-degree synthwave & electronic arena show featuring live modular sets, spatial audio, and synchronized laser stage production.",
    accentColor: "indigo",
    prices: { vip: 24900, gold: 14900, standard: 7900 },
    prebookedSeats: [
      "A-4",
      "A-5",
      "A-6",
      "A-7",
      "B-5",
      "B-6",
      "D-6",
      "D-7",
      "E-5",
      "E-6",
      "H-7",
      "H-8",
    ],
  },
  {
    slug: "distributed-systems-summit-2027",
    title: "Distributed Systems & Cloud Conf 2027",
    venue: "KLCC Plenary Hall",
    category: "CONFERENCE",
    startsAt: new Date("2027-03-08T09:00:00+08:00"),
    description:
      "Two-day engineering conference covering consensus protocols, high-throughput PostgreSQL, edge runtimes, and real-world incident war stories.",
    accentColor: "emerald",
    prices: { vip: 32000, gold: 18500, standard: 9500 },
    prebookedSeats: ["A-1", "A-2", "B-4", "B-5", "D-4", "D-5", "E-7", "E-8"],
  },
  {
    slug: "midnight-standup-gala",
    title: "Midnight Comedy Gala: Unfiltered",
    venue: "Petaling Jaya Performing Arts Centre",
    category: "COMEDY",
    startsAt: new Date("2027-01-29T21:00:00+08:00"),
    description:
      "An intimate evening of sharp stand-up sets from five headlining Southeast Asian comedians — zero phones, maximum crowd work.",
    accentColor: "amber",
    prices: { vip: 16500, gold: 10500, standard: 5500 },
    prebookedSeats: ["A-5", "A-6", "B-3", "B-4", "D-6", "D-7"],
  },
];

export async function runSeed() {
  const buyerHash = await hashPassword("demo1234");
  const adminHash = await hashPassword("admin1234");

  const [buyer] = await db
    .insert(users)
    .values({
      email: "buyer@seatlock.dev",
      passwordHash: buyerHash,
      name: "Alex Chen (Demo Buyer)",
      role: "USER",
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const buyerUser =
    buyer ??
    (await db.query.users.findFirst({
      where: eq(users.email, "buyer@seatlock.dev"),
    }))!;

  const [admin] = await db
    .insert(users)
    .values({
      email: "admin@seatlock.dev",
      passwordHash: adminHash,
      name: "Maya Lin (Organizer Admin)",
      role: "ADMIN",
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const adminUser =
    admin ??
    (await db.query.users.findFirst({
      where: eq(users.email, "admin@seatlock.dev"),
    }))!;

  // Secondary demo user so pre-booked seats belong to a distinct attendee
  const [seedAttendee] = await db
    .insert(users)
    .values({
      email: "sarah@seatlock.dev",
      passwordHash: buyerHash,
      name: "Sarah Tan",
      role: "USER",
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const attendeeUser =
    seedAttendee ??
    (await db.query.users.findFirst({
      where: eq(users.email, "sarah@seatlock.dev"),
    }))!;

  for (const item of SEED_EVENTS) {
    const existing = await db.query.events.findFirst({
      where: eq(events.slug, item.slug),
    });
    if (existing) {
      continue;
    }

    const [createdEvent] = await db
      .insert(events)
      .values({
        slug: item.slug,
        title: item.title,
        venue: item.venue,
        category: item.category,
        startsAt: item.startsAt,
        description: item.description,
        accentColor: item.accentColor,
      })
      .returning();

    if (!createdEvent) continue;

    const venueSeats = buildVenueSeats(createdEvent.id, item.prices);
    const insertedSeats = await db.insert(seats).values(venueSeats).returning();

    // Seed realistic pre-booked orders so venue occupancy & revenue metrics look alive
    const prebookSet = new Set(item.prebookedSeats);
    const bookedTargets = insertedSeats.filter((s) =>
      prebookSet.has(`${s.rowLabel}-${s.seatNumber}`),
    );

    if (bookedTargets.length > 0) {
      const [hold] = await db
        .insert(holds)
        .values({
          eventId: createdEvent.id,
          userId: attendeeUser.id,
          status: "CONVERTED",
          expiresAt: new Date(Date.now() + 300_000),
        })
        .returning();

      if (hold) {
        const totalCents = bookedTargets.reduce(
          (sum, s) => sum + s.priceCents,
          0,
        );
        const [order] = await db
          .insert(orders)
          .values({
            holdId: hold.id,
            eventId: createdEvent.id,
            userId: attendeeUser.id,
            totalCents,
            status: "PAID",
            idempotencyKey: `seed-${createdEvent.slug}`,
            paymentRef: `pay_seed_${createdEvent.slug.slice(0, 12)}`,
          })
          .returning();

        if (order) {
          await db.insert(orderSeats).values(
            bookedTargets.map((s) => ({
              orderId: order.id,
              seatId: s.id,
              priceCents: s.priceCents,
              isActive: true,
            })),
          );

          for (const target of bookedTargets) {
            await db
              .update(seats)
              .set({
                status: "BOOKED",
                holdId: hold.id,
                heldByUserId: attendeeUser.id,
                heldUntil: null,
                version: 2,
              })
              .where(eq(seats.id, target.id));
          }

          await db.insert(auditLogs).values({
            eventId: createdEvent.id,
            actorId: adminUser.id,
            action: "EVENT_SEEDED",
            metadata: {
              totalSeats: insertedSeats.length,
              prebookedSeats: bookedTargets.length,
              revenueCents: totalCents,
            },
          });
        }
      }
    }
  }

  return { buyerUser, adminUser };
}

const isDirectRun = Boolean(
  process.argv[1] &&
    pathToFileURL(path.resolve(process.argv[1])).href.toLowerCase() ===
      import.meta.url.toLowerCase(),
);

if (isDirectRun) {
  runSeed()
    .then(() => {
      console.log("Seed completed successfully.");
      return pool.end();
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await pool.end();
      process.exit(1);
    });
}
