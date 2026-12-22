import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { createApp } from "../src/app.js";
import { SCHEMA_SQL, type Queryable } from "../src/db.js";

function makeDb(): Queryable {
  const mem = newDb();
  mem.public.none(SCHEMA_SQL);
  mem.public.none(
    "INSERT INTO resources (id, name, timezone) VALUES ('room-1', 'Room 1', 'UTC')"
  );
  const { Pool } = mem.adapters.createPg();
  return new Pool() as unknown as Queryable;
}

const SLOT = "2030-01-15T09:00:00.000Z";

function bookingBody(overrides: Record<string, unknown> = {}) {
  return {
    resourceId: "room-1",
    customerEmail: "pat@example.com",
    slotStart: SLOT,
    slotMinutes: 30,
    ...overrides,
  };
}

describe("POST /bookings", () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    app = createApp(makeDb());
  });

  it("creates a booking", async () => {
    const res = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-aaaaaaaa")
      .send(bookingBody());
    expect(res.status).toBe(201);
    expect(res.body.resourceId).toBe("room-1");
    expect(res.body.status).toBe("confirmed");
  });

  it("rejects a double-booking of the same slot with 409", async () => {
    await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-aaaaaaaa")
      .send(bookingBody());

    const second = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-bbbbbbbb")
      .send(bookingBody({ customerEmail: "other@example.com" }));

    expect(second.status).toBe(409);
  });

  it("is idempotent: the same key returns the original booking", async () => {
    const first = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-cccccccc")
      .send(bookingBody());
    const retry = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-cccccccc")
      .send(bookingBody());

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(first.body.id);
  });

  it("books a different slot on the same resource", async () => {
    await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-dddddddd")
      .send(bookingBody());
    const other = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-eeeeeeee")
      .send(bookingBody({ slotStart: "2030-01-15T10:00:00.000Z" }));
    expect(other.status).toBe(201);
  });

  it("rejects an unknown resource with 404", async () => {
    const res = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-ffffffff")
      .send(bookingBody({ resourceId: "nope" }));
    expect(res.status).toBe(404);
  });

  it("rejects an invalid email with 400", async () => {
    const res = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-gggggggg")
      .send(bookingBody({ customerEmail: "not-an-email" }));
    expect(res.status).toBe(400);
  });
});

describe("list and cancel", () => {
  it("lists bookings and frees the slot after cancellation", async () => {
    const app = createApp(makeDb());

    const created = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-hhhhhhhh")
      .send(bookingBody());
    expect(created.status).toBe(201);

    const list = await request(app).get("/resources/room-1/bookings");
    expect(list.body).toHaveLength(1);

    const del = await request(app).delete(`/bookings/${created.body.id}`);
    expect(del.status).toBe(204);

    const rebook = await request(app)
      .post("/bookings")
      .set("Idempotency-Key", "key-iiiiiiii")
      .send(bookingBody({ customerEmail: "new@example.com" }));
    expect(rebook.status).toBe(201);
  });
});
