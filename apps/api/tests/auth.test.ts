import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { after, before, beforeEach, describe, it } from "node:test";
import { findDefaultPasswords, SEEDED_PASSWORDS } from "../src/auth/defaults.js";
import { hashPassword } from "../src/auth/password.js";
import { prisma } from "../src/db.js";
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

describe("login throttling", () => {
  // Unique usernames per test: the throttle's state lives in the app instance
  // and is not reset by resetDatabase(). Real accounts are safe to reuse because
  // a successful sign-in clears their counter.
  it("blocks a run of guesses against one account", async () => {
    const target = "guess-target";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await login(target, `wrong-${attempt}`);
      assert.equal(response.statusCode, 401, `attempt ${attempt} should still be allowed`);
    }

    const blocked = await login(target, "wrong-again");
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.json().code, "TOO_MANY_ATTEMPTS");
    assert.ok(blocked.headers["retry-after"], "expected a retry-after header");
  });

  it("does not spend the budget on successful sign-ins", async () => {
    // The reason this is not @fastify/rate-limit: signing in correctly, however
    // often, must never contribute towards being locked out.
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const response = await login("operator", PASSWORDS.operator);
      assert.equal(response.statusCode, 200, `sign-in ${attempt} should succeed`);
    }
  });

  it("forgives earlier failures once the right password is given", async () => {
    for (let attempt = 0; attempt < 9; attempt += 1) {
      assert.equal((await login("owner", "wrong")).statusCode, 401);
    }
    assert.equal((await login("owner", PASSWORDS.owner)).statusCode, 200);

    // Counter cleared: a fresh run of failures is allowed to start again.
    assert.equal((await login("owner", "wrong")).statusCode, 401);
  });

  it("does not lock other accounts out while one is being attacked", async () => {
    const target = "noisy-neighbour";
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await login(target, `wrong-${attempt}`);
    }
    assert.equal((await login(target, "wrong")).statusCode, 429);

    // Same address, different account: the floor must still be able to work.
    const operator = await login("operator", PASSWORDS.operator);
    assert.equal(operator.statusCode, 200);
  });
});

describe("seeded password detection", () => {
  it("recognises an account still using the placeholder password", async () => {
    await prisma.user.update({
      where: { id: fx.owner.id },
      data: { passwordHash: await hashPassword(SEEDED_PASSWORDS.owner!) },
    });

    const { usernames } = await findDefaultPasswords();
    assert.deepEqual(usernames, ["owner"]);
  });

  it("reports nothing once passwords have been rotated", async () => {
    // The fixtures already use their own passwords, not the seeded ones.
    const { usernames } = await findDefaultPasswords();
    assert.deepEqual(usernames, []);
  });
});

describe("two screens in one browser", () => {
  // The operator terminal and the owner's board are served from one origin, so
  // before this they shared a cookie: signing in on one silently replaced the
  // other's session and the terminal began refusing to record work. That is what
  // the "you do not have permission" report actually was.
  function loginAs(username: string, password: string, surface: "terminal" | "board") {
    return app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-fms-surface": surface },
      payload: { username, password },
    });
  }

  it("gives each screen its own cookie", async () => {
    const terminal = await loginAs("operator", PASSWORDS.operator, "terminal");
    const board = await loginAs("owner", PASSWORDS.owner, "board");

    assert.ok(terminal.cookies.find((c) => c.name === "fms_session"));
    assert.ok(board.cookies.find((c) => c.name === "fms_board_session"));
    assert.equal(board.cookies.find((c) => c.name === "fms_session"), undefined);
  });

  it("keeps both people signed in at once", async () => {
    const operatorCookie = (await loginAs("operator", PASSWORDS.operator, "terminal")).cookies.find(
      (c) => c.name === "fms_session",
    )!.value;
    const ownerCookie = (await loginAs("owner", PASSWORDS.owner, "board")).cookies.find(
      (c) => c.name === "fms_board_session",
    )!.value;

    // One browser holding both cookies, exactly as it would during a demo.
    const both = { fms_session: operatorCookie, fms_board_session: ownerCookie };

    const asTerminal = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { "x-fms-surface": "terminal" },
      cookies: both,
    });
    const asBoard = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { "x-fms-surface": "board" },
      cookies: both,
    });

    assert.equal(asTerminal.json().user.username, "operator");
    assert.equal(asBoard.json().user.username, "owner");
  });

  it("signs out of one screen without ending the other", async () => {
    const operatorCookie = (await loginAs("operator", PASSWORDS.operator, "terminal")).cookies.find(
      (c) => c.name === "fms_session",
    )!.value;
    const ownerCookie = (await loginAs("owner", PASSWORDS.owner, "board")).cookies.find(
      (c) => c.name === "fms_board_session",
    )!.value;

    const loggedOut = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { "x-fms-surface": "board" },
      cookies: { fms_session: operatorCookie, fms_board_session: ownerCookie },
    });
    assert.equal(loggedOut.statusCode, 200);
    const cleared = loggedOut.cookies.find((c) => c.name === "fms_board_session");
    assert.equal(cleared?.value, "");

    // The floor terminal is untouched.
    const stillIn = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { "x-fms-surface": "terminal" },
      cookies: { fms_session: operatorCookie },
    });
    assert.equal(stillIn.json().user.username, "operator");
  });

  it("still authenticates a client that sends no surface header", async () => {
    // Health probes, curl, and any tab left open across the deploy.
    const ownerCookie = (await loginAs("owner", PASSWORDS.owner, "board")).cookies.find(
      (c) => c.name === "fms_board_session",
    )!.value;

    const response = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { fms_board_session: ownerCookie },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().user.username, "owner");
  });
});
