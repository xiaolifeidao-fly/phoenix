"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, Button, Card, Checkbox, Col, DatePicker, Empty, Input, Progress, Row, Segmented, Select, Space, Statistic, Table, Tabs, Tag,
  Tooltip, Typography,
} from "antd";
import { InfoCircleOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { WebDeviceCleanup } from "./WebDeviceCleanup";
import { dyDeviceApi, type DeadList, type Overview, type RecordPage, type RecordQuery, type RingKind, type RingOverview } from "./api";

const STAT_DAYS = 40;
const USAGE_DAYS = 7;
const failureColumns = [
  { status: "NOT_GET_DATA", dataIndex: "not_get_data", hint: "上游返回了 JSON，但没有可用的 status_code，未取到当前值。" },
  { status: "ERROR", dataIndex: "errors", hint: "收到完整的 HTTP 200 响应后，接口返回 ERROR，例如视频分享页缺少视频信息。不计代理连接失败、超时或读取失败。" },
].map(({ status, dataIndex, hint }) => ({
  title: <Tooltip title={hint}>{status} <InfoCircleOutlined /></Tooltip>,
  dataIndex, align: "right" as const,
  render: (n?: number) => n ? <Typography.Text strong type="danger">{n}</Typography.Text> : n ?? "—",
}));
const statsCalendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" });
const errorText = (e: unknown) => (e instanceof Error ? e.message : "请求失败");
const time = (ms: number) => (ms ? dayjs(ms).format("MM-DD HH:mm:ss") : "—");
const kinds: { value: RingKind; label: string; table: string; unit: string }[] = [
  { value: "session", label: "登录会话", table: "dy_session（附带 dy_device，只取 active）", unit: "会话" },
  { value: "webdev", label: "Web 设备", table: "dy_web_device_customer（只取 ready）", unit: "设备" },
];

function duration(ms: number) {
  if (!ms) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${Math.floor(s / 3600)} 小时 ${Math.floor((s % 3600) / 60)} 分`;
}

function DailyResults({ day, label }: { day: RingOverview["day"]; label: string }) {
  if (!day.results) return <Alert type="info" showIcon message="当前服务尚未提供调用结果汇总，请升级 blade-dy。" />;
  const { SUCCESS = 0, ERROR = 0, NOT_GET_DATA = 0, ...other } = day.results;
  const otherCount = Object.values(other).reduce((sum, n) => sum + n, 0);
  const total = SUCCESS + ERROR + NOT_GET_DATA + otherCount;
  const otherNames: Record<string, string> = { SECRET: "隐私限制", DELETE: "已删除", UN_AUTHORIZE: "未授权", H265_VIDEO: "H.265 视频" };
  const otherHint = Object.entries(other).map(([status, n]) => `${otherNames[status] ?? status} ${n.toLocaleString()} 次`).join(" · ");
  const stats = [
    { title: `${label}调用结果总数`, count: total, hint: "按北京时间取用日统计，每次取用最多计一个结果。仅统计升级后完整读取的 HTTP 200 响应。" },
    { title: "调用成功", count: SUCCESS, hint: "SUCCESS，包含成功取到数值 0 的调用。", color: "#389e0d" },
    { title: "调用失败", count: ERROR, hint: "ERROR，包含业务错误或响应解析失败。", color: "#cf1322" },
    { title: "无法获取数据", count: NOT_GET_DATA, hint: "NOT_GET_DATA，上游没有返回可用的状态码。", color: "#d46b08" },
    { title: "其他状态", count: otherCount, hint: otherHint || "包括隐私限制、已删除、未授权和 H.265 视频。" },
    { title: "未记录结果", count: Math.max(0, day.used - total), hint: "实际使用中尚无结果记录的次数，包括处理中、超时、非 200 响应和升级前的取用。" },
  ];
  return (
    <Row gutter={[16, 16]}>
      {stats.map(({ title, count, hint, color }) => (
        <Col key={title} xs={12} md={8} xl={4}>
          <Statistic title={<Tooltip title={hint}>{title} <InfoCircleOutlined /></Tooltip>}
            value={count} valueStyle={count && color ? { color } : undefined} />
        </Col>
      ))}
    </Row>
  );
}

function HourlyBars({ data }: { data: RingOverview["hourly"] }) {
  const max = Math.max(1, ...data.map((h) => h.used));
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 4, alignItems: "end", height: 120 }}>
        {data.map((h) => (
          <Tooltip key={h.hour} title={`${h.hour}:00 · 实际使用 ${h.used} 次`}>
            <div style={{ height: "100%", display: "flex", alignItems: "flex-end" }}>
              <div style={{ width: "100%", height: `${(h.used / max) * 100}%`, minHeight: h.used ? 2 : 0, background: "#1677ff", borderRadius: "3px 3px 0 0" }} />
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

export default function DyDevicePage() {
  const active = usePathname() === "/integration/dy-device";
  const [selectedDate, setDate] = useState<Dayjs | null>(null);
  const today = dayjs(statsCalendar.format(new Date()));
  const date = selectedDate ?? today;
  const isToday = date.isSame(today, "day");
  const dateText = isToday ? "" : date.format("YYYY-MM-DD");
  const usageAvailable = !date.isBefore(today.subtract(USAGE_DAYS - 1, "day"), "day");
  const [kind, setKind] = useState<RingKind>("session");
  const [overview, setOverview] = useState<Overview | null>(null);
  const overviewRequest = useRef(0);
  const [records, setRecords] = useState<RecordPage | null>(null);
  const tabRequest = useRef(0);
  const [dead, setDead] = useState<DeadList | null>(null);
  const [query, setQuery] = useState<Omit<RecordQuery, "date" | "kind">>({ page: 1, size: 50, sort: "uses" });
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("records");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadOverview = useCallback(async () => {
    const request = ++overviewRequest.current;
    setLoading(true); setError("");
    try {
      const data = await dyDeviceApi.overview(dateText);
      if (request === overviewRequest.current) setOverview(data);
    } catch (e) {
      if (request === overviewRequest.current) setError(errorText(e));
    } finally {
      if (request === overviewRequest.current) setLoading(false);
    }
  }, [dateText]);
  const loadTab = useCallback(async () => {
    const request = ++tabRequest.current;
    try {
      if (tab === "records") {
        const page = usageAvailable ? await dyDeviceApi.records({ ...query, kind, date: dateText }) : null;
        if (request === tabRequest.current) setRecords(page);
      } else {
        const list = await dyDeviceApi.dead(kind);
        if (request === tabRequest.current) setDead(list);
      }
    } catch (e) { if (request === tabRequest.current) setError(errorText(e)); }
  }, [tab, query, kind, dateText, usageAvailable]);

  useEffect(() => { if (active) void loadOverview(); }, [active, loadOverview]);
  useEffect(() => { if (active) void loadTab(); }, [active, loadTab]);
  useEffect(() => {
    if (!active || !isToday) return;
    const timer = setInterval(() => { void loadOverview(); void loadTab(); }, 15000);
    return () => clearInterval(timer);
  }, [active, isToday, loadOverview, loadTab]);

  const meta = kinds.find((k) => k.value === kind)!;
  const ring = overview?.rings.find((r) => r.kind === kind);
  const live = ring?.live;
  const nodeNames = live?.node_names?.join("、");
  const day = overview?.date === date.format("YYYY-MM-DD") ? ring?.day : undefined;
  const legacyRecords = records && records.metric !== "used";
  const showFailures = kind === "webdev" && typeof records?.total_not_get_data === "number" && typeof records.total_errors === "number";
  const dayLabel = isToday ? "今日" : date.format("M月D日");

  return (
    <Card title="DY 设备使用情况" extra={<Space wrap>
      {kind === "webdev" && <WebDeviceCleanup onChanged={() => { void loadOverview(); void loadTab(); }} />}
      <DatePicker value={date} aria-label="统计日期（北京时间）" allowClear={false} showNow={false}
        onChange={(d) => { if (d) { setDate(d.isSame(today, "day") ? null : d); setQuery((q) => ({ ...q, page: 1 })); } }}
        disabledDate={(d) => d.isAfter(today, "day") || d.isBefore(today.subtract(STAT_DAYS - 1, "day"), "day")}
        presets={[{ label: "今天", value: today }, { label: "昨天", value: today.subtract(1, "day") }, { label: "6 天前", value: today.subtract(USAGE_DAYS - 1, "day") }]} />
      <Button icon={<ReloadOutlined />} onClick={() => { void loadOverview(); void loadTab(); }} loading={loading}>刷新</Button>
    </Space>}>
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        {error && <Alert type="error" showIcon message={error} closable onClose={() => setError("")} />}
        <Space wrap align="center">
          <Segmented<RingKind> value={kind} onChange={(v) => {
            setKind(v); setRecords(null); setDead(null); setSearch("");
            setQuery((q) => ({ page: 1, size: q.size, sort: q.sort === "reports" || q.sort === "id" ? q.sort : "uses" }));
          }}
            options={kinds.map((k) => {
              const r = overview?.rings.find((x) => x.kind === k.value);
              return { value: k.value, label: `${k.label}（${r?.live.total ?? 0}）` };
            })} />
          <Typography.Text type="secondary">{meta.table}</Typography.Text>
        </Space>

        {overview && live && live.total === 0 && !live.version && (
          <Alert type="info" showIcon message="还没有建环：blade-dy 服务启动并有人取号后才会出现数据。" />
        )}

        <Row gutter={[16, 16]}>
          <Col xs={12} md={8} xl={4}>
            <Statistic title={`环内${meta.unit}`} value={live?.total ?? 0} loading={!overview} />
            <Typography.Text type="secondary">{live?.pending ? `新版本 ${live.pending_total} 条，下一圈生效` : `建环于 ${time(live?.built_at ?? 0)}`}</Typography.Text>
          </Col>
          <Col xs={12} md={8} xl={4}>
            <Statistic title="当前圈" value={live?.round ?? 0} prefix="第" suffix="圈" loading={!overview} />
            {live && <Tooltip title={`位置 ${live.position} / ${live.total}`}><Progress percent={live.progress} size="small" /></Tooltip>}
          </Col>
          <Col xs={12} md={8} xl={4}>
            <Statistic title="上一圈耗时" value={duration(live?.last_round_ms ?? 0)} loading={!overview} />
            <Typography.Text type="secondary">本圈开始 {time(live?.round_started_at ?? 0)}</Typography.Text>
          </Col>
          <Col xs={12} md={8} xl={4}>
            <Statistic title="取号节点" value={live?.nodes ?? 0} loading={!overview} />
            <Typography.Text type="secondary" ellipsis={{ tooltip: nodeNames }}>{nodeNames || "30 秒内无节点取号"}</Typography.Text>
          </Col>
          <Col xs={12} md={8} xl={4}>
            <Statistic title={`${dayLabel}实际使用次数`} value={day?.used ?? "—"} loading={!overview} />
            <Tooltip title={`业务每取用一次${meta.unit}计一次。当天预取 ${day?.leased ?? 0} 次，启动了 ${day?.rounds ?? 0} 轮分配。`}>
              <Typography.Text type="secondary">不含预取 <InfoCircleOutlined /></Typography.Text>
            </Tooltip>
          </Col>
          <Col xs={12} md={8} xl={4}>
            <Statistic title={`${dayLabel}失效上报`} value={day?.reported ?? 0} valueStyle={day?.reported ? { color: "#cf1322" } : undefined} loading={!overview} />
            <Typography.Text type="secondary">跳过：失效 {day?.skipped_dead ?? 0} · 将到期 {day?.skipped_exp ?? 0} · 回表不可用 {day?.load_dead ?? 0}</Typography.Text>
          </Col>
        </Row>
        {day && <DailyResults day={day} label={dayLabel} />}
        <Typography.Text type="secondary">
          实际使用次数从升级后开始统计。当前跳过 {live?.dead ?? 0} 条（上报失效或被改为不可用，所有节点立即生效）
          {isToday ? " · 每 15 秒自动刷新" : " · 环状态为实时数据，其余为所选日期"}
        </Typography.Text>

        <Card size="small" title={`${dayLabel}每小时实际使用次数`}>
          {ring && typeof day?.used === "number"
            ? <HourlyBars data={ring.hourly} />
            : <Empty description="暂无实际使用统计" />}
        </Card>

        <Tabs activeKey={tab} onChange={setTab} items={[
          {
            key: "records", label: `${dayLabel}${meta.unit}使用`,
            children: !usageAvailable
              ? <Alert type="info" showIcon message={`单条记录的使用明细只保留最近 ${USAGE_DAYS} 天，请选择更近的日期。`} />
              : legacyRecords
                ? <Alert type="info" showIcon message="当前服务尚未提供实际使用明细，请在 blade-dy 升级后刷新。" />
              : <Space direction="vertical" style={{ width: "100%" }}>
                <Space wrap>
                  <Select style={{ width: 190 }} value={query.sort} onChange={(v) => setQuery((q) => ({ ...q, sort: v, page: 1 }))}
                    options={[
                      { value: "uses", label: "按使用次数" },
                      ...(showFailures ? [
                        { value: "not_get_data", label: "按 NOT_GET_DATA" },
                        { value: "errors", label: "按 ERROR" },
                      ] : []),
                      { value: "reports", label: "按失效上报" }, { value: "id", label: "按 ID" },
                    ]} />
                  <Input.Search style={{ width: 220 }} placeholder={`搜索${meta.unit} ID`} allowClear value={search} onChange={(e) => setSearch(e.target.value)}
                    onSearch={(v) => setQuery((q) => ({ ...q, q: v.trim(), page: 1 }))} />
                  {showFailures && <Checkbox checked={!!query.failed_only} onChange={(e) => {
                    const checked = e.target.checked;
                    setQuery((q) => ({ ...q, failed_only: checked || undefined, page: 1 }));
                  }}>仅看失败设备</Checkbox>}
                  {records && <Typography.Text type="secondary">
                    {query.q || query.failed_only ? "匹配" : "共"} {records.total} 条，当日实际使用 {records.total_uses} 次，单条 {records.min_uses}–{records.max_uses} 次（平均 {records.avg_uses}），失效上报 {records.reported} 条
                  </Typography.Text>}
                </Space>
                {showFailures && <Space wrap size="middle">
                  <Typography.Text type="secondary">当日取值失败涉及 {records.failed_devices} 台设备</Typography.Text>
                  <Typography.Text type={records.total_not_get_data ? "danger" : "secondary"}>NOT_GET_DATA {records.total_not_get_data} 次</Typography.Text>
                  <Typography.Text type={records.total_errors ? "danger" : "secondary"}>ERROR {records.total_errors} 次</Typography.Text>
                  <Typography.Text type="secondary">升级后开始统计，排除代理连接失败和超时，不影响设备轮询。</Typography.Text>
                </Space>}
                <Table rowKey="id" size="small" dataSource={records?.items ?? []} loading={!records} scroll={showFailures ? { x: 800 } : undefined}
                  locale={{ emptyText: <Empty description={query.failed_only ? "没有符合条件的失败设备" : "当天没有实际使用记录"} /> }}
                  pagination={{ current: query.page, pageSize: query.size, total: records?.total ?? 0, showSizeChanger: true, pageSizeOptions: [20, 50, 100, 200],
                    onChange: (page, size) => setQuery((q) => ({ ...q, page, size })) }}
                  columns={[
                    { title: `${meta.unit} ID`, dataIndex: "id" },
                    { title: "实际使用次数", dataIndex: "uses", align: "right" },
                    ...(showFailures ? failureColumns : []),
                    { title: "失效上报", dataIndex: "reports", align: "right", render: (n: number) => n ? <Typography.Text type="danger">{n}</Typography.Text> : 0 },
                    { title: "当前", render: (_, r) => r.dead ? <Tooltip title={`${time(r.dead_at)} 起跳过`}><Tag color="red">跳过中</Tag></Tooltip> : <Tag color="green">轮询中</Tag> },
                  ]} />
              </Space>,
          },
          {
            key: "dead", label: `当前跳过（${live?.dead ?? 0}）`,
            children: <Table rowKey="id" size="small" dataSource={dead?.items ?? []} loading={!dead}
              locale={{ emptyText: <Empty description="没有被跳过的记录" /> }}
              pagination={{ pageSize: 50, hideOnSinglePage: true }}
              footer={() => dead && dead.total > dead.items.length ? `仅显示最近 ${dead.items.length} 条，共 ${dead.total} 条` : null}
              columns={[
                { title: `${meta.unit} ID`, dataIndex: "id" },
                { title: "开始跳过", dataIndex: "dead_at", render: time },
              ]} />,
          },
        ]} />
      </Space>
    </Card>
  );
}
