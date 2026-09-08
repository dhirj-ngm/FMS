import type { FastifyRequest } from "fastify";

/**
 * The two screens hold separate sessions.
 *
 * Both surfaces are served from one origin at path "/", so a single cookie name
 * means one browser can only be signed in as one person: opening the owner's
 * board in a second tab replaces the operator's session and the terminal starts
 * refusing to record work. On site that rarely bites, because the terminal and
 * the TV are different machines — but it makes the system impossible to
 * demonstrate from one laptop, and it is what made the "you do not have
 * permission" report look like a role bug when it was not.
 *
 * Each surface therefore gets its own cookie, and every request says which one
 * it is speaking for.
 */
export const SURFACE_HEADER = "x-fms-surface";

export const SESSION_COOKIES = {
  terminal: "fms_session",
  board: "fms_board_session",
} as const;

export type Surface = keyof typeof SESSION_COOKIES;

export function isSurface(value: unknown): value is Surface {
  return value === "terminal" || value === "board";
}

/** Defaults to the terminal, which is what a plain curl or health check wants. */
export function surfaceOf(request: FastifyRequest): Surface {
  const header = request.headers[SURFACE_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  return isSurface(value) ? value : "terminal";
}

/**
 * The session token for the surface this request belongs to.
 *
 * Falls back to the other cookie so that a client which does not send the header
 * still works — an existing tab mid-session, a curl, a monitoring probe. The
 * fallback only ever applies when the surface's own cookie is absent, so the two
 * sessions never overwrite each other.
 */
export function sessionTokenFrom(request: FastifyRequest): string | undefined {
  const surface = surfaceOf(request);
  const other: Surface = surface === "terminal" ? "board" : "terminal";
  const cookies = request.cookies ?? {};
  return cookies[SESSION_COOKIES[surface]] ?? cookies[SESSION_COOKIES[other]];
}
