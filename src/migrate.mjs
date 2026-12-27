import { closePool, migrate } from "./db.mjs";

try {
  await migrate();
  console.log("Database schema is ready.");
} catch (error) {
  console.error("Migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
