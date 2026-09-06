import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import { AUTH_COOKIE, type SessionUser } from "../auth/plugin.js";
import { env } from "../env.js";
import { getDashboardSnapshot } from "../services/dashboard.js";

let io: Server | null = null;

export function initRealtime(app: FastifyInstance): Server {
  const server = new Server(app.server, {
    path: "/socket.io",
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  });

  server.use((socket, next) => {
    const header = socket.handshake.headers.cookie;
    if (!header) return next(new Error("unauthorized"));

    const token = app.parseCookie(header)[AUTH_COOKIE];
    if (!token) return next(new Error("unauthorized"));

    try {
      socket.data.user = app.jwt.verify<SessionUser>(token);
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  server.on("connection", async (socket) => {
    app.log.info({ user: (socket.data.user as SessionUser).username }, "realtime client connected");
    try {
      socket.emit("dashboard:snapshot", await getDashboardSnapshot());
    } catch (error) {
      app.log.error({ error }, "failed to send initial dashboard snapshot");
    }
  });

  io = server;
  return server;
}

/**
 * Broadcast after any write that changes what the TV shows. Recomputing the whole
 * snapshot is cheap at this scale (~10 belts) and avoids the dashboard drifting
 * out of sync with the database after a partial update.
 */
export async function broadcastDashboard(app: FastifyInstance): Promise<void> {
  if (!io) return;
  try {
    io.emit("dashboard:snapshot", await getDashboardSnapshot());
  } catch (error) {
    app.log.error({ error }, "failed to broadcast dashboard snapshot");
  }
}

export async function closeRealtime(): Promise<void> {
  await io?.close();
  io = null;
}
