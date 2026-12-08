/**
 * SeatLock HTTP Concurrency Benchmark Runner (zero external dependencies)
 * Usage: node loadtests/concurrency-bench.mjs [API_URL] [CONCURRENCY] [ROUNDS]
 */

const API_URL = process.argv[2] ?? process.env.API_URL ?? "http://localhost:4000";
const CONCURRENCY = Number(process.argv[3] ?? 50);
const ROUNDS = Number(process.argv[4] ?? 5);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  console.log(`\nSeatLock HTTP Concurrency Benchmark`);
  console.log(`Target: ${API_URL} | Concurrency: ${CONCURRENCY} | Rounds: ${ROUNDS}\n`);

  const loginRes = await fetch(`${API_URL}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role: "USER" }),
  });
  if (!loginRes.ok) {
    throw new Error(`Demo login failed with HTTP ${loginRes.status}`);
  }
  const { token } = await loginRes.json();

  const eventsRes = await fetch(`${API_URL}/api/events`);
  const { events } = await eventsRes.json();
  const targetEvent = events[0];
  if (!targetEvent) throw new Error("No seeded events found.");

  const allLatencies = [];
  let totalRequests = 0;
  let totalWinners = 0;
  let totalConflicts = 0;
  let totalErrors = 0;
  let doubleBookings = 0;

  const benchStart = performance.now();

  for (let round = 1; round <= ROUNDS; round++) {
    const detailRes = await fetch(`${API_URL}/api/events/${targetEvent.slug}`);
    const detail = await detailRes.json();
    const availableSeat = detail.seats.find((s) => s.status === "AVAILABLE");
    if (!availableSeat) throw new Error("No available seat left to benchmark.");

    const roundResults = await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        const t0 = performance.now();
        const res = await fetch(`${API_URL}/api/holds`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            eventId: targetEvent.id,
            seatIds: [availableSeat.id],
            ttlSeconds: 30,
          }),
        });
        const latencyMs = performance.now() - t0;
        const body = await res.json().catch(() => ({}));
        return { status: res.status, latencyMs, holdId: body?.hold?.id };
      }),
    );

    const winners = roundResults.filter((r) => r.status === 201);
    const conflicts = roundResults.filter((r) => r.status === 409);
    const errors = roundResults.filter((r) => r.status !== 201 && r.status !== 409);

    totalRequests += roundResults.length;
    totalWinners += winners.length;
    totalConflicts += conflicts.length;
    totalErrors += errors.length;
    if (winners.length > 1) doubleBookings += winners.length - 1;

    for (const r of roundResults) allLatencies.push(r.latencyMs);

    console.log(
      `Round ${round}/${ROUNDS} [Seat ${availableSeat.label}]: ${winners.length} winner (201), ${conflicts.length} conflicts (409), ${errors.length} errors`,
    );

    // Release winning hold cleanly before next round
    for (const w of winners) {
      if (w.holdId) {
        await fetch(`${API_URL}/api/holds/${w.holdId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${token}` },
        });
      }
    }
  }

  const totalDurationMs = performance.now() - benchStart;
  allLatencies.sort((a, b) => a - b);

  const throughput = Number((totalRequests / (totalDurationMs / 1000)).toFixed(1));
  const summary = {
    totalRequests,
    rounds: ROUNDS,
    concurrencyPerRound: CONCURRENCY,
    totalWinners,
    totalConflicts,
    totalErrors,
    doubleBookings,
    p50Ms: percentile(allLatencies, 50),
    p95Ms: percentile(allLatencies, 95),
    p99Ms: percentile(allLatencies, 99),
    maxMs: Number((allLatencies[allLatencies.length - 1] ?? 0).toFixed(2)),
    throughputReqPerSec: throughput,
  };

  console.log("\n--- Benchmark Summary ---");
  console.table(summary);

  if (doubleBookings > 0 || totalErrors > 0 || totalWinners !== ROUNDS) {
    console.error("BENCHMARK ASSERTION FAILED!");
    process.exit(1);
  }
  console.log("PASS: Zero double-bookings across all concurrent stampede rounds.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
