"use client";

import { useState } from "react";
import { Select, Tag, Tooltip } from "antd";
import type { ColumnType } from "antd/es/table";
import type { OrderRecord } from "../api/order.api";

const videoTypes: Record<number, string> = {
  2: "地点",
  3: "购物",
  4: "小程序",
  13002: "短剧",
  13017: "游戏",
};

export const adLabels = { yes: "广告", no: "非广告", unknown: "未知" };

export interface VideoFilters {
  adFlag?: keyof typeof adLabels;
  anchorType?: number | "missing";
}

export function videoLabel(value: number | "missing" | null) {
  if (value == null || value === "missing") return "未返回标签";
  return videoTypes[value] ? `${videoTypes[value]} (${value})` : `类型 ${value}`;
}

export function buildVideoQuery({ adFlag, anchorType }: VideoFilters) {
  // 查询条件会合并到上一次请求中，清空筛选也要覆盖旧值。
  return {
    isAds: adFlag === "yes" ? true : adFlag === "no" ? false : undefined,
    adsUnknown: adFlag === "unknown" || undefined,
    videoType: typeof anchorType === "number" ? anchorType : undefined,
    videoTypeMissing: anchorType === "missing" || undefined,
  };
}

const typeOptions = [
  ...Object.keys(videoTypes).map(Number).map((value) => ({ value, label: videoLabel(value) })),
  { value: "missing" as const, label: videoLabel("missing") },
];
const adOptions = Object.entries(adLabels).map(([value, label]) => ({ value, label }));

export function VideoFilterFields({ value, onChange }: {
  value: VideoFilters;
  onChange: (patch: VideoFilters) => void;
}) {
  const [search, setSearch] = useState("");
  // 新的挂载类型在补充名称前也可以直接按编号筛选。
  const custom = /^\d+$/.test(search) && Number(search) <= 2147483647 ? Number(search) : value.anchorType;
  const options = typeof custom === "number" && !videoTypes[custom]
    ? [...typeOptions, { value: custom, label: videoLabel(custom) }]
    : typeOptions;
  return (
    <>
      <label className="order-field">
        <span className="order-field__label">视频标签</span>
        <Select
          className="manager-filter-input"
          allowClear
          aria-label="视频标签"
          placeholder="全部标签或输入编号"
          showSearch
          optionFilterProp="label"
          onSearch={setSearch}
          onOpenChange={(open) => { if (!open) setSearch(""); }}
          value={value.anchorType}
          options={options}
          onChange={(anchorType) => onChange({ anchorType })}
        />
      </label>
      <label className="order-field">
        <span className="order-field__label">是否广告</span>
        <Select
          className="manager-filter-input"
          allowClear
          aria-label="是否广告"
          placeholder="全部广告状态"
          value={value.adFlag}
          options={adOptions}
          onChange={(adFlag) => onChange({ adFlag })}
        />
      </label>
    </>
  );
}

export const videoMetadataColumn: ColumnType<OrderRecord> = {
  title: <Tooltip title="取自视频详情的挂载类型和广告标识，推荐流的投放状态可能不同">视频标签 / 广告</Tooltip>,
  key: "videoMetadata",
  width: 140,
  align: "center",
  render: (_, record) => (
    <div className="order-record-cell order-record-cell--center">
      <span className={record.videoType == null ? "order-record-cell__meta" : "order-record-cell__primary"}>
        {videoLabel(record.videoType)}
      </span>
      {record.isAds == null ? (
        <span className="order-record-cell__meta">广告未知</span>
      ) : (
        <Tag color={record.isAds ? "orange" : "default"}>{record.isAds ? adLabels.yes : adLabels.no}</Tag>
      )}
    </div>
  ),
};
