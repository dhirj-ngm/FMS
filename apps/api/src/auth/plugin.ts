import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { env } from "../env.js";
import { HttpError } from "../httpError.js";
import { SESSION_COOKIES, sessionTokenFrom } from "./session.js";

export type UserRole = "OPERATOR" | "OWNER" | "SUPERVISOR";

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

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
    sign: { expiresIn: env.SESSION_TTL },
  });

  // Not request.jwtVerify(): @fastify/jwt reads a single configured cookie name,
  // and which cookie carries this request's session depends on the surface it
  // came from. See auth/session.ts.
  const authenticate = (request: FastifyRequest): void => {
    const token = sessionTokenFrom(request);
    if (!token) throw HttpError.unauthorized();
    try {
      request.user = app.jwt.verify<SessionUser>(token);
    } catch {
      throw HttpError.unauthorized();
    }
  };

  app.decorate("requireAuth", async (request: FastifyRequest) => {
    authenticate(request);
  });

  app.decorate(
    "requireRole",
    (...roles: UserRole[]) =>
      async (request: FastifyRequest) => {
        authenticate(request);
        if (!roles.includes(request.user.role)) {
          throw HttpError.forbidden();
        }
      },
  );
};

export default fp(authPlugin, { name: "auth" });

export { SESSION_COOKIES };
