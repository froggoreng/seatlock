import { DemoLoginSchema, LoginSchema, RegisterSchema } from "@seatlock/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { env } from "../config/env.js";
import { db, users } from "../db/index.js";
import { hashPassword, verifyPassword } from "../lib/crypto.js";
import { optionalAuth } from "../plugins/auth.js";
import { AppError } from "../services/lockingService.js";

const COOKIE_NAME = "seatlock_token";

export async function authRoutes(app: FastifyInstance) {
  const issueSession = (
    reply: { setCookie: Function },
    user: { id: string; email: string; name: string; role: "USER" | "ADMIN" },
  ) => {
    const token = app.jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      { expiresIn: "7d" },
    );
    const isProd = env.NODE_ENV === "production";
    reply.setCookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: isProd ? "none" : "lax",
      secure: isProd,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return { user, token };
  };

  app.post("/api/auth/register", async (request, reply) => {
    const body = RegisterSchema.parse(request.body);
    const normalizedEmail = body.email.toLowerCase();

    const existing = await db.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
    });
    if (existing) {
      throw new AppError(
        409,
        "EMAIL_TAKEN",
        "An account with this email already exists.",
      );
    }

    const passwordHash = await hashPassword(body.password);
    const [created] = await db
      .insert(users)
      .values({
        name: body.name,
        email: normalizedEmail,
        passwordHash,
        role: "USER",
      })
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
      });

    if (!created) {
      throw new AppError(500, "REGISTER_FAILED", "Could not create user.");
    }

    return reply.code(201).send(issueSession(reply, created));
  });

  app.post("/api/auth/login", async (request, reply) => {
    const body = LoginSchema.parse(request.body);
    const normalizedEmail = body.email.toLowerCase();

    const user = await db.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
    });
    if (!user) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password.",
      );
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password.",
      );
    }

    return reply.send(
      issueSession(reply, {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      }),
    );
  });

  app.post("/api/auth/demo", async (request, reply) => {
    const body = DemoLoginSchema.parse(request.body ?? {});
    const targetEmail =
      body.role === "ADMIN" ? "admin@seatlock.dev" : "buyer@seatlock.dev";

    const user = await db.query.users.findFirst({
      where: eq(users.email, targetEmail),
    });
    if (!user) {
      throw new AppError(
        500,
        "DEMO_USER_MISSING",
        "Demo accounts are not seeded yet. Run db:seed first.",
      );
    }

    return reply.send(
      issueSession(reply, {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      }),
    );
  });

  app.post("/api/auth/logout", async (_request, reply) => {
    const isProd = env.NODE_ENV === "production";
    reply.clearCookie(COOKIE_NAME, {
      path: "/",
      sameSite: isProd ? "none" : "lax",
      secure: isProd,
    });
    return { ok: true };
  });

  app.get("/api/auth/me", { preHandler: [optionalAuth] }, async (request) => {
    return { user: request.user ?? null };
  });
}
