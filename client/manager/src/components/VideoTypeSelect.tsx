"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Button, Select } from "antd";
import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

type VideoTypeOption = { value: number; label: string };
export type VideoTypeLabels = ReadonlyMap<number, string>;
export type VideoTypes = ReturnType<typeof useVideoTypes>;

// 每个页面只加载一份，供下拉、策略摘要和整张订单表共用。
export function useVideoTypes(active = true) {
  const [labels, setLabels] = useState<VideoTypeLabels>(new Map());
  const [status, setStatus] = useState<"ready" | "loading" | "failed">("ready");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStatus("loading");
    instance.get<ApiResponse<VideoTypeOption[]>>("/video-types", { signal })
      .then(({ data }) => {
        if (signal.aborted) return;
        const options = unwrapApiResponse(data);
        if (!Array.isArray(options) || !options.length) throw new Error("视频类型列表为空");
        setLabels(new Map(options.map(({ value, label }) => [value, label])));
        setStatus("ready");
      })
      .catch(() => {
        if (!signal.aborted) setStatus("failed");
      });
    return () => controller.abort();
  }, [active, attempt]);

  return { labels, status, retry: () => setAttempt((n) => n + 1) };
}

type VideoTypeQuery = number | "missing";

export function videoLabel(value: VideoTypeQuery | null, labels: VideoTypeLabels) {
  if (value == null || value === "missing") return "未返回类型";
  const name = labels.get(value);
  return name ? `${name} (${value})` : `类型 ${value}`;
}

function parseCode(text: string) {
  const code = Number(text);
  return /^\d+$/.test(text) && code <= 2147483647 ? code : undefined;
}

export function parseVideoTypes(value: string) {
  return value.split(",").map((text) => parseCode(text.trim()))
    .filter((code): code is number => code !== undefined);
}

type VideoTypeSelectProps = { types: VideoTypes } & ({
  single?: false;
  value: number[];
  onChange: (codes: number[]) => void;
  disabled?: boolean;
  style?: CSSProperties;
} | {
  single: true;
  value?: VideoTypeQuery;
  onChange: (code: VideoTypeQuery | undefined) => void;
});

export function VideoTypeSelect(props: VideoTypeSelectProps) {
  const { labels, status, retry } = props.types;
  const [search, setSearch] = useState("");
  const custom = parseCode(search.trim());
  // 始终保留已选的自定义编号，搜索下一个编号时仍能正确回显。
  const codes = new Set(labels.keys());
  if (props.single) {
    if (typeof props.value === "number") codes.add(props.value);
  } else {
    props.value.forEach((code) => codes.add(code));
  }
  if (custom !== undefined) codes.add(custom);
  const options = Array.from(codes, (value) => ({ value, label: videoLabel(value, labels) }));
  const common = {
    loading: status === "loading",
    status: status === "failed" ? "warning" as const : undefined,
    popupRender: status === "failed" ? (menu: React.ReactNode) => (
      <>
        <Button block type="link" size="small" onMouseDown={(event) => event.preventDefault()} onClick={retry}>
          视频类型加载失败，点击重试
        </Button>
        {menu}
      </>
    ) : undefined,
    allowClear: true,
    showSearch: true,
    optionFilterProp: "label",
    onSearch: setSearch,
    onOpenChange: (open: boolean) => { if (!open) setSearch(""); },
    onSelect: () => setSearch(""),
    popupMatchSelectWidth: props.single ? 224 : true,
    virtual: false,
    listHeight: 416,
  };

  if (props.single) {
    return (
      <Select<VideoTypeQuery | undefined>
        {...common}
        className="manager-filter-input"
        aria-label="视频类型"
        placeholder="全部视频类型"
        value={props.value}
        options={[...options, { value: "missing", label: videoLabel("missing", labels) }]}
        onChange={props.onChange}
      />
    );
  }
  return (
    <Select<number[]>
      {...common}
      mode="multiple"
      aria-label="拦截的视频类型"
      placeholder="选择视频类型或输入编号"
      style={props.style}
      disabled={props.disabled}
      value={props.value}
      options={options}
      onChange={props.onChange}
    />
  );
}
