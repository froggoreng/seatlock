import type { SeatRealtimeMessage } from "@seatlock/shared";
import { redisPub, redisSub } from "./redis.js";

const CHANNEL = "seatlock:realtime";

type EventListener = (message: SeatRealtimeMessage) => void;

const listenersByEvent = new Map<string, Set<EventListener>>();
let initialized = false;

export async function initRealtimeBus(): Promise<void> {
  if (initialized) return;
  initialized = true;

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
}

export async function publishSeatUpdate(
  message: SeatRealtimeMessage,
): Promise<void> {
  await redisPub.publish(CHANNEL, JSON.stringify(message));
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
