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

  // A cloud deployment sets these, so the accounts are never created with the
  // placeholder passwords in the first place. Without them the server would seed
  // published credentials and then — correctly — refuse to start under HTTPS.
  const accounts = [
    {
      username: "owner",
      displayName: "Owner",
      role: "OWNER" as const,
      password: process.env.SEED_OWNER_PASSWORD || SEEDED_PASSWORDS.owner!,
    },
    {
      username: "operator",
      displayName: "Floor Operator",
      role: "OPERATOR" as const,
      password: process.env.SEED_OPERATOR_PASSWORD || SEEDED_PASSWORDS.operator!,
    },
  ];

  const weak = accounts.filter((account) => account.password.length < 12);
  if (process.env.SEED_OWNER_PASSWORD || process.env.SEED_OPERATOR_PASSWORD) {
    if (weak.length > 0) {
      throw new Error(
        `Seed passwords must be at least 12 characters: ${weak.map((a) => a.username).join(", ")}`,
      );
    }
  }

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
  const usingPlaceholders = accounts.filter((account) => account.password === SEEDED_PASSWORDS[account.username]);
  if (usingPlaceholders.length > 0) {
    console.log(
      `Placeholder passwords in use for ${usingPlaceholders.map((a) => a.username).join(", ")} — ` +
        `set SEED_OWNER_PASSWORD / SEED_OPERATOR_PASSWORD, or run: npm run set-password -- <username>`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
