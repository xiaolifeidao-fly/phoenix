"use client";

import { Button, Progress, Space, Tag, theme, Typography } from "antd";
import type { CSSProperties } from "react";
import { deviceName, isBatchActive, type BatchDevice, type RegistrationBatch } from "./useRegistrationBatch";
import { batchCounts, batchTotal, recentBatchDevices, registrationDetailLimit } from "./registration-batch-view";
import styles from "./registration-batch.module.css";

const stages: Record<string, string> = {
  "proxy.acquire": "获取代理 IP", "signer.prepare": "准备设备环境",
  "homepage.headers": "获取初始化 Cookie（仅响应头）",
  "homepage.request": "访问首页（回退流程）", "homepage.process": "处理初始化响应",
  "environment.prepare": "准备环境验证", "environment.request": "提交环境验证",
  "environment.process": "处理验证结果", "snapshot.validate": "校验设备快照",
  "inventory.write": "写入设备库存", retry: "切换代理重试",
};
const reasons: Record<string, string> = {
  invalid_input: "设备参数无效", dependency_unavailable: "依赖服务不可用",
  deadline_exceeded: "服务处理超时", request_canceled: "注册请求已取消",
  inventory_write_failed: "库存写入出错，请核对库存", initialization_failed: "设备初始化失败",
  device_registration_failed: "设备注册失败",
};
const labels: Record<BatchDevice["status"], string> = {
  queued: "排队中", running: "注册中", succeeded: "已入库",
  failed: "失败", skipped: "已跳过", unknown: "待核对",
};
const colors: Partial<Record<BatchDevice["status"], string>> = {
  running: "processing", succeeded: "success", failed: "error", unknown: "warning",
};

function duration(row: BatchDevice) {
  if (row.status === "queued" || row.status === "skipped") return null;
  const elapsed = row.elapsed_ms ?? row.progress?.elapsed_ms;
  if (elapsed == null || !Number.isFinite(elapsed) || elapsed < 0) {
    return row.status === "running" ? null : "耗时未记录";
  }
  return `${row.status === "running" ? "已用" : "耗时"} ${(elapsed / 1000).toFixed(1)} 秒`;
}

function detail(row: BatchDevice) {
  if (row.status === "succeeded") return `库存 ID ${row.device_id}`;
  if (row.status === "failed") return row.detail ? reasons[row.detail] ?? row.detail : "设备注册失败";
  if (row.status === "unknown") {
    const reason = row.detail === "inventory_write_failed" ? "库存写入结果待核对" : "服务执行中断，入库结果待核对";
    return `${reason}；本台未重复注册，后续设备继续执行`;
  }
  if (row.status === "skipped") return "已停止本台注册";
  if (row.status === "queued") return "等待服务端调度";
  const p = row.progress;
  return p && p.status === "running"
    ? `第 ${p.attempt}/${p.max_attempts} 次尝试 · ${stages[p.stage] ?? "处理中"}（${p.step}/${p.total_steps}）`
    : "服务端正在注册";
}

interface Props {
  batch: RegistrationBatch;
  stopping: boolean;
  onStop: () => void;
  onViewInventory: () => void;
}

export function RegistrationBatchPanel({ batch, stopping, onStop, onViewInventory }: Props) {
  const { token } = theme.useToken();
  const devices = recentBatchDevices(batch);
  const total = batchTotal(batch);
  const { succeeded, failed, skipped, queued: pending, running, unknown } = batchCounts(batch);
  const active = isBatchActive(batch);
  const phase = batch.status === "stopping" ? "正在停止后续设备" : active ? "服务端执行中"
    : batch.status === "stopped" ? "已停止" : unknown ? "有设备待核对" : failed ? "完成 · 有设备失败" : "已完成";
  const processed = succeeded + failed + skipped + unknown;
  const percent = total ? Math.min(100, Math.floor(processed / total * 100)) : 0;
  const totals = [`已入库 ${succeeded} 台`, failed && `失败 ${failed} 台`, running && `注册中 ${running} 台`,
    pending && `排队 ${pending} 台`, skipped && `已跳过 ${skipped} 台`, unknown && `待核对 ${unknown} 台`].filter(Boolean).join(" · ");
  return <section className={styles.panel} aria-label="注册批次进度" style={{
    "--batch-border": token.colorBorderSecondary, "--batch-muted": token.colorTextSecondary,
  } as CSSProperties}>
    <div className={styles.header}>
      <Space wrap size={8}><Typography.Text strong>批次进度</Typography.Text>
        <Tag color={active ? "processing" : failed ? "error" : unknown ? "warning" : undefined}>{phase}</Tag>
        <Typography.Text type="secondary">{new Date(batch.started_at).toLocaleString("zh-CN", { hour12: false })} 创建</Typography.Text>
      </Space>
      <Space wrap size={8}>
        {active && pending > 0 && <Button loading={stopping} disabled={batch.status === "stopping"} onClick={onStop}>停止后续设备</Button>}
        <a href="#dy-device-list" onClick={onViewInventory}>查看库存</a>
      </Space>
    </div>
    <Typography.Text type="secondary">刷新或关闭页面后，服务端仍会继续执行批次。</Typography.Text>
    <div className={styles.summary} role="status">
      <Typography.Text>已处理 <strong>{processed} / {total}</strong> 台</Typography.Text>
      <Typography.Text type="secondary">{totals}</Typography.Text>
    </div>
    <Progress percent={percent} showInfo={false} status={failed ? "exception" : succeeded === total ? "success" : "normal"} />
    <Typography.Text type="secondary">仅展示最新 {registrationDetailLimit} 条已开始注册的设备明细，最新记录在前；上方汇总统计整个批次。</Typography.Text>
    <ol className={styles.devices} aria-label="最新设备注册明细" tabIndex={0}>
      {devices.map(row => <li key={row.id}>
        <div className={styles.device}>
          <Typography.Text strong>{deviceName(batch.name, row.index - 1, total) || `第 ${row.index} 台设备`}</Typography.Text>
          <Tag color={colors[row.status]}>{labels[row.status]}</Tag>
          <Typography.Text type="secondary">{duration(row)}</Typography.Text>
        </div>
        <span className={styles.detail}>{detail(row)}</span>
      </li>)}
    </ol>
  </section>;
}
