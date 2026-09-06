export type BuildStatus = "IN_PROGRESS" | "PAUSED" | "COMPLETED";

/**
 * Partial unique index from the init migration: one IN_PROGRESS build per belt.
 * A violation of it means the belt is occupied, not that the caller sent bad data,
 * so it maps to 409 rather than 500. Renaming the index requires updating this.
 */
export const ONE_IN_PROGRESS_PER_BELT_INDEX = "build_records_one_in_progress_per_belt";

const ALLOWED_TRANSITIONS: Record<BuildStatus, readonly BuildStatus[]> = {
  IN_PROGRESS: ["PAUSED", "COMPLETED"],
  PAUSED: ["IN_PROGRESS", "COMPLETED"],
  COMPLETED: [],
};

export function canTransition(from: BuildStatus, to: BuildStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: BuildStatus, to: BuildStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: BuildStatus,
    readonly to: BuildStatus,
  ) {
    super(
      from === "COMPLETED"
        ? "This build is already completed and can no longer be changed."
        : `A build cannot move from ${from} to ${to}.`,
    );
    this.name = "InvalidTransitionError";
  }
}
