import "dotenv/config";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { closeRealtime, initRealtime } from "./realtime/io.js";
import { buildServer } from "./server.js";

const app = await buildServer();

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
} catch (error) {
  app.log.error({ err: error }, "failed to start server");
  process.exit(1);
}
