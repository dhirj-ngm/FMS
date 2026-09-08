import { useEffect, useState } from "react";
import { api } from "../shared/api";
import type { BomEntry, Item, MachineModel } from "../shared/types";

/**
 * Owner-facing catalog admin.
 *
 * This is what the operator's dropdowns are made of: the machine models they can
 * start a build on, and the parts they can record using. The client is
 * withholding their real catalog until V1 earns their trust, so the point of
 * this screen is that they never have to hand it over — they enter it themselves.
 *
 * Entries are hidden, never deleted. A model used in a build last month cannot be
 * removed without orphaning that history, and the database refuses it
 * (`onDelete: Restrict`). Hiding takes it out of the operator's dropdown while
 * every past record keeps its meaning.
 */

interface Props {
  onClose: () => void;
}

type Tab = "models" | "items";

export function CatalogModal({ onClose }: Props) {
  const [tab, setTab] = useState<Tab>("models");
  const [models, setModels] = useState<MachineModel[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [bomFor, setBomFor] = useState<MachineModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload() {
    try {
      // Inactive entries are included deliberately: this is the screen where you
      // bring something back, so it has to be visible here even though the
      // operator no longer sees it.
      const [nextModels, nextItems] = await Promise.all([api.models(true), api.items(true)]);
      setModels(nextModels);
      setItems(nextItems);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the catalog.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  if (bomFor) {
    return (
      <BomEditor
        model={bomFor}
        items={items.filter((item) => item.isActive)}
        onClose={() => setBomFor(null)}
      />
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal catalog" onClick={(e) => e.stopPropagation()}>
        <h2>Catalog</h2>
        <p className="modal-sub">What the floor terminal offers the operator</p>

        <div className="tabs">
          <button
            type="button"
            className={tab === "models" ? "tab active" : "tab"}
            onClick={() => setTab("models")}
          >
            Machine models
          </button>
          <button
            type="button"
            className={tab === "items" ? "tab active" : "tab"}
            onClick={() => setTab("items")}
          >
            Parts &amp; materials
          </button>
        </div>

        {error && <div className="error">{error}</div>}
        {loading ? (
          <p className="muted">Loading…</p>
        ) : tab === "models" ? (
          <ModelList
            models={models}
            onChanged={reload}
            onEditBom={setBomFor}
            onError={setError}
          />
        ) : (
          <ItemList items={items} onChanged={reload} onError={setError} />
        )}

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface ModelListProps {
  models: MachineModel[];
  onChanged: () => Promise<void>;
  onEditBom: (model: MachineModel) => void;
  onError: (message: string) => void;
}

function ModelList({ models, onChanged, onEditBom, onError }: ModelListProps) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.createModel({ code: code.trim(), name: name.trim() });
      setCode("");
      setName("");
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Could not add that model.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(model: MachineModel) {
    try {
      await api.updateModel(model.id, { isActive: !model.isActive });
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Could not update that model.");
    }
  }

  return (
    <>
      <ul className="catalog-list">
        {models.map((model) => (
          <li key={model.id} className={model.isActive ? "catalog-row" : "catalog-row hidden"}>
            <div className="catalog-main">
              <span className="catalog-name">{model.name}</span>
              <span className="model-code">{model.code}</span>
            </div>
            <div className="catalog-actions">
              <button type="button" className="link-button" onClick={() => onEditBom(model)}>
                Parts list
              </button>
              <button type="button" className="link-button" onClick={() => void toggle(model)}>
                {model.isActive ? "Hide" : "Show"}
              </button>
            </div>
          </li>
        ))}
        {models.length === 0 && <li className="muted">No models yet.</li>}
      </ul>

      <p className="bom-hint">
        Hidden models stay out of the operator's dropdown. Builds already recorded against them keep
        their history.
      </p>

      <form className="catalog-add" onSubmit={add}>
        <div className="field">
          <label htmlFor="model-code">Code</label>
          <input
            id="model-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="BS-30"
            required
            maxLength={64}
          />
        </div>
        <div className="field grow">
          <label htmlFor="model-name">Name</label>
          <input
            id="model-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Bench scale 30kg"
            required
            maxLength={200}
          />
        </div>
        <button type="submit" className="success" disabled={busy || !code.trim() || !name.trim()}>
          {busy ? "Adding…" : "Add model"}
        </button>
      </form>
    </>
  );
}

interface ItemListProps {
  items: Item[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}

function ItemList({ items, onChanged, onError }: ItemListProps) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [busy, setBusy] = useState(false);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.createItem({ code: code.trim(), name: name.trim(), unit: unit.trim() || "pcs" });
      setCode("");
      setName("");
      setUnit("pcs");
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Could not add that part.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(item: Item) {
    try {
      await api.updateItem(item.id, { isActive: !item.isActive });
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Could not update that part.");
    }
  }

  return (
    <>
      <ul className="catalog-list">
        {items.map((item) => (
          <li key={item.id} className={item.isActive ? "catalog-row" : "catalog-row hidden"}>
            <div className="catalog-main">
              <span className="catalog-name">{item.name}</span>
              <span className="model-code">
                {item.code} · {item.unit}
              </span>
            </div>
            <div className="catalog-actions">
              <button type="button" className="link-button" onClick={() => void toggle(item)}>
                {item.isActive ? "Hide" : "Show"}
              </button>
            </div>
          </li>
        ))}
        {items.length === 0 && <li className="muted">No parts yet.</li>}
      </ul>

      <p className="bom-hint">
        Hidden parts stay out of the operator's usage list. Quantities already recorded are kept.
      </p>

      <form className="catalog-add" onSubmit={add}>
        <div className="field">
          <label htmlFor="item-code">Code</label>
          <input
            id="item-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="LC-30"
            required
            maxLength={64}
          />
        </div>
        <div className="field grow">
          <label htmlFor="item-name">Name</label>
          <input
            id="item-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Load cell 30kg"
            required
            maxLength={200}
          />
        </div>
        <div className="field narrow">
          <label htmlFor="item-unit">Unit</label>
          <input
            id="item-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="pcs"
            maxLength={20}
          />
        </div>
        <button type="submit" className="success" disabled={busy || !code.trim() || !name.trim()}>
          {busy ? "Adding…" : "Add part"}
        </button>
      </form>
    </>
  );
}

interface BomRow {
  itemId: string;
  quantityPerUnit: string;
}

interface BomEditorProps {
  model: MachineModel;
  items: Item[];
  onClose: () => void;
}

function BomEditor({ model, items, onClose }: BomEditorProps) {
  const [rows, setRows] = useState<BomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api
      .modelDetail(model.id)
      .then((detail) => {
        setRows(
          (detail.bomEntries as BomEntry[]).map((entry) => ({
            itemId: entry.item.id,
            quantityPerUnit: entry.quantityPerUnit,
          })),
        );
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not load the parts list."),
      )
      .finally(() => setLoading(false));
  }, [model.id]);

  function update(index: number, patch: Partial<BomRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setSaved(false);
  }

  async function save() {
    // The same item twice would be rejected by the server anyway; catching it
    // here says which one rather than failing the whole save with a generic message.
    const chosen = rows.filter((row) => row.itemId);
    const duplicate = chosen.find(
      (row, index) => chosen.findIndex((other) => other.itemId === row.itemId) !== index,
    );
    if (duplicate) {
      const name = items.find((item) => item.id === duplicate.itemId)?.name ?? "That part";
      setError(`${name} is listed twice. Combine the two rows into one.`);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await api.saveBom(
        model.id,
        chosen.map((row) => ({
          itemId: row.itemId,
          quantityPerUnit: Number(row.quantityPerUnit) || 0,
        })),
      );
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the parts list.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal catalog" onClick={(e) => e.stopPropagation()}>
        <h2>Parts list</h2>
        <p className="modal-sub">
          {model.name} · {model.code}
        </p>

        {error && <div className="error">{error}</div>}

        {loading ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            <ul className="catalog-list">
              {rows.map((row, index) => (
                <li key={index} className="catalog-row">
                  <select
                    value={row.itemId}
                    onChange={(e) => update(index, { itemId: e.target.value })}
                  >
                    <option value="">Select a part…</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.code})
                      </option>
                    ))}
                  </select>
                  <input
                    className="bom-qty"
                    type="number"
                    min="0"
                    step="0.001"
                    value={row.quantityPerUnit}
                    onChange={(e) => update(index, { quantityPerUnit: e.target.value })}
                    aria-label="Quantity per unit"
                  />
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setRows((current) => current.filter((_, i) => i !== index));
                      setSaved(false);
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
              {rows.length === 0 && <li className="muted">No parts listed for this model yet.</li>}
            </ul>

            <button
              type="button"
              className="ghost"
              onClick={() => {
                setRows((current) => [...current, { itemId: "", quantityPerUnit: "1" }]);
                setSaved(false);
              }}
            >
              Add a part
            </button>

            <p className="bom-hint">
              This is the recipe, not a record of work. Changing it does not alter what past builds
              actually consumed.
            </p>
          </>
        )}

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Back
          </button>
          <button type="button" className="success" onClick={() => void save()} disabled={busy || loading}>
            {busy ? "Saving…" : saved ? "Saved" : "Save parts list"}
          </button>
        </div>
      </div>
    </div>
  );
}
