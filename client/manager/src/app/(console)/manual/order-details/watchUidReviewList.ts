import type { ManualOrderDetail, ManualOrderDetailPage } from "../api/order-details.api";
import { canRetryUidReviewQuery, fetchUidReviewList, type UidReview, type UidReviewListQuery } from "../api/uid-review.api";

type Row = Pick<ManualOrderDetail, "userId" | "uid">;
export type ReviewsByRow = Map<string, UidReview[]>;

export function canReview(row: Row) {
  return Number.isSafeInteger(row.userId) && row.userId > 0 && !!row.uid && !/[\s\x00-\x1f\x7f-\x9f]/.test(row.uid)
    && Array.from(row.uid).length <= 255;
}

export function reviewRowKey(row: { userId: string | number; uid: string }) {
  return `${row.userId}:${row.uid}`;
}

function isActive(review: UidReview) {
  return review.status === "RUNNING" || review.status === "QUEUED";
}

/** 整页只发一次批量查询。之后仅轮询仍有任务在执行的用户和 UID，保留其他行的结果。 */
export function watchUidReviewList(
  page: Pick<ManualOrderDetailPage, "startDate" | "endDate" | "records">,
  onUpdate: (rows: ReviewsByRow) => void,
  onError: (message: string) => void,
) {
  const { startDate, endDate, records } = page;
  const targets = new Map<string, UidReviewListQuery["targets"][number]>();
  for (const row of records) {
    if (canReview(row)) targets.set(reviewRowKey(row), { userId: String(row.userId), uid: row.uid });
  }

  const controller = new AbortController();
  const { signal } = controller;
  const rows: ReviewsByRow = new Map();
  let timer: ReturnType<typeof setTimeout>;

  async function load() {
    try {
      const data = await fetchUidReviewList({ startDate, endDate, targets: Array.from(targets.values()) }, signal);
      if (signal.aborted) return;
      const groups: ReviewsByRow = new Map();
      for (const item of data) {
        const key = reviewRowKey(item);
        if (!targets.has(key) || item.date < startDate || item.date > endDate) {
          throw new Error("复审进度与当前用户、UID 或做单日期不匹配");
        }
        const group = groups.get(key) ?? [];
        group.push(item);
        groups.set(key, group);
      }
      for (const key of Array.from(targets.keys())) {
        const reviews = groups.get(key) ?? [];
        rows.set(key, reviews.sort((a, b) => b.date.localeCompare(a.date)));
        if (!reviews.some(isActive)) targets.delete(key);
      }
      onUpdate(new Map(rows));
      if (targets.size) timer = setTimeout(load, 2_000);
    } catch (error) {
      if (signal.aborted) return;
      if (rows.size && canRetryUidReviewQuery(error)) {
        onError("正在自动重试。");
        timer = setTimeout(load, 2_000);
      } else {
        onError(error instanceof Error ? error.message : "加载复审进度失败");
      }
    }
  }

  if (targets.size) void load();
  else onUpdate(rows);
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
