import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AUTH_COOKIE, type SessionUser, type UserRole } from "../auth/plugin.js";
import { LoginThrottle } from "../auth/loginThrottle.js";
import { verifyPassword } from "../auth/password.js";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { HttpError } from "../httpError.js";

const authRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  const throttle = new LoginThrottle();

  app.post(
    "/login",
    { schema: { body: z.object({ username: z.string().min(1), password: z.string().min(1) }) } },
    async (request, reply) => {
      const { username, password } = request.body;
      const throttleKey = LoginThrottle.key(request.ip, username);

      const retryAfterMs = throttle.retryAfterMs(throttleKey);
      if (retryAfterMs > 0) {
        reply.header("retry-after", Math.ceil(retryAfterMs / 1000));
        throw HttpError.tooManyRequests(
          "Too many failed sign-in attempts. Wait a few minutes and try again.",
        );
      }

      const user = await prisma.user.findUnique({ where: { username } });

      // Always run a verification so a missing user and a wrong password take a
      // similar amount of time, rather than failing fast and leaking which is which.
      const hash = user?.passwordHash ?? "scrypt$00$00";
      const passwordMatches = await verifyPassword(password, hash);

      if (!user || !user.isActive || !passwordMatches) {
        throttle.recordFailure(throttleKey);
        throw HttpError.unauthorized("Incorrect username or password.");
      }

      throttle.recordSuccess(throttleKey);

      const session: SessionUser = {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role as UserRole,
      };

      const token = app.jwt.sign(session);

      reply.setCookie(AUTH_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.COOKIE_SECURE,
        path: "/",
      });

      return { user: session };
    },
  );

  app.post("/logout", async (_request, reply) => {
    reply.clearCookie(AUTH_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/me", { preHandler: app.requireAuth }, async (request) => ({ user: request.user }));
};

export default authRoutes;
