import "dotenv/config";
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { hashPassword } from "./auth/password.js";
import { prisma } from "./db.js";

/**
 * Rotates an account's password.
 *
 *   npm run set-password -- owner
 *
 * The password is never accepted as an argument. Arguments end up in shell
 * history and are visible to every process on the box via `ps`, which is exactly
 * the exposure this command exists to remove.
 */

const MIN_LENGTH = 12;

function ask(question: string, hidden: boolean): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  if (hidden) {
    // Echo the prompt once, then swallow the keystrokes so the password never
    // appears on a screen that may be facing the factory floor.
    const target = rl as unknown as { _writeToOutput: (chunk: string) => void };
    let shown = false;
    target._writeToOutput = (chunk: string) => {
      if (!shown && chunk.includes(question)) {
        stdout.write(question);
        shown = true;
      }
    };
  }
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      if (hidden) stdout.write("\n");
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const username = process.argv[2];
  if (!username) {
    console.error("usage: npm run set-password -- <username>");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) {
    const known = await prisma.user.findMany({ select: { username: true, role: true } });
    console.error(`No account called "${username}".`);
    console.error(`Accounts: ${known.map((u) => `${u.username} (${u.role})`).join(", ")}`);
    process.exit(1);
  }

  if (!stdin.isTTY) {
    console.error("Run this from a terminal — it will not read a password from a pipe.");
    process.exit(1);
  }

  console.log(`Setting a new password for ${user.displayName} (${user.username}, ${user.role}).`);
  const password = await ask("New password: ", true);
  if (password.length < MIN_LENGTH) {
    console.error(`Too short — use at least ${MIN_LENGTH} characters.`);
    process.exit(1);
  }
  const again = await ask("Repeat password: ", true);
  if (password !== again) {
    console.error("They didn't match. Nothing was changed.");
    process.exit(1);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password) },
  });

  console.log(`Updated. ${user.username} must use the new password from the next sign-in.`);
  // Sessions are stateless JWTs, so anyone already signed in stays signed in
  // until their cookie expires (SESSION_TTL). If the old password is believed
  // to be compromised, rotate JWT_SECRET too — that invalidates every session.
  console.log("Existing sessions remain valid until they expire; rotate JWT_SECRET to end them now.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
