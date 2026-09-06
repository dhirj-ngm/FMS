import "dotenv/config";
import { prisma } from "./db.js";
import { startOfToday } from "./domain/duration.js";

/**
 * DEMO SCENARIO — resets the floor to a believable half-day of work.
 *
 * For presentations only. It deletes every build record first, so never point it
 * at a live site. Requires `db:seed` (belts + accounts) and `db:seed:demo`
 * (placeholder catalog) to have run.
 *
 * Belts 6, 7, 9 and 10 are deliberately left idle so a build can be started live
 * during the call and the TV dashboard seen updating in real time.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Keeps "finished today" timestamps inside today even when demoing early morning. */
function agoToday(ms: number, now: Date): Date {
  const target = new Date(now.getTime() - ms);
  const floor = new Date(startOfToday(now).getTime() + 10 * MINUTE);
  return target < floor ? floor : target;
}

const RUNNING: { belt: string; model: string; startedAgoMs: number; items: [string, number][] }[] = [
  { belt: "BELT-01", model: "BS-30", startedAgoMs: 2 * HOUR + 15 * MINUTE, items: [["LC-30", 1], ["FRM-BS", 1], ["CBL-5", 1]] },
  { belt: "BELT-02", model: "PS-500", startedAgoMs: 47 * MINUTE, items: [["LC-500", 4], ["JB-4", 1]] },
  { belt: "BELT-03", model: "WB-10T", startedAgoMs: 3 * HOUR + 40 * MINUTE, items: [["LC-5T", 8], ["FRM-WB", 4], ["CBL-20", 8], ["RAMP-STL", 2]] },
  { belt: "BELT-04", model: "PS-500", startedAgoMs: 25 * MINUTE, items: [["LC-500", 2]] },
  { belt: "BELT-08", model: "BS-30", startedAgoMs: HOUR + 5 * MINUTE, items: [["LC-30", 1], ["IND-STD", 1]] },
];

/** A build set aside mid-assembly — the story behind the SHELVED state. */
const SHELVED = {
  belt: "BELT-05",
  model: "PS-500",
  startedAgoMs: 4 * HOUR + 30 * MINUTE,
  pausedAgoMs: 2 * HOUR + 50 * MINUTE,
  note: "Waiting on 500kg load cells — stock ran out",
  items: [["FRM-PS", 1], ["JB-4", 1]] as [string, number][],
};

const FINISHED = [
  { belt: "BELT-01", model: "BS-30", startedAgoMs: 5 * HOUR, completedAgoMs: 3 * HOUR + 30 * MINUTE },
  { belt: "BELT-01", model: "BS-30", startedAgoMs: 3 * HOUR + 20 * MINUTE, completedAgoMs: 2 * HOUR + 20 * MINUTE },
  { belt: "BELT-02", model: "PS-500", startedAgoMs: 4 * HOUR, completedAgoMs: HOUR + 5 * MINUTE },
  { belt: "BELT-03", model: "WB-10T", startedAgoMs: 6 * HOUR, completedAgoMs: 4 * HOUR },
  { belt: "BELT-08", model: "BS-30", startedAgoMs: 4 * HOUR + 40 * MINUTE, completedAgoMs: 3 * HOUR + 10 * MINUTE },
  { belt: "BELT-08", model: "BS-30", startedAgoMs: 3 * HOUR, completedAgoMs: 2 * HOUR },
  { belt: "BELT-08", model: "BS-30", startedAgoMs: 105 * MINUTE, completedAgoMs: 40 * MINUTE },
];

async function main() {
  const now = new Date();

  const [belts, models, items, operator] = await Promise.all([
    prisma.belt.findMany(),
    prisma.machineModel.findMany(),
    prisma.item.findMany(),
    prisma.user.findFirst({ where: { role: "OPERATOR" } }),
  ]);

  if (!operator) throw new Error("No operator account. Run `npm run db:seed` first.");
  if (models.length === 0) throw new Error("No catalog. Run `npm run db:seed:demo` first.");

  const beltByCode = new Map(belts.map((b) => [b.code, b.id]));
  const modelByCode = new Map(models.map((m) => [m.code, m.id]));
  const itemByCode = new Map(items.map((i) => [i.code, i.id]));

  const beltId = (code: string) => {
    const id = beltByCode.get(code);
    if (!id) throw new Error(`Unknown belt ${code}`);
    return id;
  };
  const modelId = (code: string) => {
    const id = modelByCode.get(code);
    if (!id) throw new Error(`Unknown model ${code}`);
    return id;
  };

  await prisma.$executeRawUnsafe(
    "TRUNCATE build_item_usages, build_status_events, build_records RESTART IDENTITY CASCADE",
  );

  async function recordUsage(buildRecordId: string, usages: [string, number][], at: Date) {
    for (const [code, quantity] of usages) {
      const itemId = itemByCode.get(code);
      if (!itemId) throw new Error(`Unknown item ${code}`);
      await prisma.buildItemUsage.create({
        data: { buildRecordId, itemId, quantityUsed: quantity, recordedById: operator!.id, recordedAt: at },
      });
    }
  }

  for (const run of RUNNING) {
    const startedAt = new Date(now.getTime() - run.startedAgoMs);
    const build = await prisma.buildRecord.create({
      data: {
        beltId: beltId(run.belt),
        machineModelId: modelId(run.model),
        status: "IN_PROGRESS",
        startedAt,
        createdById: operator.id,
      },
    });
    await prisma.buildStatusEvent.create({
      data: { buildRecordId: build.id, toStatus: "IN_PROGRESS", actorId: operator.id, occurredAt: startedAt },
    });
    await recordUsage(build.id, run.items, new Date(startedAt.getTime() + 10 * MINUTE));
  }

  const shelvedStart = new Date(now.getTime() - SHELVED.startedAgoMs);
  const shelvedAt = new Date(now.getTime() - SHELVED.pausedAgoMs);
  const shelvedBuild = await prisma.buildRecord.create({
    data: {
      beltId: beltId(SHELVED.belt),
      machineModelId: modelId(SHELVED.model),
      status: "PAUSED",
      startedAt: shelvedStart,
      notes: SHELVED.note,
      createdById: operator.id,
    },
  });
  await prisma.buildStatusEvent.createMany({
    data: [
      { buildRecordId: shelvedBuild.id, toStatus: "IN_PROGRESS", actorId: operator.id, occurredAt: shelvedStart },
      {
        buildRecordId: shelvedBuild.id,
        fromStatus: "IN_PROGRESS",
        toStatus: "PAUSED",
        note: SHELVED.note,
        actorId: operator.id,
        occurredAt: shelvedAt,
      },
    ],
  });
  await recordUsage(shelvedBuild.id, SHELVED.items, new Date(shelvedStart.getTime() + 15 * MINUTE));

  for (const done of FINISHED) {
    const startedAt = agoToday(done.startedAgoMs, now);
    const completedAt = agoToday(done.completedAgoMs, now);
    const build = await prisma.buildRecord.create({
      data: {
        beltId: beltId(done.belt),
        machineModelId: modelId(done.model),
        status: "COMPLETED",
        startedAt,
        completedAt,
        createdById: operator.id,
      },
    });
    await prisma.buildStatusEvent.createMany({
      data: [
        { buildRecordId: build.id, toStatus: "IN_PROGRESS", actorId: operator.id, occurredAt: startedAt },
        {
          buildRecordId: build.id,
          fromStatus: "IN_PROGRESS",
          toStatus: "COMPLETED",
          actorId: operator.id,
          occurredAt: completedAt,
        },
      ],
    });
  }

  const idle = belts
    .filter((belt) => ![...RUNNING.map((r) => r.belt), SHELVED.belt].includes(belt.code))
    .map((belt) => belt.name);

  console.log(`Demo floor ready: ${RUNNING.length} belts running, 1 shelved, ${FINISHED.length} finished today.`);
  console.log(`Free for a live start during the call: ${idle.join(", ")}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
