import "dotenv/config";

/**
 * Preloaded before any test module so that db.ts — which reads DATABASE_URL at
 * import time — connects to the test database instead of the development one.
 */

const url = new URL(process.env.DATABASE_URL ?? "");
url.pathname = "/fms_test";

process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = "test";
process.env.JWT_SECRET ??= "test-secret-that-is-long-enough-to-pass-validation";
