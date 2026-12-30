import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

export const proxyGroups = ["DEFAULT", "DY当前值", "DY喜欢列表"] as const;
export type ProxyGroup = (typeof proxyGroups)[number];

export interface InstanceStats {
  name: string; calls: number; fetched: number; errors: number; rate_limited?: number; last_error: string;
  admission?: {
    tracked: number; admitted: number; renewed: number; duplicate: number; other_group: number; short_ttl: number;
  };
}
export interface InstanceConfig {
  group: ProxyGroup;
  name: string; api: string; akey?: string; endpoint: string; interval_sec: number; count: number;
  timespan: number; area: string; disabled: boolean; remark: string; updated_at?: number;
}
export interface InstanceView extends InstanceConfig { akey_masked: string; paused: string; paused_sec: number; today: InstanceStats }
export interface InstanceList { items: InstanceView[]; default_endpoint: boolean; config_fallback: number }
export interface PoolStatus {
  active: number; valid: number; suspect: number; target: number; leader: string; demand: number;
  use_min: number; use_max: number; use_avg: number; instances: number;
  comparable_60s?: number; use_60s_avg?: number; use_60s_gap?: number;
}
export interface EndpointStats {
  requests: number;
  success: number;
  failures: Record<string, number>;
}
export interface VideoFailure {
  id: string;
  video_id: string;
  endpoint: string;
  occurred_at: number;
  http_status: number;
  body_bytes: number;
}
export interface DayStats {
  endpoints?: Record<string, EndpointStats>;
  acquire: number; miss: number; fetch_calls: number; fetch_err: number; fetched: number; admitted: number;
  expired: number; suspect: number; evicted: number; reinstated: number; report_fail: number;
  expired_unused?: number; expired_tracked?: number;
  business_requests?: number; business_success?: number;
  report_success?: number; probe_fail?: number; failures?: Record<string, number>;
}
export interface GroupSummary {
  date: string; today: boolean; pool: PoolStatus; day: DayStats;
  hourly: { hour: number; acquire: number; fetched: number }[]; instances: InstanceStats[];
}
export interface Overview extends GroupSummary {
  grouping_enabled: boolean;
  groups: Record<ProxyGroup, GroupSummary>;
}
export interface ProxyView {
  group: ProxyGroup;
  addr: string; inst: string; area: string; state: "active" | "suspect"; uses: number;
  age_seconds?: number; uses_60s?: number; available_60s?: number; comparable_60s?: boolean;
  fails: number; fetched_at: number; expire_at: number; remaining: number;
}

const base = "/integration/dy-ip";
async function get<T>(path: string, params?: object, signal?: AbortSignal) {
  const { data } = await instance.get<ApiResponse<T>>(base + path, { params, signal });
  return unwrapApiResponse(data);
}
async function post<T>(path: string, body: object) {
  const { data } = await instance.post<ApiResponse<T>>(base + path, body, { timeout: 20000 });
  return unwrapApiResponse(data);
}

export const dyIpApi = {
  overview: (date: string) => get<Overview>("/overview", { date }),
  videoFailures: (signal: AbortSignal) => get<{ items: VideoFailure[] }>("/video-failures", undefined, signal),
  videoResponse: (id: string, signal: AbortSignal) => get<{ id: string; response: string }>("/video-failures", { id }, signal),
  proxies: () => get<ProxyView[]>("/proxies"),
  instances: () => get<InstanceList>("/instances"),
  setGrouping: (enabled: boolean) => post<{ grouping_enabled: boolean }>("/instances/save?action=set_grouping", { enabled }),
  saveInstance: (input: InstanceConfig) => post<null>("/instances/save", input),
  deleteInstance: (name: string) => post<null>("/instances/delete", { name }),
  resumeInstance: (name: string) => post<null>("/instances/resume", { name }),
};

export const pauseReasons: Record<string, string> = {
  "12002": "调用过频", "12009": "暂无可用 IP", "12001": "akey 错误", "12003": "参数错误",
  "12007": "终端 IP 未绑定", "12010": "设备未授权", "12004": "实例不存在或过期", "12005": "实例已过期",
  "12006": "实例被冻结", "12008": "额度已用完", network: "网络错误",
};
