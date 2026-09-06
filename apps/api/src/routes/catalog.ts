import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { isUniqueViolation, prisma } from "../db.js";
import { HttpError } from "../httpError.js";

const idParam = z.object({ id: z.string().min(1) });

const catalogRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const admin = app.requireRole("OWNER", "SUPERVISOR");

  app.get(
    "/models",
    {
      preHandler: app.requireAuth,
      schema: { querystring: z.object({ includeInactive: z.coerce.boolean().default(false) }) },
    },
    async (request) =>
      prisma.machineModel.findMany({
        where: request.query.includeInactive ? {} : { isActive: true },
        orderBy: { code: "asc" },
      }),
  );

  app.get("/models/:id", { preHandler: app.requireAuth, schema: { params: idParam } }, async (request) => {
    const model = await prisma.machineModel.findUnique({
      where: { id: request.params.id },
      include: {
        bomEntries: {
          include: { item: { select: { id: true, code: true, name: true, unit: true } } },
          orderBy: { item: { code: "asc" } },
        },
      },
    });
    if (!model) throw HttpError.notFound("Model not found.");
    return model;
  });

  app.post(
    "/models",
    {
      preHandler: admin,
      schema: {
        body: z.object({
          code: z.string().min(1).max(64),
          name: z.string().min(1).max(200),
          description: z.string().max(2000).optional(),
        }),
      },
    },
    async (request, reply) => {
      try {
        const model = await prisma.machineModel.create({ data: request.body });
        reply.code(201);
        return model;
      } catch (error) {
        if (isUniqueViolation(error)) throw HttpError.conflict("A model with that code already exists.");
        throw error;
      }
    },
  );

  app.patch(
    "/models/:id",
    {
      preHandler: admin,
      schema: {
        params: idParam,
        body: z.object({
          code: z.string().min(1).max(64).optional(),
          name: z.string().min(1).max(200).optional(),
          description: z.string().max(2000).nullable().optional(),
          isActive: z.boolean().optional(),
        }),
      },
    },
    async (request) => {
      try {
        return await prisma.machineModel.update({ where: { id: request.params.id }, data: request.body });
      } catch (error) {
        if (isUniqueViolation(error)) throw HttpError.conflict("A model with that code already exists.");
        throw error;
      }
    },
  );

  app.get(
    "/items",
    {
      preHandler: app.requireAuth,
      schema: { querystring: z.object({ includeInactive: z.coerce.boolean().default(false) }) },
    },
    async (request) =>
      prisma.item.findMany({
        where: request.query.includeInactive ? {} : { isActive: true },
        orderBy: { code: "asc" },
      }),
  );

  app.post(
    "/items",
    {
      preHandler: admin,
      schema: {
        body: z.object({
          code: z.string().min(1).max(64),
          name: z.string().min(1).max(200),
          unit: z.string().min(1).max(20).default("pcs"),
        }),
      },
    },
    async (request, reply) => {
      try {
        const item = await prisma.item.create({ data: request.body });
        reply.code(201);
        return item;
      } catch (error) {
        if (isUniqueViolation(error)) throw HttpError.conflict("An item with that code already exists.");
        throw error;
      }
    },
  );

  app.patch(
    "/items/:id",
    {
      preHandler: admin,
      schema: {
        params: idParam,
        body: z.object({
          code: z.string().min(1).max(64).optional(),
          name: z.string().min(1).max(200).optional(),
          unit: z.string().min(1).max(20).optional(),
          isActive: z.boolean().optional(),
        }),
      },
    },
    async (request) => {
      try {
        return await prisma.item.update({ where: { id: request.params.id }, data: request.body });
      } catch (error) {
        if (isUniqueViolation(error)) throw HttpError.conflict("An item with that code already exists.");
        throw error;
      }
    },
  );

  app.put(
    "/models/:id/bom",
    {
      preHandler: admin,
      schema: {
        params: idParam,
        body: z.object({
          entries: z
            .array(z.object({ itemId: z.string().min(1), quantityPerUnit: z.number().positive() }))
            .max(500),
        }),
      },
    },
    async (request) => {
      const model = await prisma.machineModel.findUnique({ where: { id: request.params.id } });
      if (!model) throw HttpError.notFound("Model not found.");

      const itemIds = request.body.entries.map((entry) => entry.itemId);
      if (new Set(itemIds).size !== itemIds.length) {
        throw HttpError.badRequest("The same item appears more than once in the bill of materials.");
      }

      const foundItems = await prisma.item.count({ where: { id: { in: itemIds } } });
      if (foundItems !== itemIds.length) {
        throw HttpError.badRequest("The bill of materials references an item that does not exist.");
      }

      return prisma.$transaction(async (tx) => {
        await tx.bomEntry.deleteMany({ where: { machineModelId: model.id } });
        if (request.body.entries.length > 0) {
          await tx.bomEntry.createMany({
            data: request.body.entries.map((entry) => ({ ...entry, machineModelId: model.id })),
          });
        }
        return tx.bomEntry.findMany({
          where: { machineModelId: model.id },
          include: { item: { select: { id: true, code: true, name: true, unit: true } } },
          orderBy: { item: { code: "asc" } },
        });
      });
    },
  );
};

export default catalogRoutes;
