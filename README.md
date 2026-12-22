# Appointments API

> **Demo project.** Its tests run against an in-memory PostgreSQL. It is not code from a client or employer system.

A small booking service that takes the two problems every scheduling system has — **double-booking** and **unsafe retries** — and solves them in the database, where the guarantees are real.

Built with **Node.js, TypeScript, Express and PostgreSQL**. Tested with Vitest (pg-mem in CI, no database container needed).

## Why it's built this way

- **Double-booking protection** is a `UNIQUE (resource_id, slot_start)` constraint, not a read-then-write check. Two concurrent requests for the same slot can both pass an application-level check; they cannot both satisfy a unique index.
- **Idempotent requests:** clients send an `Idempotency-Key` header. Retrying the same request (timeouts, flaky networks, double-clicks) returns the original booking with `200` instead of creating a duplicate.
- **Validation at the edge** with Zod: bad input gets a `400` with details before it touches the database.

## API

| Method | Path | What it does |
|---|---|---|
| `POST` | `/bookings` | Book a slot (requires `Idempotency-Key` header) |
| `GET` | `/resources/:id/bookings` | List bookings for a resource |
| `DELETE` | `/bookings/:id` | Cancel a booking (frees the slot) |
| `GET` | `/health` | Health check |

### Example

```bash
curl -X POST http://localhost:3000/bookings \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 4f7c9a12-booking-1" \
  -d '{
    "resourceId": "room-1",
    "customerEmail": "pat@example.com",
    "slotStart": "2030-01-15T09:00:00.000Z",
    "slotMinutes": 30
  }'
```

- Same request again → `200` with the **same** booking (idempotent replay)
- Different customer, same slot → `409 This slot is already booked`

## Run it

```bash
npm install
npm run dev        # starts on :3000, uses DATABASE_URL (see .env.example)
```

```bash
npm test           # runs the suite against an in-memory Postgres (pg-mem)
```

Or with Docker:

```bash
docker build -t appointments-api .
docker run -p 3000:3000 -e DATABASE_URL=... appointments-api
```

## Tests

The suite covers:

- double-booking the same slot → `409`
- idempotent replay returns the original booking
- cancellation frees the slot for rebooking
- unknown resource → `404`, invalid input → `400`

CI runs typecheck + tests on every push via GitHub Actions.
