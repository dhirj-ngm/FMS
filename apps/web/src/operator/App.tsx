import { useEffect, useState } from "react";
import { api, AUTH_STALE_EVENT } from "../shared/api";
import type { DashboardBelt, SessionUser } from "../shared/types";
import { formatElapsed, useDashboard, useTicker } from "../shared/useDashboard";
import { BuildDetailModal } from "./BuildDetailModal";
import { CatalogModal } from "./CatalogModal";
import { Login } from "./Login";
import { StartBuildModal } from "./StartBuildModal";
import "./styles.css";

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [startOn, setStartOn] = useState<DashboardBelt | null>(null);
  const [openBuildId, setOpenBuildId] = useState<string | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);

  const { snapshot, connected, error, refresh } = useDashboard(user !== null);
  const now = useTicker();

  useEffect(() => {
    api
      .me()
      .then(({ user: current }) => setUser(current))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  // If another tab signs in as someone else, this tab's session cookie changes
  // underneath it. Re-read the real session instead of showing a stale name and
  // rejecting every action the header implies is allowed.
  useEffect(() => {
    async function reconcile() {
      try {
        const { user: current } = await api.me();
        setUser((previous) => (previous?.id === current.id ? previous : current));
      } catch {
        setUser(null);
      }
    }
    window.addEventListener(AUTH_STALE_EVENT, reconcile);
    return () => window.removeEventListener(AUTH_STALE_EVENT, reconcile);
  }, []);

  if (checking) return <div className="login-wrap muted">Loading…</div>;
  if (!user) return <Login onSignedIn={setUser} />;

  const canRecord = user.role === "OPERATOR" || user.role === "SUPERVISOR";
  // Same accounts the API gates catalog writes on, so the button is never shown
  // to someone the server would refuse.
  const canEditCatalog = user.role === "OWNER" || user.role === "SUPERVISOR";

  return (
    <>
      <header className="app-header">
        <h1 className="app-title">Floor Terminal</h1>
        <div className="header-meta">
          {snapshot && <span>{snapshot.totals.buildsCompletedToday} built today</span>}
          <span className="conn">
            <span className={`conn-dot ${connected ? "" : "off"}`} />
            {connected ? "Live" : "Reconnecting…"}
          </span>
          <span>{user.displayName}</span>
          {canEditCatalog && (
            <button type="button" className="link-button" onClick={() => setCatalogOpen(true)}>
              Catalog
            </button>
          )}
          <button
            type="button"
            className="link-button"
            onClick={() => api.logout().finally(() => setUser(null))}
          >
            Sign out
          </button>
        </div>
      </header>

      <main>
        {error && <div className="error">{error}</div>}
        {!canRecord && (
          <div className="error">
            Signed in as <strong>{user.displayName}</strong> ({user.role.toLowerCase()}). This account can view belts but not record work on them.
          </div>
        )}

        {!snapshot ? (
          <p className="muted">Loading belts…</p>
        ) : (
          <div className="belt-grid">
            {snapshot.belts.map((belt) => (
              <BeltCard
                key={belt.id}
                belt={belt}
                now={now}
                canRecord={canRecord}
                onStart={() => setStartOn(belt)}
                onOpen={setOpenBuildId}
              />
            ))}
          </div>
        )}
      </main>

      {startOn && (
        <StartBuildModal
          belt={startOn}
          onClose={() => setStartOn(null)}
          onStarted={() => {
            setStartOn(null);
            void refresh();
          }}
        />
      )}

      {catalogOpen && (
        <CatalogModal
          onClose={() => {
            setCatalogOpen(false);
            // The operator's dropdowns are fetched when their dialog opens, so a
            // refresh here keeps the belt view honest without a page reload.
            void refresh();
          }}
        />
      )}

      {openBuildId && (
        <BuildDetailModal
          buildId={openBuildId}
          canRecord={canRecord}
          onClose={() => setOpenBuildId(null)}
          onChanged={refresh}
        />
      )}
    </>
  );
}

interface BeltCardProps {
  belt: DashboardBelt;
  now: number;
  canRecord: boolean;
  onStart: () => void;
  onOpen: (buildId: string) => void;
}

function BeltCard({ belt, now, canRecord, onStart, onOpen }: BeltCardProps) {
  const build = belt.currentBuild;
  const state = build ? "running" : belt.shelvedBuilds.length > 0 ? "paused" : "idle";

  return (
    <section className={`belt-card ${state}`}>
      <div className="belt-card-head">
        <h2 className="belt-name">{belt.name}</h2>
        <span className={`badge ${state === "idle" ? "" : state}`}>
          {state === "running" ? "RUNNING" : state === "paused" ? "SHELVED" : "IDLE"}
        </span>
      </div>

      {build ? (
        <>
          <div>
            <p className="model-name">{build.model.name}</p>
            <span className="model-code">{build.model.code}</span>
          </div>
          <div className="stat-row">
            <div>
              <span className="stat-label">Running</span>
              <span className="stat-value">{formatElapsed(build.startedAt, now)}</span>
            </div>
          </div>
        </>
      ) : (
        <p className="idle-note">
          {belt.shelvedBuilds.length > 0
            ? "Nothing running — a shelved build is waiting."
            : "Nothing running on this belt."}
        </p>
      )}

      {belt.shelvedBuilds.length > 0 && (
        <div className="shelved">
          Shelved:{" "}
          {belt.shelvedBuilds.map((shelved, index) => (
            <span key={shelved.id}>
              {index > 0 && ", "}
              <button type="button" className="link-button" onClick={() => onOpen(shelved.id)}>
                {shelved.model.code}
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="card-actions">
        {/* Viewing is allowed for every role; only recording work is restricted. So
            read-only accounts still get in, they just land on a read-only dialog. */}
        {!canRecord ? (
          <button
            type="button"
            className="ghost"
            onClick={() => build && onOpen(build.id)}
            disabled={!build}
          >
            {build ? "View" : "Nothing to view"}
          </button>
        ) : build ? (
          <button type="button" className="primary" onClick={() => onOpen(build.id)}>
            Open
          </button>
        ) : (
          <button type="button" className="success" onClick={onStart}>
            Start build
          </button>
        )}
      </div>

      <div className="model-code">{belt.buildsCompletedToday} built today</div>
    </section>
  );
}
