import cors from "@fastify/cors";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import authPlugin from "./auth/plugin.js";
import { env } from "./env.js";
import { HttpError } from "./httpError.js";
import { InvalidTransitionError } from "./domain/buildStatus.js";
import authRoutes from "./routes/auth.js";
import beltRoutes from "./routes/belts.js";
import buildRoutes from "./routes/builds.js";
import catalogRoutes from "./routes/catalog.js";
import { getDashboardSnapshot } from "./services/dashboard.js";

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      ...(env.NODE_ENV === "production" ? {} : { transport: undefined }),
    },
    trustProxy: true,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, { origin: env.CORS_ORIGIN, credentials: true });
  await app.register(authPlugin);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.message, code: error.code });
    }
    if (error instanceof InvalidTransitionError) {
      return reply.code(409).send({ error: error.message, code: "INVALID_TRANSITION" });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: "That request wasn't valid.",
        code: "VALIDATION_ERROR",
        details: error.validation.map((entry) => ({
          field: entry.instancePath.replace(/^\//, "").replace(/\//g, ".") || "(body)",
          message: entry.message ?? "Invalid value.",
        })),
      });
    }

    const failure = error as FastifyError;
    request.log.error({ err: failure }, "unhandled request error");
    const statusCode = failure.statusCode && failure.statusCode >= 400 ? failure.statusCode : 500;
    return reply
      .code(statusCode)
      .send({ error: statusCode >= 500 ? "Something went wrong." : failure.message });
  });

  app.get("/api/health", async () => ({ status: "ok", time: new Date().toISOString() }));

  app.get("/api/dashboard", { preHandler: app.requireAuth }, async () => getDashboardSnapshot());

  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(beltRoutes, { prefix: "/api/belts" });
  await app.register(buildRoutes, { prefix: "/api/builds" });
  await app.register(catalogRoutes, { prefix: "/api/catalog" });

  return app;
}
