export type BuildStatus = "IN_PROGRESS" | "PAUSED" | "COMPLETED";
export type UserRole = "OPERATOR" | "OWNER" | "SUPERVISOR";

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface ModelRef {
  id: string;
  code: string;
  name: string;
}

export interface DashboardBuild {
  id: string;
  status: "IN_PROGRESS" | "PAUSED";
  startedAt: string;
  durationMs: number;
  quantityCompleted: number;
  targetQuantity: number | null;
  notes: string | null;
  model: ModelRef;
}

export interface DashboardBelt {
  id: string;
  code: string;
  name: string;
  position: number;
  currentBuild: DashboardBuild | null;
  shelvedBuilds: DashboardBuild[];
  unitsCompletedToday: number;
  buildsCompletedToday: number;
}

export interface DashboardSnapshot {
  generatedAt: string;
  belts: DashboardBelt[];
  totals: {
    buildsCompletedToday: number;
    unitsCompletedToday: number;
    beltsRunning: number;
    beltsIdle: number;
  };
}

export interface MachineModel {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface Item {
  id: string;
  code: string;
  name: string;
  unit: string;
  isActive: boolean;
}

export interface BomEntry {
  id: string;
  quantityPerUnit: string;
  item: Item;
}

export interface ItemUsage {
  id: string;
  quantityUsed: string;
  note: string | null;
  recordedAt: string;
  item: Pick<Item, "id" | "code" | "name" | "unit">;
}

export interface StatusEvent {
  id: string;
  fromStatus: BuildStatus | null;
  toStatus: BuildStatus;
  note: string | null;
  occurredAt: string;
  actor: { id: string; displayName: string };
}

export interface BuildDetail {
  id: string;
  status: BuildStatus;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  quantityCompleted: number;
  targetQuantity: number | null;
  notes: string | null;
  belt: { id: string; code: string; name: string };
  machineModel: MachineModel;
  statusEvents: StatusEvent[];
  itemUsages: ItemUsage[];
}

export interface BeltDetail {
  belt: { id: string; code: string; name: string };
  activeBuilds: (BuildDetail & { durationMs: number })[];
  today: {
    unitsCompleted: number;
    buildsCompleted: number;
    builds: {
      id: string;
      quantityCompleted: number;
      completedAt: string | null;
      machineModel: ModelRef;
    }[];
  };
  recentlyCompleted: {
    id: string;
    quantityCompleted: number;
    completedAt: string | null;
    machineModel: ModelRef;
  }[];
}
