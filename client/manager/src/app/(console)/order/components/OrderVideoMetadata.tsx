"use client";

import { videoLabel, type VideoTypeLabels } from "@/components/VideoTypeSelect";
import { Select, Tag, Tooltip } from "antd";
import type { ColumnType } from "antd/es/table";
import type { OrderRecord } from "../api/order.api";

export const adLabels = { yes: "广告", no: "非广告", unknown: "未知" };

export interface VideoFilters {
  adFlag?: keyof typeof adLabels;
  anchorType?: number | "missing";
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

const adOptions = Object.entries(adLabels).map(([value, label]) => ({ value, label }));

export function AdFilterField({ value, onChange }: {
  value: VideoFilters;
  onChange: (patch: VideoFilters) => void;
}) {
  return (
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
  );
}

export function VideoTypeTag({ value, labels }: { value: OrderRecord["videoType"]; labels: VideoTypeLabels }) {
  const text = videoLabel(value, labels);
  if (value == null) return <span className="order-record-cell__meta">{text}</span>;
  return (
    <Tag color="cyan" style={{ width: "fit-content", marginInlineEnd: 0, fontWeight: 600 }}>
      {text}
    </Tag>
  );
}

export const adStatusColumn: ColumnType<OrderRecord> = {
  title: <Tooltip title="取自视频详情的广告标识，推荐流的投放状态可能不同">是否广告</Tooltip>,
  key: "adStatus",
  width: 104,
  align: "center",
  render: (_, record) => record.isAds == null ? (
    <span className="order-record-cell__meta">广告未知</span>
  ) : (
    <Tag style={{ marginInlineEnd: 0 }} color={record.isAds ? "orange" : "default"}>
      {record.isAds ? adLabels.yes : adLabels.no}
    </Tag>
  ),
};
