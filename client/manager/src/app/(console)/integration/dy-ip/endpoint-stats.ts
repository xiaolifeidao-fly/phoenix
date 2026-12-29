import type { DayStats, EndpointStats, VideoFailure } from "./api";

export const failureNames: Record<string, string> = {
  gateway_network: "网关连接失败", gateway_request: "网关请求构造失败", gateway_response: "网关响应异常",
  gateway_http: "网关 HTTP 错误", relay_error: "中继失败", relay_timeout: "中继超时",
  upstream_timeout: "上游超时", upstream_error: "上游请求失败", upstream_body_error: "上游响应读取失败",
  response_too_large: "响应过大", proxy_auth: "代理认证失败（407）", transport: "其他传输错误",
  refused: "连接被拒绝", reset: "连接被重置", closed: "连接提前关闭", dns: "DNS 解析失败",
  tls: "TLS 握手或证书异常", other: "其他失败",
};

export const videoWeb = "/dy/video/get";
export const videoFallback = "/dy/video/get#api";
const names: Record<string, string> = {
  [videoWeb]: "视频详情（Web 优先）",
  "/dy/video/getByApi": "视频详情（仅 API）",
  "/dy/video/convert": "视频链接转换",
  "/dy/user/get": "用户信息",
  "/dy/user/convert": "用户链接转换",
  "/dy/user/convertUidByUrl": "用户链接转 UID",
  "/douyin/video": "视频详情（API）",
  "/douyin/user/info": "用户资料",
  "/douyin/user/convert": "分享链接转换",
  "/douyin/user/convert_uid": "用户 UID 查询",
};

const beijingTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function failureTime(ms: number) {
  return beijingTime.format(ms);
}

export function failureSource(path: string) {
  return path === videoFallback ? "降级 API" : path === videoWeb ? "Web 分享页" : names[path] ?? path;
}

export function matchesVideoFailure(item: VideoFailure, date: string, path: string, mode: "all" | "web" | "api") {
  if (!failureTime(item.occurred_at).startsWith(date)) return false;
  if (path !== videoWeb) return item.endpoint === path;
  return (mode !== "api" && item.endpoint === videoWeb) || (mode !== "web" && item.endpoint === videoFallback);
}

// Format only JSON whitespace. Numeric tokens, duplicate keys and escaped strings
// must survive exactly as received, including IDs beyond Number.MAX_SAFE_INTEGER.
export function formatVideoResponse(raw: string) {
  if (raw.length > 256 * 1024) return raw;
  let depth = 0;
  const newline = () => "\n" + "  ".repeat(Math.min(32, depth));
  return raw.replace(/"(?:[^"\\]|\\.)*"|\{\s*\}|\[\s*\]|\s+|[{}[\],:]/g, token => {
    switch (token) {
      case "{": case "[": depth++; return token + newline();
      case "}": case "]": depth--; return newline() + token;
      case ",": return "," + newline();
      case ":": return ": ";
      default: return token.trim();
    }
  });
}

const responseErrors: Record<string, string> = {
  EMPTY_BODY: "响应内容为空", NO_ROUTER_DATA: "页面缺少 _ROUTER_DATA",
  INVALID_ROUTER_DATA: "页面数据解析失败", NO_VIDEO_LOADER: "缺少视频或图文节点",
  INVALID_LOADER: "视频节点解析失败", NO_VIDEO_INFO: "缺少 videoInfoRes",
  STATUS_CODE_4: "上游状态码 4", EMPTY_ITEM_LIST: "作品列表为空",
  INVALID_JSON: "JSON 解析失败", UPSTREAM_ERROR: "上游业务错误",
  NO_VIDEO_DETAIL: "视频详情缺失或无效", NO_USER_INFO: "用户信息缺失或无效",
  ID_MISMATCH: "作品或用户 ID 不匹配", NO_STATISTICS: "统计字段缺失或无效",
  INVALID_COUNT: "计数缺失或无效", INVALID_DESC: "作品描述字段异常",
  INVALID_AUTHOR: "作者信息异常", INVALID_UID: "用户 UID 无效", ERROR: "其他响应异常",
};
const businessStatuses: Record<string, string> = {
  NOT_GET_DATA: "无法获取数据", DELETE: "已删除或目标不存在", SECRET: "隐私限制",
  UN_AUTHORIZE: "未授权", H265_VIDEO: "H.265 视频转 API",
};
const requestErrors: Record<string, string> = {
  ...failureNames,
  HTTP_3XX: "HTTP 3xx 重定向", HTTP_4XX: "HTTP 4xx", HTTP_5XX: "HTTP 5xx",
  HTTP_OTHER: "其他 HTTP 状态", BODY_READ_FAILED: "响应读取失败或超限",
  INVALID_REDIRECT: "短链跳转无效或次数超限", PROXY_EXPIRED: "代理已过期",
  TIMEOUT: "请求超时", CANCELED: "请求取消",
};

export function responseErrorCount(stats: EndpointStats) {
  return Object.entries(stats.failures).reduce((n, [code, count]) => n + (responseErrors[code] ? count : 0), 0);
}

export function failureRows(stats: EndpointStats) {
  return Object.entries(stats.failures).filter(([, count]) => count > 0).map(([code, count]) => ({
    code, count,
    type: responseErrors[code] ? "响应异常" : businessStatuses[code] ? "业务状态" : "请求失败",
    name: responseErrors[code] ?? businessStatuses[code] ?? requestErrors[code] ?? "其他失败",
  })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export function endpointRows(endpoints: DayStats["endpoints"]) {
  const rows = new Map<string, EndpointStats>();
  for (const [key, stats] of Object.entries(endpoints ?? {})) {
    if (!stats.requests) continue;
    const path = key === videoFallback ? videoWeb : key;
    const row: EndpointStats = rows.get(path) ?? { requests: 0, success: 0, failures: {} };
    row.requests += stats.requests;
    row.success += stats.success;
    for (const [code, count] of Object.entries(stats.failures)) {
      row.failures[code] = (row.failures[code] ?? 0) + count;
    }
    rows.set(path, row);
  }
  return Array.from(rows, ([path, stats]) => ({
    path, name: names[path] ?? path, ...stats,
    errors: responseErrorCount(stats),
  })).sort((a, b) => b.requests - a.requests || a.path.localeCompare(b.path));
}

export function percent(count: number, total: number) {
  return total ? (100 * count / total).toFixed(2) + "%" : "—";
}
