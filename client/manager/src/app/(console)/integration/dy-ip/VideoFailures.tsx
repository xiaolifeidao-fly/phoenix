import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Checkbox, Empty, Segmented, Skeleton, Typography } from "antd";
import { CheckOutlined, CopyOutlined, ReloadOutlined, RightOutlined } from "@ant-design/icons";
import { dyIpApi, type VideoFailure } from "./api";
import { failureSource, failureTime, formatVideoResponse, matchesVideoFailure, videoFallback } from "./endpoint-stats";
import styles from "./video-failures.module.css";

type Scope = { date: string; path: string; mode: "all" | "web" | "api" };
const errorText = (e: unknown) => e instanceof Error ? e.message : "请求失败，请重试";

function ResponseView({ item, refresh }: { item: VideoFailure; refresh: () => void }) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState("");
  const [original, setOriginal] = useState(false);
  const pretty = useMemo(() => formatVideoResponse(raw), [raw]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    dyIpApi.videoResponse(item.id, signal).then(data => {
      if (data.id !== item.id || typeof data.response !== "string") throw new Error("响应与记录不匹配，请刷新列表");
      if (!signal.aborted) setRaw(data.response);
    }).catch(e => { if (!signal.aborted) setError(errorText(e)); });
    return () => controller.abort();
  }, [item.id]);

  return <section className={styles.viewer} aria-label="视频响应">
    <header>
      <div className={styles.id}>
        <span>视频 ID</span>
        <Typography.Text strong copyable={{ text: item.video_id, format: "text/plain", tooltips: ["复制视频 ID", "已复制"] }}>
          {item.video_id}
        </Typography.Text>
      </div>
      <div className={styles.meta}>
        <span>{failureTime(item.occurred_at)}</span>
        <span>{item.endpoint === videoFallback ? "/dy/video/get · 降级 API" : item.endpoint}</span>
        <span>HTTP {item.http_status}</span>
        <span>{item.body_bytes.toLocaleString("zh-CN")} B</span>
      </div>
    </header>
    <div className={styles.tools}>
      <strong>上游响应</strong>
      {raw && pretty !== raw && <Segmented aria-label="响应显示方式" value={original ? "原文" : "格式化"}
        options={["格式化", "原文"]} onChange={value => setOriginal(value === "原文")} />}
      {raw && <Typography.Text className={styles.copy} copyable={{
        text: raw, format: "text/plain", tooltips: ["复制原文", "已复制"],
        icon: [<span key="copy"><CopyOutlined /> 复制原文</span>, <span key="done"><CheckOutlined /> 已复制</span>],
      }} />}
    </div>
    {error ? <Alert type="warning" message={error} showIcon action={<Button onClick={refresh}>刷新列表</Button>} />
      : raw ? <pre className={styles.response} tabIndex={0}>{original ? raw : pretty}</pre>
      : <Skeleton active title={false} paragraph={{ rows: 5 }} />}
  </section>;
}

export function VideoFailures({ date, path, mode }: Scope) {
  const [items, setItems] = useState<VideoFailure[]>([]);
  const [selected, setSelected] = useState("");
  const [scoped, setScoped] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(v => v + 1);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    dyIpApi.videoFailures(signal).then(data => {
      if (!signal.aborted) {
        setItems(data.items);
        setSelected("");
      }
    }).catch(e => { if (!signal.aborted) setError(errorText(e)); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  const matches = items.filter(item => matchesVideoFailure(item, date, path, mode));
  const visible = scoped ? matches : items;
  const active = visible.find(item => item.id === selected) ?? visible[0];

  return <div className={styles.panel}>
    <div className={styles.toolbar}>
      <span>所有接口按视频 ID 去重，保留最近 50 条 · 北京时间</span>
      <Button icon={<ReloadOutlined />} loading={loading} onClick={refresh}>刷新</Button>
    </div>
    {loading ? <div className={styles.notice}><Skeleton active paragraph={{ rows: 6 }} /></div>
      : error ? <div className={styles.notice}><Alert type="error" message={error} showIcon /></div>
      : !items.length ? <Empty description="暂无异常记录，下次出现该异常时会在这里显示。" />
      : <div className={styles.content}>
        <div className={styles.sidebar}>
          <Checkbox className={styles.filter} checked={scoped} onChange={event => {
            setScoped(event.target.checked);
            setSelected("");
          }}>仅当前接口 · {date.slice(5)}（{matches.length}）</Checkbox>
          <div className={styles.list} role="group" aria-label="最近异常视频">
            {visible.map(item => <button key={item.id} type="button" className={styles.row}
              aria-pressed={active.id === item.id} onClick={() => setSelected(item.id)}>
              <span className={styles.video}>{item.video_id}</span>
              <span className={styles.subtitle}>{failureTime(item.occurred_at).slice(5)} · {failureSource(item.endpoint)}</span>
              {active.id === item.id && <RightOutlined className={styles.arrow} />}
            </button>)}
          </div>
        </div>
        {active ? <ResponseView key={active.id} item={active} refresh={refresh} />
          : <Empty description="各视频的最新异常中，没有符合当前接口和日期的记录。">
            <Button onClick={() => setScoped(false)}>查看全部记录</Button>
          </Empty>}
      </div>}
  </div>;
}
