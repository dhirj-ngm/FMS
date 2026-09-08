import type {
  BeltDetail,
  BomEntry,
  BuildDetail,
  DashboardSnapshot,
  Item,
  MachineModel,
  SessionUser,
} from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Raised when the server disagrees with who the UI thinks is signed in — most
 * often because another tab signed in as a different user and replaced the
 * shared session cookie. The app re-checks the session rather than leaving a
 * stale name in the header and failing every action.
 */
export const AUTH_STALE_EVENT = "fms:auth-stale";

/**
 * Which screen this bundle is: the floor terminal or the owner's board.
 *
 * The two are served from one origin, so without this they would share a single
 * cookie and one browser could only hold one identity — opening the board would
 * sign the terminal out. Each entry point declares itself once at start-up and
 * every request carries it, so the two sessions sit side by side.
 */
export type Surface = "terminal" | "board";

let surface: Surface = "terminal";

export function setSurface(value: Surface): void {
  surface = value;
}

export function getSurface(): Surface {
  return surface;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "x-fms-surface": surface,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    // Excluded so that resolving a stale session can't retrigger itself.
    const isAuthCheck = path.startsWith("/auth/");
    if ((response.status === 401 || response.status === 403) && !isAuthCheck) {
      window.dispatchEvent(new CustomEvent(AUTH_STALE_EVENT));
    }

    const message =
      (payload as { error?: string } | null)?.error ?? `Request failed (${response.status})`;
    throw new ApiError(response.status, message, (payload as { code?: string } | null)?.code);
  }

  return payload as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<{ user: SessionUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),

  me: () => request<{ user: SessionUser }>("/auth/me"),

  dashboard: () => request<DashboardSnapshot>("/dashboard"),

  models: (includeInactive = false) =>
    request<MachineModel[]>(`/catalog/models${includeInactive ? "?includeInactive=true" : ""}`),

  createModel: (input: { code: string; name: string; description?: string }) =>
    request<MachineModel>("/catalog/models", { method: "POST", body: JSON.stringify(input) }),

  updateModel: (
    id: string,
    patch: { code?: string; name?: string; description?: string | null; isActive?: boolean },
  ) => request<MachineModel>(`/catalog/models/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  createItem: (input: { code: string; name: string; unit?: string }) =>
    request<Item>("/catalog/items", { method: "POST", body: JSON.stringify(input) }),

  updateItem: (id: string, patch: { code?: string; name?: string; unit?: string; isActive?: boolean }) =>
    request<Item>(`/catalog/items/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  saveBom: (modelId: string, entries: { itemId: string; quantityPerUnit: number }[]) =>
    request<BomEntry[]>(`/catalog/models/${modelId}/bom`, {
      method: "PUT",
      body: JSON.stringify({ entries }),
    }),

  modelDetail: (id: string) => request<MachineModel & { bomEntries: BomEntry[] }>(`/catalog/models/${id}`),

  items: (includeInactive = false) =>
    request<Item[]>(`/catalog/items${includeInactive ? "?includeInactive=true" : ""}`),

  build: (id: string) => request<BuildDetail>(`/builds/${id}`),

  beltDetail: (id: string) => request<BeltDetail>(`/belts/${id}`),

  startBuild: (input: {
    beltId: string;
    machineModelId: string;
    targetQuantity?: number;
    notes?: string;
  }) => request<{ id: string }>("/builds", { method: "POST", body: JSON.stringify(input) }),

  pauseBuild: (id: string, note?: string) =>
    request<unknown>(`/builds/${id}/pause`, { method: "POST", body: JSON.stringify({ note }) }),

  resumeBuild: (id: string) =>
    request<unknown>(`/builds/${id}/resume`, { method: "POST", body: JSON.stringify({}) }),

  completeBuild: (id: string, quantityCompleted?: number) =>
    request<unknown>(`/builds/${id}/complete`, {
      method: "POST",
      body: JSON.stringify({ quantityCompleted }),
    }),

  updateBuild: (id: string, patch: { quantityCompleted?: number; notes?: string | null }) =>
    request<unknown>(`/builds/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  recordItemUsage: (id: string, input: { itemId: string; quantityUsed: number; note?: string }) =>
    request<unknown>(`/builds/${id}/items`, { method: "POST", body: JSON.stringify(input) }),
};
