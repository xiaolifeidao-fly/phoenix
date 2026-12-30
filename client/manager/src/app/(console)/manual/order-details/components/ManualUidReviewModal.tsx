"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import { DownloadOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { Alert, Button, DatePicker, Flex, Modal, Progress, Select, Tabs, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { formatReviewPassRate, reviewPageSize, ReviewTable } from "@/components/review/ReviewTable";
import { ORDER_MANUAL_STATUS_LABELS, type OrderReviewResult } from "../../../order/api/order.api";
import type { ManualOrderDetail } from "../../api/order-details.api";
import { fetchUidReviewDetails, type UidReview, type UidReviewDetail, type UidReviewKey } from "../../api/uid-review.api";
import { watchUidReview } from "../watchUidReview";
import { formatReviewElapsed, watchReviewElapsed } from "../reviewElapsed";
import { exportUidReview } from "../exportUidReview";
import { reviewResultLabels, reviewStatusLabels } from "../reviewLabels";
import { ReviewFavorites, VideoId } from "./ReviewFavorites";

const { Text } = Typography;
const resultColors = { PASSED: "success", REJECTED: "error", INCONCLUSIVE: "warning", PENDING: "default" };

interface ModalProps {
  record: ManualOrderDetail;
  startDate: string;
  endDate: string;
  initialDate?: string;
  onSubmitSettled: () => void;
  onClose: () => void;
}

export function ManualUidReviewModal({ record, startDate, endDate, initialDate, onSubmitSettled, onClose }: ModalProps) {
  const [date, setDate] = useState(
    startDate === endDate ? startDate : initialDate && initialDate >= startDate && initialDate <= endDate ? initialDate : "",
  );
  return (
    <Modal
      open
      centered
      width={1024}
      maskClosable={false}
      title="做单复审"
      onCancel={onClose}
      styles={{ body: { maxHeight: "calc(100vh - 160px)", overflowY: "auto" } }}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      <Flex vertical gap={14} style={{ marginTop: 12 }}>
        <Flex align="center" wrap gap={16}>
          <Text strong>{record.username || "用户"} #{record.userId}</Text>
          <Text copyable={{ text: record.uid }}>UID {record.uid}</Text>
          <Flex align="center" gap={8} style={{ marginInlineStart: "auto" }}>
            <Text>做单日期</Text>
            {startDate === endDate ? <Text strong>{startDate}</Text> : (
              <DatePicker
                aria-label="复审做单日期"
                placeholder="选择一天"
                allowClear={false}
                defaultPickerValue={dayjs(date || startDate)}
                minDate={dayjs(startDate)}
                maxDate={dayjs(endDate)}
                value={date ? dayjs(date) : null}
                onChange={value => setDate(value?.format("YYYY-MM-DD") ?? "")}
              />
            )}
          </Flex>
        </Flex>
        <Text type="secondary">
          同一用户和 UID 每个做单日只能复审一次。按任务创建日期（北京时间）归属，覆盖全部人工商品，仅包含发起时已提交的任务。复审不影响原审核状态和积分。
        </Text>
        {date ? (
          <DailyReview
            key={date}
            username={record.username}
            userId={String(record.userId)}
            uid={record.uid}
            date={date}
            onSubmitSettled={onSubmitSettled}
          />
        ) : (
          <Alert type="info" showIcon message={`请在 ${startDate} 至 ${endDate} 中选择一天，先查询该日的复审记录。`} />
        )}
      </Flex>
    </Modal>
  );
}

function DailyReview({ userId, uid, date, username, onSubmitSettled }: UidReviewKey & {
  username: string;
  onSubmitSettled: () => void;
}) {
  const session = useRef<ReturnType<typeof watchUidReview>>();
  const [review, setReview] = useState<UidReview>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"refresh" | "start">();
  useEffect(() => {
    const current = watchUidReview({ userId, uid, date }, next => {
      setReview(next);
      setError("");
    }, setError);
    session.current = current;
    return current.close;
  }, [userId, uid, date]);

  async function request(action: "refresh" | "start") {
    setPending(action);
    setError("");
    await session.current?.[action]();
    // 提交尚未返回就关闭弹窗时，列表第一次刷新可能早于任务落库。
    if (action === "start") onSubmitSettled();
    setPending(undefined);
  }

  const active = review?.status === "QUEUED" || review?.status === "RUNNING";
  const failed = review?.status === "FAILED";
  const started = review && review.status !== "NOT_STARTED";
  return (
    <>
      {error && (
        <Alert
          showIcon
          type="warning"
          message={error}
          action={<Button size="small" onClick={() => void request("refresh")}>重新查询</Button>}
        />
      )}
      {!started && !error && (pending || !review) && (
        <div role="status">
          {pending === "start" ? "正在提交复审请求，可关闭弹窗，稍后在做单明细查看进度。" : "正在查询复审记录…"}
        </div>
      )}
      {review?.status === "NOT_STARTED" && !error && !pending && (
        <Flex align="center" gap={14} wrap>
          <Text role="status">{review.message || "该日尚未发起复审。"}</Text>
          <Button type="primary" onClick={() => void request("start")}>确认执行</Button>
        </Flex>
      )}
      {started && review.total === 0 && (
        <Flex role="status" align="center" gap={10} wrap>
          <Tag color={failed ? "error" : "processing"}>
            {review.status === "RUNNING" ? "准备中" : reviewStatusLabels[review.status]}
          </Tag>
          <ReviewElapsed active={active} elapsedMillis={review.elapsedMillis} />
          {review.message ? <Text>{review.message}</Text> : review.status === "RUNNING" && (
            <Text>正在查询当天的做单记录并生成快照。</Text>
          )}
          {active && <Text type="secondary">可关闭弹窗，稍后在做单明细查看进度。</Text>}
        </Flex>
      )}
      {started && review.total > 0 && (
        <>
          {review.message && (
            <Alert
              role={failed ? "alert" : "status"}
              type={failed ? "error" : "info"}
              showIcon
              message={<Text strong className="order-num">{review.message}</Text>}
            />
          )}
          <div aria-live="polite">
            <Flex align="center" gap={10} wrap>
              <Tag color={failed ? "error" : active ? "processing" : "success"}>{reviewStatusLabels[review.status]}</Tag>
              <Text className="order-num">已处理任务 {review.processed} / {review.total} 条</Text>
              <ReviewElapsed active={active} elapsedMillis={review.elapsedMillis} />
              <Tooltip title="通过数 ÷（通过数 + 未通过数），不计入无法判定和待处理的任务">
                <Text style={{ marginInlineStart: "auto" }}>
                  复审通过率 <Text strong>{formatReviewPassRate(review)}</Text> <QuestionCircleOutlined />
                </Text>
              </Tooltip>
            </Flex>
            <Progress
              aria-label="任务复审进度"
              percent={Math.floor(review.processed * 100 / review.total)}
              status={failed ? "exception" : active ? "active" : "success"}
            />
          </div>
          <Tabs
            size="small"
            destroyOnHidden
            tabBarExtraContent={<ExportButton review={review} username={username} />}
            items={[
              { key: "tasks", label: "任务明细", children: <Flex vertical gap={12}><ReviewTasks review={review} /></Flex> },
              { key: "favorites", label: "喜欢视频", children: <ReviewFavorites review={review} /> },
            ]}
          />
        </>
      )}
    </>
  );
}

function ReviewElapsed({ active, elapsedMillis }: { active: boolean; elapsedMillis?: number }) {
  const [runningMillis, setRunningMillis] = useState(0);
  const valid = typeof elapsedMillis === "number" && Number.isSafeInteger(elapsedMillis) && elapsedMillis >= 0;
  useEffect(() => {
    if (!active || !valid) return;
    return watchReviewElapsed(elapsedMillis, value => setRunningMillis(previous => Math.max(previous, value)));
  }, [active, valid, elapsedMillis]);

  if (!valid) return null;
  return (
    <Text role="timer" aria-live="off" className="order-num" title="从受理复审开始计时，包含排队、准备、采集和判定">
      {active ? "已用时" : "总耗时"} {formatReviewElapsed(active ? Math.max(runningMillis, elapsedMillis) : elapsedMillis)}
    </Text>
  );
}

function ExportButton({ review, username }: { review: UidReview; username: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<AbortController>();
  useEffect(() => () => current.current?.abort(), []);
  const terminal = review.status === "COMPLETED" || review.status === "FAILED";

  async function download() {
    if (!terminal || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError("");
    try {
      await exportUidReview(review, username, controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "导出复审明细失败");
    } finally {
      current.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Flex align="center" gap={8}>
      {error && <Text type="danger">{error}</Text>}
      <Tooltip title={terminal ? "导出该日全部任务和喜欢视频，不受当前筛选影响" : "复审结束后可导出"}>
        <Button size="small" icon={<DownloadOutlined />} disabled={!terminal} loading={busy} onClick={download}>
          导出复审明细
        </Button>
      </Tooltip>
    </Flex>
  );
}

function ReviewTasks({ review }: { review: UidReview }) {
  const { userId, uid, date, status } = review;
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<OrderReviewResult>();
  const load = useCallback(
    (signal: AbortSignal) => fetchUidReviewDetails({ userId, uid, date, page, pageSize: reviewPageSize, result }, signal),
    [userId, uid, date, page, result],
  );

  const labels = {
    ...reviewResultLabels,
    PENDING: status === "FAILED" ? "未处理" : "待处理",
  };
  const counts = {
    PASSED: review.passed, REJECTED: review.rejected, INCONCLUSIVE: review.inconclusive,
    PENDING: review.total - review.processed,
  };

  const columns: ColumnsType<UidReviewDetail> = [
    { title: "任务号", dataIndex: "recordId", width: 126, render: id => <Text copyable>{id}</Text> },
    { title: "视频 ID", dataIndex: "videoId", width: 188, render: value => <VideoId value={value} /> },
    { title: "人工商品", dataIndex: "categoryName", width: 116, render: name => name || "—" },
    { title: "提交时间", dataIndex: "submitTime", width: 168, render: time => time || "—" },
    {
      title: "原审核", dataIndex: "originalStatus", width: 100,
      render: value => ORDER_MANUAL_STATUS_LABELS[value] ?? (value || "—"),
    },
    {
      title: "复审结果", dataIndex: "result", width: 91,
      render: (value: OrderReviewResult) => <Tag color={resultColors[value]}>{labels[value] ?? value}</Tag>,
    },
    {
      title: "原因", dataIndex: "reason",
      render: (value, row) => value || (row.result === "PENDING" && status === "FAILED" ? "复审中断，未处理" : "—"),
    },
  ];

  const filter = (value?: OrderReviewResult) => {
    setPage(1);
    setResult(value);
  };

  return (
    <>
      <Flex wrap align="center" gap={18}>
        {(Object.keys(counts) as OrderReviewResult[]).map(value => (
          <Flex align="center" key={value} gap={6}>
            <Text>{labels[value]}</Text>
            {counts[value] > 0 ? (
              <Button
                size="small"
                type="link"
                aria-label={`查看${labels[value]}的 ${counts[value]} 条任务`}
                style={{
                  paddingInline: 0, textDecoration: "underline", textUnderlineOffset: 3,
                  color: value === "PASSED" ? "var(--manager-success)" : value === "REJECTED" ? "var(--manager-danger)" : undefined,
                }}
                onClick={() => filter(value)}
              >
                {counts[value]}
              </Button>
            ) : <Text>0</Text>}
          </Flex>
        ))}
        <Select<OrderReviewResult | "ALL">
          aria-label="筛选复审结果"
          style={{ marginInlineStart: "auto", width: 132 }}
          value={result ?? "ALL"}
          options={[
            { value: "ALL", label: "全部结果" },
            ...Object.entries(labels).map(([value, label]) => ({ value: value as OrderReviewResult, label })),
          ]}
          onChange={value => filter(value === "ALL" ? undefined : value)}
        />
      </Flex>
      <ReviewTable
        key={`${result}-${page}`}
        review={review}
        load={load}
        page={page}
        onPageChange={setPage}
        rowKey="recordId"
        columns={columns}
        scrollWidth={970}
        unit="条"
        empty={result ? "暂无符合条件的复审任务" : "暂无复审任务明细"}
      />
    </>
  );
}
