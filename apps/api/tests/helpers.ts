import type { FastifyInstance } from "fastify";
import { hashPassword } from "../src/auth/password.js";
import { prisma } from "../src/db.js";
import { buildServer } from "../src/server.js";

export const PASSWORDS = { owner: "owner-test-password", operator: "operator-test-password" };

export interface Fixtures {
  owner: { id: string; cookie: string };
  operator: { id: string; cookie: string };
  belts: { id: string; code: string }[];
  model: { id: string; code: string };
  item: { id: string; code: string };
}

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `TRUNCATE build_item_usages, build_status_events, build_records, bom_entries, items, machine_models, belts, users RESTART IDENTITY CASCADE`,
  );
}

export async function seedFixtures(app: FastifyInstance): Promise<Fixtures> {
  const [owner, operator] = await Promise.all([
    prisma.user.create({
      data: {
        username: "owner",
        displayName: "Owner",
        role: "OWNER",
        passwordHash: await hashPassword(PASSWORDS.owner),
      },
    }),
    prisma.user.create({
      data: {
        username: "operator",
        displayName: "Operator",
        role: "OPERATOR",
        passwordHash: await hashPassword(PASSWORDS.operator),
      },
    }),
  ]);

  const belts = await Promise.all(
    [1, 2, 3].map((position) =>
      prisma.belt.create({
        data: { code: `BELT-0${position}`, name: `Belt ${position}`, position },
      }),
    ),
  );

  const model = await prisma.machineModel.create({
    data: { code: "TEST-MODEL", name: "Test Model" },
  });
  const item = await prisma.item.create({
    data: { code: "TEST-ITEM", name: "Test Item", unit: "pcs" },
  });

  return {
    owner: { id: owner.id, cookie: await login(app, "owner", PASSWORDS.owner) },
    operator: { id: operator.id, cookie: await login(app, "operator", PASSWORDS.operator) },
    belts: belts.map((b) => ({ id: b.id, code: b.code })),
    model: { id: model.id, code: model.code },
    item: { id: item.id, code: item.code },
  };
}

export async function login(app: FastifyInstance, username: string, password: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { username, password },
  });
  if (response.statusCode !== 200) {
    throw new Error(`login failed for ${username}: ${response.statusCode} ${response.body}`);
  }
  const token = response.cookies.find((c) => c.name === "fms_session")?.value;
  if (!token) throw new Error("login succeeded but no session cookie was set");
  return token;
}

export async function createTestApp(): Promise<FastifyInstance> {
  const app = await buildServer();
  await app.ready();
  return app;
}

export async function closeTestApp(app: FastifyInstance): Promise<void> {
  await app.close();
  await prisma.$disconnect();
}

export function asUser(cookie: string) {
  return { fms_session: cookie };
}
