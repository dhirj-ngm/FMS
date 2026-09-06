import { useEffect, useState } from "react";
import { api } from "../shared/api";
import type { DashboardBelt, MachineModel } from "../shared/types";

interface Props {
  belt: DashboardBelt;
  onClose: () => void;
  onStarted: () => void;
}

export function StartBuildModal({ belt, onClose, onStarted }: Props) {
  const [models, setModels] = useState<MachineModel[]>([]);
  const [modelId, setModelId] = useState("");
  const [targetQuantity, setTargetQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .models()
      .then((list) => {
        setModels(list);
        if (list.length === 1) setModelId(list[0]!.id);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not load models."),
      );
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.startBuild({
        beltId: belt.id,
        machineModelId: modelId,
        targetQuantity: targetQuantity ? Number(targetQuantity) : undefined,
        notes: notes.trim() || undefined,
      });
      onStarted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the build.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Start a build</h2>
        <p className="modal-sub">
          {belt.name} · {belt.code}
        </p>

        {error && <div className="error">{error}</div>}

        <div className="field">
          <label htmlFor="model">Machine model</label>
          <select
            id="model"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            required
            autoFocus
          >
            <option value="" disabled>
              Select a model…
            </option>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({model.code})
              </option>
            ))}
          </select>
        </div>

        {models.length === 0 && !error && (
          <p className="bom-hint">
            No models in the catalog yet. An owner can add them from the admin screen.
          </p>
        )}

        <div className="field">
          <label htmlFor="target">Order quantity (optional)</label>
          <input
            id="target"
            type="number"
            min="1"
            inputMode="numeric"
            value={targetQuantity}
            onChange={(e) => setTargetQuantity(e.target.value)}
            placeholder="How many units in this order?"
          />
        </div>

        <div className="field">
          <label htmlFor="notes">Notes (optional)</label>
          <textarea
            id="notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything worth recording about this run"
          />
        </div>

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="success" disabled={busy || !modelId}>
            {busy ? "Starting…" : "Start build"}
          </button>
        </div>
      </form>
    </div>
  );
}
