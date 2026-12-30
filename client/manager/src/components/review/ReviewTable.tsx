"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";

export const reviewPageSize = 10;

export function formatReviewPassRate({ passed, rejected }: { passed: number; rejected: number }) {
  const decided = passed + rejected;
  return decided > 0 ? `${(passed * 100 / decided).toFixed(2)}%` : "—";
}

type ReviewRows<T> = { total: number; records: T[] };

interface ReviewTableProps<T extends object> {
  review: { status: string; processed: number; total: number };
  load: (signal: AbortSignal) => Promise<ReviewRows<T>>;
  page: number;
  onPageChange: (page: number) => void;
  rowKey: keyof T & string;
  columns: ColumnsType<T>;
  empty: string;
  unit: string;
  scrollWidth?: number;
}

export function ReviewTable<T extends object>({
  review, load, page, onPageChange, rowKey, columns, empty, unit, scrollWidth = 760,
}: ReviewTableProps<T>) {
  const [data, setData] = useState<ReviewRows<T>>();
  const [error, setError] = useState("");
  const refresh = useRef<() => void>();

  // 表格跟随复审进度刷新。请求较慢时合并中间进度，始终保留最后一次更新。
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    let pending = false;
    refresh.current = async () => {
      if (busy) {
        pending = true;
        return;
      }
      busy = true;
      do {
        pending = false;
        try {
          const next = await load(signal);
          if (signal.aborted) return;
          // 待处理明细随复审推进减少，末页消失时回到当前最后一页。
          const lastPage = Math.max(1, Math.ceil(next.total / reviewPageSize));
          if (page > lastPage) {
            onPageChange(lastPage);
            return;
          }
          setData(next);
          setError("");
        } catch (err) {
          if (!signal.aborted) setError(err instanceof Error ? err.message : "加载复审数据失败");
        }
      } while (pending && !signal.aborted);
      busy = false;
    };
    return () => controller.abort();
  }, [load, onPageChange, page]);

  useEffect(() => {
    refresh.current?.();
  }, [load, review.status, review.processed, review.total]);

  return (
    <>
      {error && (
        <Alert
          showIcon
          type="warning"
          message={error}
          action={<Button size="small" onClick={() => refresh.current?.()}>重试</Button>}
        />
      )}
      {(!error || data) && (
        <Table<T>
          size="small"
          rowKey={rowKey}
          tableLayout="fixed"
          columns={columns}
          loading={!data}
          dataSource={data?.records ?? []}
          scroll={{ x: scrollWidth, y: "clamp(155px, 34vh, 400px)" }}
          pagination={{
            current: page,
            pageSize: reviewPageSize,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: total => `共 ${total.toLocaleString()} ${unit}`,
            onChange: onPageChange,
          }}
          locale={{ emptyText: data ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} /> : null }}
        />
      )}
    </>
  );
}
