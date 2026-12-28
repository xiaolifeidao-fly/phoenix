"use client";

import { useState } from "react";
import { Alert, Button, Card, Form, Input, Radio, Select, Space } from "antd";
import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

const shareBody = { businessKey: "" };
const videoBody = { videoId: "" };
const endpoints = [
  { path: "user/convert", label: "分享链接转换", body: shareBody, hint: "在 businessKey 中填入抖音长链、短链或视频 ID。视频和图文每次都会查询详情，返回作者 uid 和 secuid，convertValue 为作者 secuid。主页链接直接返回 secuid。" },
  { path: "video?mode=convert", target: "/dy/video/convert", label: "视频分享链接转换（作品 ID）", body: shareBody, hint: "在 businessKey 中填入作品 ID 字符串、视频或图文长链、短链，或包含抖音短链的分享文案。convertValue 返回作品 ID，property 返回类型和链接，不查询视频详情。" },
  {
    path: "user/convert_uid", label: "主页 UID 转换", body: { businessKey: "", businessId: "" },
    hint: "在 businessKey 中填入抖音主页长链或短链，成功后返回 uid 和 secuid。如需查询账号资料，留空 businessKey，并在 businessId 中填入 secuid。",
  },
  { path: "user/info", label: "用户信息", body: { secuid: "" }, hint: "在 secuid 中填入抖音用户的 secuid。" },
  { path: "video?mode=web", target: "/dy/video/get", label: "视频详情（Web 优先）", body: videoBody, hint: "在 videoId 中填入字符串形式的视频 ID 或抖音视频长链。" },
  { path: "video?mode=api", target: "/dy/video/getByApi", label: "视频详情（仅 API）", body: videoBody, hint: "在 videoId 中填入字符串形式的视频 ID 或抖音视频长链。仅调用签名 API，不访问分享页。设备和代理 IP 由 blade-dy 提供。" },
  {
    path: "favorites/list", label: "喜欢列表", body: { uid: "", sec_uid: "", max_cursor: "0" },
    hint: "填写同一账号的 uid 和 sec_uid，均使用字符串。首页 max_cursor 填 0，翻页时填入上一次返回的 nextIndex，建议用字符串保留精度。",
  },
  { path: "following/list", label: "关注列表", body: { user_id: "", secuid: "", count: 20 }, hint: "user_id 和 secuid 均为字符串，至少填写一项；建议同时填写同一目标账号的 user_id 和 secuid。secuid 会作为上游 sec_user_id 发送，仅填写 user_id 时不会自动补查 secuid。count 范围为 1–100，可添加 offset、max_time、min_time 翻页。" },
];

// randomUUID is restricted to secure contexts; getRandomValues also works on HTTP LAN pages.
function newTraceID() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
}

export default function DyDebugPage() {
  const [endpoint, setEndpoint] = useState(endpoints[0]);
  const [degrade, setDegrade] = useState(false);
  const isWebVideo = endpoint.path === "video?mode=web";
  const [body, setBody] = useState(JSON.stringify(endpoints[0].body, null, 2));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState<number>();
  const [traceID, setTraceID] = useState("");

  function resetResult() {
    setResult("");
    setError("");
    setElapsed(undefined);
    setTraceID("");
  }

  async function run() {
    if (busy) return;
    resetResult();
    try {
      const parsed: unknown = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    } catch {
      setError("请求体必须是有效的 JSON 对象");
      return;
    }
    const requestTraceID = newTraceID();
    setTraceID(requestTraceID);
    const start = performance.now();
    setBusy(true);
    try {
      const response = await instance.post<ApiResponse<string>>("/integration/dy-debug/" + endpoint.path, body, {
        params: isWebVideo ? { degrade } : undefined,
        headers: { "Content-Type": "application/json", "X-Blade-Trace-ID": requestTraceID }, timeout: 80000,
      });
      const returnedTraceID: unknown = response.headers["x-blade-trace-id"];
      if (typeof returnedTraceID === "string" && /^[A-Za-z0-9_-]{16,96}$/.test(returnedTraceID)) setTraceID(returnedTraceID);
      setResult(unwrapApiResponse(response.data));
    } catch (e) {
      setError(e instanceof Error ? e.message : "请求失败");
    } finally {
      setElapsed(Math.round(performance.now() - start));
      setBusy(false);
    }
  }

  return <Space direction="vertical" size="middle" style={{ width: "100%" }}>
    <Card title="DY 接口调试">
      <Form layout="vertical" onFinish={run} disabled={busy}>
        <Form.Item label="接口" htmlFor="dy-debug-endpoint">
          <Select id="dy-debug-endpoint" value={endpoint.path} options={endpoints.map(item => ({
            value: item.path, label: item.label + " · POST /blade-dy" + (item.target ?? "/douyin/" + item.path),
          }))} onChange={path => {
            const next = endpoints.find(item => item.path === path);
            if (!next) return;
            setEndpoint(next);
            setDegrade(false);
            if (endpoint.body !== next.body) setBody(JSON.stringify(next.body, null, 2));
            resetResult();
          }} />
        </Form.Item>
        {isWebVideo && <Form.Item label="主动降级" extra={degrade
          ? "degrade=true · 跳过分享页，直接调用签名 API。"
          : "degrade=false · 优先访问分享页。遇到 H.265 或超过失败阈值时仍会自动降级。"}>
          <Radio.Group aria-label="主动降级" value={degrade} optionType="button" buttonStyle="solid"
            options={[{ label: "不降级", value: false }, { label: "降级", value: true }]}
            onChange={e => {
              setDegrade(e.target.value);
              resetResult();
            }} />
        </Form.Item>}
        <Form.Item label="请求体（JSON）" htmlFor="dy-debug-body" extra={endpoint.hint}>
          <Input.TextArea id="dy-debug-body" rows={6} spellCheck={false} value={body} onChange={e => {
            setBody(e.target.value);
            resetResult();
          }} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={busy} disabled={!body.trim()}>发送请求</Button>
      </Form>
    </Card>
    {(traceID || error || result) && <Card title="调用结果" extra={elapsed !== undefined && elapsed + " ms"}>
      {traceID && <div style={{ marginBottom: 12 }}>关联 ID（trace_id）：<code>{traceID}</code></div>}
      {error && <Alert type="error" showIcon message={error} />}
      {result && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{result}</pre>}
    </Card>}
  </Space>;
}
