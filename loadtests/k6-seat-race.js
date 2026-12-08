import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

/**
 * SeatLock k6 High-Concurrency Race Condition Test
 *
 * Run against a local SeatLock API:
 *   k6 run loadtests/k6-seat-race.js
 *
 * Verifies that when 50 virtual users simultaneously attempt to hold the
 * exact same seat, strictly 1 wins (HTTP 201) and 49 receive 409 Conflict.
 */
const API_URL = __ENV.API_URL || "http://localhost:4000";

const winners = new Counter("seat_hold_winners");
const conflicts = new Counter("seat_hold_conflicts");

export const options = {
  scenarios: {
    seat_stampede: {
      executor: "per-vu-iterations",
      vus: 50,
      iterations: 1,
      maxDuration: "30s",
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<250"],
    seat_hold_winners: ["count==1"],
    seat_hold_conflicts: ["count==49"],
  },
};

export function setup() {
  const loginRes = http.post(
    `${API_URL}/api/auth/demo`,
    JSON.stringify({ role: "USER" }),
    { headers: { "Content-Type": "application/json" } },
  );
  const { token } = loginRes.json();

  const eventsRes = http.get(`${API_URL}/api/events`);
  const firstEvent = eventsRes.json().events[0];

  const detailRes = http.get(`${API_URL}/api/events/${firstEvent.slug}`);
  const availableSeat = detailRes
    .json()
    .seats.find((s) => s.status === "AVAILABLE");

  if (!availableSeat) {
    throw new Error("No available seat found for k6 stampede test");
  }

  return { token, eventId: firstEvent.id, seatId: availableSeat.id };
}

export default function (data) {
  const res = http.post(
    `${API_URL}/api/holds`,
    JSON.stringify({
      eventId: data.eventId,
      seatIds: [data.seatId],
      ttlSeconds: 30,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.token}`,
      },
    },
  );

  if (res.status === 201) {
    winners.add(1);
  } else if (res.status === 409) {
    conflicts.add(1);
  }

  check(res, {
    "status is strictly 201 or 409": (r) => r.status === 201 || r.status === 409,
  });
}
