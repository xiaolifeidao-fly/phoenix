"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import {
  createDYRegistrationProgressId, createDYRegistrationBatch, getDYRegistrationBatch,
  getDYRegistrationBatches, stopDYRegistrationBatch,
  type DYRegistrationBatch, type DYRegistrationBatchDevice, type DYRegistrationBatchInput,
} from "./api";
import { validBatchCount } from "./registration-batch-view";

export type RegistrationBatch = DYRegistrationBatch;
export type BatchDevice = DYRegistrationBatchDevice;
export const isTracking = (row: BatchDevice) => row.status === "running";
export const isBatchActive = (batch: RegistrationBatch) => ["queued", "running", "stopping"].includes(batch.status);
export const deviceName = (name: string, index: number, total: number) => name && total > 1 ? `${name}-${index + 1}` : name;
const errorText = (error: unknown) => {
  const message = isAxiosError(error) ? error.response?.data?.error : undefined;
  return typeof message === "string" ? message : error instanceof Error ? error.message : "批次请求失败";
};

// The browser only holds a view of server state. It never schedules individual devices.
export function useRegistrationBatch(active = true) {
  const [batch, setBatch] = useState<RegistrationBatch | null>(null);
  const [batches, setBatches] = useState<RegistrationBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const current = useRef<RegistrationBatch | null>(null);
  const selected = useRef("");
  const epoch = useRef(0);
  const sending = useRef(false);
  const stopInFlight = useRef(false);
  const pending = useRef<DYRegistrationBatchInput | null>(null);
  const request = useRef<Promise<void> | null>(null);

  const commit = useCallback((next: RegistrationBatch) => {
    if (!mounted.current) return;
    if (current.current?.id === next.id && Date.parse(current.current.updated_at) > Date.parse(next.updated_at)) return;
    current.current = next;
    selected.current = next.id;
    setBatch(next);
    setBatches(rows => [next, ...rows.filter(row => row.id !== next.id)]
      .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).slice(0, 20));
    if (pending.current?.batch_id === next.id) {
      pending.current = null;
      setSubmissionUncertain(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (request.current) return request.current;
    const version = epoch.current;
    const id = selected.current;
    const task = (async () => {
      try {
        if (id) {
          const next = await getDYRegistrationBatch(id);
          if (!mounted.current || epoch.current !== version) return;
          if (next) commit(next);
          else throw new Error(pending.current ? "提交结果尚未确认，请重试提交同一批次。" : "批次记录已过期，请刷新批次列表。");
        } else {
          const rows = await getDYRegistrationBatches();
          if (!mounted.current || epoch.current !== version) return;
          setBatches(rows);
          const next = rows.find(isBatchActive) ?? rows[0];
          if (next) commit(next);
        }
        if (mounted.current && epoch.current === version) setError("");
      } catch (error) {
        if (mounted.current && epoch.current === version) setError(errorText(error));
      } finally {
        if (mounted.current) setLoading(false);
      }
    })().finally(() => { if (request.current === task) request.current = null; });
    request.current = task;
    return task;
  }, [commit]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const poll = async () => {
      await refresh();
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, refresh]);

  async function send(input: DYRegistrationBatchInput) {
    if (sending.current) return;
    sending.current = true;
    epoch.current++;
    pending.current = input;
    selected.current = input.batch_id;
    setSubmitting(true);
    setError("");
    try {
      commit(await createDYRegistrationBatch(input));
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status && [400, 401, 403, 404, 409, 413, 422, 429].includes(status)) {
        pending.current = null;
        selected.current = current.current?.id ?? "";
        epoch.current++;
        if (mounted.current) { setSubmissionUncertain(false); setError(errorText(error)); }
        return;
      }
      // A lost acknowledgement is recovered by ID, never by creating a new batch.
      try {
        const recovered = await getDYRegistrationBatch(input.batch_id);
        if (recovered) { commit(recovered); return; }
      } catch { /* Keep the same input and idempotency ID for an explicit retry. */ }
      if (mounted.current && pending.current) {
        setSubmissionUncertain(true);
        setError(`${errorText(error)}。可重试提交同一批次；服务端已接收的任务会继续执行。`);
      }
    } finally {
      sending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  async function submit(name: string, count: number, device?: Record<string, unknown>) {
    if (loading || sending.current || pending.current || (current.current && isBatchActive(current.current))) return;
    if (!validBatchCount(count)) { setError("请输入可精确表示的正整数数量"); return; }
    await send({ batch_id: createDYRegistrationProgressId(), name, count, ...(device ? { device } : {}) });
  }

  async function retrySubmission() {
    if (pending.current) await send(pending.current);
  }

  async function stopPending() {
    const value = current.current;
    if (!value || !isBatchActive(value) || stopInFlight.current) return;
    stopInFlight.current = true;
    const version = ++epoch.current;
    setStopping(true);
    try {
      const next = await stopDYRegistrationBatch(value.id);
      if (epoch.current === version) { commit(next); if (mounted.current) setError(""); }
    } catch (error) {
      if (mounted.current && epoch.current === version) setError(`${errorText(error)}。停止结果待确认，将继续查询服务端状态。`);
    } finally {
      stopInFlight.current = false;
      if (mounted.current) setStopping(false);
    }
  }

  async function selectBatch(id: string) {
    if (sending.current || pending.current || stopInFlight.current) return;
    epoch.current++;
    selected.current = id;
    // Drain an older read before querying the new selection.
    if (request.current) await request.current;
    await refresh();
  }

  async function refreshList() {
    if (sending.current || pending.current || stopInFlight.current) return;
    epoch.current++;
    selected.current = "";
    if (request.current) await request.current;
    await refresh();
  }

  return {
    batch, batches, loading, submitting, stopping, submissionUncertain, error,
    tracking: Boolean(batch && isBatchActive(batch)), submit, retrySubmission, stopPending,
    selectBatch, refreshList,
  };
}
