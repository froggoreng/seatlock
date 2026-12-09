import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../../.env") });
config();

const EnvSchema = z.object({
  DATABASE_URL: z.string().optional(),
  POSTGRES_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  KV_URL: z.string().optional(),
  PORT: z.coerce.number().int().optional(),
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default("0.0.0.0"),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_SECRET: z
    .string()
    .min(16)
    .default("seatlock-local-dev-jwt-secret-change-in-prod-32chars"),
  WEBHOOK_SECRET: z
    .string()
    .min(16)
    .default("seatlock-local-dev-webhook-hmac-secret-32chars"),
  HOLD_TTL_SECONDS: z.coerce.number().int().min(10).max(900).default(300),
  AUTO_SEED: z.enum(["true", "false"]).default("true"),
  VERCEL: z.string().optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

const parsed = EnvSchema.parse(process.env);

export const env = {
  ...parsed,
  DATABASE_URL:
    parsed.DATABASE_URL ??
    parsed.POSTGRES_URL ??
    "postgresql://seatlock:seatlock_dev_pass@localhost:5435/seatlock",
  REDIS_URL: parsed.REDIS_URL ?? parsed.KV_URL ?? "redis://localhost:6380",
  HAS_REDIS: Boolean(parsed.REDIS_URL || parsed.KV_URL || !parsed.VERCEL),
  IS_VERCEL: Boolean(parsed.VERCEL),
  EFFECTIVE_PORT: parsed.PORT ?? parsed.API_PORT,
  ALLOWED_ORIGINS: parsed.WEB_ORIGIN.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};
