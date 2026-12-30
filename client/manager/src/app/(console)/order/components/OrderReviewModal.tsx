"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Col, Flex, Modal, Progress, Row, Spin, Statistic, Tag, Typography } from "antd";
import type { OrderReview } from "../api/order.api";
import { watchOrderReview } from "../hooks/watchOrderReview";
import { OrderReviewBreakdown } from "./OrderReviewBreakdown";

const statusLabels = {
  NOT_STARTED: "未开始",
  QUEUED: "排队中",
  RUNNING: "复审中",
  COMPLETED: "复审完成",
  FAILED: "复审失败",
};

interface OrderReviewModalProps {
  orderId: number;
  onClose: () => void;
}

export function OrderReviewModal({ orderId, onClose }: OrderReviewModalProps) {
  const [review, setReview] = useState<OrderReview | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => watchOrderReview(orderId, setReview, setError), [orderId, revision]);

  const failed = review?.status === "FAILED";
  const active = review?.status === "QUEUED" || review?.status === "RUNNING";
  const percent = review?.total ? Math.floor(review.processed * 100 / review.total) : 0;

  return (
    <Modal
      open
      width={920}
      centered
      styles={{ body: { maxHeight: "calc(100vh - 160px)", overflowY: "auto" } }}
      maskClosable={false}
      title={`订单复审 · #${orderId}`}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      <Flex vertical gap={12} style={{ marginTop: 12 }}>
        {!review && !error && (
          <Flex align="center" gap={10}>
            <Spin size="small" />
            正在查询复审记录，未复审的订单将自动开始复审…
          </Flex>
        )}
        {review && (
          <>
            <div aria-live="polite">
              <Flex align="center" justify="space-between">
                <Tag color={failed ? "error" : active ? "processing" : "success"}>
                  {statusLabels[review.status]}
                </Tag>
                <Typography.Text className="order-num">
                  已处理 {review.processed.toLocaleString()} / {review.total.toLocaleString()} 条
                </Typography.Text>
              </Flex>
              {review.total > 0 && (
                <Progress percent={percent} status={failed ? "exception" : active ? "active" : "success"} />
              )}
            </div>
            <Row gutter={12}>
              <Col span={8}>
                <Statistic title="通过" value={review.passed} valueStyle={{ color: "var(--manager-success)" }} />
              </Col>
              <Col span={8}>
                <Statistic title="未通过" value={review.rejected} valueStyle={{ color: "var(--manager-danger)" }} />
              </Col>
              <Col span={8}>
                <Statistic title="无法判定" value={review.inconclusive} />
              </Col>
            </Row>
            {review.message && (
              <Alert type={failed ? "error" : "info"} showIcon message={review.message} />
            )}
            <OrderReviewBreakdown review={review} />
            {review.inconclusive > 0 && (
              <Typography.Text type="secondary">
                账号私密、封禁、未授权或采集异常等情况计入无法判定。
              </Typography.Text>
            )}
          </>
        )}
        {error && (
          <Alert
            type="warning"
            showIcon
            message={error}
            action={
              <Button
                size="small"
                onClick={() => {
                  setError("");
                  setRevision((value) => value + 1);
                }}
              >
                重试
              </Button>
            }
          />
        )}
        <Typography.Text type="secondary">
          每个订单只能复审一次，仅核对已提交的做单明细，不影响订单状态和积分。
          {active && "关闭后复审继续，再次点击「订单复审」可查看结果。"}
        </Typography.Text>
      </Flex>
    </Modal>
  );
}
