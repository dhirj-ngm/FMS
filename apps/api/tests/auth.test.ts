import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  asUser,
  closeTestApp,
  createTestApp,
  type Fixtures,
  PASSWORDS,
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

function login(username: string, password: string) {
  return app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password } });
}

describe("authentication", () => {
  it("issues an httpOnly session cookie on success", async () => {
    const response = await login("operator", PASSWORDS.operator);

    assert.equal(response.statusCode, 200);
    const cookie = response.cookies.find((c) => c.name === "fms_session");
    assert.ok(cookie, "expected a session cookie");
    assert.equal(cookie.httpOnly, true);
    assert.equal(response.json().user.role, "OPERATOR");
  });

  it("never returns the password hash", async () => {
    const response = await login("operator", PASSWORDS.operator);
    assert.equal(response.body.includes("passwordHash"), false);
    assert.equal(response.body.includes("scrypt$"), false);
  });

  it("rejects a wrong password", async () => {
    const response = await login("operator", "not-the-password");
    assert.equal(response.statusCode, 401);
  });

  it("gives the same answer for an unknown user as for a wrong password", async () => {
    const unknown = await login("does-not-exist", "whatever");
    const wrong = await login("operator", "not-the-password");

    assert.equal(unknown.statusCode, 401);
    assert.equal(wrong.statusCode, 401);
    assert.equal(unknown.json().error, wrong.json().error);
  });

  it("rejects a deactivated account even with the right password", async () => {
    const { prisma } = await import("../src/db.js");
    await prisma.user.update({ where: { username: "operator" }, data: { isActive: false } });

    const response = await login("operator", PASSWORDS.operator);
    assert.equal(response.statusCode, 401);
  });

  it("refuses protected routes without a session", async () => {
    for (const url of ["/api/dashboard", "/api/belts", "/api/builds", "/api/auth/me"]) {
      const response = await app.inject({ method: "GET", url });
      assert.equal(response.statusCode, 401, `${url} should require a session`);
    }
  });

  it("refuses a tampered session cookie", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/dashboard",
      cookies: asUser(`${fx.owner.cookie}tampered`),
    });
    assert.equal(response.statusCode, 401);
  });

  it("leaves health open so process supervision works without credentials", async () => {
    const response = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(response.statusCode, 200);
  });
});

describe("role boundaries", () => {
  it("stops an operator from editing the catalog", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/catalog/models",
      cookies: asUser(fx.operator.cookie),
      payload: { code: "NEW-MODEL", name: "New Model" },
    });
    assert.equal(response.statusCode, 403);
  });

  it("stops the owner from recording floor work", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/builds",
      cookies: asUser(fx.owner.cookie),
      payload: { beltId: fx.belts[0]!.id, machineModelId: fx.model.id },
    });
    assert.equal(response.statusCode, 403);
  });

  // The UI hides these controls from read-only accounts, but the hiding is a
  // courtesy. The server is the actual control, so assert every write path a
  // read-only account could reach by other means is refused.
  it("stops the owner from acting on an existing build", async () => {
    const started = await app.inject({
      method: "POST",
      url: "/api/builds",
      cookies: asUser(fx.operator.cookie),
      payload: { beltId: fx.belts[0]!.id, machineModelId: fx.model.id },
    });
    const buildId = started.json().id;

    const writes = [
      { method: "POST" as const, url: `/api/builds/${buildId}/pause`, payload: {} },
      { method: "POST" as const, url: `/api/builds/${buildId}/resume`, payload: {} },
      { method: "POST" as const, url: `/api/builds/${buildId}/complete`, payload: {} },
      { method: "PATCH" as const, url: `/api/builds/${buildId}`, payload: { quantityCompleted: 99 } },
      {
        method: "POST" as const,
        url: `/api/builds/${buildId}/items`,
        payload: { itemId: fx.item.id, quantityUsed: 1 },
      },
    ];

    for (const write of writes) {
      const response = await app.inject({ ...write, cookies: asUser(fx.owner.cookie) });
      assert.equal(response.statusCode, 403, `${write.method} ${write.url} should be refused`);
    }
  });

  it("still lets the owner view a build", async () => {
    const started = await app.inject({
      method: "POST",
      url: "/api/builds",
      cookies: asUser(fx.operator.cookie),
      payload: { beltId: fx.belts[0]!.id, machineModelId: fx.model.id },
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/builds/${started.json().id}`,
      cookies: asUser(fx.owner.cookie),
    });
    assert.equal(response.statusCode, 200);
  });

  it("lets the owner manage the catalog", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/catalog/models",
      cookies: asUser(fx.owner.cookie),
      payload: { code: "NEW-MODEL", name: "New Model" },
    });
    assert.equal(response.statusCode, 201);
  });

  it("lets both roles read the dashboard", async () => {
    for (const cookie of [fx.owner.cookie, fx.operator.cookie]) {
      const response = await app.inject({
        method: "GET",
        url: "/api/dashboard",
        cookies: asUser(cookie),
      });
      assert.equal(response.statusCode, 200);
    }
  });
});

describe("catalog", () => {
  it("rejects a duplicate model code", async () => {
    const payload = { code: "DUPLICATE", name: "First" };
    const first = await app.inject({
      method: "POST",
      url: "/api/catalog/models",
      cookies: asUser(fx.owner.cookie),
      payload,
    });
    const second = await app.inject({
      method: "POST",
      url: "/api/catalog/models",
      cookies: asUser(fx.owner.cookie),
      payload,
    });

    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 409);
  });

  it("replaces a bill of materials atomically", async () => {
    const put = (entries: unknown[]) =>
      app.inject({
        method: "PUT",
        url: `/api/catalog/models/${fx.model.id}/bom`,
        cookies: asUser(fx.owner.cookie),
        payload: { entries },
      });

    const first = await put([{ itemId: fx.item.id, quantityPerUnit: 2 }]);
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().length, 1);

    const replaced = await put([{ itemId: fx.item.id, quantityPerUnit: 5 }]);
    assert.equal(replaced.json().length, 1);
    assert.equal(Number(replaced.json()[0].quantityPerUnit), 5);
  });

  it("rejects a bill of materials that lists the same item twice", async () => {
    const response = await app.inject({
      method: "PUT",
      url: `/api/catalog/models/${fx.model.id}/bom`,
      cookies: asUser(fx.owner.cookie),
      payload: {
        entries: [
          { itemId: fx.item.id, quantityPerUnit: 1 },
          { itemId: fx.item.id, quantityPerUnit: 2 },
        ],
      },
    });
    assert.equal(response.statusCode, 400);
  });
});
