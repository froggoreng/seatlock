# Deploying SeatLock Live ($0 Free-Tier Stack)

Deploy the entire SeatLock monorepo publicly in ~5 minutes using free tiers so recruiters can click a live URL directly from your resume.

| Layer | Provider | Free Tier |
|---|---|---|
| **PostgreSQL 16** | [Neon](https://neon.tech) | 0.5 GB storage, serverless Postgres |
| **Redis 7 (Locks, Pub/Sub, BullMQ)** | [Upstash](https://upstash.com) | Free TLS Redis (`rediss://`) |
| **Fastify API + BullMQ Worker** | [Render](https://render.com) | Free Docker Web Service (`render.yaml`) |
| **Next.js Frontend** | [Vercel](https://vercel.com) | Hobby free tier |

---

## Step 1: Push SeatLock to GitHub
Create a new public repository named `seatlock` on GitHub, then push from your local folder:

```bash
git remote add origin https://github.com/<your-username>/seatlock.git
git branch -M main
git push -u origin main
```

> GitHub Actions CI (`.github/workflows/ci.yml`) will automatically spin up PostgreSQL 16 + Redis 7, run full typechecking, execute all 4 Vitest concurrency/webhook tests, and build both apps.

---

## Step 2: Provision Managed PostgreSQL (Neon)
1. Sign in to [Neon](https://neon.tech) and click **New Project** (`seatlock`).
2. Copy the **Connection String** (`postgresql://...?sslmode=require`). This is your `DATABASE_URL`.

---

## Step 3: Provision Managed Redis (Upstash)
1. Sign in to [Upstash](https://console.upstash.com) and click **Create Database** (pick the region closest to Render, e.g., Singapore or Oregon).
2. Under **Connect → Node.js (ioredis)**, copy the full TLS URI (`rediss://default:...@...upstash.io:6379`). This is your `REDIS_URL`.

> SeatLock automatically enables TLS for `rediss://` across `ioredis`, Redis Pub/Sub, and BullMQ.

---

## Step 4: Deploy the Backend API (`apps/api`) on Render
1. Open [Render Dashboard](https://dashboard.render.com) → **New +** → **Blueprint** (or **Web Service** pointing to `apps/api/Dockerfile`).
2. Connect your GitHub `seatlock` repository. Render reads `render.yaml` automatically and generates strong random values for `JWT_SECRET` and `WEBHOOK_SECRET`.
3. Paste your 3 environment variables:
   - `DATABASE_URL` = your Neon connection string
   - `REDIS_URL` = your Upstash `rediss://` URL
   - `WEB_ORIGIN` = `http://localhost:3000` (we will add your Vercel URL in Step 5)
4. Click **Deploy**. On first boot, the container automatically pushes the Drizzle schema (`drizzle-kit push --force`), seeds all 3 events + demo accounts (`AUTO_SEED=true`), and starts the Fastify API + BullMQ worker.
5. Verify `https://<your-api>.onrender.com/api/health` returns `{"status":"ok","postgres":"connected","redis":"connected"}`.

---

## Step 5: Deploy the Frontend (`apps/web`) on Vercel
1. Open [Vercel](https://vercel.com/new) and import your GitHub `seatlock` repository.
2. Under **Configure Project**:
   - **Framework Preset:** `Next.js`
   - **Root Directory:** `apps/web`
   - **Environment Variable:**
     - `NEXT_PUBLIC_API_URL` = `https://<your-api>.onrender.com` (no trailing slash)
3. Click **Deploy**.
4. Copy your live Vercel URL (e.g. `https://seatlock.vercel.app`) and update `WEB_ORIGIN` on Render to `https://seatlock.vercel.app` (Render will auto-redeploy in ~30 seconds).

---

## Step 6: Update Your Resume & GitHub Repo About Section
- Paste your live Vercel URL into your GitHub repository's **About → Website** field.
- Test the live URL in an incognito window:
  1. Click **Choose Seats** on any event → lock a seat → pay → click **Resend Duplicate Receipt**.
  2. Open `/lab` → click **Fire Race** (`50 buyers`) → verify `PASS — Zero Double-Bookings`.
