import { Queue, Worker } from "bullmq";
import { and, eq, lte } from "drizzle-orm";
import { db, holds } from "../db/index.js";
import { getBullConnectionOptions } from "../lib/redis.js";

export const HOLD_EXPIRY_QUEUE_NAME = "seatlock-hold-expiry";

interface HoldExpiryJobData {
  holdId: string;
}

const connection = getBullConnectionOptions();

export const holdExpiryQueue = new Queue<HoldExpiryJobData>(
  HOLD_EXPIRY_QUEUE_NAME,
  {
    connection,
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 100,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
    },
  },
);

export async function scheduleHoldExpiry(
  holdId: string,
  delayMs: number,
): Promise<void> {
  await holdExpiryQueue.add(
    "expire-hold",
    { holdId },
    {
      jobId: `hold-${holdId}`,
      delay: Math.max(delayMs, 500),
    },
  );
}

export async function cancelHoldExpiry(holdId: string): Promise<void> {
  try {
    const job = await holdExpiryQueue.getJob(`hold-${holdId}`);
    if (job) {
      await job.remove();
    }
  } catch {
    // Job may already be executing or removed
  }
}

export function startHoldExpiryWorker(
  onExpire: (holdId: string) => Promise<void>,
): {
  worker: Worker<HoldExpiryJobData>;
  stop: () => Promise<void>;
} {
  const worker = new Worker<HoldExpiryJobData>(
    HOLD_EXPIRY_QUEUE_NAME,
    async (job) => {
      await onExpire(job.data.holdId);
    },
    {
      connection: getBullConnectionOptions(),
      concurrency: 10,
    },
  );

  // Safety sweep every 15 seconds for any missed expired holds (e.g. after restart)
  const sweepTimer = setInterval(async () => {
    try {
      const stale = await db
        .select({ id: holds.id })
        .from(holds)
        .where(
          and(eq(holds.status, "ACTIVE"), lte(holds.expiresAt, new Date())),
        );
      for (const row of stale) {
        await onExpire(row.id);
      }
    } catch {
      // Non-fatal background sweep
    }
  }, 15_000);
  sweepTimer.unref();

  return {
    worker,
    stop: async () => {
      clearInterval(sweepTimer);
      await worker.close();
      await holdExpiryQueue.close();
    },
  };
}
