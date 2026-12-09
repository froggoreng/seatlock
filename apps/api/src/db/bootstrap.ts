import { pool } from "./index.js";

/**
 * Idempotently provisions PostgreSQL enums, tables, and indexes on an empty
 * managed database (e.g. fresh Neon instance on first Vercel cold start).
 */
export async function ensureDatabaseSchema(): Promise<void> {
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('USER', 'ADMIN');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE seat_tier AS ENUM ('VIP', 'GOLD', 'STANDARD');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE seat_status AS ENUM ('AVAILABLE', 'HELD', 'BOOKED');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE hold_status AS ENUM ('ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE order_status AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email varchar(120) NOT NULL UNIQUE,
      password_hash text NOT NULL,
      name varchar(80) NOT NULL,
      role user_role NOT NULL DEFAULT 'USER',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug varchar(120) NOT NULL UNIQUE,
      title varchar(140) NOT NULL,
      venue varchar(140) NOT NULL,
      category varchar(40) NOT NULL,
      starts_at timestamptz NOT NULL,
      description text NOT NULL,
      accent_color varchar(24) NOT NULL DEFAULT 'indigo',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS holds (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status hold_status NOT NULL DEFAULT 'ACTIVE',
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS holds_event_status_idx ON holds(event_id, status);
    CREATE INDEX IF NOT EXISTS holds_user_idx ON holds(user_id);

    CREATE TABLE IF NOT EXISTS seats (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      section varchar(32) NOT NULL,
      row_label varchar(8) NOT NULL,
      seat_number integer NOT NULL,
      tier seat_tier NOT NULL,
      price_cents integer NOT NULL,
      status seat_status NOT NULL DEFAULT 'AVAILABLE',
      hold_id uuid REFERENCES holds(id) ON DELETE SET NULL,
      held_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      held_until timestamptz,
      version integer NOT NULL DEFAULT 1
    );
    CREATE UNIQUE INDEX IF NOT EXISTS seats_event_position_uidx ON seats(event_id, section, row_label, seat_number);
    CREATE INDEX IF NOT EXISTS seats_event_status_idx ON seats(event_id, status);
    CREATE INDEX IF NOT EXISTS seats_hold_idx ON seats(hold_id);

    CREATE TABLE IF NOT EXISTS orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      hold_id uuid NOT NULL UNIQUE REFERENCES holds(id) ON DELETE RESTRICT,
      event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      total_cents integer NOT NULL,
      status order_status NOT NULL DEFAULT 'PENDING',
      idempotency_key varchar(128) NOT NULL UNIQUE,
      payment_ref varchar(128),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS orders_event_status_idx ON orders(event_id, status);
    CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id);

    CREATE TABLE IF NOT EXISTS order_seats (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      seat_id uuid NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
      price_cents integer NOT NULL,
      is_active boolean NOT NULL DEFAULT true
    );
    CREATE UNIQUE INDEX IF NOT EXISTS order_seats_active_seat_uidx ON order_seats(seat_id) WHERE is_active = true;
    CREATE INDEX IF NOT EXISTS order_seats_order_idx ON order_seats(order_id);

    CREATE TABLE IF NOT EXISTS webhook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_key varchar(128) NOT NULL UNIQUE,
      order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status varchar(32) NOT NULL,
      payload jsonb NOT NULL,
      processed_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id uuid REFERENCES events(id) ON DELETE SET NULL,
      actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
      action varchar(64) NOT NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at);
  `);
}
