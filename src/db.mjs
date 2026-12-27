import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { config } from "./config.mjs";

const { Pool } = pg;
let pool;

export function getPool() {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  if (!pool) {
    pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  }
  return pool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withClient(fn) {
  const client = await getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function pingDatabase() {
  if (!config.databaseUrl) return false;
  try {
    await query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

export async function migrate() {
  const sql = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "schema.sql"), "utf8");
  await query(sql);
  await query(
    "INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING",
    ["001_hosteurope_booking"],
  );
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
