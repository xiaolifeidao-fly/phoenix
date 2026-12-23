"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Col, Form, Input, InputNumber, Row, Select, Space, Statistic } from "antd";
import { getDYInventory, type DYInventory, type InventoryFilter } from "./api";
import { InventoryDetails } from "./InventoryDetails";
import { RegistrationBatchPanel } from "./RegistrationBatchPanel";
import { useRegistrationBatch } from "./useRegistrationBatch";
import { batchTotal, maxBatchNameBytes, validBatchCount } from "./registration-batch-view";

const errorText = (error: unknown) => error instanceof Error ? error.message : "请求失败，请检查服务配置。";

export default function DYInventoryPage() {
  const active = usePathname() === "/integration/dy-inventory";
  const [result, setResult] = useState<{ data: DYInventory; filter: InventoryFilter }>();
  const [filter, setFilter] = useState<InventoryFilter>({ source: "dy_web_device_customer", limit: 20, offset: 0 });
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();
  const { batch, batches, loading: batchLoading, submitting, stopping, tracking, submissionUncertain,
    error: batchError, submit, retrySubmission, stopPending, selectBatch, refreshList } = useRegistrationBatch(active);
  const generating = batchLoading || submitting || tracking || submissionUncertain;
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const requestVersion = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requestVersion.current++; }; }, []);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    try {
      const next = await getDYInventory(filter);
      if (mounted.current && version === requestVersion.current) {
        setResult({ data: next, filter });
        setError("");
        const lastOffset = Math.max(0, (Math.ceil(next.total / filter.limit) - 1) * filter.limit);
        if (filter.offset > lastOffset) {
          setFilter(current => current === filter ? { ...current, offset: lastOffset } : current);
        }
      }
    } catch (error) {
      if (mounted.current && version === requestVersion.current) setError(errorText(error));
    } finally {
      if (mounted.current && version === requestVersion.current) setLoading(false);
    }
  }, [filter]);
  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 15000);
    return () => { clearInterval(timer); requestVersion.current++; };
  }, [active, refresh]);

  async function generate(values: { name?: string; count: number; device?: string }) {
    if (generating) return;
    let device: Record<string, unknown> | undefined;
    try {
      if (values.device?.trim()) {
        const parsed: unknown = JSON.parse(values.device);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("设备环境应为 JSON 对象。");
        device = parsed as Record<string, unknown>;
      }
    } catch {
      form.setFields([{ name: "device", errors: ["请填写有效的 JSON 对象，或清空使用默认环境。"] }]);
      return;
    }
    await submit(values.name?.trim() ?? "", values.count, device);
    if (mounted.current) setFilter(current => ({ ...current, offset: 0 }));
  }

  return <Space direction="vertical" size="middle" style={{ width: "100%" }}>
    <Card title="DY 设备库存概览" extra={<Button icon={<ReloadOutlined />} loading={loading} onClick={() => void refresh()}>刷新</Button>}>
      <Row gutter={[24, 16]}>
        <Col xs={12} md={8}><Statistic title="自注册 Web 设备" value={result?.data.summary.total ?? "—"} /></Col>
        <Col xs={12} md={8}><Statistic title="采集设备 · dy_device" value={result?.data.counts?.dy_device ?? "—"} /></Col>
        <Col xs={12} md={8}><Statistic title="登录会话 · dy_session" value={result?.data.counts?.dy_session ?? "—"} /></Col>
      </Row>
    </Card>
    {error && <Alert showIcon type="error" message={error} action={<Button onClick={() => void refresh()}>重试</Button>} />}
    <InventoryDetails filter={filter} onFilter={setFilter} loading={loading}
      data={result?.filter === filter ? result.data : undefined}
      onDeleted={() => setFilter(current => ({ ...current }))} />
    <Card title="生成 DY 设备">
      <Alert type="info" showIcon message="通过 blade-dy 初始化匿名 Web 设备，成功后自动入库。代理使用 DY 代理池配置。设备可用状态以库存检测结果为准，请按需生成。" style={{ marginBottom: 16 }} />
      <Form name="dy-registration" form={form} layout="vertical" initialValues={{ count: 1 }} onFinish={generate} disabled={generating}>
        <Form.Item name="name" label="设备名称（可选）" dependencies={["count"]} rules={[{ validator: (_, value: string | undefined) => {
          const limit = maxBatchNameBytes(form.getFieldValue("count"));
          return new TextEncoder().encode(value?.trim() ?? "").length <= limit ? Promise.resolve() : Promise.reject(new Error(`名称最多 ${limit} 字节，需为设备序号预留空间`));
        } }]}><Input placeholder="例如 dy-web；多台生成时自动追加序号" /></Form.Item>
        <Form.Item name="count" label="生成数量" extra="填写正整数，不设 100 台上限。整批交给服务端逐台执行，刷新或关闭页面不影响注册。单台失败换代理 IP，最多重试 5 次（含首次共 6 次尝试），最终失败仍继续下一台。" rules={[{ required: true }, { validator: (_, value: unknown) => validBatchCount(value) ? Promise.resolve() : Promise.reject(new Error("请输入可精确表示的正整数数量")) }]}><InputNumber min={1} precision={0} /></Form.Item>
        <Form.Item name="device" label="设备环境 JSON（可选）" extra="留空使用默认浏览器环境，可填写 platform、screenWidth、screenHeight 等字段。"><Input.TextArea rows={4} placeholder={'{"platform":"MacIntel","screenWidth":1920,"screenHeight":1080}'} /></Form.Item>
        <Button type="primary" htmlType="submit" loading={submitting} disabled={generating}>{batchLoading ? "加载服务端批次" : submissionUncertain ? "批次提交待确认" : tracking ? "当前批次由服务端执行中" : "生成并入库"}</Button>
      </Form>
      {batchError && <Alert showIcon type="warning" message={batchError} style={{ marginTop: 16 }}
        action={submissionUncertain ? <Button loading={submitting} onClick={() => void retrySubmission()}>重试同一批次</Button>
          : <Button onClick={() => void refreshList()}>刷新批次</Button>} />}
      <Space wrap style={{ marginTop: 16 }}>
        <Select aria-label="服务端注册批次" placeholder="暂无服务端批次" value={batch?.id}
          style={{ minWidth: 280, maxWidth: "100%" }} disabled={submitting || stopping || submissionUncertain}
          onChange={id => void selectBatch(id)} options={batches.map(row => ({ value: row.id,
            label: `${row.name || "未命名批次"} · ${batchTotal(row)} 台 · ${new Date(row.started_at).toLocaleString("zh-CN", { hour12: false })}` }))} />
        <Button disabled={submitting || stopping || submissionUncertain} onClick={() => void refreshList()}>刷新批次列表</Button>
      </Space>
      {batch && <RegistrationBatchPanel batch={batch} stopping={stopping} onStop={() => void stopPending()}
        onViewInventory={() => setFilter(current => ({ source: "dy_web_device_customer", limit: current.limit, offset: 0 }))} />}
    </Card>
  </Space>;
}
