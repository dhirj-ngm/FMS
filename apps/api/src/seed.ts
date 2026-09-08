import "dotenv/config";
import { SEEDED_PASSWORDS } from "./auth/defaults.js";
import { hashPassword } from "./auth/password.js";
import { prisma } from "./db.js";

/**
 * Seeds only infrastructure data: the physical belts and the initial accounts.
 *
 * The machine-model / item / BOM catalog is deliberately NOT seeded here. The
 * client is withholding their real catalog until V1 is demoed, and the stand-in
 * dataset is to be agreed before it's written (PROJECT_BRIEF.md §4a).
 */

const BELT_COUNT = 10;

async function main() {
  const belts = Array.from({ length: BELT_COUNT }, (_, index) => {
    const position = index + 1;
    return {
      code: `BELT-${String(position).padStart(2, "0")}`,
      name: `Belt ${position}`,
      position,
    };
  });

  for (const belt of belts) {
    await prisma.belt.upsert({ where: { code: belt.code }, update: {}, create: belt });
  }

  const accounts = [
    { username: "owner", displayName: "Owner", role: "OWNER" as const, password: SEEDED_PASSWORDS.owner! },
    { username: "operator", displayName: "Floor Operator", role: "OPERATOR" as const, password: SEEDED_PASSWORDS.operator! },
  ];

  for (const account of accounts) {
    const existing = await prisma.user.findUnique({ where: { username: account.username } });
    if (existing) continue;
    await prisma.user.create({
      data: {
        username: account.username,
        displayName: account.displayName,
        role: account.role,
        passwordHash: await hashPassword(account.password),
      },
    });
  }

  const beltCount = await prisma.belt.count();
  const userCount = await prisma.user.count();
  console.log(`Seed complete: ${beltCount} belts, ${userCount} users.`);
  console.log("Default passwords are placeholders — change them before go-live.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
