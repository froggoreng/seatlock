import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../../.env") });
config();

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default("postgresql://seatlock:seatlock_dev_pass@localhost:5435/seatlock"),
  REDIS_URL: z.string().default("redis://localhost:6380"),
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
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

const parsed = EnvSchema.parse(process.env);

export const env = {
  ...parsed,
  // Render / Railway inject PORT automatically; fall back to API_PORT locally
  EFFECTIVE_PORT: parsed.PORT ?? parsed.API_PORT,
  ALLOWED_ORIGINS: parsed.WEB_ORIGIN.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};
