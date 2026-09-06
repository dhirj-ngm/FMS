import { prisma } from "../db.js";
import { buildDurationMs, startOfToday } from "../domain/duration.js";

export interface DashboardBuild {
  id: string;
  status: "IN_PROGRESS" | "PAUSED";
  startedAt: string;
  durationMs: number;
  quantityCompleted: number;
  targetQuantity: number | null;
  notes: string | null;
  model: { id: string; code: string; name: string };
}

export interface DashboardBelt {
  id: string;
  code: string;
  name: string;
  position: number;
  currentBuild: DashboardBuild | null;
  shelvedBuilds: DashboardBuild[];
  unitsCompletedToday: number;
  buildsCompletedToday: number;
}

export interface DashboardSnapshot {
  generatedAt: string;
  belts: DashboardBelt[];
  totals: {
    /** Finished build records — one record is one product, so this is the day's output. */
    buildsCompletedToday: number;
    unitsCompletedToday: number;
    beltsRunning: number;
    beltsIdle: number;
  };
}

export async function getDashboardSnapshot(now: Date = new Date()): Promise<DashboardSnapshot> {
  const since = startOfToday(now);

  const [belts, completedToday] = await Promise.all([
    prisma.belt.findMany({
      where: { isActive: true },
      orderBy: { position: "asc" },
      include: {
        builds: {
          where: { status: { in: ["IN_PROGRESS", "PAUSED"] } },
          include: { machineModel: { select: { id: true, code: true, name: true } } },
          orderBy: { startedAt: "asc" },
        },
      },
    }),
    prisma.buildRecord.groupBy({
      by: ["beltId"],
      where: { status: "COMPLETED", completedAt: { gte: since } },
      _sum: { quantityCompleted: true },
      _count: { _all: true },
    }),
  ]);

  const todayByBelt = new Map(completedToday.map((row) => [row.beltId, row]));

  const dashboardBelts: DashboardBelt[] = belts.map((belt) => {
    const toBuild = (build: (typeof belt.builds)[number]): DashboardBuild => ({
      id: build.id,
      status: build.status as "IN_PROGRESS" | "PAUSED",
      startedAt: build.startedAt.toISOString(),
      durationMs: buildDurationMs(build, now),
      quantityCompleted: build.quantityCompleted,
      targetQuantity: build.targetQuantity,
      notes: build.notes,
      model: build.machineModel,
    });

    const today = todayByBelt.get(belt.id);

    return {
      id: belt.id,
      code: belt.code,
      name: belt.name,
      position: belt.position,
      currentBuild: belt.builds.filter((b) => b.status === "IN_PROGRESS").map(toBuild)[0] ?? null,
      shelvedBuilds: belt.builds.filter((b) => b.status === "PAUSED").map(toBuild),
      unitsCompletedToday: today?._sum.quantityCompleted ?? 0,
      buildsCompletedToday: today?._count._all ?? 0,
    };
  });

  const beltsRunning = dashboardBelts.filter((b) => b.currentBuild !== null).length;

  return {
    generatedAt: now.toISOString(),
    belts: dashboardBelts,
    totals: {
      buildsCompletedToday: dashboardBelts.reduce((sum, b) => sum + b.buildsCompletedToday, 0),
      unitsCompletedToday: dashboardBelts.reduce((sum, b) => sum + b.unitsCompletedToday, 0),
      beltsRunning,
      beltsIdle: dashboardBelts.length - beltsRunning,
    },
  };
}
