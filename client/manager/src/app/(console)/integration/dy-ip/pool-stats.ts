import type { DayStats, InstanceStats, PoolStatus, ProxyView } from "./api";
import { percent } from "./endpoint-stats";

export function admissionRow({ name, fetched, admission }: InstanceStats) {
  // During rollout, some fetches have no per-instance admission result.
  const measured = admission?.tracked ? admission : undefined;
  return {
    name, fetched, ...measured,
    untracked: fetched - (measured?.tracked ?? 0),
    notAdmitted: measured && measured.tracked - measured.admitted,
    rate: measured ? percent(measured.admitted, measured.tracked) : "—",
  };
}

export function recentStats(pool?: PoolStatus) {
  const count = pool?.comparable_60s;
  return {
    count: count ?? "—",
    average: count ? pool?.use_60s_avg ?? "—" : "—",
    gap: count ? pool?.use_60s_gap ?? "—" : "—",
  };
}

export function unusedExpiry(day?: DayStats) {
  const tracked = day?.expired_tracked;
  const unused = day?.expired_unused;
  // A partial rollout may have expirations without a recorded usage history.
  if (tracked == null || unused == null || (!tracked && day?.expired)) {
    return { count: "—", rate: "—", tracked };
  }
  return { count: unused, rate: percent(unused, tracked), tracked };
}

export function availabilityText(ip: ProxyView) {
  if (ip.available_60s == null) return "—";
  const duration = `${ip.available_60s} 秒`;
  if (ip.comparable_60s) return duration;
  if (ip.remaining < 10) return duration + " · 临期";
  if (ip.age_seconds != null && ip.age_seconds < 60) return duration + " · 新入池";
  return duration + " · 未纳入";
}
