import { BeltBoard } from "./BeltBoard";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AUTH_STALE_EVENT } from "../shared/api";
import type { BeltDetail, DashboardBelt, SessionUser } from "../shared/types";
import { formatElapsed, useDashboard, useTicker } from "../shared/useDashboard";
import "./styles.css";

/** A click-in on the TV is nobody's session — return to the wall view unattended. */
const PANEL_TIMEOUT_MS = 60_000;

const boardView = new URLSearchParams(window.location.search).get("view") === "board";

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [openBeltId, setOpenBeltId] = useState<string | null>(null);

  const { snapshot, connected, error } = useDashboard(user !== null);
  const now = useTicker();

  useEffect(() => {
    api
      .me()
      .then(({ user: current }) => setUser(current))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    const reconcile = () => {
      api
        .me()
        .then(({ user: current }) => setUser(current))
        .catch(() => setUser(null));
    };
    window.addEventListener(AUTH_STALE_EVENT, reconcile);
    return () => window.removeEventListener(AUTH_STALE_EVENT, reconcile);
  }, []);

  if (checking) return <div className="dash-center">Starting…</div>;
  if (!user) return <KioskLogin onSignedIn={setUser} />;

  return (
    <>
      <header className="dash-header">
        <h1 className="dash-title">{boardView ? "Belt Board" : "Factory Floor"}</h1>
        <a className="view-link" href={boardView ? "?view=tiles" : "?view=board"}>
          {boardView ? "Floor tiles" : "Belt Board"}
        </a>
        <div className="dash-stats">
          <div className="dash-stat">
            <span className="dash-stat-label">Built today</span>
            <span className="dash-stat-value">{snapshot?.totals.buildsCompletedToday ?? "—"}</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-label">Running</span>
            <span className="dash-stat-value">
              {snapshot ? `${snapshot.totals.beltsRunning}/${snapshot.belts.length}` : "—"}
            </span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-label">Time</span>
            <span className="dash-clock">
              {new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
          <span className="dash-conn">
            <span className={`dash-conn-dot ${connected ? "" : "off"}`} />
            {connected ? "Live" : "Reconnecting"}
          </span>
        </div>
      </header>

      {!snapshot ? (
        <div className="dash-center">{error ?? "Loading belts…"}</div>
      ) : boardView ? (
        <BeltBoard belts={snapshot.belts} />
      ) : (
        <div className="dash-grid">
          {snapshot.belts.map((belt) => (
            <Tile key={belt.id} belt={belt} now={now} onOpen={() => setOpenBeltId(belt.id)} />
          ))}
        </div>
      )}

      {openBeltId && <BeltPanel beltId={openBeltId} now={now} onClose={() => setOpenBeltId(null)} />}
    </>
  );
}

function Tile({
  belt,
  now,
  onOpen,
}: {
  belt: DashboardBelt;
  now: number;
  onOpen: () => void;
}) {
  const build = belt.currentBuild;
  const state = build ? "running" : belt.shelvedBuilds.length > 0 ? "paused" : "idle";

  return (
    <section className={`tile ${state}`} onClick={onOpen}>
      <div className="tile-head">
        <h2 className="tile-name">{belt.name}</h2>
        <span className={`tile-badge ${state === "idle" ? "" : state}`}>
          {state === "running" ? "RUNNING" : state === "paused" ? "SHELVED" : "IDLE"}
        </span>
      </div>

      {build ? (
        <>
          <p className="tile-model">{build.model.name}</p>
          <span className="tile-code">{build.model.code}</span>
          <div className="tile-elapsed">{formatElapsed(build.startedAt, now)}</div>
          <div className="tile-foot">
            <span>
              <span className="tile-count">{belt.buildsCompletedToday}</span> built today
            </span>
          </div>
        </>
      ) : (
        <>
          <p className="tile-idle">Nothing running</p>
          {belt.shelvedBuilds.length > 0 && (
            <span className="tile-shelved">
              {belt.shelvedBuilds.length} shelved ·{" "}
              {belt.shelvedBuilds.map((b) => b.model.code).join(", ")}
            </span>
          )}
          <div className="tile-foot">
            <span>{belt.buildsCompletedToday} built today</span>
          </div>
        </>
      )}
    </section>
  );
}

function BeltPanel({ beltId, now, onClose }: { beltId: string; now: number; onClose: () => void }) {
  const [detail, setDetail] = useState<BeltDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(() => {
    api
      .beltDetail(beltId)
      .then(setDetail)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not load this belt."),
      );
  }, [beltId]);

  useEffect(() => {
    load();
    // The panel is opened from a wall display; refresh it while it's up rather
    // than letting somebody read a frozen number.
    const refresh = setInterval(load, 10_000);
    const dismiss = setTimeout(() => closeRef.current(), PANEL_TIMEOUT_MS);
    return () => {
      clearInterval(refresh);
      clearTimeout(dismiss);
    };
  }, [load]);

  // activeBuilds holds both the running build and any shelved ones, oldest first.
  // A belt that was shelved and then restarted lists the shelved build first, so
  // picking by index would label a shelved build as running.
  const active = detail?.activeBuilds.find((build) => build.status === "IN_PROGRESS");
  const shelved = detail?.activeBuilds.filter((build) => build.status === "PAUSED") ?? [];

  return (
    <div className="overlay" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        {error && <div className="dash-error">{error}</div>}

        <h2>{detail?.belt.name ?? "Belt"}</h2>
        <p className="panel-sub">
          {active
            ? `${active.machineModel.name} · ${active.machineModel.code} · running ${formatElapsed(active.startedAt, now)}`
            : "Nothing running on this belt right now."}
          {shelved.length > 0 && (
            <>
              {" · "}
              <span style={{ color: "var(--paused)" }}>
                Shelved: {shelved.map((build) => build.machineModel.code).join(", ")}
              </span>
            </>
          )}
        </p>

        <div className="panel-cols">
          <div>
            <h3>Items used on this run</h3>
            {active && active.itemUsages.length > 0 ? (
              <ul className="panel-list">
                {active.itemUsages.map((usage) => (
                  <li key={usage.id}>
                    <span>
                      {usage.item.name} <span className="tile-code">({usage.item.code})</span>
                    </span>
                    <span className="qty">
                      {usage.quantityUsed} {usage.item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-sub">Nothing recorded yet.</p>
            )}
          </div>

          <div>
            <h3>Finished today · {detail?.today.buildsCompleted ?? 0}</h3>
            {detail && detail.today.builds.length > 0 ? (
              <ul className="panel-list">
                {detail.today.builds.map((build) => (
                  <li key={build.id}>
                    <span>
                      {build.machineModel.name}{" "}
                      <span className="tile-code">({build.machineModel.code})</span>
                    </span>
                    <span className="qty">
                      {build.completedAt
                        ? new Date(build.completedAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-sub">Nothing finished on this belt today.</p>
            )}
          </div>
        </div>

        <button type="button" className="panel-close" onClick={onClose}>
          Close
        </button>
        <span className="panel-hint">Closes on its own after a minute.</span>
      </div>
    </div>
  );
}

function KioskLogin({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      const { user } = await api.login(username.trim(), password);
      onSignedIn(user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    }
  }

  return (
    <div className="dash-center">
      <form className="dash-login" onSubmit={submit}>
        <h1>Floor Dashboard</h1>
        {error && <div className="dash-error">{error}</div>}
        <label htmlFor="u">Username</label>
        <input id="u" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
        <label htmlFor="p">Password</label>
        <input
          id="p"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <button type="submit">Show the floor</button>
      </form>
    </div>
  );
}
