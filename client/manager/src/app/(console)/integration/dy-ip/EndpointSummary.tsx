import { useState } from "react";
import { Button, Card, Col, Drawer, Grid, Row, Segmented, Space, Statistic, Table, Tag, Tooltip, Typography } from "antd";
import { InfoCircleOutlined, RightOutlined } from "@ant-design/icons";
import type { DayStats } from "./api";
import { endpointRows, failureRows, percent, responseErrorCount, videoFallback, videoWeb } from "./endpoint-stats";
import { VideoFailures } from "./VideoFailures";
import styles from "./video-failures.module.css";

type SummaryProps = { day: DayStats; date: string; label: string };
type Mode = "all" | "web" | "api";
const format = (n: number) => n.toLocaleString("zh-CN");
const category = (type: string) => <Tag color={type === "响应异常" ? "red" : type === "请求失败" ? "orange" : "default"}>{type}</Tag>;
const scope = "按北京时间统计使用本组代理的实际业务请求。多次查询和降级分别计数，短链多次跳转只计一次，本地解析和缓存命中不计。";

export function EndpointSummary({ day, date, label }: SummaryProps) {
  const compact = Grid.useBreakpoint().xs;
  const [path, setPath] = useState("");
  const [mode, setMode] = useState<Mode>("all");
  const [showVideos, setShowVideos] = useState(false);
  const rows = endpointRows(day.endpoints);
  const total = rows.reduce((sum, row) => sum + row.requests, 0);
  const missing = (day.business_requests ?? 0) - total;
  const selected = rows.find((row) => row.path === path);
  const stats = mode === "all" ? selected : day.endpoints?.[mode === "web" ? videoWeb : videoFallback];
  const failed = stats ? stats.requests - stats.success : 0;
  const open = (endpoint: string) => { setMode("all"); setPath(endpoint); };

  return (
    <Card size="small" title={<Space><span>{label}接口统计</span><Tooltip title={scope}><InfoCircleOutlined /></Tooltip></Space>}
      extra={total > 0 && <Typography.Text type="secondary">共 {format(total)} 次请求</Typography.Text>}>
      {rows.length === 0 ? (
        <Typography.Text type="secondary">所选日期暂无接口统计。仅统计升级后使用 DY当前值 分组的请求。</Typography.Text>
      ) : (
        <Table rowKey="path" size="small" dataSource={rows} pagination={false} scroll={{ x: 840 }}
          style={{ fontVariantNumeric: "tabular-nums" }}
          onRow={(row) => ({ onClick: () => open(row.path), style: { cursor: "pointer" } })}
          columns={[
            { title: "接口", fixed: compact ? false : "left", width: compact ? 176 : 232, render: (_, row) => (
              <div>
                <Button type="link" size="small" style={{ padding: 0, fontWeight: 600 }}
                  onClick={(e) => { e.stopPropagation(); open(row.path); }}>{row.name}</Button>
                <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{row.path}</Typography.Text></div>
              </div>
            ) },
            { title: "请求总数", align: "right", dataIndex: "requests", render: format },
            { title: "成功", align: "right", render: (_, row) => <Typography.Text type="success">{format(row.success)}</Typography.Text> },
            { title: "成功率", align: "right", render: (_, row) => percent(row.success, row.requests) },
            { title: "失败", align: "right", render: (_, row) => format(row.requests - row.success) },
            { title: <Tooltip title="完整读取 HTTP 200 后，业务解析结果为 ERROR 的次数。包含在失败次数内。">其中响应异常 <InfoCircleOutlined /></Tooltip>,
              align: "right", render: (_, row) => <Typography.Text type={row.errors ? "danger" : undefined}>{format(row.errors)}</Typography.Text> },
            { title: "操作", width: 98, align: "center", render: (_, row) => (
              <Button type="link" size="small" aria-label={row.name + "统计"} onClick={(e) => { e.stopPropagation(); open(row.path); }}>查看统计</Button>
            ) },
          ]} />
      )}
      {total > 0 && missing > 0 && <Typography.Text type="secondary" style={{ display: "block", marginTop: 8 }}>另有 {format(missing)} 次请求未记录接口，未计入此表。</Typography.Text>}
      <Drawer title={selected?.name} width="min(660px, 100vw)" open={!!selected} push={false}
        onClose={() => { setShowVideos(false); setPath(""); }}>
        <Space direction="vertical" size={20} style={{ width: "100%", fontVariantNumeric: "tabular-nums" }}>
          <Typography.Text type="secondary">{date} · {path}</Typography.Text>
          {path === videoWeb && (
            <Segmented<Mode> aria-label="请求方式" value={mode} onChange={setMode} options={[
              { value: "all", label: "全部" }, { value: "web", label: "Web 分享页" }, { value: "api", label: "降级 API" },
            ]} />
          )}
          <Row gutter={[12, 12]}>
            <Col xs={12} sm={6}><Statistic title="请求总数" value={stats?.requests ?? 0} /></Col>
            <Col xs={12} sm={6}><Statistic title="成功" value={stats?.success ?? 0} /></Col>
            <Col xs={12} sm={6}><Statistic title="成功率" value={stats ? percent(stats.success, stats.requests) : "—"} /></Col>
            <Col xs={12} sm={6}><Statistic title="失败" value={failed} /></Col>
          </Row>
          {stats && failed > 0 && (
            <Space size={16} wrap>
              <Typography.Text strong>失败原因</Typography.Text>
              <Typography.Text type="secondary">其中响应异常 {format(responseErrorCount(stats))} 次</Typography.Text>
            </Space>
          )}
          <Table rowKey="code" size="small" pagination={false} dataSource={stats ? failureRows(stats) : []}
            scroll={{ x: compact ? 300 : 480 }} locale={{ emptyText: stats?.requests ? "所有请求均成功" : "该方式暂无请求" }}
            columns={[
              { title: "分类", responsive: ["sm"], width: 94, render: (_, row) => category(row.type) },
              { title: "原因", render: (_, row) => <>
                {compact && <div>{category(row.type)}</div>}
                {row.code === "NO_VIDEO_DETAIL" ? (
                  <Tooltip title="查看视频 ID 和该视频最近一次异常的完整响应">
                    <button type="button" className={styles.trigger} onClick={() => setShowVideos(true)}
                      aria-haspopup="dialog">{row.name}<RightOutlined /></button>
                  </Tooltip>
                ) : <Tooltip title={row.code}>{row.name}</Tooltip>}
              </> },
              { title: "次数", align: "right", dataIndex: "count", render: format, width: compact ? 64 : 90 },
              { title: compact ? "占比" : "占失败比例", align: "right", width: compact ? 76 : 104, render: (_, row) => percent(row.count, failed) },
            ]} />
          <Typography.Text type="secondary">{scope}</Typography.Text>
        </Space>
        <Drawer title="视频详情缺失或无效" open={showVideos && !!selected} onClose={() => setShowVideos(false)}
          width="min(1024px, 100vw)" destroyOnHidden styles={{ body: { padding: 0 } }}>
          <VideoFailures date={date} path={path} mode={mode} />
        </Drawer>
      </Drawer>
    </Card>
  );
}
