"use client";

import { type EventSummaryDTO, formatCurrency } from "@seatlock/shared";
import {
  ArrowRight,
  Calendar,
  Clock,
  LayoutGrid,
  MapPin,
  Mic,
  Music,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { formatCategoryLabel, getEventCoverImage } from "@/lib/eventMedia";

const CATEGORY_TABS = [
  { id: "ALL", label: "All Live Events", icon: LayoutGrid },
  { id: "CONCERT", label: "Concerts & Tours", icon: Music },
  { id: "CONFERENCE", label: "Tech Conferences", icon: Users },
  { id: "COMEDY", label: "Comedy Nights", icon: Mic },
  { id: "SPORTS", label: "Live Sports", icon: Trophy },
] as const;

function DiscoverContent() {
  const searchParams = useSearchParams();
  const queryText = (searchParams.get("q") ?? "").trim().toLowerCase();

  const [events, setEvents] = useState<EventSummaryDTO[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listEvents()
      .then((res) => setEvents(res.events))
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load events"),
      )
      .finally(() => setLoading(false));
  }, []);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      const matchesCat =
        activeCategory === "ALL" || ev.category.toUpperCase() === activeCategory;
      const matchesQuery =
        !queryText ||
        ev.title.toLowerCase().includes(queryText) ||
        ev.venue.toLowerCase().includes(queryText) ||
        ev.category.toLowerCase().includes(queryText);
      return matchesCat && matchesQuery;
    });
  }, [events, activeCategory, queryText]);

  return (
    <div className="space-y-8">
      {/* Category Tab Strip (Airbnb-inspired crisp underline tabs) */}
      <div
        className="flex items-center justify-between gap-4 overflow-x-auto pb-0.5"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="flex items-center gap-6">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategory(tab.id)}
                className="relative flex shrink-0 items-center gap-2 pb-3.5 text-sm font-semibold transition"
                style={{
                  color: active
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
                }}
              >
                <Icon className="h-4 w-4" strokeWidth={1.9} />
                {tab.label}
                {active ? (
                  <span
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                    style={{ backgroundColor: "var(--text-primary)" }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <span
          className="hidden shrink-0 pb-3 text-xs font-semibold sm:inline"
          style={{ color: "var(--text-muted)" }}
        >
          {filteredEvents.length} event{filteredEvents.length === 1 ? "" : "s"}{" "}
          in Kuala Lumpur
        </span>
      </div>

      {/* Active search filter indicator */}
      {queryText ? (
        <div className="flex items-center justify-between rounded-xl px-4 py-2.5 text-sm sl-well">
          <span>
            Showing results for{" "}
            <strong style={{ color: "var(--text-primary)" }}>
              &ldquo;{queryText}&rdquo;
            </strong>
          </span>
          <Link
            href="/"
            className="text-xs font-semibold underline"
            style={{ color: "var(--brand)" }}
          >
            Clear search
          </Link>
        </div>
      ) : null}

      {/* Error State */}
      {error ? (
        <div
          className="rounded-2xl p-5 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-crit-soft)",
            color: "var(--status-crit-ink)",
          }}
        >
          Could not load events right now: {error}. Please confirm the SeatLock
          API is running on port 4000.
        </div>
      ) : null}

      {/* Marketplace Photo-Forward Event Cards */}
      {loading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-[410px] animate-pulse rounded-2xl sl-card"
            />
          ))}
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="sl-card p-12 text-center">
          <Sparkles
            className="mx-auto h-8 w-8"
            style={{ color: "var(--text-muted)" }}
          />
          <p className="font-display mt-3 text-lg font-bold">
            No matching live events
          </p>
          <p
            className="mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Try switching categories or clearing your search to browse all
            upcoming shows.
          </p>
          <button
            type="button"
            onClick={() => setActiveCategory("ALL")}
            className="sl-btn-primary mt-5 px-4 py-2 text-sm"
          >
            Show All Events
          </button>
        </div>
      ) : (
        <section aria-label="Upcoming live events">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredEvents.map((ev) => {
              const cover = getEventCoverImage(ev.category, ev.slug);
              const dateObj = new Date(ev.startsAt);
              const monthShort = dateObj.toLocaleString("en-US", {
                month: "short",
              });
              const dayNum = dateObj.getDate();

              return (
                <article
                  key={ev.id}
                  className="sl-card group flex flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5"
                >
                  {/* 4:3 Real Event Poster Photo */}
                  <Link
                    href={`/events/${ev.slug}`}
                    className="relative block aspect-[4/3] overflow-hidden"
                  >
                    <img
                      src={cover}
                      alt={ev.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                    {/* Crisp Calendar Stamp */}
                    <div
                      className="font-num absolute left-3 top-3 rounded-xl px-2.5 py-1.5 text-center leading-none shadow-md"
                      style={{
                        backgroundColor: "rgba(255, 255, 255, 0.96)",
                        color: "#1C1917",
                      }}
                    >
                      <span
                        className="block text-[10px] font-extrabold uppercase tracking-wider"
                        style={{ color: "#E11D48" }}
                      >
                        {monthShort}
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold">
                        {dayNum}
                      </span>
                    </div>

                    {/* Live Seat Availability Pill */}
                    <span
                      className="font-num absolute right-3 top-3 rounded-full px-2.5 py-1 text-xs font-bold shadow-sm backdrop-blur-md"
                      style={{
                        backgroundColor: "rgba(255, 255, 255, 0.94)",
                        color: "#047857",
                      }}
                    >
                      {ev.stats.available} open
                    </span>
                  </Link>

                  {/* Card Body */}
                  <div className="flex flex-1 flex-col p-5">
                    <div
                      className="flex items-center justify-between gap-2 text-xs font-medium"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{ev.venue}</span>
                      </span>
                      <span className="shrink-0 font-semibold">
                        {formatCategoryLabel(ev.category)}
                      </span>
                    </div>

                    <Link href={`/events/${ev.slug}`} className="mt-2 block">
                      <h2 className="font-display text-lg font-extrabold leading-snug transition group-hover:opacity-80">
                        {ev.title}
                      </h2>
                    </Link>

                    <p
                      className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      {dateObj.toLocaleString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>

                    {/* Real Database-Backed Seat Tier Price Chips */}
                    <div className="font-num mt-4 flex flex-wrap gap-1.5">
                      {ev.stats.vipPriceCents > 0 ? (
                        <span
                          className="rounded-md px-2.5 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            color: "var(--text-primary)",
                          }}
                        >
                          VIP {formatCurrency(ev.stats.vipPriceCents)}
                        </span>
                      ) : null}
                      {ev.stats.goldPriceCents > 0 ? (
                        <span
                          className="rounded-md px-2.5 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            color: "var(--text-primary)",
                          }}
                        >
                          Gold {formatCurrency(ev.stats.goldPriceCents)}
                        </span>
                      ) : null}
                      {ev.stats.standardPriceCents > 0 ? (
                        <span
                          className="rounded-md px-2.5 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            color: "var(--text-primary)",
                          }}
                        >
                          Standard {formatCurrency(ev.stats.standardPriceCents)}
                        </span>
                      ) : null}
                    </div>

                    {/* Full-Width Warm Marketplace CTA */}
                    <div className="mt-auto pt-5">
                      <Link
                        href={`/events/${ev.slug}`}
                        className="sl-btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                      >
                        Choose Seats
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Subtle Consumer Trust & Live Concurrency Demo Strip */}
      <section className="sl-card flex flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex flex-wrap items-center gap-x-7 gap-y-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck
              className="h-4 w-4"
              style={{ color: "var(--status-ok)" }}
            />
            Zero Double-Booking Guarantee
          </span>
          <span className="inline-flex items-center gap-2">
            <Clock
              className="h-4 w-4"
              style={{ color: "var(--status-warn)" }}
            />
            5-Minute Exclusive Seat Hold
          </span>
          <span className="inline-flex items-center gap-2">
            <Zap className="h-4 w-4" style={{ color: "var(--brand)" }} />
            Real-Time Seat Availability
          </span>
        </div>

        <Link
          href="/lab"
          className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
          style={{ color: "var(--brand)" }}
        >
          Test 50 simultaneous buyers racing for 1 seat in Stress Test Lab
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </section>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-6 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-96 animate-pulse rounded-2xl sl-card" />
          ))}
        </div>
      }
    >
      <DiscoverContent />
    </Suspense>
  );
}
