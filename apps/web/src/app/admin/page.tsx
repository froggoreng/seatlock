"use client";

import { formatCurrency } from "@seatlock/shared";
import {
  Activity,
  ChevronDown,
  DollarSign,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Unlock,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ModalDialog } from "@/components/ModalDialog";
import { type AdminOverviewDTO, ApiError, api } from "@/lib/api";
import { getEventCoverImage, humanizeAuditLog } from "@/lib/eventMedia";

export default function AdminDashboardPage() {
  const { user, loading: authLoading, demoLogin } = useAuth();
  const [overview, setOverview] = useState<AdminOverviewDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState("");
  const [venue, setVenue] = useState("");
  const [category, setCategory] = useState<
    "CONCERT" | "CONFERENCE" | "COMEDY" | "SPORTS"
  >("CONCERT");
  const [startsAt, setStartsAt] = useState("2027-04-18T20:00");
  const [description, setDescription] = useState("");
  const [accentColor, setAccentColor] = useState<
    "indigo" | "emerald" | "amber" | "rose"
  >("rose");
  const [vipDollars, setVipDollars] = useState(249);
  const [goldDollars, setGoldDollars] = useState(149);
  const [standardDollars, setStandardDollars] = useState(79);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAdminOverview();
      setOverview(res);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load organizer overview",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (user?.role === "ADMIN") {
      void loadOverview();
    } else {
      setLoading(false);
    }
  }, [user, authLoading, loadOverview]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFormError(null);
    try {
      await api.createAdminEvent({
        title,
        venue,
        category,
        startsAt: new Date(startsAt).toISOString(),
        description,
        accentColor,
        vipPriceCents: Math.round(vipDollars * 100),
        goldPriceCents: Math.round(goldDollars * 100),
        standardPriceCents: Math.round(standardDollars * 100),
      });
      setCreateOpen(false);
      setTitle("");
      setVenue("");
      setDescription("");
      await loadOverview();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Could not create event",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleReleaseEventHolds = async (eventId: string) => {
    await api.releaseEventHolds(eventId);
    await loadOverview();
  };

  if (!authLoading && user?.role !== "ADMIN") {
    return (
      <div className="sl-card mx-auto max-w-lg p-8 text-center">
        <ShieldCheck
          className="mx-auto h-10 w-10"
          style={{ color: "var(--status-ok)" }}
        />
        <h1 className="font-display mt-4 text-2xl font-extrabold">
          Organizer Console
        </h1>
        <p
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          Switch into the seeded Organizer account in one click to track live
          ticket sales, occupancy, recent venue activity, and publish new
          134-seat events.
        </p>
        <button
          type="button"
          onClick={() => void demoLogin("ADMIN")}
          className="sl-btn-primary mt-6 px-5 py-2.5 text-sm"
        >
          Switch to Organizer Account
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
            Organizer Console
          </h1>
          <p
            className="mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Live ticket sales, seat inventory, and venue activity across all
            events.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="sl-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="sl-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <Plus className="h-4 w-4" />
            Publish New Event
          </button>
        </div>
      </div>

      {error ? (
        <div
          className="rounded-xl p-4 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-crit-soft)",
            color: "var(--status-crit-ink)",
          }}
        >
          {error}
        </div>
      ) : null}

      {loading || !overview ? (
        <div className="grid gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-32 animate-pulse rounded-2xl sl-card" />
          ))}
        </div>
      ) : (
        <>
          {/* 4 Option V1 KPI Cards (3px top accent hairline, 1-line headers, tabular-nums, split footer) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className="sl-kpi-card"
              style={{ "--kpi-accent": "var(--status-ok)" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <DollarSign className="h-4 w-4" />
                  Confirmed Sales
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--status-ok-soft)",
                    color: "var(--status-ok-ink)",
                  }}
                >
                  Verified
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {formatCurrency(overview.kpis.totalRevenueCents)}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {overview.kpis.paidOrders} paid
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>{overview.kpis.failedOrders} declined</span>
                <Link
                  href="/tickets"
                  className="font-bold hover:underline"
                  style={{ color: "var(--brand)" }}
                >
                  Inspect →
                </Link>
              </div>
            </div>

            <div
              className="sl-kpi-card"
              style={{ "--kpi-accent": "var(--brand)" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Users className="h-4 w-4" />
                  Venue Occupancy
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--brand-soft)",
                    color: "var(--brand)",
                  }}
                >
                  Live
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {overview.kpis.occupancyPct}%
                </span>
                <span
                  className="font-num text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {overview.kpis.bookedSeats} / {overview.kpis.totalSeats} sold
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>{overview.events.length} active venues</span>
                <Link
                  href="/"
                  className="font-bold hover:underline"
                  style={{ color: "var(--brand)" }}
                >
                  Storefront →
                </Link>
              </div>
            </div>

            <div
              className="sl-kpi-card"
              style={{ "--kpi-accent": "var(--status-warn)" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Lock className="h-4 w-4" />
                  Active Holds
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--status-warn-soft)",
                    color: "var(--status-warn-ink)",
                  }}
                >
                  5m Expiry
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {overview.kpis.heldSeats}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  in checkout now
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>Auto-released if unpaid</span>
                <Link
                  href="/lab"
                  className="font-bold hover:underline"
                  style={{ color: "var(--brand)" }}
                >
                  Test →
                </Link>
              </div>
            </div>

            <div
              className="sl-kpi-card"
              style={{ "--kpi-accent": "var(--status-ok)" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Activity className="h-4 w-4" />
                  Verified Receipts
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--status-ok-soft)",
                    color: "var(--status-ok-ink)",
                  }}
                >
                  Deduplicated
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {overview.kpis.processedWebhooks}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  unique settlements
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>Signed & replay-safe</span>
                <span>0 duplicates</span>
              </div>
            </div>
          </div>

          {/* Managed Venues Table */}
          <section className="sl-card overflow-hidden">
            <div
              className="flex items-center justify-between px-6 py-4"
              style={{ borderBottom: "1px solid var(--border-subtle)" }}
            >
              <h2 className="font-display text-base font-extrabold">
                Managed Events & Inventory
              </h2>
              <span
                className="text-xs font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                134 seats per venue
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: "var(--bg-well)",
                    color: "var(--text-muted)",
                    borderBottom: "1px solid var(--border-subtle)",
                  }}
                >
                  <tr>
                    <th className="px-6 py-3">Event</th>
                    <th className="px-4 py-3">Seats Sold</th>
                    <th className="px-4 py-3">In Checkout</th>
                    <th className="px-4 py-3">Revenue</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody
                  className="divide-y"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {overview.events.map((ev) => {
                    const pct =
                      ev.totalSeats > 0
                        ? Math.round((ev.bookedSeats / ev.totalSeats) * 100)
                        : 0;
                    const cover = getEventCoverImage("CONCERT", ev.slug);
                    return (
                      <tr key={ev.eventId}>
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3">
                            <img
                              src={cover}
                              alt={ev.title}
                              className="hidden h-10 w-14 rounded-lg object-cover sm:block"
                            />
                            <div>
                              <Link
                                href={`/events/${ev.slug}`}
                                className="font-bold hover:underline"
                              >
                                {ev.title}
                              </Link>
                              <p
                                className="text-xs"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {ev.venue}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="font-num px-4 py-3.5 text-xs font-semibold">
                          <div className="flex items-center gap-2.5">
                            <span>
                              {ev.bookedSeats} / {ev.totalSeats}
                            </span>
                            <div
                              className="hidden h-1.5 w-20 overflow-hidden rounded-full sm:block"
                              style={{ backgroundColor: "var(--bg-well)" }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(pct, 4)}%`,
                                  backgroundColor: "var(--brand)",
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td
                          className="font-num px-4 py-3.5 text-xs font-bold"
                          style={{ color: "var(--status-warn-ink)" }}
                        >
                          {ev.heldSeats}
                        </td>
                        <td
                          className="font-num px-4 py-3.5 font-bold"
                          style={{ color: "var(--status-ok-ink)" }}
                        >
                          {formatCurrency(ev.revenueCents)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <button
                            type="button"
                            disabled={ev.heldSeats === 0}
                            onClick={() =>
                              void handleReleaseEventHolds(ev.eventId)
                            }
                            className="sl-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            Release Holds
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Plain-English Activity Timeline + Expandable Technical Details */}
          <section className="sl-card p-6">
            <h2 className="font-display text-base font-extrabold">
              Recent Activity
            </h2>
            <p
              className="mt-1 text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              Real-time history of ticket sales, seat reservations, expiry
              cleanups, and stress tests.
            </p>

            <div className="mt-4 space-y-2">
              {overview.recentLogs.map((log) => {
                const readable = humanizeAuditLog(log.action, log.metadata);
                const dotColor =
                  readable.tone === "ok"
                    ? "var(--status-ok)"
                    : readable.tone === "warn"
                      ? "var(--status-warn)"
                      : readable.tone === "crit"
                        ? "var(--status-crit)"
                        : "var(--brand)";

                return (
                  <div
                    key={log.id}
                    className="sl-well px-4 py-3 text-xs"
                    title={`Event code: ${log.action}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span className="font-bold">{readable.title}</span>
                        <span style={{ color: "var(--text-secondary)" }}>
                          — {readable.summary}
                        </span>
                      </div>
                      <span
                        className="font-num text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>

                    <details className="mt-1.5 pl-4">
                      <summary
                        className="inline-flex cursor-pointer list-none items-center gap-1 text-[11px] font-semibold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <ChevronDown className="h-3 w-3" />
                        Technical Payload
                      </summary>
                      <div
                        className="mt-1 font-mono text-[10.5px] break-all"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {log.action}: {JSON.stringify(log.metadata)}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Create Event Modal (<dialog>) */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Publish New Event"
        subtitle="Automatically creates a 134-seat interactive venue map across VIP, Gold, and Standard tiers."
      >
        <form onSubmit={handleCreateEvent} className="space-y-4">
          <div>
            <label
              htmlFor="ev-title"
              className="mb-1 block text-xs font-bold"
            >
              Event Title
            </label>
            <input
              id="ev-title"
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Acoustic Sessions Live in KL"
              className="sl-input"
            />
            <p className="sl-field-error">
              Please enter an event title (at least 3 characters).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ev-venue"
                className="mb-1 block text-xs font-bold"
              >
                Venue
              </label>
              <input
                id="ev-venue"
                type="text"
                required
                minLength={3}
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Zepp Kuala Lumpur"
                className="sl-input"
              />
              <p className="sl-field-error">Venue name is required.</p>
            </div>

            <div>
              <label
                htmlFor="ev-category"
                className="mb-1 block text-xs font-bold"
              >
                Category
              </label>
              <select
                id="ev-category"
                value={category}
                onChange={(e) =>
                  setCategory(
                    e.target.value as
                      | "CONCERT"
                      | "CONFERENCE"
                      | "COMEDY"
                      | "SPORTS",
                  )
                }
                className="sl-input"
              >
                <option value="CONCERT">Concert</option>
                <option value="CONFERENCE">Conference</option>
                <option value="COMEDY">Comedy</option>
                <option value="SPORTS">Sports</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ev-starts"
                className="mb-1 block text-xs font-bold"
              >
                Date & Time
              </label>
              <input
                id="ev-starts"
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="sl-input"
              />
            </div>

            <div>
              <label
                htmlFor="ev-accent"
                className="mb-1 block text-xs font-bold"
              >
                Card Accent
              </label>
              <select
                id="ev-accent"
                value={accentColor}
                onChange={(e) =>
                  setAccentColor(
                    e.target.value as "indigo" | "emerald" | "amber" | "rose",
                  )
                }
                className="sl-input"
              >
                <option value="rose">Rose</option>
                <option value="amber">Amber</option>
                <option value="emerald">Emerald</option>
                <option value="indigo">Cobalt</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="ev-vip"
                className="mb-1 block text-xs font-bold"
              >
                VIP ($)
              </label>
              <input
                id="ev-vip"
                type="number"
                min={10}
                required
                value={vipDollars}
                onChange={(e) => setVipDollars(Number(e.target.value))}
                className="sl-input font-num"
              />
            </div>
            <div>
              <label
                htmlFor="ev-gold"
                className="mb-1 block text-xs font-bold"
              >
                Gold ($)
              </label>
              <input
                id="ev-gold"
                type="number"
                min={5}
                required
                value={goldDollars}
                onChange={(e) => setGoldDollars(Number(e.target.value))}
                className="sl-input font-num"
              />
            </div>
            <div>
              <label
                htmlFor="ev-std"
                className="mb-1 block text-xs font-bold"
              >
                Standard ($)
              </label>
              <input
                id="ev-std"
                type="number"
                min={5}
                required
                value={standardDollars}
                onChange={(e) => setStandardDollars(Number(e.target.value))}
                className="sl-input font-num"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="ev-desc"
              className="mb-1 block text-xs font-bold"
            >
              Event Description
            </label>
            <textarea
              id="ev-desc"
              required
              minLength={10}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share what makes this live show special, schedule highlights, and doors-open details..."
              className="sl-input"
            />
            <p className="sl-field-error">
              Description must be at least 10 characters.
            </p>
          </div>

          {formError ? (
            <div
              className="rounded-xl p-3 text-xs font-medium"
              style={{
                backgroundColor: "var(--status-crit-soft)",
                color: "var(--status-crit-ink)",
              }}
            >
              {formError}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={creating}
            className="sl-btn-primary w-full py-2.5 text-sm"
          >
            {creating ? "Creating 134-Seat Venue..." : "Publish Event & Seat Map"}
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
