"use client";

import { useState, type CSSProperties } from "react";
import { Select } from "antd";

// 抖音 anchor_info.type，存为 shop_property 的 video_type。与链接类型 type 和广告标识 is_ads 独立。
const videoTypes: Record<number, string> = {
  2: "地点/门店",
  3: "购物/同款",
  4: "小程序",
  11: "影视",
  15: "应用关联",
  10024: "预约/留资",
  10025: "咨询",
  13002: "短剧",
  13010: "本地生活",
  13017: "游戏",
  13046: "预告",
  13095: "好物清单",
};

type VideoTypeQuery = number | "missing";

export function videoLabel(value: VideoTypeQuery | null) {
  if (value == null || value === "missing") return "未返回类型";
  return videoTypes[value] ? `${videoTypes[value]} (${value})` : `类型 ${value}`;
}

function parseCode(text: string) {
  const code = Number(text);
  return /^\d+$/.test(text) && code <= 2147483647 ? code : undefined;
}

export function parseVideoTypes(value: string) {
  return value.split(",").map((text) => parseCode(text.trim()))
    .filter((code): code is number => code !== undefined);
}

const knownCodes = Object.keys(videoTypes).map(Number);
const missingOption = { value: "missing" as const, label: videoLabel("missing") };

type VideoTypeSelectProps = {
  single?: false;
  value: number[];
  onChange: (codes: number[]) => void;
  disabled?: boolean;
  style?: CSSProperties;
} | {
  single: true;
  value?: VideoTypeQuery;
  onChange: (code: VideoTypeQuery | undefined) => void;
};

export function VideoTypeSelect(props: VideoTypeSelectProps) {
  const [search, setSearch] = useState("");
  const custom = parseCode(search.trim());
  // 始终保留已选的自定义编号，搜索下一个编号时仍能正确回显。
  const codes = new Set(knownCodes);
  if (props.single) {
    if (typeof props.value === "number") codes.add(props.value);
  } else {
    props.value.forEach((code) => codes.add(code));
  }
  if (custom !== undefined) codes.add(custom);
  const options = Array.from(codes, (value) => ({ value, label: videoLabel(value) }));
  const common = {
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
        options={[...options, missingOption]}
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
