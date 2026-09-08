import { env } from "../env.js";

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

/**
 * Midnight in the factory's timezone, as an absolute instant.
 *
 * Deliberately NOT the process timezone. Timestamps are stored as naive UTC
 * (`TIMESTAMP(3)`), and a container defaults to UTC unless someone remembers to
 * set TZ — which would put the day boundary at 05:30 IST and file the morning's
 * output against the previous date. The boundary is the client's working day,
 * so it is configuration, not an ambient property of whatever host we run on.
 */
function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)!.value);

  // Reading the zone's wall clock as though it were UTC; the gap back to the
  // real instant is the offset.
  const asIfUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
    at.getMilliseconds(),
  );
  return asIfUtc - at.getTime();
}

export function startOfToday(now: Date = new Date(), timeZone: string = env.FACTORY_TZ): Date {
  const offset = zoneOffsetMs(now, timeZone);
  const wall = new Date(now.getTime() + offset);
  const midnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
  return new Date(midnight - offset);
}
