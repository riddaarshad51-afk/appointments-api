import express from "express";
import { ZodError } from "zod";
import type { Queryable } from "./db.js";
import {
  CreateBookingInput,
  SlotTakenError,
  UnknownResourceError,
  cancelBooking,
  createBooking,
  listBookings,
} from "./bookings.js";

export function createApp(db: Queryable): express.Express {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/bookings", async (req, res) => {
    try {
      const input = CreateBookingInput.parse({
        ...req.body,
        idempotencyKey:
          req.header("Idempotency-Key") ?? req.body?.idempotencyKey,
      });
      const { booking, created } = await createBooking(db, input);
      res.status(created ? 201 : 200).json(booking);
    } catch (err) {
      if (err instanceof ZodError) {
        res.status(400).json({ error: "Invalid request", details: err.issues });
      } else if (err instanceof UnknownResourceError) {
        res.status(404).json({ error: err.message });
      } else if (err instanceof SlotTakenError) {
        res.status(409).json({ error: err.message });
      } else {
        console.error(err);
        res.status(500).json({ error: "Internal error" });
      }
    }
  });

  app.get("/resources/:id/bookings", async (req, res) => {
    try {
      res.json(await listBookings(db, req.params.id));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  app.delete("/bookings/:id", async (req, res) => {
    try {
      const deleted = await cancelBooking(db, req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Booking not found" });
        return;
      }
      res.status(204).end();
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  return app;
}
