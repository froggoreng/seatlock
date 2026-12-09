import type {
  ConcurrencyLabResult,
  EventSummaryDTO,
  SeatDTO,
} from "@seatlock/shared";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000");

export interface AuthUserDTO {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
}

export interface EventDetailResponse {
  event: {
    id: string;
    slug: string;
    title: string;
    venue: string;
    category: string;
    startsAt: string;
    description: string;
    accentColor: string;
  };
  seats: SeatDTO[];
  activeHold: {
    id: string;
    expiresAt: string;
    seatIds: string[];
  } | null;
}

export interface CheckoutResponse {
  order: {
    id: string;
    holdId: string;
    eventId: string;
    totalCents: number;
    status: "PENDING" | "PAID" | "FAILED" | "CANCELLED";
    idempotencyKey: string;
    paymentRef: string | null;
    createdAt: string;
  };
  seats: Array<{
    seatId: string;
    priceCents: number;
    section: string;
    rowLabel: string;
    seatNumber: number;
    tier: "VIP" | "GOLD" | "STANDARD";
  }>;
  idempotentReplay: boolean;
  webhookDebug: {
    body: {
      eventKey: string;
      orderId: string;
      status: "PAID" | "FAILED";
      paymentRef: string;
    };
    rawBody: string;
    signature: string;
  };
}

export interface UserOrderDTO {
  id: string;
  eventId: string;
  eventTitle: string;
  eventSlug: string;
  venue: string;
  startsAt: string;
  totalCents: number;
  status: "PENDING" | "PAID" | "FAILED" | "CANCELLED";
  paymentRef: string | null;
  idempotencyKey: string;
  createdAt: string;
  seats: Array<{
    id: string;
    label: string;
    section: string;
    tier: "VIP" | "GOLD" | "STANDARD";
    priceCents: number;
  }>;
}

export interface AdminOverviewDTO {
  kpis: {
    totalRevenueCents: number;
    paidOrders: number;
    failedOrders: number;
    totalSeats: number;
    bookedSeats: number;
    heldSeats: number;
    occupancyPct: number;
    processedWebhooks: number;
  };
  events: Array<{
    eventId: string;
    title: string;
    slug: string;
    venue: string;
    startsAt: string;
    totalSeats: number;
    bookedSeats: number;
    heldSeats: number;
    revenueCents: number;
  }>;
  recentLogs: Array<{
    id: string;
    eventId: string | null;
    action: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TOKEN_STORAGE_KEY = "seatlock_auth_token";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore restricted storage contexts
  }
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const token = getStoredToken();
  if (token && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error?.code ?? "REQUEST_FAILED",
      data?.error?.message ?? `Request failed (${res.status})`,
    );
  }
  return data as T;
}

export const api = {
  getMe: () => apiFetch<{ user: AuthUserDTO | null }>("/api/auth/me"),
  demoLogin: async (role: "USER" | "ADMIN") => {
    const res = await apiFetch<{ user: AuthUserDTO; token: string }>(
      "/api/auth/demo",
      {
        method: "POST",
        body: JSON.stringify({ role }),
      },
    );
    setStoredToken(res.token);
    return res;
  },
  login: async (email: string, password: string) => {
    const res = await apiFetch<{ user: AuthUserDTO; token: string }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      },
    );
    setStoredToken(res.token);
    return res;
  },
  register: async (name: string, email: string, password: string) => {
    const res = await apiFetch<{ user: AuthUserDTO; token: string }>(
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      },
    );
    setStoredToken(res.token);
    return res;
  },
  logout: async () => {
    setStoredToken(null);
    return apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
  },

  listEvents: () => apiFetch<{ events: EventSummaryDTO[] }>("/api/events"),
  getEvent: (slug: string) =>
    apiFetch<EventDetailResponse>(`/api/events/${encodeURIComponent(slug)}`),

  createHold: (eventId: string, seatIds: string[], ttlSeconds?: number) =>
    apiFetch<{
      hold: { id: string; eventId: string; status: string; expiresAt: string };
      seats: Array<{ id: string; label: string }>;
    }>("/api/holds", {
      method: "POST",
      body: JSON.stringify({ eventId, seatIds, ttlSeconds }),
    }),

  releaseHold: (holdId: string) =>
    apiFetch<{ released: boolean; holdId: string }>(
      `/api/holds/${encodeURIComponent(holdId)}`,
      { method: "DELETE" },
    ),

  checkout: (payload: {
    holdId: string;
    idempotencyKey: string;
    simulateOutcome: "SUCCEED" | "DECLINE";
  }) =>
    apiFetch<CheckoutResponse>("/api/orders/checkout", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  replayWebhook: (rawBody: string, signature: string) =>
    apiFetch<{
      received: boolean;
      deduplicated: boolean;
      orderId: string;
      status: string;
    }>("/api/webhooks/payments", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-seatlock-signature": signature,
      },
      body: rawBody,
    }),

  listMyOrders: () => apiFetch<{ orders: UserOrderDTO[] }>("/api/orders/me"),

  runConcurrencyLab: (payload: {
    eventId: string;
    seatId: string;
    concurrency: number;
    autoReleaseAfterMs: number;
  }) =>
    apiFetch<ConcurrencyLabResult>("/api/lab/concurrency", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAdminOverview: () => apiFetch<AdminOverviewDTO>("/api/admin/overview"),
  createAdminEvent: (payload: {
    title: string;
    venue: string;
    category: "CONCERT" | "CONFERENCE" | "COMEDY" | "SPORTS";
    startsAt: string;
    description: string;
    accentColor: "indigo" | "emerald" | "amber" | "rose";
    vipPriceCents: number;
    goldPriceCents: number;
    standardPriceCents: number;
  }) =>
    apiFetch<{ event: { id: string; slug: string; title: string }; seatCount: number }>(
      "/api/admin/events",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  releaseEventHolds: (eventId: string) =>
    apiFetch<{ releasedHolds: number }>(
      `/api/admin/events/${encodeURIComponent(eventId)}/release-holds`,
      { method: "POST" },
    ),
};
