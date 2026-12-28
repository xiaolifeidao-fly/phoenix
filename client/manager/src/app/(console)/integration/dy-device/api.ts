import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

export type RingKind = "session" | "webdev";

export interface RingLive {
  version: string; total: number; position: number; progress: number; round: number; pending: boolean; pending_total: number;
  nodes: number; node_names: string[] | null; dead: number; round_started_at: number; last_round_ms: number; built_at: number;
}
export interface RingDay {
  leased: number; used: number; skipped_dead: number; skipped_exp: number; rounds: number; reported: number; load_dead: number;
  results?: Record<string, number>;
}
export interface RingOverview { kind: RingKind; live: RingLive; day: RingDay; hourly: { hour: number; leased: number; used: number }[] }
export interface Overview { date: string; today: boolean; rings: RingOverview[] }
export interface RecordUsage { id: string; uses: number; not_get_data?: number; errors?: number; reports: number; dead: boolean; dead_at: number }
export interface RecordPage {
  metric: "used" | "leased"; total: number; total_uses: number; min_uses: number; max_uses: number; avg_uses: number;
  total_not_get_data?: number; total_errors?: number; failed_devices?: number; reported: number; items: RecordUsage[];
}
export interface RecordQuery { kind: RingKind; date: string; q?: string; sort?: string; failed_only?: boolean; page: number; size: number }
export interface DeadList { total: number; items: { id: string; dead_at: number }[] }

const base = "/integration/dy-device";
async function get<T>(path: string, params?: object) {
  const { data } = await instance.get<ApiResponse<T>>(base + path, { params });
  return unwrapApiResponse(data);
}

export const dyDeviceApi = {
  overview: (date: string) => get<Overview>("/overview", { date }),
  records: (query: RecordQuery) => get<RecordPage>("/records", { ...query, metric: "used" }),
  dead: (kind: RingKind) => get<DeadList>("/dead", { kind, limit: 500 }),
};

export interface CleanupRange {
  mode: "registered_at" | "id";
  start: string;
  end: string;
}
export interface CleanupJob extends CleanupRange {
  id: string;
  total: number;
  deleted: number;
  status: "preview" | "queued" | "running" | "completed" | "failed";
  reason?: string;
  updated_at: string;
}

const cleanupPath = "/inventory/cleanup";
export const latestCleanup = () => get<CleanupJob | null>(cleanupPath);
export async function previewCleanup(range: CleanupRange) {
  const { data } = await instance.post<ApiResponse<CleanupJob>>(
    base + cleanupPath, { action: "preview", ...range }, { timeout: 75000 },
  );
  return unwrapApiResponse(data);
}

export async function startCleanup(id: string) {
  const { data } = await instance.post<ApiResponse<CleanupJob>>(base + cleanupPath, { action: "start", id });
  return unwrapApiResponse(data);
}
