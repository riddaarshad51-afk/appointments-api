import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Queryable } from "./db.js";

export const CreateBookingInput = z.object({
  resourceId: z.string().min(1),
  customerEmail: z.string().email(),
  slotStart: z.string().datetime({ offset: true }),
  slotMinutes: z.number().int().min(5).max(480).default(30),
  idempotencyKey: z.string().min(8).max(128),
});

export type CreateBookingInput = z.infer<typeof CreateBookingInput>;

export interface Booking {
  id: string;
  resourceId: string;
  customerEmail: string;
  slotStart: string;
  slotMinutes: number;
  status: string;
}

export class SlotTakenError extends Error {
  constructor() {
    super("This slot is already booked");
  }
}

export class UnknownResourceError extends Error {
  constructor(id: string) {
    super(`Unknown resource: ${id}`);
  }
}

function rowToBooking(row: Record<string, unknown>): Booking {
  return {
    id: String(row.id),
    resourceId: String(row.resource_id),
    customerEmail: String(row.customer_email),
    slotStart: new Date(row.slot_start as string).toISOString(),
    slotMinutes: Number(row.slot_minutes),
    status: String(row.status),
  };
}

/**
 * Create a booking.
 *
 * Correctness is enforced by the database, not by a read-then-write check:
 * - UNIQUE (resource_id, slot_start) makes double-booking impossible,
 *   even under concurrent requests.
 * - UNIQUE (idempotency_key) makes retries safe: the same key returns the
 *   original booking instead of creating a second one.
 */
export async function createBooking(
  db: Queryable,
  input: CreateBookingInput
): Promise<{ booking: Booking; created: boolean }> {
  const resource = await db.query("SELECT id FROM resources WHERE id = $1", [
    input.resourceId,
  ]);
  if (resource.rowCount === 0) throw new UnknownResourceError(input.resourceId);

  // Replay of a request we have already processed?
  const existing = await db.query(
    "SELECT * FROM appointments WHERE idempotency_key = $1",
    [input.idempotencyKey]
  );
  if ((existing.rowCount ?? 0) > 0) {
    return { booking: rowToBooking(existing.rows[0]), created: false };
  }

  try {
    const inserted = await db.query(
      `INSERT INTO appointments
         (id, resource_id, customer_email, slot_start, slot_minutes, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        randomUUID(),
        input.resourceId,
        input.customerEmail,
        input.slotStart,
        input.slotMinutes,
        input.idempotencyKey,
      ]
    );
    return { booking: rowToBooking(inserted.rows[0]), created: true };
  } catch (err: unknown) {
    const pgErr = err as { code?: string; constraint?: string; message?: string };
    const message = pgErr.message ?? "";
    if (
      pgErr.constraint === "idempotency_unique" ||
      message.includes("idempotency_unique")
    ) {
      // Lost a race against an identical retry: return the winner's row.
      const replay = await db.query(
        "SELECT * FROM appointments WHERE idempotency_key = $1",
        [input.idempotencyKey]
      );
      return { booking: rowToBooking(replay.rows[0]), created: false };
    }
    if (
      pgErr.code === "23505" ||
      pgErr.constraint === "one_booking_per_slot" ||
      message.includes("one_booking_per_slot") ||
      message.toLowerCase().includes("unique")
    ) {
      throw new SlotTakenError();
    }
    throw err;
  }
}

export async function listBookings(
  db: Queryable,
  resourceId: string
): Promise<Booking[]> {
  const res = await db.query(
    "SELECT * FROM appointments WHERE resource_id = $1 ORDER BY slot_start",
    [resourceId]
  );
  return res.rows.map(rowToBooking);
}

export async function cancelBooking(
  db: Queryable,
  id: string
): Promise<boolean> {
  const res = await db.query(
    "DELETE FROM appointments WHERE id = $1 RETURNING id",
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}
