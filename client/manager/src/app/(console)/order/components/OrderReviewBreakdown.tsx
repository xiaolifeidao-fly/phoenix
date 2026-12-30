"use client";

import { useCallback, useState } from "react";
import { ArrowLeftOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { Button, Flex, Select, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType, ColumnType } from "antd/es/table";
import { formatReviewPassRate, reviewPageSize, ReviewTable } from "@/components/review/ReviewTable";
import {
  fetchOrderReviewDetails,
  fetchOrderReviewUsers,
  type OrderReview,
  type OrderReviewDetail,
  type OrderReviewResult,
  type OrderReviewUser,
} from "../api/order.api";

const { Text } = Typography;
const resultColors = { PASSED: "success", REJECTED: "error", INCONCLUSIVE: "warning", PENDING: "default" };

type ReviewSelection = {
  user: OrderReviewUser;
  initialResult?: "PASSED" | "REJECTED";
};

export function OrderReviewBreakdown({ review }: { review: OrderReview }) {
  const { orderId, status } = review;
  const [selection, setSelection] = useState<ReviewSelection>();
  const [usersPage, setUsersPage] = useState(1);
  const loadUsers = useCallback(
    (signal: AbortSignal) => fetchOrderReviewUsers({ orderId, page: usersPage, pageSize: reviewPageSize }, signal),
    [orderId, usersPage],
  );

  if (selection) {
    return <ReviewUserDetails review={review} {...selection} onBack={() => setSelection(undefined)} />;
  }

  function resultColumn(result: "PASSED" | "REJECTED"): ColumnType<OrderReviewUser> {
    const passed = result === "PASSED";
    const title = passed ? "通过" : "未通过";
    return {
      title,
      dataIndex: passed ? "passed" : "rejected",
      align: "right",
      render: (count: number, row) => count === 0 ? 0 : (
        <Button
          type="link"
          size="small"
          aria-label={`查看用户 #${row.userId} 复审${title}的 ${count} 条 UID 明细`}
          style={{
            paddingInline: 0,
            color: passed ? "var(--manager-success)" : "var(--manager-danger)",
            textDecoration: "underline",
            textUnderlineOffset: 3,
          }}
          onClick={() => setSelection({ user: row, initialResult: result })}
        >
          {count}
        </Button>
      ),
    };
  }

  const pendingLabel = status === "FAILED" ? "未处理" : "待处理";
  const columns: ColumnsType<OrderReviewUser> = [
    {
      title: "做单用户", dataIndex: "username", width: 200,
      render: (username, row) => (
        <Button
          type="link"
          size="small"
          style={{ maxWidth: "100%", paddingInline: 0 }}
          onClick={() => setSelection({ user: row })}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }} title={username}>
            {username || "用户"} #{row.userId}
          </span>
        </Button>
      ),
    },
    {
      title: "已处理 / 总数", key: "progress", align: "right", width: 135,
      render: (_, row) => <span className="order-num">{row.processed} / {row.total}</span>,
    },
    {
      title: (
        <Tooltip title="通过数 ÷（通过数 + 未通过数），不计入无法判定和待处理的明细">
          <span>复审通过率 <QuestionCircleOutlined /></span>
        </Tooltip>
      ),
      key: "passRate", align: "right", width: 128,
      render: (_, row) => <span className="order-num">{formatReviewPassRate(row)}</span>,
    },
    resultColumn("PASSED"),
    resultColumn("REJECTED"),
    { title: "无法判定", dataIndex: "inconclusive", align: "right" },
    {
      title: pendingLabel, key: "pending", align: "right",
      render: (_, row) => row.total - row.processed,
    },
  ];
  const active = status === "RUNNING" || status === "QUEUED";
  return (
    <>
      <Flex align="center" gap={12} wrap>
        <Text strong>做单用户汇总</Text>
        <Text type="secondary">点击用户名查看全部 UID，点击通过或未通过的数量查看对应明细</Text>
      </Flex>
      <ReviewTable
        key={`users-${usersPage}`}
        review={review}
        load={loadUsers}
        page={usersPage}
        onPageChange={setUsersPage}
        columns={columns}
        rowKey="userId"
        unit="人"
        empty={active ? "正在准备复审明细" : review.total > 0 ? "该订单仅保留复审汇总，暂无用户和 UID 明细" : "暂无做单记录"}
      />
    </>
  );
}

function ReviewUserDetails({ review, user, initialResult, onBack }: ReviewSelection & {
  review: OrderReview;
  onBack: () => void;
}) {
  const { orderId, status } = review;
  const [detailsPage, setDetailsPage] = useState(1);
  const [result, setResult] = useState<OrderReviewResult | undefined>(initialResult);
  const loadDetails = useCallback(
    (signal: AbortSignal) => fetchOrderReviewDetails(
      { orderId, userId: user.userId, page: detailsPage, pageSize: reviewPageSize, result }, signal,
    ),
    [orderId, user.userId, detailsPage, result],
  );
  const pendingLabel = status === "FAILED" ? "未处理" : "待处理";
  const labels = { PASSED: "通过", REJECTED: "未通过", INCONCLUSIVE: "无法判定", PENDING: pendingLabel };
  const columns: ColumnsType<OrderReviewDetail> = [
    {
      title: "UID", dataIndex: "uid", width: 245,
      render: (uid: string) => (
        <Text
          style={{ maxWidth: "100%" }}
          ellipsis={{ tooltip: uid }}
          copyable={uid ? { text: uid, tooltips: ["复制 UID", "已复制"] } : false}
        >
          {uid || "—"}
        </Text>
      ),
    },
    {
      title: "复审结果", dataIndex: "result", width: 110,
      render: (value: OrderReviewResult) => <Tag color={resultColors[value]}>{labels[value] ?? value}</Tag>,
    },
    {
      title: "原因", dataIndex: "reason",
      render: (reason, row) => reason || (row.result === "PENDING" && status === "FAILED" ? "复审中断，未处理" : "—"),
    },
  ];
  return (
    <>
      <Flex align="center" gap={12} wrap>
        <Button size="small" icon={<ArrowLeftOutlined />} onClick={onBack}>
          返回用户汇总
        </Button>
        <Text strong>{user.username || "用户"} #{user.userId}</Text>
        <Select<OrderReviewResult | "ALL">
          aria-label="筛选复审结果"
          style={{ marginInlineStart: "auto", width: 132 }}
          value={result ?? "ALL"}
          options={[
            { value: "ALL", label: "全部结果" },
            ...Object.entries(labels).map(([value, label]) => ({ value: value as OrderReviewResult, label })),
          ]}
          onChange={value => {
            setDetailsPage(1);
            setResult(value === "ALL" ? undefined : value);
          }}
        />
      </Flex>
      <ReviewTable
        key={`${user.userId}-${result}-${detailsPage}`}
        review={review}
        load={loadDetails}
        page={detailsPage}
        onPageChange={setDetailsPage}
        columns={columns}
        rowKey="recordId"
        unit="条"
        empty={result ? "该用户暂无符合条件的复审明细" : "该用户暂无复审明细"}
      />
    </>
  );
}
