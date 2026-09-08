import { prisma } from "../db.js";
import { env } from "../env.js";
import { verifyPassword } from "./password.js";

/**
 * The placeholder passwords `npm run db:seed` writes.
 *
 * Kept here rather than only in the seed script so the server can check whether
 * an installation is still running on them. They are in the git history and in
 * the README; anyone who has seen the repo can sign in until they are rotated.
 */
export const SEEDED_PASSWORDS: Record<string, string> = {
  owner: "change-me-owner",
  operator: "change-me-operator",
};

export interface DefaultPasswordCheck {
  usernames: string[];
}

export async function findDefaultPasswords(): Promise<DefaultPasswordCheck> {
  const users = await prisma.user.findMany({
    where: { username: { in: Object.keys(SEEDED_PASSWORDS) }, isActive: true },
    select: { username: true, passwordHash: true },
  });

  const usernames: string[] = [];
  for (const user of users) {
    if (await verifyPassword(SEEDED_PASSWORDS[user.username]!, user.passwordHash)) {
      usernames.push(user.username);
    }
  }
  return { usernames };
}

/**
 * Called at boot.
 *
 * On the factory LAN this warns but never blocks: refusing to start would stop
 * the floor recording work, which is a worse outcome than a weak password on a
 * machine in a locked office with no route in from outside.
 *
 * `COOKIE_SECURE=true` means the deployment is not a plain LAN one — it is being
 * served over HTTPS, i.e. reachable from somewhere. There, a seeded password is a
 * live exposure and the server refuses to start.
 */
export async function assertPasswordsRotated(
  log: { warn: (msg: string) => void; error: (msg: string) => void },
): Promise<void> {
  const { usernames } = await findDefaultPasswords();
  if (usernames.length === 0) return;

  const list = usernames.join(", ");
  const fix = `Run: npm run set-password -- <username>`;

  if (env.COOKIE_SECURE) {
    log.error(
      `Refusing to start: ${list} still use the seeded placeholder password, and this ` +
        `deployment is served over HTTPS rather than a private LAN. ${fix}`,
    );
    throw new Error(`Seeded passwords still in use: ${list}`);
  }

  log.warn(
    `${list} still use the seeded placeholder password. These are published in the ` +
      `repository — rotate them before this machine is reachable from anywhere but the ` +
      `factory LAN. ${fix}`,
  );
}
