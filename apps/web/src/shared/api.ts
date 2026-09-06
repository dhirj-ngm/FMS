import type {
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

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: init.body ? { "content-type": "application/json", ...init.headers } : init.headers,
  });

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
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

  models: () => request<MachineModel[]>("/catalog/models"),

  modelDetail: (id: string) => request<MachineModel & { bomEntries: BomEntry[] }>(`/catalog/models/${id}`),

  items: () => request<Item[]>("/catalog/items"),

  build: (id: string) => request<BuildDetail>(`/builds/${id}`),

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
