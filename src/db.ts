import pg from "pg";

export type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<pg.QueryResult>;
};

export function createPool(connectionString?: string): pg.Pool {
  return new pg.Pool({
    connectionString:
      connectionString ??
      process.env.DATABASE_URL ??
      "postgres://postgres:postgres@localhost:5432/appointments",
  });
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS resources (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  timezone    TEXT NOT NULL DEFAULT 'UTC'
);

CREATE TABLE IF NOT EXISTS appointments (
  id               TEXT PRIMARY KEY,
  resource_id      TEXT NOT NULL REFERENCES resources(id),
  customer_email   TEXT NOT NULL,
  slot_start       TIMESTAMPTZ NOT NULL,
  slot_minutes     INTEGER NOT NULL,
  status           TEXT NOT NULL DEFAULT 'confirmed',
  idempotency_key  TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT one_booking_per_slot UNIQUE (resource_id, slot_start),
  CONSTRAINT idempotency_unique UNIQUE (idempotency_key)
);
`;

export async function migrate(db: Queryable): Promise<void> {
  await db.query(SCHEMA_SQL);
}
