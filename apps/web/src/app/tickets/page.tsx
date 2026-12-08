"use client";

import { formatCurrency } from "@seatlock/shared";
import { Calendar, ChevronDown, MapPin, ShieldCheck, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { type UserOrderDTO, api } from "@/lib/api";
import { getEventCoverImage } from "@/lib/eventMedia";

function TicketBarcode({ seed }: { seed: string }) {
  const bars = Array.from({ length: 34 }, (_, i) => {
    const code = seed.charCodeAt(i % seed.length);
    return (code + i * 7) % 3 === 0 ? 3 : (code + i) % 2 === 0 ? 2 : 1;
  });

  let x = 0;
  return (
    <svg
      viewBox="0 0 110 32"
      className="h-9 w-36"
      style={{ color: "var(--text-primary)" }}
      role="img"
      aria-label="Digital ticket barcode"
    >
      {bars.map((w, idx) => {
        const rect = (
          <rect
            key={idx}
            x={x}
            y={0}
            width={w}
            height={32}
            fill="currentColor"
            opacity={idx % 2 === 0 ? 0.9 : 0.42}
          />
        );
        x += w + 1.4;
        return rect;
      })}
    </svg>
  );
}

export default function MyTicketsPage() {
  const { user, loading: authLoading, demoLogin } = useAuth();
  const [orders, setOrders] = useState<UserOrderDTO[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setOrders([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .listMyOrders()
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, [user, authLoading]);

  if (!authLoading && !user) {
    return (
      <div className="sl-card mx-auto max-w-lg p-8 text-center">
        <Ticket
          className="mx-auto h-10 w-10"
          style={{ color: "var(--brand)" }}
        />
        <h1 className="font-display mt-4 text-2xl font-extrabold">
          Your Digital Passes
        </h1>
        <p
          className="mt-2 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Sign in as our Demo Buyer to view confirmed concert passes, seat
          assignments, and booking receipts.
        </p>
        <button
          type="button"
          onClick={() => void demoLogin("USER")}
          className="sl-btn-primary mt-6 px-5 py-2.5 text-sm"
        >
          Continue as Demo Buyer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
            My Tickets
          </h1>
          <p
            className="mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Digital event passes and order history for{" "}
            {user?.name.replace(/\s*\([^)]*\)/g, "")}.
          </p>
        </div>
        <Link href="/" className="sl-btn-secondary px-4 py-2 text-xs">
          Browse Live Events
        </Link>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-2xl sl-card" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div
          className="sl-card p-10 text-center"
          style={{ borderStyle: "dashed" }}
        >
          <Ticket
            className="mx-auto h-8 w-8"
            style={{ color: "var(--text-muted)" }}
          />
          <p className="font-display mt-3 text-lg font-bold">No tickets yet</p>
          <p
            className="mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Pick seats on any live event to issue your first digital pass.
          </p>
          <Link
            href="/"
            className="sl-btn-primary mt-5 inline-flex px-4 py-2.5 text-sm"
          >
            Explore Events
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isPaid = order.status === "PAID";
            const cover = getEventCoverImage("CONCERT", order.eventSlug);
            return (
              <article
                key={order.id}
                className="sl-card overflow-hidden"
              >
                <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[120px_1fr_220px]">
                  <img
                    src={cover}
                    alt={order.eventTitle}
                    className="hidden h-28 w-full rounded-xl object-cover md:block"
                  />

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold"
                        style={{
                          backgroundColor: isPaid
                            ? "var(--status-ok-soft)"
                            : "var(--status-crit-soft)",
                          color: isPaid
                            ? "var(--status-ok-ink)"
                            : "var(--status-crit-ink)",
                        }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {isPaid ? "Confirmed Pass" : "Payment Declined"}
                      </span>
                      <span
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Booked{" "}
                        {new Date(order.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    </div>

                    <div>
                      <Link
                        href={`/events/${order.eventSlug}`}
                        className="font-display text-lg font-extrabold hover:underline"
                      >
                        {order.eventTitle}
                      </Link>
                      <div
                        className="mt-1 flex flex-wrap gap-4 text-xs font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {order.venue}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {new Date(order.startsAt).toLocaleString("en-US", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="font-num flex flex-wrap gap-1.5">
                      {order.seats.map((seat) => (
                        <span
                          key={seat.id}
                          className="rounded-lg px-2.5 py-1 text-xs font-bold"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          Seat {seat.label} • {seat.tier} (
                          {formatCurrency(seat.priceCents)})
                        </span>
                      ))}
                    </div>

                    <details className="text-xs">
                      <summary
                        className="flex cursor-pointer list-none items-center gap-1 font-semibold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                        Receipt Details
                      </summary>
                      <div
                        className="mt-1.5 font-mono text-[11px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Reference: {order.paymentRef ?? "N/A"} • Order ID:{" "}
                        {order.id.slice(0, 14)}
                      </div>
                    </details>
                  </div>

                  {/* Ticket Stub Right Column */}
                  <div
                    className="flex flex-col justify-between pt-4 md:border-l md:border-dashed md:pl-6 md:pt-0"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <div>
                      <p
                        className="text-xs font-semibold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Total Paid
                      </p>
                      <p className="font-display font-num mt-0.5 text-2xl font-extrabold">
                        {formatCurrency(order.totalCents)}
                      </p>
                    </div>

                    <div className="mt-4">
                      <TicketBarcode seed={order.id} />
                      <p
                        className="mt-1 font-mono text-[10px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        PASS-{order.id.slice(0, 10).toUpperCase()}
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
