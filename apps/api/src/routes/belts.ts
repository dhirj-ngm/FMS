import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../db.js";
import { buildDurationMs, startOfToday } from "../domain/duration.js";
import { HttpError } from "../httpError.js";
import { getDashboardSnapshot } from "../services/dashboard.js";

const beltRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get("/", { preHandler: app.requireAuth }, async () => {
    const snapshot = await getDashboardSnapshot();
    return snapshot.belts;
  });

  app.get(
    "/:id",
    { preHandler: app.requireAuth, schema: { params: z.object({ id: z.string().min(1) }) } },
    async (request) => {
      const belt = await prisma.belt.findUnique({ where: { id: request.params.id } });
      if (!belt) throw HttpError.notFound("Belt not found.");

      const now = new Date();
      const since = startOfToday(now);

      const [active, completedToday, recent] = await Promise.all([
        prisma.buildRecord.findMany({
          where: { beltId: belt.id, status: { in: ["IN_PROGRESS", "PAUSED"] } },
          include: {
            machineModel: true,
            createdBy: { select: { id: true, displayName: true } },
            itemUsages: {
              include: { item: { select: { id: true, code: true, name: true, unit: true } } },
              orderBy: { recordedAt: "asc" },
            },
          },
          orderBy: { startedAt: "asc" },
        }),
        prisma.buildRecord.findMany({
          where: { beltId: belt.id, status: "COMPLETED", completedAt: { gte: since } },
          include: { machineModel: { select: { id: true, code: true, name: true } } },
          orderBy: { completedAt: "desc" },
        }),
        prisma.buildRecord.findMany({
          where: { beltId: belt.id, status: "COMPLETED" },
          include: { machineModel: { select: { id: true, code: true, name: true } } },
          orderBy: { completedAt: "desc" },
          take: 20,
        }),
      ]);

      return {
        belt,
        activeBuilds: active.map((build) => ({ ...build, durationMs: buildDurationMs(build, now) })),
        today: {
          unitsCompleted: completedToday.reduce((sum, b) => sum + b.quantityCompleted, 0),
          buildsCompleted: completedToday.length,
          builds: completedToday,
        },
        recentlyCompleted: recent,
      };
    },
  );
};

export default beltRoutes;
