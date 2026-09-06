import { useCallback, useEffect, useState } from "react";
import { api } from "../shared/api";
import type { BuildDetail, Item } from "../shared/types";

interface Props {
  buildId: string;
  /**
   * Whether the signed-in account may record work. Viewing a build is allowed for
   * every role, so this hides the controls rather than the whole dialog. The API
   * refuses these writes independently — this keeps the UI from offering an
   * action that would only fail.
   */
  canRecord: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export function BuildDetailModal({ buildId, canRecord, onClose, onChanged }: Props) {
  const [build, setBuild] = useState<BuildDetail | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [usageItemId, setUsageItemId] = useState("");
  const [usageQuantity, setUsageQuantity] = useState("");

  const load = useCallback(async () => {
    try {
      const detail = await api.build(buildId);
      setBuild(detail);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this build.");
    }
  }, [buildId]);

  useEffect(() => {
    void load();
    api.items().then(setItems).catch(() => setItems([]));
  }, [load]);

  async function run(action: () => Promise<unknown>, closeAfter = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
      if (closeAfter) {
        onClose();
        return;
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  if (!build) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          {error ? <div className="error">{error}</div> : <p className="muted">Loading…</p>}
          <div className="modal-actions">
            <button type="button" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isPaused = build.status === "PAUSED";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{build.machineModel.name}</h2>
        <p className="modal-sub">
          {build.belt.name} · {build.machineModel.code} ·{" "}
          <span className={`badge ${isPaused ? "paused" : "running"}`}>
            {isPaused ? "SHELVED" : "RUNNING"}
          </span>
        </p>

        {error && <div className="error">{error}</div>}

        {!canRecord && (
          <p className="bom-hint">Read only — this account cannot record work on belts.</p>
        )}


        <div className="field">
          <label>Items used</label>
          {build.itemUsages.length > 0 ? (
            <ul className="usage-list">
              {build.itemUsages.map((usage) => (
                <li key={usage.id}>
                  <span>
                    {usage.item.name} <span className="model-code">({usage.item.code})</span>
                  </span>
                  <span className="usage-qty">
                    {usage.quantityUsed} {usage.item.unit}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bom-hint">Nothing recorded yet.</p>
          )}

          <div style={{ display: "flex", gap: 8 }} hidden={!canRecord}>
            <select
              value={usageItemId}
              onChange={(e) => setUsageItemId(e.target.value)}
              style={{ flex: 2 }}
            >
              <option value="">Add an item…</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code})
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="0.001"
              placeholder="Qty"
              value={usageQuantity}
              onChange={(e) => setUsageQuantity(e.target.value)}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              disabled={busy || !usageItemId || !Number(usageQuantity)}
              onClick={() =>
                run(async () => {
                  await api.recordItemUsage(build.id, {
                    itemId: usageItemId,
                    quantityUsed: Number(usageQuantity),
                  });
                  setUsageItemId("");
                  setUsageQuantity("");
                })
              }
            >
              Add
            </button>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>

          {canRecord &&
            (isPaused ? (
              <button
                type="button"
                className="success"
                disabled={busy}
                onClick={() => run(() => api.resumeBuild(build.id), true)}
              >
                Resume on belt
              </button>
            ) : (
              <button
                type="button"
                className="warn"
                disabled={busy}
                onClick={() => run(() => api.pauseBuild(build.id), true)}
              >
                Shelve
              </button>
            ))}

          <button
            type="button"
            className="success"
            hidden={!canRecord}
            disabled={busy}
            onClick={() => {
              // Completing is final — the API refuses any later edit, so make the
              // operator confirm rather than lose a run to a mis-tap.
              if (!confirm("Mark this build complete? This cannot be undone.")) return;
              void run(() => api.completeBuild(build.id), true);
            }}
          >
            Complete
          </button>
        </div>
      </div>
    </div>
  );
}
