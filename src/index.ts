import { createApp } from "./app.js";
import { createPool, migrate } from "./db.js";

const port = Number(process.env.PORT ?? 3000);

async function main() {
  const pool = createPool();
  await migrate(pool);

  // Seed a demo resource so the API is usable out of the box.
  await pool.query(
    `INSERT INTO resources (id, name, timezone)
     VALUES ('room-1', 'Consultation Room 1', 'UTC')
     ON CONFLICT (id) DO NOTHING`
  );

  const app = createApp(pool);
  app.listen(port, () => {
    console.log(`appointments-api listening on :${port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
