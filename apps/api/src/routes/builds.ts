import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { isUniqueViolation, prisma } from "../db.js";
import {
  assertTransition,
  ONE_IN_PROGRESS_PER_BELT_INDEX,
  type BuildStatus,
} from "../domain/buildStatus.js";
import { buildDurationMs } from "../domain/duration.js";
import { HttpError } from "../httpError.js";
import { broadcastDashboard } from "../realtime/io.js";

const BELT_BUSY =
  "That belt already has a build in progress. Pause or complete it before starting another.";

const idParam = z.object({ id: z.string().min(1) });

async function transitionBuild(
  app: FastifyInstance,
  buildId: string,
  to: BuildStatus,
  actorId: string,
  options: { note?: string; quantityCompleted?: number } = {},
) {
  const build = await prisma.buildRecord.findUnique({ where: { id: buildId } });
  if (!build) throw HttpError.notFound("Build record not found.");

  assertTransition(build.status as BuildStatus, to);

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.buildRecord.update({
        where: { id: buildId },
        data: {
          status: to,
          completedAt: to === "COMPLETED" ? new Date() : null,
          ...(options.quantityCompleted !== undefined
            ? { quantityCompleted: options.quantityCompleted }
            : {}),
        },
        include: { belt: true, machineModel: true },
      });

      await tx.buildStatusEvent.create({
        data: {
          buildRecordId: buildId,
          fromStatus: build.status,
          toStatus: to,
          note: options.note ?? null,
          actorId,
        },
      });

      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error, ONE_IN_PROGRESS_PER_BELT_INDEX)) throw HttpError.conflict(BELT_BUSY, "BELT_BUSY");
    throw error;
  } finally {
    void broadcastDashboard(app);
  }
}

const buildRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const operator = app.requireRole("OPERATOR", "SUPERVISOR");

  app.get(
    "/",
    {
      preHandler: app.requireAuth,
      schema: {
        querystring: z.object({
          beltId: z.string().min(1).optional(),
          machineModelId: z.string().min(1).optional(),
          status: z.enum(["IN_PROGRESS", "PAUSED", "COMPLETED"]).optional(),
          from: z.coerce.date().optional(),
          to: z.coerce.date().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
    },
    async (request) => {
      const { beltId, machineModelId, status, from, to, limit, offset } = request.query;

      const where = {
        ...(beltId ? { beltId } : {}),
        ...(machineModelId ? { machineModelId } : {}),
        ...(status ? { status } : {}),
        ...(from || to ? { startedAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      };

      const [records, total] = await Promise.all([
        prisma.buildRecord.findMany({
          where,
          orderBy: { startedAt: "desc" },
          take: limit,
          skip: offset,
          include: {
            belt: { select: { id: true, code: true, name: true } },
            machineModel: { select: { id: true, code: true, name: true } },
            createdBy: { select: { id: true, displayName: true } },
          },
        }),
        prisma.buildRecord.count({ where }),
      ]);

      const now = new Date();
      return {
        total,
        limit,
        offset,
        records: records.map((record) => ({ ...record, durationMs: buildDurationMs(record, now) })),
      };
    },
  );

  app.get(
    "/:id",
    { preHandler: app.requireAuth, schema: { params: idParam } },
    async (request) => {
      const record = await prisma.buildRecord.findUnique({
        where: { id: request.params.id },
        include: {
          belt: true,
          machineModel: true,
          createdBy: { select: { id: true, displayName: true } },
          statusEvents: {
            orderBy: { occurredAt: "asc" },
            include: { actor: { select: { id: true, displayName: true } } },
          },
          itemUsages: {
            orderBy: { recordedAt: "asc" },
            include: {
              item: { select: { id: true, code: true, name: true, unit: true } },
              recordedBy: { select: { id: true, displayName: true } },
            },
          },
        },
      });

      if (!record) throw HttpError.notFound("Build record not found.");

      return { ...record, durationMs: buildDurationMs(record) };
    },
  );

  app.post(
    "/",
    {
      preHandler: operator,
      schema: {
        body: z.object({
          beltId: z.string().min(1),
          machineModelId: z.string().min(1),
          targetQuantity: z.number().int().positive().optional(),
          notes: z.string().max(2000).optional(),
        }),
      },
    },
    async (request, reply) => {
      const { beltId, machineModelId, targetQuantity, notes } = request.body;

      const [belt, model] = await Promise.all([
        prisma.belt.findUnique({ where: { id: beltId } }),
        prisma.machineModel.findUnique({ where: { id: machineModelId } }),
      ]);

      if (!belt || !belt.isActive) throw HttpError.badRequest("That belt does not exist or is inactive.");
      if (!model || !model.isActive) throw HttpError.badRequest("That model does not exist or is inactive.");

      try {
        const created = await prisma.$transaction(async (tx) => {
          const record = await tx.buildRecord.create({
            data: {
              beltId,
              machineModelId,
              status: "IN_PROGRESS",
              targetQuantity: targetQuantity ?? null,
              notes: notes ?? null,
              createdById: request.user.id,
            },
            include: { belt: true, machineModel: true },
          });

          await tx.buildStatusEvent.create({
            data: {
              buildRecordId: record.id,
              fromStatus: null,
              toStatus: "IN_PROGRESS",
              actorId: request.user.id,
            },
          });

          return record;
        });

        reply.code(201);
        return created;
      } catch (error) {
        if (isUniqueViolation(error, ONE_IN_PROGRESS_PER_BELT_INDEX)) throw HttpError.conflict(BELT_BUSY, "BELT_BUSY");
        throw error;
      } finally {
        void broadcastDashboard(app);
      }
    },
  );

  app.post(
    "/:id/pause",
    {
      preHandler: operator,
      schema: { params: idParam, body: z.object({ note: z.string().max(2000).optional() }).optional() },
    },
    async (request) =>
      transitionBuild(app, request.params.id, "PAUSED", request.user.id, {
        note: request.body?.note,
      }),
  );

  app.post(
    "/:id/resume",
    {
      preHandler: operator,
      schema: { params: idParam, body: z.object({ note: z.string().max(2000).optional() }).optional() },
    },
    async (request) =>
      transitionBuild(app, request.params.id, "IN_PROGRESS", request.user.id, {
        note: request.body?.note,
      }),
  );

  app.post(
    "/:id/complete",
    {
      preHandler: operator,
      schema: {
        params: idParam,
        body: z
          .object({
            quantityCompleted: z.number().int().min(0).optional(),
            note: z.string().max(2000).optional(),
          })
          .optional(),
      },
    },
    async (request) =>
      transitionBuild(app, request.params.id, "COMPLETED", request.user.id, {
        note: request.body?.note,
        quantityCompleted: request.body?.quantityCompleted,
      }),
  );

  app.patch(
    "/:id",
    {
      preHandler: operator,
      schema: {
        params: idParam,
        body: z.object({
          quantityCompleted: z.number().int().min(0).optional(),
          targetQuantity: z.number().int().positive().nullable().optional(),
          notes: z.string().max(2000).nullable().optional(),
        }),
      },
    },
    async (request) => {
      const build = await prisma.buildRecord.findUnique({ where: { id: request.params.id } });
      if (!build) throw HttpError.notFound("Build record not found.");
      if (build.status === "COMPLETED") {
        throw HttpError.conflict("This build is completed and can no longer be edited.");
      }

      const updated = await prisma.buildRecord.update({
        where: { id: request.params.id },
        data: request.body,
        include: { belt: true, machineModel: true },
      });

      void broadcastDashboard(app);
      return updated;
    },
  );

  app.post(
    "/:id/items",
    {
      preHandler: operator,
      schema: {
        params: idParam,
        body: z.object({
          itemId: z.string().min(1),
          quantityUsed: z.number().positive(),
          note: z.string().max(2000).optional(),
        }),
      },
    },
    async (request, reply) => {
      const [build, item] = await Promise.all([
        prisma.buildRecord.findUnique({ where: { id: request.params.id } }),
        prisma.item.findUnique({ where: { id: request.body.itemId } }),
      ]);

      if (!build) throw HttpError.notFound("Build record not found.");
      if (build.status === "COMPLETED") {
        throw HttpError.conflict("This build is completed; item usage can no longer be recorded.");
      }
      if (!item || !item.isActive) throw HttpError.badRequest("That item does not exist or is inactive.");

      const usage = await prisma.buildItemUsage.create({
        data: {
          buildRecordId: build.id,
          itemId: item.id,
          quantityUsed: request.body.quantityUsed,
          note: request.body.note ?? null,
          recordedById: request.user.id,
        },
        include: { item: { select: { id: true, code: true, name: true, unit: true } } },
      });

      reply.code(201);
      return usage;
    },
  );
};

export default buildRoutes;
