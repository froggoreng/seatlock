"use client";

import {
  type SeatDTO,
  type SeatRealtimeMessage,
  type SeatTier,
  formatCurrency,
} from "@seatlock/shared";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Lock,
  MapPin,
  Radio,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Trash2,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  API_URL,
  ApiError,
  type CheckoutResponse,
  type EventDetailResponse,
  api,
} from "@/lib/api";
import { getEventCoverImage } from "@/lib/eventMedia";

const TIER_ORDER: SeatTier[] = ["VIP", "GOLD", "STANDARD"];

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function EventSeatMapPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const { user, demoLogin } = useAuth();

  const [data, setData] = useState<EventDetailResponse | null>(null);
  const [seats, setSeats] = useState<SeatDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastLiveEvent, setLastLiveEvent] = useState<string | null>(null);

  const [tierFilter, setTierFilter] = useState<"ALL" | SeatTier>("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeHold, setActiveHold] = useState<{
    id: string;
    expiresAt: string;
    seatIds: string[];
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const [simulateOutcome, setSimulateOutcome] = useState<"SUCCEED" | "DECLINE">(
    "SUCCEED",
  );
  const [checkoutResult, setCheckoutResult] = useState<CheckoutResponse | null>(
    null,
  );
  const [replayStatus, setReplayStatus] = useState<string | null>(null);

  const loadEvent = useCallback(async () => {
    if (!slug) return;
    try {
      const res = await api.getEvent(slug);
      setData(res);
      setSeats(res.seats);
      setActiveHold(res.activeHold);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load event");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent, user?.id]);

  // Live seat updates via Server-Sent Events
  useEffect(() => {
    if (!data?.event.id) return;
    const es = new EventSource(`${API_URL}/api/events/${data.event.id}/stream`);

    es.addEventListener("connected", () => {
      setSseConnected(true);
    });

    es.addEventListener("seat-update", (ev) => {
      try {
        const msg = JSON.parse(ev.data) as SeatRealtimeMessage;
        const targetSet = new Set(msg.seatIds);
        setSeats((prev) =>
          prev.map((seat) => {
            if (!targetSet.has(seat.id)) return seat;
            return {
              ...seat,
              status: msg.status ?? seat.status,
              holdId: msg.holdId !== undefined ? msg.holdId : seat.holdId,
              heldByUserId:
                msg.heldByUserId !== undefined
                  ? msg.heldByUserId
                  : seat.heldByUserId,
              heldUntil:
                msg.heldUntil !== undefined ? msg.heldUntil : seat.heldUntil,
            };
          }),
        );

        if (msg.type === "seat.held" || msg.type === "seat.booked") {
          setSelectedIds((prev) => prev.filter((id) => !targetSet.has(id)));
        }

        if (msg.type === "seat.released") {
          setActiveHold((prev) => {
            if (!prev) return null;
            const remaining = prev.seatIds.filter((id) => !targetSet.has(id));
            return remaining.length === 0 ? null : { ...prev, seatIds: remaining };
          });
        }

        const verb =
          msg.type === "seat.held"
            ? "held"
            : msg.type === "seat.booked"
              ? "booked"
              : "released";
        setLastLiveEvent(
          `${msg.seatIds.length} seat${msg.seatIds.length > 1 ? "s" : ""} ${verb} at ${new Date(msg.timestamp).toLocaleTimeString()}`,
        );
      } catch {
        // Ignore malformed payloads
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [data?.event.id]);

  // Countdown tick for active hold
  useEffect(() => {
    if (!activeHold) return;
    const id = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (new Date(activeHold.expiresAt).getTime() <= current) {
        setActiveHold(null);
        setNotice({
          type: "info",
          text: "Your 5-minute reservation expired and seats were automatically returned to open inventory.",
        });
        void loadEvent();
      }
    }, 500);
    return () => clearInterval(id);
  }, [activeHold, loadEvent]);

  const sections = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        tier: SeatTier;
        priceCents: number;
        rows: Map<string, SeatDTO[]>;
      }
    >();

    for (const seat of seats) {
      if (tierFilter !== "ALL" && seat.tier !== tierFilter) continue;
      let sec = map.get(seat.section);
      if (!sec) {
        sec = {
          name: seat.section,
          tier: seat.tier,
          priceCents: seat.priceCents,
          rows: new Map(),
        };
        map.set(seat.section, sec);
      }
      const list = sec.rows.get(seat.rowLabel) ?? [];
      list.push(seat);
      sec.rows.set(seat.rowLabel, list);
    }

    return [...map.values()].sort(
      (a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier),
    );
  }, [seats, tierFilter]);

  const selectedSeats = useMemo(
    () => seats.filter((s) => selectedIds.includes(s.id)),
    [seats, selectedIds],
  );

  const heldSeats = useMemo(
    () =>
      activeHold
        ? seats.filter((s) => activeHold.seatIds.includes(s.id))
        : [],
    [seats, activeHold],
  );

  const liveCounts = useMemo(() => {
    let available = 0;
    let held = 0;
    let booked = 0;
    for (const s of seats) {
      if (s.status === "AVAILABLE") available++;
      else if (s.status === "HELD") held++;
      else booked++;
    }
    return { available, held, booked };
  }, [seats]);

  const toggleSeat = (seat: SeatDTO) => {
    if (activeHold) {
      setNotice({
        type: "info",
        text: "Finish checkout or release your current hold before selecting different seats.",
      });
      return;
    }
    if (seat.status !== "AVAILABLE") return;

    setNotice(null);
    setCheckoutResult(null);
    setSelectedIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      if (prev.length >= 6) {
        setNotice({
          type: "info",
          text: "You can reserve up to 6 seats per order.",
        });
        return prev;
      }
      return [...prev, seat.id];
    });
  };

  const handleLockSeats = async () => {
    if (!data || selectedIds.length === 0) return;
    setBusyAction("hold");
    setNotice(null);
    setCheckoutResult(null);
    setReplayStatus(null);
    try {
      let currentUser = user;
      if (!currentUser) {
        currentUser = await demoLogin("USER");
      }
      const res = await api.createHold(data.event.id, selectedIds, 300);
      setActiveHold({
        id: res.hold.id,
        expiresAt: res.hold.expiresAt,
        seatIds: res.seats.map((s) => s.id),
      });
      setSelectedIds([]);
      setNowMs(Date.now());
      setNotice({
        type: "success",
        text: `Reserved ${res.seats.length} seat${res.seats.length === 1 ? "" : "s"} exclusively for you. Complete payment before the 5-minute timer ends.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "That seat was just claimed by another buyer. Please pick another open seat.",
      });
      void loadEvent();
    } finally {
      setBusyAction(null);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold) return;
    setBusyAction("release");
    setNotice(null);
    try {
      await api.releaseHold(activeHold.id);
      setActiveHold(null);
      setNotice({
        type: "info",
        text: "Reservation released — seats are back on the live map.",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Could not release hold.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckout = async () => {
    if (!activeHold) return;
    setBusyAction("checkout");
    setNotice(null);
    setReplayStatus(null);
    try {
      const idempotencyKey = `chk_${activeHold.id}_${Date.now()}`;
      const res = await api.checkout({
        holdId: activeHold.id,
        idempotencyKey,
        simulateOutcome,
      });
      setCheckoutResult(res);
      setActiveHold(null);
      if (res.order.status === "PAID") {
        setNotice({
          type: "success",
          text: "Your tickets are confirmed! Digital passes have been added to My Tickets.",
        });
      } else {
        setNotice({
          type: "error",
          text: "Payment was declined — your reserved seats were automatically returned to open inventory.",
        });
      }
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Checkout could not be completed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReplayWebhook = async () => {
    if (!checkoutResult) return;
    setBusyAction("replay");
    try {
      const res = await api.replayWebhook(
        checkoutResult.webhookDebug.rawBody,
        checkoutResult.webhookDebug.signature,
      );
      setReplayStatus(
        res.deduplicated
          ? "Duplicate payment notification safely ignored — your order stayed confirmed with zero duplicate charges."
          : "Payment notification processed.",
      );
    } catch (err) {
      setReplayStatus(
        err instanceof Error
          ? `Verification failed: ${err.message}`
          : "Replay failed.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl sl-card" />
        <div className="h-[520px] animate-pulse rounded-2xl sl-card" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        className="sl-card p-6"
        style={{ color: "var(--status-crit-ink)" }}
      >
        <p className="font-semibold">Unable to load event</p>
        <p className="mt-1 text-sm">{error ?? "Event not found"}</p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold underline"
          style={{ color: "var(--text-primary)" }}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to all events
        </Link>
      </div>
    );
  }

  const remainingMs = activeHold
    ? Math.max(0, new Date(activeHold.expiresAt).getTime() - nowMs)
    : 0;
  const coverImage = getEventCoverImage(data.event.category, data.event.slug);

  return (
    <div className="space-y-6">
      {/* Compact Event Banner Header */}
      <div className="sl-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <img
            src={coverImage}
            alt={data.event.title}
            className="hidden h-16 w-24 shrink-0 rounded-xl object-cover sm:block"
          />
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Live Events
            </Link>
            <h1 className="font-display mt-0.5 text-xl font-extrabold sm:text-2xl">
              {data.event.title}
            </h1>
            <div
              className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {data.event.venue}
              </span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {new Date(data.event.startsAt).toLocaleString("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
            style={{
              backgroundColor: sseConnected
                ? "var(--status-ok-soft)"
                : "var(--status-warn-soft)",
              color: sseConnected
                ? "var(--status-ok-ink)"
                : "var(--status-warn-ink)",
            }}
          >
            <Radio
              className={`h-3.5 w-3.5 ${sseConnected ? "animate-pulse" : ""}`}
            />
            {sseConnected ? "Live Availability On" : "Reconnecting..."}
          </span>

          <Link
            href={`/lab?eventId=${data.event.id}`}
            className="sl-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
          >
            <Zap className="h-3.5 w-3.5" style={{ color: "var(--brand)" }} />
            Stress-Test Venue
          </Link>
        </div>
      </div>

      {/* Main 2-column Venue Seat Map + Reservation Sidebar */}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* Left: Interactive Venue Arena */}
        <section className="sl-card p-5 sm:p-6">
          {/* Segmented Section Filter + Legend */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 pb-4"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div
              className="inline-flex rounded-xl p-1"
              style={{
                backgroundColor: "var(--bg-well)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {(["ALL", "VIP", "GOLD", "STANDARD"] as const).map((tier) => {
                const active = tierFilter === tier;
                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setTierFilter(tier)}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
                    style={{
                      backgroundColor: active
                        ? "var(--brand)"
                        : "transparent",
                      color: active ? "#FFFFFF" : "var(--text-secondary)",
                    }}
                  >
                    {tier === "ALL" ? "All Sections" : tier}
                  </button>
                );
              })}
            </div>

            <div
              className="font-num flex flex-wrap items-center gap-3.5 text-xs font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border"
                  style={{
                    backgroundColor: "var(--status-ok-soft)",
                    borderColor: "var(--status-ok)",
                  }}
                />
                Open ({liveCounts.available})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded"
                  style={{ backgroundColor: "var(--brand)" }}
                />
                Selected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border"
                  style={{
                    backgroundColor: "var(--status-warn-soft)",
                    borderColor: "var(--status-warn)",
                  }}
                />
                Held ({liveCounts.held})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded"
                  style={{ backgroundColor: "var(--border-subtle)" }}
                />
                Sold ({liveCounts.booked})
              </span>
            </div>
          </div>

          {/* Crisp Architectural Stage Banner */}
          <div className="my-5 flex justify-center">
            <div
              className="w-full max-w-md rounded-xl py-2.5 text-center text-xs font-extrabold uppercase tracking-[0.22em]"
              style={{
                backgroundColor: "var(--bg-well)",
                border: "1px solid var(--border-subtle)",
                borderTop: "3px solid var(--brand)",
                color: "var(--text-secondary)",
              }}
            >
              Main Stage
            </div>
          </div>

          {/* Seat Rows by Section */}
          <div className="space-y-5 overflow-x-auto pb-1">
            {sections.map((section) => (
              <div key={section.name} className="min-w-[540px]">
                <div className="mb-2 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-bold">
                      {section.name}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--bg-well)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {section.tier}
                    </span>
                  </div>
                  <span
                    className="font-num text-xs font-bold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {formatCurrency(section.priceCents)} / seat
                  </span>
                </div>

                <div className="sl-well space-y-2 p-3.5">
                  {[...section.rows.entries()].map(([rowLabel, rowSeats]) => {
                    const mid = Math.floor(rowSeats.length / 2);
                    return (
                      <div
                        key={rowLabel}
                        className="flex items-center justify-center gap-1.5"
                      >
                        <span
                          className="w-5 text-right font-mono text-xs font-bold"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {rowLabel}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {rowSeats.map((seat, idx) => {
                            const isSelected = selectedIds.includes(seat.id);
                            const isMyHold =
                              activeHold?.seatIds.includes(seat.id) ?? false;

                            let style: React.CSSProperties = {
                              backgroundColor: "var(--status-ok-soft)",
                              borderColor: "color-mix(in srgb, var(--status-ok) 45%, transparent)",
                              color: "var(--status-ok-ink)",
                            };
                            let interactiveClass =
                              "cursor-pointer hover:scale-105";

                            if (seat.status === "BOOKED") {
                              style = {
                                backgroundColor: "var(--border-subtle)",
                                borderColor: "transparent",
                                color: "var(--text-muted)",
                                opacity: 0.65,
                              };
                              interactiveClass = "cursor-not-allowed";
                            } else if (isMyHold) {
                              style = {
                                backgroundColor: "var(--status-warn)",
                                borderColor: "var(--status-warn)",
                                color: "#FFFFFF",
                              };
                              interactiveClass = "cursor-default";
                            } else if (seat.status === "HELD") {
                              style = {
                                backgroundColor: "var(--status-warn-soft)",
                                borderColor: "var(--status-warn)",
                                color: "var(--status-warn-ink)",
                              };
                              interactiveClass = "cursor-not-allowed";
                            } else if (isSelected) {
                              style = {
                                backgroundColor: "var(--brand)",
                                borderColor: "var(--brand)",
                                color: "#FFFFFF",
                              };
                              interactiveClass = "cursor-pointer scale-105";
                            }

                            return (
                              <div
                                key={seat.id}
                                className={idx === mid ? "ml-4" : ""}
                              >
                                <button
                                  type="button"
                                  disabled={
                                    seat.status !== "AVAILABLE" && !isSelected
                                  }
                                  onClick={() => toggleSeat(seat)}
                                  aria-label={`Seat ${seat.label}, ${seat.section}, ${formatCurrency(seat.priceCents)}, ${seat.status.toLowerCase()}`}
                                  title={`${seat.label} • ${seat.section} • ${formatCurrency(seat.priceCents)}`}
                                  style={style}
                                  className={`font-num flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold transition ${interactiveClass}`}
                                >
                                  {seat.seatNumber}
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <span
                          className="w-5 text-left font-mono text-xs font-bold"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {rowLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {lastLiveEvent ? (
            <div
              className="sl-well mt-4 flex items-center justify-between px-3.5 py-2 text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              <span>Latest live venue update</span>
              <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                {lastLiveEvent}
              </span>
            </div>
          ) : null}
        </section>

        {/* Right: Sticky Reservation & Checkout Card */}
        <aside>
          <div className="sl-card sticky top-24 space-y-4 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold">
                {activeHold
                  ? "Your Seat Hold"
                  : checkoutResult
                    ? "Booking Receipt"
                    : "Your Tickets"}
              </h2>
              {activeHold ? (
                <span
                  className="font-num inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--status-warn-soft)",
                    color: "var(--status-warn-ink)",
                  }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {formatCountdown(remainingMs)}
                </span>
              ) : null}
            </div>

            {notice ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl p-3 text-xs font-medium leading-relaxed"
                style={{
                  backgroundColor:
                    notice.type === "success"
                      ? "var(--status-ok-soft)"
                      : notice.type === "error"
                        ? "var(--status-crit-soft)"
                        : "var(--bg-well)",
                  color:
                    notice.type === "success"
                      ? "var(--status-ok-ink)"
                      : notice.type === "error"
                        ? "var(--status-crit-ink)"
                        : "var(--text-secondary)",
                }}
              >
                {notice.type === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
            ) : null}

            {/* State 1: Active Hold -> Checkout */}
            {activeHold ? (
              <div className="space-y-4">
                <div
                  className="sl-well p-3 text-xs leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  These seats are reserved exclusively for you. If you do not
                  complete payment before the timer runs out, they automatically
                  return to open availability.
                </div>

                <ul
                  className="sl-well divide-y"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {heldSeats.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-bold">Seat {s.label}</span>
                        <span
                          className="ml-2 text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {s.section}
                        </span>
                      </div>
                      <span className="font-num font-bold">
                        {formatCurrency(s.priceCents)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex items-baseline justify-between pt-1">
                  <span
                    className="text-sm font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Total Due
                  </span>
                  <span className="font-display font-num text-2xl font-extrabold">
                    {formatCurrency(
                      heldSeats.reduce((sum, s) => sum + s.priceCents, 0),
                    )}
                  </span>
                </div>

                {/* Payment Outcome Simulator */}
                <div className="sl-well space-y-2 p-3">
                  <p
                    className="text-xs font-bold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Demo Checkout Simulator
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSimulateOutcome("SUCCEED")}
                      className="rounded-lg py-2 text-xs font-semibold transition"
                      style={{
                        backgroundColor:
                          simulateOutcome === "SUCCEED"
                            ? "var(--status-ok-soft)"
                            : "var(--bg-card)",
                        color:
                          simulateOutcome === "SUCCEED"
                            ? "var(--status-ok-ink)"
                            : "var(--text-secondary)",
                        border: `1px solid ${simulateOutcome === "SUCCEED" ? "var(--status-ok)" : "var(--border-subtle)"}`,
                      }}
                    >
                      Approve Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimulateOutcome("DECLINE")}
                      className="rounded-lg py-2 text-xs font-semibold transition"
                      style={{
                        backgroundColor:
                          simulateOutcome === "DECLINE"
                            ? "var(--status-crit-soft)"
                            : "var(--bg-card)",
                        color:
                          simulateOutcome === "DECLINE"
                            ? "var(--status-crit-ink)"
                            : "var(--text-secondary)",
                        border: `1px solid ${simulateOutcome === "DECLINE" ? "var(--status-crit)" : "var(--border-subtle)"}`,
                      }}
                    >
                      Simulate Decline
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleCheckout()}
                    className="sl-btn-primary inline-flex w-full items-center justify-center gap-2 py-3 text-sm"
                  >
                    <CreditCard className="h-4 w-4" />
                    {busyAction === "checkout"
                      ? "Confirming Payment..."
                      : simulateOutcome === "SUCCEED"
                        ? "Pay & Confirm Tickets"
                        : "Test Declined Payment"}
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleReleaseHold()}
                    className="sl-btn-secondary inline-flex w-full items-center justify-center gap-1.5 py-2.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Release Hold Early
                  </button>
                </div>
              </div>
            ) : checkoutResult ? (
              /* State 2: Confirmed / Declined Receipt + Plain-English Duplicate Protection Test */
              <div className="space-y-4">
                <div
                  className="rounded-2xl p-4"
                  style={{
                    backgroundColor:
                      checkoutResult.order.status === "PAID"
                        ? "var(--status-ok-soft)"
                        : "var(--status-crit-soft)",
                  }}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span
                      style={{
                        color:
                          checkoutResult.order.status === "PAID"
                            ? "var(--status-ok-ink)"
                            : "var(--status-crit-ink)",
                      }}
                    >
                      {checkoutResult.order.status === "PAID"
                        ? "Booking Confirmed"
                        : "Payment Declined"}
                    </span>
                    <span style={{ color: "var(--text-secondary)" }}>
                      {checkoutResult.seats.length} seat
                      {checkoutResult.seats.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {checkoutResult.seats.map((s) => (
                      <span
                        key={s.seatId}
                        className="rounded-lg px-2.5 py-1 text-xs font-bold"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                        }}
                      >
                        Seat {s.rowLabel}
                        {s.seatNumber} ({s.tier})
                      </span>
                    ))}
                  </div>

                  <div
                    className="ticket-stub-divider mt-3 flex items-center justify-between pt-2.5 text-sm font-extrabold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    <span>Total</span>
                    <span className="font-num">
                      {formatCurrency(checkoutResult.order.totalCents)}
                    </span>
                  </div>
                </div>

                {/* Plain-English Duplicate Charge Protection Test + Collapsible Diagnostics */}
                <div className="sl-well space-y-2.5 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <ShieldCheck
                      className="h-4 w-4"
                      style={{ color: "var(--status-ok)" }}
                    />
                    Duplicate Payment Protection Test
                  </div>
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Payment providers occasionally send the same receipt twice.
                    Click below to resend this receipt and confirm SeatLock
                    ignores duplicates safely.
                  </p>
                  <button
                    type="button"
                    disabled={busyAction === "replay"}
                    onClick={() => void handleReplayWebhook()}
                    className="sl-btn-secondary inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${busyAction === "replay" ? "animate-spin" : ""}`}
                    />
                    Resend Duplicate Receipt
                  </button>

                  {replayStatus ? (
                    <p
                      className="rounded-lg p-2.5 text-xs font-medium"
                      style={{
                        backgroundColor: "var(--status-ok-soft)",
                        color: "var(--status-ok-ink)",
                      }}
                    >
                      {replayStatus}
                    </p>
                  ) : null}

                  <details className="pt-1 text-xs">
                    <summary
                      className="flex cursor-pointer list-none items-center gap-1 font-semibold"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                      Technical Diagnostics
                    </summary>
                    <div
                      className="mt-2 space-y-1 rounded-lg p-2.5 font-mono text-[11px] break-all"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <div>ref: {checkoutResult.order.paymentRef}</div>
                      <div>key: {checkoutResult.webhookDebug.body.eventKey}</div>
                      <div>
                        hmac: {checkoutResult.webhookDebug.signature.slice(0, 32)}…
                      </div>
                    </div>
                  </details>
                </div>

                <div className="flex gap-2">
                  <Link
                    href="/tickets"
                    className="sl-btn-primary flex-1 py-2.5 text-center text-xs"
                  >
                    View My Tickets
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutResult(null);
                      setNotice(null);
                    }}
                    className="sl-btn-secondary px-3.5 py-2.5 text-xs"
                  >
                    Book More
                  </button>
                </div>
              </div>
            ) : selectedSeats.length === 0 ? (
              /* State 3: Empty Prompt */
              <div
                className="sl-well p-6 text-center"
                style={{ borderStyle: "dashed" }}
              >
                <Ticket
                  className="mx-auto h-7 w-7"
                  style={{ color: "var(--brand)" }}
                />
                <p className="mt-2.5 text-sm font-bold">
                  Tap open seats to begin
                </p>
                <p
                  className="mt-1 text-xs leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Select up to 6 seats to start a 5-minute exclusive hold. Open
                  this event in two browser tabs to watch live availability sync
                  instantly.
                </p>
              </div>
            ) : (
              /* State 4: Ready to Reserve */
              <div className="space-y-4">
                <ul
                  className="sl-well divide-y"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {selectedSeats.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-bold">Seat {s.label}</span>
                        <span
                          className="ml-2 text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {s.section}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-num font-bold">
                          {formatCurrency(s.priceCents)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSeat(s)}
                          aria-label={`Remove seat ${s.label}`}
                          className="text-sm font-bold"
                          style={{ color: "var(--text-muted)" }}
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="flex items-baseline justify-between">
                  <span
                    className="text-sm font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Subtotal ({selectedSeats.length})
                  </span>
                  <span className="font-display font-num text-2xl font-extrabold">
                    {formatCurrency(
                      selectedSeats.reduce((sum, s) => sum + s.priceCents, 0),
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleLockSeats()}
                  className="sl-btn-primary inline-flex w-full items-center justify-center gap-2 py-3 text-sm"
                >
                  <Lock className="h-4 w-4" />
                  {busyAction === "hold"
                    ? "Locking Your Seats..."
                    : user
                      ? "Reserve Seats for 5:00"
                      : "Sign in as Demo Buyer & Reserve"}
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
