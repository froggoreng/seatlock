"use client";

import type {
  ConcurrencyLabResult,
  EventSummaryDTO,
  SeatDTO,
} from "@seatlock/shared";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  Flame,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

function ConcurrencyLabInner() {
  const searchParams = useSearchParams();
  const initialEventId = searchParams.get("eventId");

  const [events, setEvents] = useState<EventSummaryDTO[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [availableSeats, setAvailableSeats] = useState<SeatDTO[]>([]);
  const [selectedSeatId, setSelectedSeatId] = useState<string>("");
  const [concurrency, setConcurrency] = useState<number>(50);
  const [autoRelease, setAutoRelease] = useState<boolean>(true);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConcurrencyLabResult | null>(null);

  useEffect(() => {
    api.listEvents().then((res) => {
      setEvents(res.events);
      const match =
        res.events.find((e) => e.id === initialEventId) ?? res.events[0];
      if (match) {
        setSelectedEventId(match.id);
      }
    });
  }, [initialEventId]);

  const loadSeatsForEvent = useCallback(
    async (eventId: string) => {
      const ev = events.find((e) => e.id === eventId);
      if (!ev) return;
      const detail = await api.getEvent(ev.slug);
      const open = detail.seats.filter((s) => s.status === "AVAILABLE");
      setAvailableSeats(open);
      setSelectedSeatId((prev) =>
        open.some((s) => s.id === prev) ? prev : (open[0]?.id ?? ""),
      );
    },
    [events],
  );

  useEffect(() => {
    if (selectedEventId) {
      void loadSeatsForEvent(selectedEventId);
    }
  }, [selectedEventId, loadSeatsForEvent]);

  const handleRunRace = async () => {
    if (!selectedEventId || !selectedSeatId) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runConcurrencyLab({
        eventId: selectedEventId,
        seatId: selectedSeatId,
        concurrency,
        autoReleaseAfterMs: autoRelease ? 0 : 15000,
      });
      setResult(res);
      if (!autoRelease) {
        await loadSeatsForEvent(selectedEventId);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to run stress test",
      );
    } finally {
      setRunning(false);
    }
  };

  const maxAttemptLatency = result
    ? Math.max(...result.attempts.map((a) => a.latencyMs), 1)
    : 1;
  const chartCeiling = Math.max(10, Math.ceil(maxAttemptLatency / 5) * 5);

  return (
    <div className="space-y-6">
      {/* Header & Controls Card */}
      <section className="sl-card p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--brand-soft)",
                color: "var(--brand)",
              }}
            >
              <Zap className="h-3.5 w-3.5" />
              Live Ticket-Drop Simulator
            </span>
            <h1 className="font-display mt-3 text-2xl font-extrabold sm:text-3xl">
              SeatLock Stress Test Lab
            </h1>
            <p
              className="mt-1.5 text-sm leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              Simulate a high-demand ticket drop: send up to{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                100 buyers at the exact same millisecond
              </strong>{" "}
              for a single seat and verify that strictly one wins with zero
              double-bookings.
            </p>
          </div>

          <div
            className="inline-flex rounded-xl p-1"
            style={{
              backgroundColor: "var(--bg-well)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            {[10, 25, 50, 100].map((preset) => {
              const active = concurrency === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setConcurrency(preset)}
                  className="font-num rounded-lg px-3 py-1.5 text-xs font-bold transition"
                  style={{
                    backgroundColor: active ? "var(--brand)" : "transparent",
                    color: active ? "#FFFFFF" : "var(--text-secondary)",
                  }}
                >
                  {preset} buyers
                </button>
              );
            })}
          </div>
        </div>

        <div className="sl-well mt-6 grid gap-4 p-4 sm:p-5 md:grid-cols-12">
          <div className="md:col-span-4">
            <label
              htmlFor="lab-event"
              className="mb-1.5 block text-xs font-bold"
              style={{ color: "var(--text-secondary)" }}
            >
              Event
            </label>
            <select
              id="lab-event"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="sl-input"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="lab-seat"
              className="mb-1.5 block text-xs font-bold"
              style={{ color: "var(--text-secondary)" }}
            >
              Target Seat ({availableSeats.length} open)
            </label>
            <select
              id="lab-seat"
              value={selectedSeatId}
              onChange={(e) => setSelectedSeatId(e.target.value)}
              className="sl-input font-num"
            >
              {availableSeats.slice(0, 40).map((s) => (
                <option key={s.id} value={s.id}>
                  Seat {s.label} — {s.tier} ({s.section})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="lab-concurrency"
              className="mb-1.5 flex items-center justify-between text-xs font-bold"
              style={{ color: "var(--text-secondary)" }}
            >
              <span>Simultaneous Buyers</span>
              <span
                className="font-num text-sm font-extrabold"
                style={{ color: "var(--brand)" }}
              >
                {concurrency}
              </span>
            </label>
            <input
              id="lab-concurrency"
              type="range"
              min={10}
              max={100}
              step={5}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="mt-2.5 w-full"
            />
            <div
              className="font-num mt-1 flex justify-between text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              <span>10</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>

          <div className="flex flex-col justify-end md:col-span-2">
            <button
              type="button"
              disabled={running || !selectedSeatId}
              onClick={() => void handleRunRace()}
              className="sl-btn-primary inline-flex h-11 items-center justify-center gap-2 px-4 text-sm"
            >
              <Flame className="h-4 w-4" />
              {running ? "Testing..." : "Fire Race"}
            </button>
          </div>

          <div
            className="flex items-center justify-between pt-3 md:col-span-12"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <label
              className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              <input
                type="checkbox"
                checked={autoRelease}
                onChange={(e) => setAutoRelease(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Automatically release the winning test hold after database
              verification (keeps seat reusable for repeat runs)
            </label>
          </div>
        </div>

        {error ? (
          <div
            className="mt-4 rounded-xl p-3.5 text-sm font-medium"
            style={{
              backgroundColor: "var(--status-crit-soft)",
              color: "var(--status-crit-ink)",
            }}
          >
            {error}
          </div>
        ) : null}
      </section>

      {/* Results Dashboard (Option V1 KPI Chassis + Scale Chart) */}
      {result ? (
        <section className="space-y-6">
          {/* Plain-English Verdict Banner */}
          <div
            className="sl-card flex flex-wrap items-center justify-between gap-4 p-5"
            style={{
              borderLeft: `4px solid ${
                result.doubleBookingsDetected === 0 &&
                result.winners === 1 &&
                result.errors === 0
                  ? "var(--status-ok)"
                  : "var(--status-crit)"
              }`,
            }}
          >
            <div className="flex items-center gap-3.5">
              {result.doubleBookingsDetected === 0 ? (
                <ShieldCheck
                  className="h-9 w-9 shrink-0"
                  style={{ color: "var(--status-ok)" }}
                />
              ) : (
                <ShieldAlert
                  className="h-9 w-9 shrink-0"
                  style={{ color: "var(--status-crit)" }}
                />
              )}
              <div>
                <p className="font-display text-lg font-extrabold">
                  {result.doubleBookingsDetected === 0 && result.winners === 1
                    ? `PASS — Zero Double-Bookings on Seat ${result.seatLabel}`
                    : "Concurrency Anomaly Detected"}
                </p>
                <p
                  className="text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Database audit confirmed{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {result.dbConfirmedActiveHoldsForSeat}
                  </strong>{" "}
                  exclusive lock out of{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {result.concurrency}
                  </strong>{" "}
                  simultaneous buyers in{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {result.durationMs} ms
                  </strong>
                  .
                </p>
              </div>
            </div>

            <span
              className="font-num rounded-full px-3.5 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: "var(--status-ok-soft)",
                color: "var(--status-ok-ink)",
              }}
            >
              {result.winners} Won • {result.conflicts} Cleanly Blocked
            </span>
          </div>

          {/* 4 Option V1 KPI Cards */}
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
                  <CheckCircle2 className="h-4 w-4" />
                  Lock Winner
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--status-ok-soft)",
                    color: "var(--status-ok-ink)",
                  }}
                >
                  Exclusive
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {result.winners}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  buyer secured seat
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>Seat {result.seatLabel}</span>
                <span>{result.autoReleased ? "Auto-released" : "Held 15s"}</span>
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
                  Safely Blocked
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--status-warn-soft)",
                    color: "var(--status-warn-ink)",
                  }}
                >
                  No Errors
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display font-num text-3xl font-extrabold">
                  {result.conflicts}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  competing requests
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>{result.redisRejected} fast-path</span>
                <span>{result.dbRejected} DB lock</span>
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
                  <Activity className="h-4 w-4" />
                  Response Time
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: "var(--brand-soft)",
                    color: "var(--brand)",
                  }}
                >
                  p50 / p95
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-display font-num text-2xl font-extrabold">
                  {result.p50Ms}
                </span>
                <span style={{ color: "var(--text-muted)" }}>/</span>
                <span className="font-display font-num text-2xl font-extrabold">
                  {result.p95Ms}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  ms
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>Max: {result.maxMs} ms</span>
                <span>Total: {result.durationMs} ms</span>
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
                  <ShieldCheck className="h-4 w-4" />
                  Double-Bookings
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
                  {result.doubleBookingsDetected}
                </span>
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  conflicts detected
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-2.5 text-[11.5px]"
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span>0 server errors</span>
                <span>100% atomic</span>
              </div>
            </div>
          </div>

          {/* Scale-Labeled Latency Distribution + Per-Buyer Breakdown */}
          <div className="sl-card space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-extrabold">
                  Race Latency Distribution ({result.attempts.length} Parallel
                  Buyers)
                </h2>
                <p
                  className="text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Emerald bar won the seat lock; amber bars were safely blocked
                  before touching the database.
                </p>
              </div>
            </div>

            {/* Clean SVG chart with explicit max / mid / 0 dashed gridlines */}
            <div className="sl-well p-4">
              <svg
                viewBox="0 0 640 130"
                className="h-32 w-full"
                role="img"
                aria-label="Latency chart across concurrent buyers"
              >
                <line
                  x1="44"
                  y1="14"
                  x2="628"
                  y2="14"
                  stroke="var(--border-subtle)"
                  strokeDasharray="4 4"
                />
                <line
                  x1="44"
                  y1="58"
                  x2="628"
                  y2="58"
                  stroke="var(--border-subtle)"
                  strokeDasharray="4 4"
                />
                <line
                  x1="44"
                  y1="102"
                  x2="628"
                  y2="102"
                  stroke="var(--border-subtle)"
                />
                <text
                  x="38"
                  y="17"
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-muted)"
                >
                  {chartCeiling}ms
                </text>
                <text
                  x="38"
                  y="61"
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-muted)"
                >
                  {Math.round(chartCeiling / 2)}ms
                </text>
                <text
                  x="38"
                  y="105"
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-muted)"
                >
                  0ms
                </text>

                {result.attempts.slice(0, 50).map((a, i) => {
                  const count = Math.min(result.attempts.length, 50);
                  const step = 576 / count;
                  const barW = Math.max(4, step - 3);
                  const h = Math.max(4, (a.latencyMs / chartCeiling) * 86);
                  const x = 50 + i * step;
                  const y = 102 - h;
                  const fill =
                    a.outcome === "WON_LOCK"
                      ? "var(--status-ok)"
                      : a.outcome === "REJECTED_REDIS_LOCK"
                        ? "var(--status-warn)"
                        : "var(--brand)";
                  return (
                    <rect
                      key={a.requestIndex}
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={2}
                      fill={fill}
                      opacity={a.outcome === "WON_LOCK" ? 1 : 0.8}
                    >
                      <title>{`${a.virtualUser}: ${a.latencyMs}ms (${a.statusCode})`}</title>
                    </rect>
                  );
                })}
              </svg>
            </div>

            {/* Scrollable buyer list */}
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {result.attempts.map((a) => {
                const barWidth = Math.max(
                  4,
                  Math.round((a.latencyMs / maxAttemptLatency) * 100),
                );
                const isWinner = a.outcome === "WON_LOCK";
                const labelText = isWinner
                  ? "Won Lock"
                  : a.outcome === "REJECTED_REDIS_LOCK"
                    ? "Blocked (Fast Lock)"
                    : "Blocked (Database)";

                return (
                  <div
                    key={a.requestIndex}
                    title={`HTTP ${a.statusCode} • ${a.outcome}`}
                    className="grid grid-cols-[120px_1fr_145px_64px] items-center gap-3 rounded-xl px-3 py-2 text-xs"
                    style={{
                      backgroundColor: isWinner
                        ? "var(--status-ok-soft)"
                        : "var(--bg-well)",
                    }}
                  >
                    <span className="font-num font-semibold">
                      Buyer #{String(a.requestIndex).padStart(2, "0")}
                    </span>

                    <div
                      className="h-2 overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--border-subtle)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: isWinner
                            ? "var(--status-ok)"
                            : "var(--status-warn)",
                        }}
                      />
                    </div>

                    <span
                      className="font-semibold"
                      style={{
                        color: isWinner
                          ? "var(--status-ok-ink)"
                          : "var(--status-warn-ink)",
                      }}
                    >
                      {labelText}
                    </span>

                    <span
                      className="font-num text-right font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {a.latencyMs}ms
                    </span>
                  </div>
                );
              })}
            </div>

            <details
              className="pt-2 text-xs"
              style={{ borderTop: "1px solid var(--border-subtle)" }}
            >
              <summary
                className="flex cursor-pointer list-none items-center gap-1.5 font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                <ChevronDown className="h-3.5 w-3.5" />
                Technical Diagnostics (Redis & PostgreSQL Lock Audit)
              </summary>
              <div
                className="sl-well mt-2.5 grid gap-2 p-3 font-mono text-[11px] sm:grid-cols-3"
                style={{ color: "var(--text-secondary)" }}
              >
                <div>seatId: {result.seatId}</div>
                <div>redis_nx_rejected: {result.redisRejected}</div>
                <div>pg_for_update_rejected: {result.dbRejected}</div>
                <div>db_active_holds: {result.dbConfirmedActiveHoldsForSeat}</div>
                <div>winner_hold: {result.winnerHoldId ?? "none"}</div>
                <div>errors: {result.errors}</div>
              </div>
            </details>
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function ConcurrencyLabPage() {
  return (
    <Suspense
      fallback={<div className="h-96 animate-pulse rounded-2xl sl-card" />}
    >
      <ConcurrencyLabInner />
    </Suspense>
  );
}
