import "dotenv/config";
import { execFileSync } from "node:child_process";
import pg from "pg";

/**
 * Creates the test database if needed and brings it up to the current migrations.
 * Tests run against real Postgres because the belt lifecycle rules live in DB
 * constraints — a mocked or in-memory store would not exercise them.
 */

const TEST_DB = "fms_test";

const base = new URL(process.env.DATABASE_URL ?? "");
if (base.pathname.replace("/", "") === TEST_DB) {
  throw new Error("DATABASE_URL already points at the test database; refusing to continue.");
}

const adminUrl = new URL(base.toString());
adminUrl.pathname = "/postgres";

const client = new pg.Client({ connectionString: adminUrl.toString() });
await client.connect();
const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DB]);
if (existing.rowCount === 0) {
  await client.query(`CREATE DATABASE "${TEST_DB}"`);
  console.log(`Created database ${TEST_DB}`);
}
await client.end();

const testUrl = new URL(base.toString());
testUrl.pathname = `/${TEST_DB}`;

execFileSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: testUrl.toString() },
});
