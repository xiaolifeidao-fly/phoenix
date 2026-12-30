"use client";

import { RightOutlined } from "@ant-design/icons";
import { Button, Spin, Tooltip } from "antd";
import { formatReviewPassRate } from "@/components/review/ReviewTable";
import type { UidReview } from "../../api/uid-review.api";
import type { ManualOrderDetail } from "../../api/order-details.api";
import { canReview } from "../watchUidReviewList";

const states = {
  QUEUED: ["排队中", "var(--manager-warning)"],
  RUNNING: ["复审中", "var(--manager-blue)"],
  COMPLETED: ["已完成", "var(--manager-success)"],
  FAILED: ["已中断", "var(--manager-danger)"],
  NOT_STARTED: ["未发起", "var(--manager-text-faint)"],
};

export function UidReviewHeader({ multiDay }: { multiDay: boolean }) {
  return (
    <div className="manual-review-grid">
      {multiDay && <span>日期</span>}
      <span>复审进度</span>
      <Tooltip title="通过数 ÷（通过数 + 未通过数），点击查看当日复审明细">
        <span>复审通过率</span>
      </Tooltip>
    </div>
  );
}

interface Props {
  record: ManualOrderDetail;
  days: number;
  reviews?: UidReview[];
  onOpen: (date?: string) => void;
}

export function UidReviewCell({ record, days, reviews, onOpen }: Props) {
  const valid = canReview(record);
  if (valid && !reviews) return <Spin size="small" />;
  if (!reviews?.length) {
    return <Button size="small" type="primary" ghost disabled={!valid} onClick={() => onOpen()}>复审</Button>;
  }
  return (
    <>
      {reviews.map(review => {
        const [label, color] = states[review.status];
        return (
          <button
            type="button"
            className="manual-review-grid"
            key={review.date}
            aria-label={`查看用户 #${review.userId} UID ${review.uid} ${review.date} 复审明细`}
            onClick={() => onOpen(review.date)}
          >
            {days > 1 && <span title={review.date}>{review.date.slice(5)}</span>}
            <span style={{ color }}>
              {review.status === "RUNNING" && review.total === 0 ? "准备中" : label}
              {review.total > 0 && <span className="manual-review-count">{review.processed} / {review.total}</span>}
            </span>
            <span>{formatReviewPassRate(review)} <RightOutlined /></span>
          </button>
        );
      })}
      {reviews.length < days && (
        <Button type="link" size="small" style={{ paddingInline: 0 }} onClick={() => onOpen()}>
          复审其他日期
        </Button>
      )}
    </>
  );
}
