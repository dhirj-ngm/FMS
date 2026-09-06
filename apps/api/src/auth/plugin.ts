import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { env } from "../env.js";
import { HttpError } from "../httpError.js";

export type UserRole = "OPERATOR" | "OWNER" | "SUPERVISOR";

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export const AUTH_COOKIE = "fms_session";

declare module "fastify" {
  interface FastifyInstance {
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (
      ...roles: UserRole[]
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    user: SessionUser;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: SessionUser;
    user: SessionUser;
  }
}

const authPlugin: FastifyPluginAsync = async (app) => {
  await app.register(cookie);
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    cookie: { cookieName: AUTH_COOKIE, signed: false },
    sign: { expiresIn: env.SESSION_TTL },
  });

  app.decorate("requireAuth", async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      throw HttpError.unauthorized();
    }
  });

  app.decorate(
    "requireRole",
    (...roles: UserRole[]) =>
      async (request: FastifyRequest) => {
        try {
          await request.jwtVerify();
        } catch {
          throw HttpError.unauthorized();
        }
        if (!roles.includes(request.user.role)) {
          throw HttpError.forbidden();
        }
      },
  );
};

export default fp(authPlugin, { name: "auth" });
