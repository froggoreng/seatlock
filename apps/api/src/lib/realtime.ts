import type { SeatRealtimeMessage } from "@seatlock/shared";
import { redisPub, redisSub } from "./redis.js";

const CHANNEL = "seatlock:realtime";

type EventListener = (message: SeatRealtimeMessage) => void;

const listenersByEvent = new Map<string, Set<EventListener>>();
let initialized = false;

export async function initRealtimeBus(): Promise<void> {
  if (initialized) return;
  initialized = true;

  try {
    await redisSub.subscribe(CHANNEL);
    redisSub.on("message", (channel, raw) => {
      if (channel !== CHANNEL) return;
      try {
        const parsed = JSON.parse(raw) as SeatRealtimeMessage;
        const subscribers = listenersByEvent.get(parsed.eventId);
        if (!subscribers) return;
        for (const listener of subscribers) {
          listener(parsed);
        }
      } catch {
        // Ignore malformed pub/sub payloads
      }
    });
  } catch (err) {
    initialized = false;
    console.warn(
      "Realtime Redis Pub/Sub unavailable:",
      err instanceof Error ? err.message : err,
    );
  }
}

export async function publishSeatUpdate(
  message: SeatRealtimeMessage,
): Promise<void> {
  try {
    await redisPub.publish(CHANNEL, JSON.stringify(message));
  } catch {
    // Fallback to in-process listeners when Pub/Sub is unavailable
    const subscribers = listenersByEvent.get(message.eventId);
    if (!subscribers) return;
    for (const listener of subscribers) {
      listener(message);
    }
  }
}

export function subscribeEventStream(
  eventId: string,
  listener: EventListener,
): () => void {
  let set = listenersByEvent.get(eventId);
  if (!set) {
    set = new Set();
    listenersByEvent.set(eventId, set);
  }
  set.add(listener);

  return () => {
    const current = listenersByEvent.get(eventId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByEvent.delete(eventId);
    }
  };
}
