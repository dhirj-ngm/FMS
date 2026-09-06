/**
 * Single source of truth for "how long has this build been running".
 *
 * V1 ships RAW WALL-CLOCK time: paused stretches are counted, matching the paper
 * hand-sheet the client is replacing. A switch to net active time (paused time
 * excluded) is expected in a later phase — see PROJECT_BRIEF.md §4a.
 *
 * Nothing else in the codebase may subtract timestamps to derive a duration.
 * Route through here so that switch stays a one-file change; build_status_events
 * already stores every transition, so net active time is derivable retroactively.
 */

export interface DurationSource {
  startedAt: Date;
  completedAt: Date | null;
}

export function buildDurationMs(build: DurationSource, now: Date = new Date()): number {
  const end = build.completedAt ?? now;
  return Math.max(0, end.getTime() - build.startedAt.getTime());
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function startOfToday(now: Date = new Date()): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start;
}
