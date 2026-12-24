import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

export type RingKind = "session" | "webdev";

export interface RingLive {
  version: string; total: number; position: number; progress: number; round: number; pending: boolean; pending_total: number;
  nodes: number; node_names: string[] | null; dead: number; round_started_at: number; last_round_ms: number; built_at: number;
}
export interface RingDay { leased: number; used: number; skipped_dead: number; skipped_exp: number; rounds: number; reported: number; load_dead: number }
export interface RingOverview { kind: RingKind; live: RingLive; day: RingDay; hourly: { hour: number; leased: number; used: number }[] }
export interface Overview { date: string; today: boolean; rings: RingOverview[] }
export interface RecordUsage { id: string; uses: number; reports: number; dead: boolean; dead_at: number }
export interface RecordPage { metric: "used" | "leased"; total: number; total_uses: number; min_uses: number; max_uses: number; avg_uses: number; reported: number; items: RecordUsage[] }
export interface RecordQuery { kind: RingKind; date: string; q?: string; sort?: string; page: number; size: number }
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
