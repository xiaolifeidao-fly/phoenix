"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Button, Card, Col, DatePicker, Empty, Form, Grid, Input, InputNumber, Modal, Popconfirm, Row,
  Segmented, Select, Space, Statistic, Switch, Table, Tabs, Tag, Tooltip, Typography,
} from "antd";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { message } from "@/utils/notify";
import { EndpointSummary } from "./EndpointSummary";
import { InstanceAdmissions } from "./InstanceAdmissions";
import { failureNames } from "./endpoint-stats";
import { availabilityText, recentStats, unusedExpiry } from "./pool-stats";
import {
  dyIpApi, pauseReasons, proxyGroups, type ProxyGroup, type InstanceConfig,
  type InstanceView, type Overview, type ProxyView,
} from "./api";

const groupOptions = proxyGroups.map((value) => ({ value, label: value }));
const groupUsage: Record<ProxyGroup, string> = {
  DEFAULT: "设备注册、关注列表及其他业务",
  DY喜欢列表: "用户喜欢列表（App）",
  DY当前值: "视频详情（含 Web）、用户信息、视频和用户链接转换",
};
function groupTag(group: ProxyGroup) {
  return <Tooltip title={groupUsage[group]}><Tag color={group === "DY喜欢列表" ? "purple" : group === "DY当前值" ? "blue" : "default"}>{group}</Tag></Tooltip>;
}

const RETENTION_DAYS = 3;
const statsCalendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" });
const errorText = (e: unknown) => (e instanceof Error ? e.message : "请求失败");
const time = (ms: number) => (ms ? dayjs(ms).format("MM-DD HH:mm:ss") : "—");
const reason = (code: string) => (code ? pauseReasons[code] ?? code : "");
const duration = (s?: number) => s == null ? "—" : <span style={{ whiteSpace: "nowrap" }}>{Math.floor(s / 60)} 分 {s % 60} 秒</span>;
const comparisonHint = "只比较同组内连续 60 秒可优先分配的 IP。选择全部分组时，平均值按可比 IP 数加权，差值取各组内的最大值。";
const expiryHint = "本次入池后从未分配过的 IP 在自然过期时计 1 次。占比按已统计的自然过期次数计算，不含被剔除的 IP 和升级前缺少记录的 IP。";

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

function InstanceModal({ editing, initialGroup, availableGroups, defaultEndpoint, onClose, onSaved }: {
  editing: InstanceView | "new" | null; initialGroup: ProxyGroup; availableGroups: ProxyGroup[]; defaultEndpoint: boolean; onClose: () => void; onSaved: (name: string, group: ProxyGroup) => void;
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
      ? { group: initialGroup, interval_sec: 10, count: 10, timespan: 3, enabled: true }
      : { ...editing, akey: "", enabled: !editing.disabled });
  }, [editing, isNew, initialGroup, form]);
  async function submit(v: InstanceConfig & { enabled: boolean }) {
    if (saving) return;
    setSaving(true); setError("");
    try {
      const { enabled, ...rest } = v;
      await dyIpApi.saveInstance({ ...rest, endpoint: rest.endpoint ?? "", area: rest.area ?? "", remark: rest.remark ?? "", disabled: !enabled });
      onSaved(v.name, v.group);
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  }
  return (
    <Modal title={editing && editing !== "new" ? `编辑实例 ${editing.name}` : "新增实例"} open={!!editing}
      onCancel={() => !saving && onClose()} onOk={() => form.submit()} confirmLoading={saving} okText="保存" destroyOnHidden width={560}>
      <Form form={form} layout="vertical" requiredMark={false} scrollToFirstError onFinish={submit}
        onFinishFailed={({ errorFields }) => setError(errorFields[0]?.errors[0] || "请检查实例配置")}>
        <Form.Item name="group" label="代理分组" rules={[{ required: true, message: "请选择代理分组" }]}
          extra={isNew ? "该实例拉取的 IP 仅供所选分组使用。" : "改组后新拉取的 IP 进入新组，原有 IP 留在原组直至过期。"}>
          <Select options={availableGroups.map((value) => ({ value, label: value + " · " + groupUsage[value] }))} />
        </Form.Item>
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
          <Col span={8}><Form.Item name="interval_sec" label="拉取间隔（秒）" tooltip="本实例从上次请求结束起独立计时。共用 API 时请留意供应商限流。"><InputNumber min={1} max={3600} style={{ width: "100%" }} /></Form.Item></Col>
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
  const compact = Grid.useBreakpoint().xs;
  const [group, setGroup] = useState<ProxyGroup | "">("");
  const [selectedDate, setDate] = useState<Dayjs | null>(null);
  const today = dayjs(statsCalendar.format(new Date()));
  const date = selectedDate ?? today;
  const isToday = date.isSame(today, "day");
  const selectedDay = date.format("YYYY-MM-DD");
  const dateText = isToday ? "" : selectedDay;
  const [switching, setSwitching] = useState(false);
  const [editing, setEditing] = useState<InstanceView | "new" | null>(null);

  const getOverview = useCallback(() => dyIpApi.overview(dateText), [dateText]);
  const { data: totals, error: overviewError, loading, load: loadOverview } = usePanelData(getOverview);
  const { data: allProxies, error: proxyError, load: loadProxies } = usePanelData(dyIpApi.proxies);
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

  async function setGrouping(enabled: boolean) {
    if (switching) return;
    setSwitching(true);
    try {
      const saved = await dyIpApi.setGrouping(enabled);
      if (saved?.grouping_enabled !== enabled) throw new Error("服务未确认分组开关状态");
      message.success(enabled ? "已启用代理分组" : "已关闭代理分组，所有业务使用 DEFAULT");
    } catch (e) {
      message.error("更新代理分组开关失败，" + errorText(e));
    } finally {
      await loadOverview();
      setSwitching(false);
    }
  }

  const grouping = totals?.grouping_enabled;
  const switchReady = typeof grouping === "boolean" && !overviewError;
  const overview = group ? totals?.groups?.[group] : totals;
  const proxies = group ? allProxies?.filter((ip) => ip.group === group) : allProxies;
  const rows = group ? instances?.items.filter((item) => item.group === group) : instances?.items;
  const missing = proxyGroups.filter((g) => (grouping || g === "DEFAULT") && totals?.groups?.[g]?.pool.instances === 0);
  const availableOptions = groupOptions.filter(({ value }) => totals?.groups?.[value]);
  const availableGroups = availableOptions.map(({ value }) => value);
  const pool = overview?.pool;
  const day = overview?.day;
  const recent = recentStats(pool);
  const unused = unusedExpiry(overview?.date === selectedDay ? day : undefined);
  const businessRequests = day?.business_requests;
  const businessSuccess = day?.business_success;
  const businessRate = businessRequests && businessSuccess != null
    ? ((businessSuccess / businessRequests) * 100).toFixed(2) + "%"
    : "—";
  const checksEnabled = day?.probe_fail !== undefined;
  const pendingLabel = checksEnabled ? "待复检" : "可疑";
  const failures = Object.entries(day?.failures ?? {}).sort((a, b) => b[1] - a[1]);
  const unclassified = (day?.report_fail ?? 0) - failures.reduce((sum, [, count]) => sum + count, 0);
  const dayInst = useMemo(() => new Map((overview?.instances ?? []).map((s) => [s.name, s])), [overview]);
  const dayLabel = isToday ? "今日" : date.format("M月D日");

  return (
    <Card title={compact ? null : "DY 代理 IP 管理"} size={compact ? "small" : "default"} extra={<Space wrap>
      <DatePicker value={date} aria-label="统计日期（北京时间，近 3 天）" allowClear={false} showNow={false}
        onChange={(d) => { if (d) setDate(d.isSame(today, "day") ? null : d); }}
        disabledDate={(d) => d.isAfter(today, "day") || d.isBefore(today.subtract(RETENTION_DAYS - 1, "day"), "day")}
        presets={[{ label: "今天", value: today }, { label: "昨天", value: today.subtract(1, "day") }, { label: "前天", value: today.subtract(2, "day") }]} />
      <Button icon={<ReloadOutlined />} onClick={loadMain} loading={loading}>刷新</Button>
    </Space>}>
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        <Space wrap>
          <Typography.Text strong>启用代理分组</Typography.Text>
          <Switch aria-label="启用代理分组" checked={grouping === true} disabled={!switchReady || switching}
            loading={switching} onChange={setGrouping} />
          <Typography.Text type="secondary">
            {!switchReady ? "正在确认分组状态" : grouping
              ? "按业务分组，组内轮流分配可用 IP，缺货时不跨组。"
              : "所有业务使用 DEFAULT。各实例仍按配置拉取 IP，开启前请确认各组库存。"}
          </Typography.Text>
          {switchReady && !grouping && availableGroups.map((g) => {
            const ready = totals?.groups?.[g]?.pool;
            if (g === "DEFAULT" || !ready || (ready.instances && ready.valid)) return null;
            return <Tag key={g} color="orange">{g} {ready.instances ? "暂无有效 IP" : "暂无启用实例"}</Tag>;
          })}
        </Space>
        <Space wrap>
          {compact ? (
            <Select<ProxyGroup | ""> aria-label="代理分组" value={group} onChange={setGroup} style={{ minWidth: 160 }}
              options={[{ value: "", label: "全部分组" }, ...availableOptions]} disabled={!totals?.groups} />
          ) : (
            <Segmented<ProxyGroup | ""> aria-label="代理分组" value={group} onChange={setGroup}
              options={[{ value: "", label: "全部分组" }, ...availableOptions]} disabled={!totals?.groups} />
          )}
          <Typography.Text type="secondary">{group ? (grouping ? "" : "开启分组后适用业务为") + groupUsage[group] : "按分组查看实时库存和所选日期的统计"}</Typography.Text>
        </Space>
        {totals && typeof grouping !== "boolean" && <Alert type="warning" showIcon message="当前服务版本暂不支持分组开关，请先升级 blade-dy。" />}
        {missing.length > 0 && <Alert type="warning" showIcon
          message={missing.map((g) => g + " 暂无启用实例（" + (grouping ? groupUsage[g] : "全部业务") + "）").join("；")}
          description="请在实例管理中配置对应分组。该组库存用完后，请求将取不到代理 IP。" />}
        {overviewError && <Alert type="error" showIcon message={`统计概览加载失败：${overviewError}`} />}
        {instances && instances.items.length === 0 && (
          <Alert type="info" showIcon message={instances.config_fallback ? `尚未在管理端维护实例，当前使用部署配置中的 ${instances.config_fallback} 个实例。新增后以管理端为准。` : "尚未配置任何实例，请先在「实例管理」中新增。"} />
        )}

        <Row gutter={[16, 16]}>
          <Col xs={12} md={6}>
            <Statistic title="池内有效 IP" value={pool?.valid ?? 0} loading={!overview} />
          </Col>
          <Col xs={12} md={6}><Statistic title={checksEnabled ? "轮换中 / 其中待复检" : "轮换中 / 可疑"} value={pool?.active ?? 0} suffix={`/ ${pool?.suspect ?? 0}`} loading={!overview} /></Col>
          <Col xs={12} md={6}>
            <Statistic title="单 IP 本次入池分配次数" value={pool ? `${pool.use_min}–${pool.use_max}` : "—"} loading={!overview} />
            <Typography.Text type="secondary">轮换中平均 {pool?.use_avg ?? 0} 次</Typography.Text>
          </Col>
          <Col xs={12} md={6}>
            <Statistic title={<Tooltip title={comparisonHint}>近 60 秒单 IP 平均分配</Tooltip>}
              value={recent.average} suffix={recent.average === "—" ? null : "次"} loading={!overview} />
            <Typography.Text type="secondary">
              可比 IP {recent.count} 个 · 组内最大差值 {recent.gap}{recent.gap === "—" ? "" : " 次"}
            </Typography.Text>
          </Col>
          <Col xs={12} md={6}><Statistic title={`${dayLabel}分配次数`} value={day?.acquire ?? 0} loading={!overview} /><Typography.Text type={day?.miss ? "danger" : "secondary"}><Tooltip title="每次遍历本组未找到可用 IP 计 1 次。默认每 200 毫秒重试，最终成功也会保留之前的取空记录。">尝试取空 {(day?.miss ?? 0).toLocaleString()} 次</Tooltip></Typography.Text></Col>
          <Col xs={12} md={6}>
            <Statistic title={`${dayLabel}拉取 IP`} value={day?.fetched ?? 0} loading={!overview} />
            {day && <Typography.Text type="secondary">
              调用 {day.fetch_calls.toLocaleString()} 次 · 成功 {(day.fetch_calls - day.fetch_err).toLocaleString()} · 失败 {day.fetch_err.toLocaleString()}
            </Typography.Text>}
          </Col>
          <Col xs={12} md={6}><Statistic title={`${dayLabel}入池次数`} value={day?.admitted ?? 0} loading={!overview} /><Typography.Text type="secondary">过期 {day?.expired ?? 0} · 剔除 {day?.evicted ?? 0}</Typography.Text></Col>
          <Col xs={12} md={6}>
            <Statistic title={<Tooltip title={expiryHint}>{dayLabel}未使用即过期</Tooltip>} value={unused.count} loading={!overview} />
            <Typography.Text type="secondary">占比 {unused.rate} · 已统计过期 {unused.tracked?.toLocaleString() ?? "—"} 次</Typography.Text>
          </Col>
        </Row>
        {isToday && overview?.today && overview.date === today.format("YYYY-MM-DD") && (
          <Tooltip title="按实际使用的代理分组统计今日已完成的业务请求。查询返回 SUCCESS、短链转换成功或注册入库算成功。成功率为成功次数除以实际请求次数，包含请求超时，不含取空、拉取和复检。仅统计升级后的请求。">
            <Space size={24} wrap style={{ fontVariantNumeric: "tabular-nums" }}>
              <span>今日业务请求成功 <Typography.Text strong type="success">
                {businessSuccess == null ? "—" : `${businessSuccess.toLocaleString()} 次`}
              </Typography.Text></span>
              <span>业务成功率 <Typography.Text strong>{businessRate}</Typography.Text></span>
            </Space>
          </Tooltip>
        )}
        {pool && day && <Typography.Text type="secondary">
          生产节点：{pool.leader || "暂无活跃生产节点"} · 启用实例 {pool.instances} 个{" · "}
          <Tooltip title="按代理连通上报计数，收到非 407 响应且无传输错误即计 1 次，不代表上游业务成功。仅统计升级后的请求，不含供应商拉取和自动复检。">
            <Typography.Text type="success" style={{ whiteSpace: "nowrap" }}>
              {dayLabel}代理调用成功 {day.report_success == null ? "—" : `${day.report_success.toLocaleString()} 次`}
            </Typography.Text>
          </Tooltip>
          {" · "}请求失败上报 {day.report_fail.toLocaleString()} 次
          {checksEnabled ? ` · 复检通过 ${day.reinstated.toLocaleString()} 次 · 复检失败 ${day.probe_fail?.toLocaleString()} 次` : ` · 转可疑 ${day.suspect} 次`}
          {isToday ? " · 每 15 秒自动刷新" : " · 代理池、近 60 秒统计和实例配置为实时数据，日统计按所选日期及当时分组计算"}
        </Typography.Text>}

        {checksEnabled && !!day?.report_fail && (
          <Space size={[8, 6]} wrap>
            <Tooltip title="统计经网关发起请求时的失败和代理认证错误。供应商拉取失败、自动复检失败单独统计。">
              <Typography.Text type="secondary">请求失败原因</Typography.Text>
            </Tooltip>
            {failures.map(([code, count]) => (
              <Tag key={code}>{failureNames[code] ?? "其他失败"} {count.toLocaleString()}</Tag>
            ))}
            {unclassified > 0 && <Tag>未分类 {unclassified.toLocaleString()}</Tag>}
          </Space>
        )}

        {group === "DY当前值" && overview?.date === selectedDay && (
          <EndpointSummary key={overview.date} day={overview.day} date={overview.date} label={dayLabel} />
        )}

        {!group && totals?.groups && (
          <Table size="small" rowKey="value" pagination={false}
            dataSource={availableOptions.map(({ value }) => {
              const { pool, day, date } = totals.groups[value];
              return { value, pool, day, recent: recentStats(pool), unused: unusedExpiry(date === selectedDay ? day : undefined) };
            })}
            scroll={{ x: 1140 }} columns={[
              { title: "分组", fixed: "left", width: 120, dataIndex: "value", render: groupTag },
              { title: "启用实例", align: "right", dataIndex: ["pool", "instances"] },
              { title: "有效 IP", align: "right", dataIndex: ["pool", "valid"] },
              { title: pendingLabel + " IP", align: "right", dataIndex: ["pool", "suspect"] },
              { title: <Tooltip title={comparisonHint}>近 60 秒</Tooltip>, children: [
                { title: "可比 IP", align: "right", dataIndex: ["recent", "count"] },
                { title: "单 IP 平均分配", width: 120, align: "right", dataIndex: ["recent", "average"] },
                { title: "最大差值", align: "right", dataIndex: ["recent", "gap"] },
              ] },
              { title: dayLabel, children: [
                { title: "分配", align: "right", dataIndex: ["day", "acquire"] },
                { title: "尝试取空", align: "right", dataIndex: ["day", "miss"] },
                { title: "拉取", align: "right", dataIndex: ["day", "fetched"] },
                { title: "入池", align: "right", dataIndex: ["day", "admitted"] },
                { title: <Tooltip title={expiryHint}>未使用即过期 / 占比</Tooltip>, width: 170, align: "right",
                  render: (_, { unused }) => unused.count === "—" ? "—" : `${unused.count.toLocaleString()} / ${unused.rate}` },
              ] },
            ]} />
        )}
        {overview?.date === selectedDay && (
          <InstanceAdmissions instances={overview.instances ?? []} label={dayLabel} />
        )}
        <Card size="small" title={`${dayLabel}每小时分配次数`}>
          {overview ? <HourlyBars data={overview.hourly} /> : <Empty />}
        </Card>

        <Tabs defaultActiveKey="pool" items={[
          {
            key: "pool", label: proxies ? `当前代理池（${proxies.length}）` : "当前代理池",
            children: <Table<ProxyView> rowKey="addr" dataSource={proxies ?? []} size="small" scroll={{ x: 1520 }} pagination={{ pageSize: 50, hideOnSinglePage: true }}
              title={proxyError ? () => <Alert type="error" showIcon message={`代理池加载失败：${proxyError}`} /> : undefined}
              locale={{ emptyText: <Empty description="池内暂无 IP" /> }}
              columns={[
                { title: "IP", dataIndex: "addr", fixed: "left", width: 180 },
                { title: "分组", dataIndex: "group", width: 110, render: groupTag },
                { title: "状态", dataIndex: "state", width: 138, filters: [{ text: "轮换中", value: "active" }, { text: pendingLabel, value: "suspect" }], onFilter: (v, r) => r.state === v,
                  render: (s: string) => s === "active" ? <Tag color="green">轮换中</Tag> : <Tag color="orange">{checksEnabled ? "待复检 · 仍轮换" : "可疑"}</Tag> },
                { title: "实例", dataIndex: "inst", width: 145 },
                { title: "地区", dataIndex: "area", render: (a: string) => a || "—" },
                {
                  title: <Tooltip title="最近 60 秒内本次入池实际分配的次数，包括未满 60 秒的新 IP。">近 60 秒分配</Tooltip>,
                  dataIndex: "uses_60s", align: "right", width: 116, showSorterTooltip: { target: "sorter-icon" },
                  sorter: (a, b) => (a.uses_60s ?? -1) - (b.uses_60s ?? -1), render: (n?: number) => n ?? "—",
                },
                {
                  title: <Tooltip title="最近 60 秒内连续优先可用的时长。剩余不足 10 秒或被请求排除时重新计时，未满 60 秒不计入平均和差值。">近 60 秒可用</Tooltip>,
                  dataIndex: "available_60s", align: "right", width: 128,
                  filters: [{ text: "全程可比", value: true }, { text: "未纳入比较", value: false }],
                  onFilter: (value, ip) => (ip.available_60s != null && ip.comparable_60s === true) === value,
                  render: (_, ip) => ip.comparable_60s ? availabilityText(ip) : <Typography.Text type="secondary">{availabilityText(ip)}</Typography.Text>,
                },
                {
                  title: <Tooltip title="每次成功分配计 1 次。续期和复检恢复时保留，过期或剔除后重新入池从 0 开始。">本次入池分配次数</Tooltip>,
                  showSorterTooltip: { target: "sorter-icon" },
                  dataIndex: "uses", width: 148, align: "right", sorter: (a, b) => a.uses - b.uses,
                },
                { title: "连续失败", dataIndex: "fails", width: 80, align: "right", render: (n: number) => n ? <Typography.Text type="danger">{n}</Typography.Text> : 0 },
                { title: "入池时间", dataIndex: "fetched_at", width: 130, render: time },
                { title: "入池时长", dataIndex: "age_seconds", width: 100, align: "right", render: duration, sorter: (a, b) => (a.age_seconds ?? -1) - (b.age_seconds ?? -1) },
                { title: "剩余存活", dataIndex: "remaining", width: 100, align: "right", defaultSortOrder: "ascend", sorter: (a, b) => a.remaining - b.remaining, render: duration },
              ]} />,
          },
          {
            key: "instances", label: rows ? `实例管理（${rows.length}）` : "实例管理",
            children: <Space direction="vertical" style={{ width: "100%" }}>
              {instanceError && <Alert type="error" showIcon message={`实例列表刷新失败：${instanceError}`}
                action={<Button size="small" onClick={loadInstances} loading={instancesLoading}>重试</Button>} />}
              <Button type="primary" icon={<PlusOutlined />} disabled={!totals?.groups} onClick={() => setEditing("new")}>新增实例</Button>
              <Table<InstanceView> rowKey="name" size="small" dataSource={rows ?? []} scroll={{ x: 1400 }} pagination={false}
                loading={!instances && instancesLoading}
                locale={{ emptyText: <Empty description={instances ? "暂无实例" : "尚未取得实例列表"} /> }}
                columns={[
                  { title: "名称", dataIndex: "name", fixed: "left", width: 110 },
                  { title: "分组", dataIndex: "group", width: 115, render: groupTag },
                  { title: "状态", width: 150, render: (_, r) => r.disabled ? <Tag>已停用</Tag> : r.paused
                    ? <Tooltip title={`约 ${r.paused_sec} 秒后自动恢复`}><Tag color="red">暂停：{reason(r.paused)}</Tag></Tooltip> : <Tag color="green">运行</Tag> },
                  { title: "api / akey", width: 215, render: (_, r) => <span style={{ overflowWrap: "anywhere" }}>{r.api} · {r.akey_masked}</span> },
                  { title: "拉取设置", width: 155, render: (_, r) => <Tooltip title="每个实例独立计时，从本次请求结束起等待指定间隔。">间隔 {r.interval_sec}s · 每次 {r.count} 个</Tooltip> },
                  { title: "档位", dataIndex: "timespan", width: 60 },
                  { title: "地区", dataIndex: "area", render: (v: string) => v || "不限" },
                  { title: `${dayLabel}调用 / 拉取 / 失败`, render: (_, r) => {
                    if (!overview || overviewError) return "—";
                    const s = dayInst.get(r.name);
                    return s ? <div>{s.calls} / {s.fetched} / {s.errors ? <Typography.Text type="danger">{s.errors}</Typography.Text> : 0}
                      {!!s.rate_limited && <div><Tooltip title="仅统计升级后收到的站大爷 12002 响应，已计入失败次数。"><Typography.Text type="danger">其中限流 {s.rate_limited} 次</Typography.Text></Tooltip></div>}
                      {s.last_error && <div><Typography.Text type="secondary">最近失败：{reason(s.last_error)}</Typography.Text></div>}</div> : "0 / 0 / 0";
                  } },
                  { title: "备注", dataIndex: "remark", render: (v: string) => v || "—" },
                  { title: "操作", fixed: "right", width: 230, render: (_, r) => <Space size={6}>
                    <Button size="small" disabled={!totals?.groups || !r.group} onClick={() => setEditing(r)}>编辑</Button>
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
      <InstanceModal availableGroups={availableGroups} editing={editing} initialGroup={group || "DEFAULT"} defaultEndpoint={!!instances?.default_endpoint} onClose={() => setEditing(null)}
        onSaved={(name, savedGroup) => { setEditing(null); if (group) setGroup(savedGroup); message.success(`实例 ${name} 已保存`); loadMain(); }} />
    </Card>
  );
}
