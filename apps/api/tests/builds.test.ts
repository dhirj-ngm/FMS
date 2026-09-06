import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { after, before, beforeEach, describe, it } from "node:test";
import { prisma } from "../src/db.js";
import {
  asUser,
  closeTestApp,
  createTestApp,
  type Fixtures,
  resetDatabase,
  seedFixtures,
} from "./helpers.js";

let app: FastifyInstance;
let fx: Fixtures;

before(async () => {
  app = await createTestApp();
});

after(async () => {
  await closeTestApp(app);
});

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixtures(app);
});

function startBuild(beltId: string, body: Record<string, unknown> = {}) {
  return app.inject({
    method: "POST",
    url: "/api/builds",
    cookies: asUser(fx.operator.cookie),
    payload: { beltId, machineModelId: fx.model.id, ...body },
  });
}

function act(buildId: string, action: string, payload: Record<string, unknown> = {}) {
  return app.inject({
    method: "POST",
    url: `/api/builds/${buildId}/${action}`,
    cookies: asUser(fx.operator.cookie),
    payload,
  });
}

describe("build lifecycle", () => {
  it("starts a build and records the opening status event", async () => {
    const response = await startBuild(fx.belts[0]!.id, { targetQuantity: 12 });
    assert.equal(response.statusCode, 201);

    const build = response.json();
    assert.equal(build.status, "IN_PROGRESS");
    assert.equal(build.targetQuantity, 12);
    assert.equal(build.completedAt, null);

    const events = await prisma.buildStatusEvent.findMany({ where: { buildRecordId: build.id } });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.fromStatus, null);
    assert.equal(events[0]!.toStatus, "IN_PROGRESS");
  });

  it("refuses a second build on a belt that is already running one", async () => {
    await startBuild(fx.belts[0]!.id);
    const second = await startBuild(fx.belts[0]!.id);

    assert.equal(second.statusCode, 409);
    assert.equal(second.json().code, "BELT_BUSY");
  });

  it("allows different belts to run different models at the same time", async () => {
    const other = await prisma.machineModel.create({ data: { code: "TEST-MODEL-2", name: "Second" } });

    const first = await startBuild(fx.belts[0]!.id);
    const second = await app.inject({
      method: "POST",
      url: "/api/builds",
      cookies: asUser(fx.operator.cookie),
      payload: { beltId: fx.belts[1]!.id, machineModelId: other.id },
    });

    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 201);
    assert.notEqual(first.json().machineModelId, second.json().machineModelId);
  });

  it("frees the belt when a build is paused, so another can start", async () => {
    const first = (await startBuild(fx.belts[0]!.id)).json();

    const paused = await act(first.id, "pause", { note: "waiting on load cell" });
    assert.equal(paused.statusCode, 200);
    assert.equal(paused.json().status, "PAUSED");

    const second = await startBuild(fx.belts[0]!.id);
    assert.equal(second.statusCode, 201);
  });

  it("refuses to resume a shelved build while the belt is occupied", async () => {
    const first = (await startBuild(fx.belts[0]!.id)).json();
    await act(first.id, "pause");
    await startBuild(fx.belts[0]!.id);

    const resumed = await act(first.id, "resume");
    assert.equal(resumed.statusCode, 409);
    assert.equal(resumed.json().code, "BELT_BUSY");
  });

  it("resumes a shelved build once the belt is free again", async () => {
    const first = (await startBuild(fx.belts[0]!.id)).json();
    await act(first.id, "pause");
    const second = (await startBuild(fx.belts[0]!.id)).json();
    await act(second.id, "complete", { quantityCompleted: 3 });

    const resumed = await act(first.id, "resume");
    assert.equal(resumed.statusCode, 200);
    assert.equal(resumed.json().status, "IN_PROGRESS");
  });

  it("stamps completedAt when a build is completed", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    const completed = await act(build.id, "complete", { quantityCompleted: 9 });

    assert.equal(completed.statusCode, 200);
    assert.equal(completed.json().status, "COMPLETED");
    assert.equal(completed.json().quantityCompleted, 9);
    assert.notEqual(completed.json().completedAt, null);
  });

  it("treats a completed build as terminal", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    await act(build.id, "complete");

    for (const action of ["pause", "resume", "complete"]) {
      const response = await act(build.id, action);
      assert.equal(response.statusCode, 409, `${action} should be rejected`);
      assert.equal(response.json().code, "INVALID_TRANSITION");
    }
  });

  it("refuses edits to a completed build", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    await act(build.id, "complete");

    const patched = await app.inject({
      method: "PATCH",
      url: `/api/builds/${build.id}`,
      cookies: asUser(fx.operator.cookie),
      payload: { quantityCompleted: 99 },
    });
    assert.equal(patched.statusCode, 409);
  });

  it("keeps a full transition trail for a paused-and-resumed build", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    await act(build.id, "pause", { note: "missing part" });
    await act(build.id, "resume");
    await act(build.id, "complete", { quantityCompleted: 4 });

    const detail = await app.inject({
      method: "GET",
      url: `/api/builds/${build.id}`,
      cookies: asUser(fx.operator.cookie),
    });

    const trail = detail.json().statusEvents.map((e: { fromStatus: string | null; toStatus: string }) =>
      `${e.fromStatus ?? "NEW"}->${e.toStatus}`,
    );
    assert.deepEqual(trail, [
      "NEW->IN_PROGRESS",
      "IN_PROGRESS->PAUSED",
      "PAUSED->IN_PROGRESS",
      "IN_PROGRESS->COMPLETED",
    ]);
  });

  it("rejects a build on an unknown belt", async () => {
    const response = await startBuild("00000000-0000-0000-0000-000000000000");
    assert.equal(response.statusCode, 400);
  });

  it("rejects a negative quantity", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    const response = await app.inject({
      method: "PATCH",
      url: `/api/builds/${build.id}`,
      cookies: asUser(fx.operator.cookie),
      payload: { quantityCompleted: -1 },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json().code, "VALIDATION_ERROR");
  });
});

describe("item usage", () => {
  it("records item usage against an open build", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    const response = await app.inject({
      method: "POST",
      url: `/api/builds/${build.id}/items`,
      cookies: asUser(fx.operator.cookie),
      payload: { itemId: fx.item.id, quantityUsed: 2.5 },
    });

    assert.equal(response.statusCode, 201);
    assert.equal(String(response.json().quantityUsed), "2.5");
  });

  it("refuses item usage on a completed build", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    await act(build.id, "complete");

    const response = await app.inject({
      method: "POST",
      url: `/api/builds/${build.id}/items`,
      cookies: asUser(fx.operator.cookie),
      payload: { itemId: fx.item.id, quantityUsed: 1 },
    });
    assert.equal(response.statusCode, 409);
  });

  it("rejects a zero or negative quantity", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    for (const quantityUsed of [0, -3]) {
      const response = await app.inject({
        method: "POST",
        url: `/api/builds/${build.id}/items`,
        cookies: asUser(fx.operator.cookie),
        payload: { itemId: fx.item.id, quantityUsed },
      });
      assert.equal(response.statusCode, 400);
    }
  });
});

describe("dashboard", () => {
  it("reports a running belt and leaves the others idle", async () => {
    await startBuild(fx.belts[0]!.id, { targetQuantity: 5 });

    const response = await app.inject({
      method: "GET",
      url: "/api/dashboard",
      cookies: asUser(fx.owner.cookie),
    });
    const snapshot = response.json();

    assert.equal(snapshot.totals.beltsRunning, 1);
    assert.equal(snapshot.totals.beltsIdle, fx.belts.length - 1);

    const belt = snapshot.belts.find((b: { id: string }) => b.id === fx.belts[0]!.id);
    assert.equal(belt.currentBuild.model.code, fx.model.code);
    assert.ok(belt.currentBuild.durationMs >= 0);
  });

  it("shows a paused build as shelved rather than current", async () => {
    const build = (await startBuild(fx.belts[0]!.id)).json();
    await act(build.id, "pause");

    const snapshot = (
      await app.inject({ method: "GET", url: "/api/dashboard", cookies: asUser(fx.owner.cookie) })
    ).json();
    const belt = snapshot.belts.find((b: { id: string }) => b.id === fx.belts[0]!.id);

    assert.equal(belt.currentBuild, null);
    assert.equal(belt.shelvedBuilds.length, 1);
    assert.equal(snapshot.totals.beltsRunning, 0);
  });

  it("counts completed units toward today's tally but not paused ones", async () => {
    const completed = (await startBuild(fx.belts[0]!.id)).json();
    await act(completed.id, "complete", { quantityCompleted: 6 });

    const shelved = (await startBuild(fx.belts[1]!.id)).json();
    await app.inject({
      method: "PATCH",
      url: `/api/builds/${shelved.id}`,
      cookies: asUser(fx.operator.cookie),
      payload: { quantityCompleted: 4 },
    });
    await act(shelved.id, "pause");

    const snapshot = (
      await app.inject({ method: "GET", url: "/api/dashboard", cookies: asUser(fx.owner.cookie) })
    ).json();

    assert.equal(snapshot.totals.unitsCompletedToday, 6);
  });
});
