"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, App, Button, Checkbox, DatePicker, Input, Modal, Progress, Segmented, Space, Typography } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { latestCleanup, previewCleanup, startCleanup, type CleanupJob, type CleanupRange } from "./api";

const dateFormat = "YYYY-MM-DD HH:mm:ss";
const maxID = "18446744073709551615";
const validID = (s: string) => /^[1-9]\d{0,19}$/.test(s) && (s.length < maxID.length || s <= maxID);

const isActive = (job: CleanupJob | null) => job?.status === "queued" || job?.status === "running";
const label = { queued: "等待清理", running: "正在清理", completed: "清理完成", failed: "清理中断", preview: "待确认" };
const reason: Record<string, string> = {
  changed: "设备范围已变化，请重新预览。",
  read_failed: "读取设备失败，请稍后重新预览。",
  write_failed: "删除时发生错误，请核对剩余库存后重新预览。",
  interrupted: "任务已中断，最后一批结果待核对，请重新预览剩余设备。",
};
const percent = (job: CleanupJob) => Math.floor(job.deleted * 100 / job.total);
const rangeText = (job: CleanupJob) => `${job.mode === "id" ? "主键 ID" : "注册时间（北京时间）"}　${job.start} 至 ${job.end}`;

function CleanupProgress({ job }: { job: CleanupJob }) {
  return <Space direction="vertical" style={{ width: "100%" }}>
    <Typography.Text strong>{label[job.status]} · 已确认删除 {job.deleted.toLocaleString()} / {job.total.toLocaleString()} 台</Typography.Text>
    <Progress percent={percent(job)} status={job.status === "failed" ? "exception" : isActive(job) ? "active" : "success"} />
    <Typography.Text>{rangeText(job)}</Typography.Text>
    <Typography.Text type="secondary">更新于 {dayjs(job.updated_at).format(dateFormat)} · 任务 {job.id.slice(0, 8)}</Typography.Text>
    {job.status === "failed" ? <Alert type="error" showIcon message={reason[job.reason ?? ""] ?? "请核对库存后重新预览。"} />
      : <Typography.Text type="secondary">{isActive(job) ? "服务端正在处理，关闭弹框或离开页面不影响清理。" : "轮询环总数在换圈后更新。"}</Typography.Text>}
  </Space>;
}

export function WebDeviceCleanup({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<CleanupJob | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const active = isActive(job);
  const { message } = App.useApp();
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await latestCleanup();
        if (disposed) return;
        setLoadError("");
        setJob(result);
        if (isActive(result)) timer = setTimeout(load, 1500);
        else if (active) {
          changed.current();
          if (!open && result) {
            const text = `${label[result.status]}，已确认删除 ${result.deleted.toLocaleString()} 台 Web 设备`;
            if (result.status === "completed") message.success(text);
            else message.warning(text);
          }
        }
      } catch (e) {
        if (disposed) return;
        setLoadError(e instanceof Error ? e.message : "进度读取失败");
        if (active || open) timer = setTimeout(load, 4000);
      }
    }
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [open, refresh, active, message]);

  return <>
    <Button danger icon={<DeleteOutlined />} onClick={() => setOpen(true)}>
      {job && active ? `${label[job.status]} ${percent(job)}%` : "清理设备"}
    </Button>
    {open && <CleanupDialog job={job} loadError={loadError} onClose={() => setOpen(false)}
      onStarted={value => { setJob(value); setRefresh(n => n + 1); }} />}
  </>;
}

function CleanupDialog({ job, loadError, onClose, onStarted }: {
  job: CleanupJob | null; loadError: string; onClose: () => void; onStarted: (job: CleanupJob | null) => void;
}) {
  const [showTask, setShowTask] = useState(isActive(job));
  const [mode, setMode] = useState<CleanupRange["mode"]>("registered_at");
  const [dates, setDates] = useState<[Dayjs, Dayjs] | null>(null);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [preview, setPreview] = useState<CleanupJob | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (job?.status === "running" || job?.status === "queued") setShowTask(true);
  }, [job?.status]);

  async function checkRange() {
    const start = mode === "id" ? first.trim() : dates?.[0].format(dateFormat);
    const end = mode === "id" ? last.trim() : dates?.[1].format(dateFormat);
    if (!start || !end) return setError("请填写完整的起止范围");
    if (mode === "id") {
      if (!validID(start) || !validID(end)) return setError("请输入有效的正整数主键 ID");
      if (start.length > end.length || (start.length === end.length && start > end)) return setError("起始 ID 不能大于结束 ID");
    }
    const range = { mode, start, end };
    setBusy(true);
    setError("");
    setConfirmed(false);
    try {
      const result = await previewCleanup(range);
      setPreview(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "预览失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function clean() {
    if (!preview || !confirmed || !preview.total || busy) return;
    setBusy(true);
    try {
      const task = await startCleanup(preview.id);
      setShowTask(true);
      onStarted(task);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "未收到提交结果，请先核对任务进度。");
      onStarted(job);
    } finally {
      setBusy(false);
    }
  }

  if (job && (showTask || isActive(job))) return <Modal open title="设备清理进度" onCancel={onClose} footer={<Space>
    {!isActive(job) && <Button onClick={() => { setPreview(null); setShowTask(false); }}>新建清理</Button>}
    <Button type="primary" onClick={onClose}>{isActive(job) ? "后台运行" : "关闭"}</Button>
  </Space>}>
    <CleanupProgress job={job} />
    {loadError && <Alert type="warning" showIcon message="进度暂时无法更新，正在重试" />}
  </Modal>;

  return <Modal open title="清理 Web 设备" width={540} closable={!busy} maskClosable={false} keyboard={!busy}
    onCancel={onClose} footer={<Space>
      <Button disabled={busy} onClick={onClose}>取消</Button>
      {preview && <Button disabled={busy} onClick={() => setPreview(null)}>修改范围</Button>}
      {preview
        ? preview.total > 0 && <Button danger type="primary" disabled={!confirmed} loading={busy} onClick={clean}>确认永久删除</Button>
        : <Button type="primary" loading={busy} onClick={checkRange}>预览清理范围</Button>}
    </Space>}>
    <Space direction="vertical" size={16} style={{ width: "100%", margin: "8px 0" }}>
      {loadError && <Alert type="warning" showIcon message={loadError} />}
      {job && !preview && <Button type="link" disabled={busy} style={{ padding: 0 }} onClick={() => setShowTask(true)}>
        查看上次任务 · {label[job.status]}（{job.deleted.toLocaleString()} / {job.total.toLocaleString()}）
      </Button>}
      <Typography.Text>清理范围包含所有状态的自注册 Web 设备，包括可用设备。登录会话、采集设备和历史使用统计会保留。</Typography.Text>
      {!preview ? <>
        <Segmented<CleanupRange["mode"]> block disabled={busy} value={mode} options={[
          { value: "registered_at", label: "按注册时间" }, { value: "id", label: "按主键 ID" },
        ]} onChange={value => { setMode(value); setError(""); }} />
        {mode === "registered_at" ? <div>
          <div style={{ marginBottom: 8 }}>注册时间范围（北京时间，含起止秒）</div>
          <DatePicker.RangePicker style={{ width: "100%" }} disabled={busy} value={dates} format={dateFormat}
            showTime={{ defaultOpenValue: [dayjs().startOf("day"), dayjs().endOf("day")] }}
            onChange={value => { setDates(value?.[0] && value[1] ? [value[0], value[1]] : null); setError(""); }} />
        </div> : <div>
          <div style={{ marginBottom: 8 }}>设备主键 ID 范围（含起止 ID）</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Input aria-label="起始 ID" placeholder="起始 ID" inputMode="numeric" disabled={busy} value={first}
              onChange={e => { setFirst(e.target.value); setError(""); }} />
            至
            <Input aria-label="结束 ID" placeholder="结束 ID" inputMode="numeric" disabled={busy} value={last}
              onChange={e => { setLast(e.target.value); setError(""); }} />
          </div>
        </div>}
      </> : <>
        <Typography.Text>{rangeText(preview)}</Typography.Text>
        {preview.total === 0 ? <Alert showIcon type="info" message="范围内没有 Web 设备，请修改范围。" /> : <>
          <Alert showIcon type="warning" message={`将永久删除 ${preview.total.toLocaleString()} 台 Web 设备`}
            description="删除后无法恢复。设备会分批清理，轮询环总数在换圈后更新。提交后可关闭页面，稍后查看进度。" />
          <Checkbox disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)}>我已核对清理范围和设备数量</Checkbox>
        </>}
      </>}
      {error && <Alert showIcon type="error" message={error} />}
    </Space>
  </Modal>;
}
