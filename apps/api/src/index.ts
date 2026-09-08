import "dotenv/config";
import { assertPasswordsRotated } from "./auth/defaults.js";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { closeRealtime, initRealtime } from "./realtime/io.js";
import { buildServer } from "./server.js";
import { registerWebUi } from "./web.js";

const app = await buildServer();

await assertPasswordsRotated({
  warn: (msg) => app.log.warn(msg),
  error: (msg) => app.log.error(msg),
});

// Registered on the process entry point rather than in buildServer() so the
// test suite exercises the API alone and never depends on a built UI.
const servingUi = await registerWebUi(app);

initRealtime(app);

// PM2/systemd and `docker stop` restart this process; finish in-flight work and
// release the DB pool so a restart never leaves a half-open connection behind.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    app.log.info({ signal }, "shutting down");
    await closeRealtime();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  if (servingUi) {
    app.log.info(
      { terminal: `http://${env.HOST}:${env.PORT}/`, dashboard: `http://${env.HOST}:${env.PORT}/dashboard.html` },
      "serving the operator terminal and floor dashboard",
    );
  }
} catch (error) {
  app.log.error({ err: error }, "failed to start server");
  process.exit(1);
}
