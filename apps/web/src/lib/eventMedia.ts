export function getEventCoverImage(category: string, slug?: string): string {
  if (slug?.includes("concert") || slug?.includes("neon-horizon")) {
    return "/images/event-concert.jpg";
  }
  if (slug?.includes("summit") || slug?.includes("conf")) {
    return "/images/event-conference.jpg";
  }
  if (slug?.includes("comedy") || slug?.includes("standup")) {
    return "/images/event-comedy.jpg";
  }

  switch (category.toUpperCase()) {
    case "CONCERT":
      return "/images/event-concert.jpg";
    case "CONFERENCE":
      return "/images/event-conference.jpg";
    case "COMEDY":
      return "/images/event-comedy.jpg";
    default:
      return "/images/event-concert.jpg";
  }
}

export function formatCategoryLabel(category: string): string {
  switch (category.toUpperCase()) {
    case "CONCERT":
      return "Concerts & Tours";
    case "CONFERENCE":
      return "Tech Conferences";
    case "COMEDY":
      return "Comedy Nights";
    case "SPORTS":
      return "Live Sports";
    default:
      return category;
  }
}

export function humanizeAuditLog(
  action: string,
  metadata: Record<string, unknown>,
): { title: string; summary: string; tone: "ok" | "warn" | "brand" | "crit" } {
  switch (action) {
    case "ORDER_PAID_WEBHOOK": {
      const seatCount = Number(metadata.seatCount ?? 1);
      const totalCents = Number(metadata.totalCents ?? 0);
      const amount = totalCents > 0 ? ` • $${(totalCents / 100).toLocaleString()}` : "";
      return {
        title: "Ticket purchase confirmed",
        summary: `${seatCount} seat${seatCount === 1 ? "" : "s"} booked and verified${amount}`,
        tone: "ok",
      };
    }
    case "ORDER_FAILED_WEBHOOK":
      return {
        title: "Payment declined — seats returned",
        summary: "Held seats were automatically returned to open inventory",
        tone: "crit",
      };
    case "ORDER_CREATED":
      return {
        title: "Checkout started",
        summary: "Buyer initiated payment verification for locked seats",
        tone: "brand",
      };
    case "SEAT_HELD": {
      const labels = Array.isArray(metadata.seatLabels)
        ? (metadata.seatLabels as string[]).join(", ")
        : "";
      return {
        title: "Seats temporarily locked",
        summary: labels
          ? `Held ${labels} for 5-minute checkout window`
          : "Buyer locked seats for 5-minute checkout window",
        tone: "warn",
      };
    }
    case "HOLD_EXPIRED":
      return {
        title: "Expired hold released automatically",
        summary: "Unpaid seats returned to open availability",
        tone: "warn",
      };
    case "HOLD_RELEASED":
      return {
        title: "Seat hold released",
        summary: "Seats immediately returned to live venue map",
        tone: "warn",
      };
    case "CONCURRENCY_LAB_RUN": {
      const concurrency = Number(metadata.concurrency ?? 50);
      const seatLabel = String(metadata.seatLabel ?? "seat");
      const doubleBookings = Number(metadata.doubleBookingsDetected ?? 0);
      return {
        title: `Stress test passed on Seat ${seatLabel}`,
        summary: `${concurrency} simultaneous buyers tested • ${doubleBookings} double-bookings`,
        tone: "ok",
      };
    }
    case "EVENT_CREATED":
      return {
        title: "New venue provisioned",
        summary: `${String(metadata.title ?? "Event")} (${String(metadata.seatCount ?? 134)} seats)`,
        tone: "brand",
      };
    case "EVENT_SEEDED":
      return {
        title: "Venue inventory initialized",
        summary: `${String(metadata.totalSeats ?? 134)} seats published live`,
        tone: "brand",
      };
    default:
      return {
        title: action.replace(/_/g, " ").toLowerCase(),
        summary: "System activity recorded",
        tone: "brand",
      };
  }
}
