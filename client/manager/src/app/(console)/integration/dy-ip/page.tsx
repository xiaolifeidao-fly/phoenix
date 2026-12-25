"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Button, Card, Col, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Row,
  Select, Space, Statistic, Switch, Table, Tabs, Tag, Tooltip, Typography,
} from "antd";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { message } from "@/utils/notify";
import {
  dyIpApi, pauseReasons, type InstanceConfig,
  type InstanceView, type Overview, type ProxyView,
} from "./api";

const RETENTION_DAYS = 40;
const statsCalendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" });
const errorText = (e: unknown) => (e instanceof Error ? e.message : "请求失败");
const time = (ms: number) => (ms ? dayjs(ms).format("MM-DD HH:mm:ss") : "—");
const reason = (code: string) => (code ? pauseReasons[code] ?? code : "");

function usePanelData<T>(request: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const result = await request();
      if (id === latest.current) {
        setData(result);
        setError("");
      }
    } catch (e) {
      if (id === latest.current) setError(errorText(e));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [request]);
  return { data, error, loading, load };
}

function HourlyBars({ data }: { data: Overview["hourly"] }) {
  const max = Math.max(1, ...data.map((h) => h.acquire));
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 4, alignItems: "end", height: 140 }}>
        {data.map((h) => (
          <Tooltip key={h.hour} title={`${h.hour}:00 · 分配 ${h.acquire} 次 · 拉取 ${h.fetched} 个`}>
            <div style={{ height: "100%", display: "flex", alignItems: "flex-end" }}>
              <div style={{ width: "100%", height: `${(h.acquire / max) * 100}%`, minHeight: h.acquire ? 2 : 0, background: "#1677ff", borderRadius: "3px 3px 0 0" }} />
            </div>
          </Tooltip>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 4, fontSize: 12, color: "#8c8c8c", marginTop: 4 }}>
        {data.map((h) => <span key={h.hour} style={{ textAlign: "center" }}>{h.hour % 3 === 0 ? h.hour : ""}</span>)}
      </div>
    </div>
  );
}

function InstanceModal({ editing, defaultEndpoint, onClose, onSaved }: {
  editing: InstanceView | "new" | null; defaultEndpoint: boolean; onClose: () => void; onSaved: (name: string) => void;
}) {
  const [form] = Form.useForm<InstanceConfig & { enabled: boolean }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isNew = editing === "new";
  useEffect(() => {
    if (!editing) return;
    setError("");
    form.resetFields();
    form.setFieldsValue(isNew
      ? { interval_sec: 10, count: 10, timespan: 3, enabled: true }
      : { ...editing, akey: "", enabled: !editing.disabled });
  }, [editing, isNew, form]);
  async function submit(v: InstanceConfig & { enabled: boolean }) {
    if (saving) return;
    setSaving(true); setError("");
    try {
      const { enabled, ...rest } = v;
      await dyIpApi.saveInstance({ ...rest, endpoint: rest.endpoint ?? "", area: rest.area ?? "", remark: rest.remark ?? "", disabled: !enabled });
      onSaved(v.name);
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  }
  return (
    <Modal title={editing && editing !== "new" ? `编辑实例 ${editing.name}` : "新增实例"} open={!!editing}
      onCancel={() => !saving && onClose()} onOk={() => form.submit()} confirmLoading={saving} okText="保存" destroyOnHidden width={560}>
      <Form form={form} layout="vertical" requiredMark={false} scrollToFirstError onFinish={submit}
        onFinishFailed={({ errorFields }) => setError(errorFields[0]?.errors[0] || "请检查实例配置")}>
        <Form.Item name="name" label="实例名称" rules={[{ required: true, pattern: /^[A-Za-z0-9_-]{1,32}$/, message: "字母、数字、下划线或横线，最多 32 位" }]}>
          <Input disabled={!isNew} placeholder="如 zdy1" autoComplete="off" />
        </Form.Item>
        <Row gutter={12}>
          <Col span={12}><Form.Item name="api" label="实例 ID（api）" rules={[{ required: true, message: "请填写实例 ID" }]}><Input autoComplete="off" /></Form.Item></Col>
          <Col span={12}>
            <Form.Item name="akey" label="akey" rules={isNew ? [{ required: true, message: "请填写 akey" }] : []}>
              <Input.Password autoComplete="new-password" placeholder={isNew ? "" : "留空则不修改"} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="endpoint" label="提取接口地址" rules={defaultEndpoint ? [] : [{ required: true, message: "部署配置没有默认地址，请填写" }]}>
          <Input placeholder={defaultEndpoint ? "留空使用部署配置的默认地址" : "http://…/ShortProxy/GetIP/"} spellCheck={false} />
        </Form.Item>
        <Row gutter={12}>
          <Col span={8}><Form.Item name="interval_sec" label="拉取间隔（秒）"><InputNumber min={1} max={3600} style={{ width: "100%" }} /></Form.Item></Col>
          <Col span={8}><Form.Item name="count" label="每次数量"><InputNumber min={1} max={1000} style={{ width: "100%" }} /></Form.Item></Col>
          <Col span={8}>
            <Form.Item name="timespan" label="存活档位">
              <Select options={[1, 2, 3, 4, 5].map((v) => ({ value: v, label: `timespan=${v}` }))} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={12}>
          <Col span={12}><Form.Item name="area" label="地区筛选（可选）"><Input placeholder="如 广东,浙江" /></Form.Item></Col>
          <Col span={12}><Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item></Col>
        </Row>
        <Form.Item name="remark" label="备注"><Input maxLength={200} /></Form.Item>
      </Form>
      {error && <Alert type="error" showIcon message={`保存实例失败：${error}`} />}
    </Modal>
  );
}

export default function DyIpPage() {
  const active = usePathname() === "/integration/dy-ip";
  const [selectedDate, setDate] = useState<Dayjs | null>(null);
  const today = dayjs(statsCalendar.format(new Date()));
  const date = selectedDate ?? today;
  const isToday = date.isSame(today, "day");
  const dateText = isToday ? "" : date.format("YYYY-MM-DD");
  const [editing, setEditing] = useState<InstanceView | "new" | null>(null);

  const getOverview = useCallback(() => dyIpApi.overview(dateText), [dateText]);
  const { data: overview, error: overviewError, loading, load: loadOverview } = usePanelData(getOverview);
  const { data: proxies, error: proxyError, load: loadProxies } = usePanelData(dyIpApi.proxies);
  const { data: instances, error: instanceError, loading: instancesLoading, load: loadInstances } = usePanelData(dyIpApi.instances);
  const loadMain = useCallback(() => {
    void loadInstances();
    void loadOverview();
    void loadProxies();
  }, [loadInstances, loadOverview, loadProxies]);

  useEffect(() => { if (active) void loadMain(); }, [active, loadMain]);
  useEffect(() => {
    if (!active || !isToday) return;
    const timer = setInterval(loadMain, 15000);
    return () => clearInterval(timer);
  }, [active, isToday, loadMain]);

  async function act(fn: () => Promise<unknown>) {
    try { await fn(); loadMain(); } catch (e) { message.error(errorText(e)); }
  }

  const pool = overview?.pool;
  const day = overview?.day;
  const dayInst = useMemo(() => new Map((overview?.instances ?? []).map((s) => [s.name, s])), [overview]);
  const dayLabel = isToday ? "今日" : date.format("M月D日");

  return (
    <Card title="DY 代理 IP 管理" extra={<Space wrap>
      <DatePicker value={date} aria-label="统计日期（北京时间）" allowClear={false} showNow={false}
        onChange={(d) => { if (d) setDate(d.isSame(today, "day") ? null : d); }}
        disabledDate={(d) => d.isAfter(today, "day") || d.isBefore(today.subtract(RETENTION_DAYS - 1, "day"), "day")}
        presets={[{ label: "今天", value: today }, { label: "昨天", value: today.subtract(1, "day") }, { label: "7 天前", value: today.subtract(7, "day") }]} />
      <Button icon={<ReloadOutlined />} onClick={loadMain} loading={loading}>刷新</Button>
    </Space>}>
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        {overviewError && <Alert type="error" showIcon message={`统计概览加载失败：${overviewError}`} />}
        {instances && instances.items.length === 0 && (
          <Alert type="info" showIcon message={instances.config_fallback ? `尚未在管理端维护实例，当前使用部署配置中的 ${instances.config_fallback} 个实例。新增后以管理端为准。` : "尚未配置任何实例，请先在「实例管理」中新增。"} />
        )}

        <Row gutter={[16, 16]}>
          <Col xs={12} md={6} xl={4}>
            <Statistic title="池内有效 IP" value={pool?.valid ?? 0} loading={!overview} />
          </Col>
          <Col xs={12} md={6} xl={4}><Statistic title="轮换中 / 可疑" value={pool?.active ?? 0} suffix={`/ ${pool?.suspect ?? 0}`} loading={!overview} /></Col>
          <Col xs={12} md={6} xl={4}>
            <Statistic title="单 IP 本次入池分配次数" value={pool ? `${pool.use_min}–${pool.use_max}` : "—"} loading={!overview} />
            <Typography.Text type="secondary">轮换中平均 {pool?.use_avg ?? 0} 次</Typography.Text>
          </Col>
          <Col xs={12} md={6} xl={4}><Statistic title={`${dayLabel}分配次数`} value={day?.acquire ?? 0} loading={!overview} /><Typography.Text type={day?.miss ? "danger" : "secondary"}>取空 {day?.miss ?? 0} 次</Typography.Text></Col>
          <Col xs={12} md={6} xl={4}><Statistic title={`${dayLabel}拉取 IP`} value={day?.fetched ?? 0} loading={!overview} /><Typography.Text type="secondary">调用 {day?.fetch_calls ?? 0} 次 · 失败 {day?.fetch_err ?? 0}</Typography.Text></Col>
          <Col xs={12} md={6} xl={4}><Statistic title={`${dayLabel}入池次数`} value={day?.admitted ?? 0} loading={!overview} /><Typography.Text type="secondary">过期 {day?.expired ?? 0} · 剔除 {day?.evicted ?? 0}</Typography.Text></Col>
        </Row>
        {pool && day && <Typography.Text type="secondary">
          生产节点：{pool.leader || "暂无活跃生产节点"} · 启用实例 {pool.instances} 个 · 上报失败 {day.report_fail} 次 · 转可疑 {day.suspect} 次
          {isToday ? " · 每 15 秒自动刷新" : " · 代理池为实时数据，其余为所选日期"}
        </Typography.Text>}

        <Card size="small" title={`${dayLabel}每小时分配次数`}>
          {overview ? <HourlyBars data={overview.hourly} /> : <Empty />}
        </Card>

        <Tabs defaultActiveKey="pool" items={[
          {
            key: "pool", label: proxies ? `当前代理池（${proxies.length}）` : "当前代理池",
            children: <Table<ProxyView> rowKey="addr" dataSource={proxies ?? []} size="small" scroll={{ x: 900 }} pagination={{ pageSize: 50, hideOnSinglePage: true }}
              title={proxyError ? () => <Alert type="error" showIcon message={`代理池加载失败：${proxyError}`} /> : undefined}
              locale={{ emptyText: <Empty description="池内暂无 IP" /> }}
              columns={[
                { title: "IP", dataIndex: "addr", fixed: "left" },
                { title: "状态", dataIndex: "state", filters: [{ text: "轮换中", value: "active" }, { text: "可疑", value: "suspect" }], onFilter: (v, r) => r.state === v,
                  render: (s: string) => s === "active" ? <Tag color="green">轮换中</Tag> : <Tag color="orange">可疑</Tag> },
                { title: "实例", dataIndex: "inst" },
                { title: "地区", dataIndex: "area", render: (a: string) => a || "—" },
                {
                  title: <Tooltip title="每次成功分配计 1 次。续期和复检恢复时保留，过期或剔除后重新入池从 0 开始。">本次入池分配次数</Tooltip>,
                  showSorterTooltip: { target: "sorter-icon" },
                  dataIndex: "uses", align: "right", sorter: (a, b) => a.uses - b.uses,
                },
                { title: "连续失败", dataIndex: "fails", align: "right", render: (n: number) => n ? <Typography.Text type="danger">{n}</Typography.Text> : 0 },
                { title: "入池时间", dataIndex: "fetched_at", render: time },
                { title: "剩余存活", dataIndex: "remaining", align: "right", defaultSortOrder: "ascend", sorter: (a, b) => a.remaining - b.remaining,
                  render: (s: number) => <span style={{ whiteSpace: "nowrap" }}>{Math.floor(s / 60)} 分 {s % 60} 秒</span> },
              ]} />,
          },
          {
            key: "instances", label: instances ? `实例管理（${instances.items.length}）` : "实例管理",
            children: <Space direction="vertical" style={{ width: "100%" }}>
              {instanceError && <Alert type="error" showIcon message={`实例列表刷新失败：${instanceError}`}
                action={<Button size="small" onClick={loadInstances} loading={instancesLoading}>重试</Button>} />}
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing("new")}>新增实例</Button>
              <Table<InstanceView> rowKey="name" size="small" dataSource={instances?.items ?? []} scroll={{ x: 1280 }} pagination={false}
                loading={!instances && instancesLoading}
                locale={{ emptyText: <Empty description={instances ? "暂无实例" : "尚未取得实例列表"} /> }}
                columns={[
                  { title: "名称", dataIndex: "name", fixed: "left", width: 110 },
                  { title: "状态", width: 150, render: (_, r) => r.disabled ? <Tag>已停用</Tag> : r.paused
                    ? <Tooltip title={`约 ${r.paused_sec} 秒后自动恢复`}><Tag color="red">暂停：{reason(r.paused)}</Tag></Tooltip> : <Tag color="green">运行</Tag> },
                  { title: "api / akey", width: 200, render: (_, r) => <span style={{ whiteSpace: "nowrap" }}>{r.api} · {r.akey_masked}</span> },
                  { title: "节奏", width: 140, render: (_, r) => <span style={{ whiteSpace: "nowrap" }}>每 {r.interval_sec}s 取 {r.count} 个</span> },
                  { title: "档位", dataIndex: "timespan", width: 60 },
                  { title: "地区", dataIndex: "area", render: (v: string) => v || "不限" },
                  { title: `${dayLabel}调用 / 拉取 / 失败`, render: (_, r) => {
                    if (!overview || overviewError) return "—";
                    const s = dayInst.get(r.name);
                    return s ? <span>{s.calls} / {s.fetched} / {s.errors ? <Typography.Text type="danger">{s.errors}</Typography.Text> : 0}
                      {s.last_error && <Typography.Text type="secondary">（最近：{reason(s.last_error)}）</Typography.Text>}</span> : "0 / 0 / 0";
                  } },
                  { title: "备注", dataIndex: "remark", render: (v: string) => v || "—" },
                  { title: "操作", fixed: "right", width: 230, render: (_, r) => <Space size={6}>
                    <Button size="small" onClick={() => setEditing(r)}>编辑</Button>
                    {r.paused && <Button size="small" onClick={() => act(() => dyIpApi.resumeInstance(r.name))}>解除暂停</Button>}
                    <Popconfirm title={`删除实例 ${r.name}？已拉取的 IP 会用到过期为止。`} onConfirm={() => act(() => dyIpApi.deleteInstance(r.name))}>
                      <Button size="small" danger>删除</Button>
                    </Popconfirm>
                  </Space> },
                ]} />
            </Space>,
          },
        ]} />
      </Space>
      <InstanceModal editing={editing} defaultEndpoint={!!instances?.default_endpoint} onClose={() => setEditing(null)}
        onSaved={(name) => { setEditing(null); message.success(`实例 ${name} 已保存`); loadMain(); }} />
    </Card>
  );
}
