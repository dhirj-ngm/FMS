import { PrismaPg } from "@prisma/adapter-pg";
import pkg from "../generated/prisma/index.js";
import { env } from "./env.js";

const { PrismaClient, Prisma } = pkg;

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

export { Prisma };

/**
 * Prisma reports the offending constraint differently depending on whether a driver
 * adapter is in use: classic engines set `meta.target` to the field names, while the
 * pg adapter nests the index name under `meta.driverAdapterError.cause.constraint`.
 * Searching the whole meta blob covers both, so this keeps working if that changes.
 */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== "P2002") return false;
  if (!constraint) return true;
  return JSON.stringify(error.meta ?? {}).includes(constraint);
}
