import { formatReviewPassRate } from "@/components/review/ReviewTable";
import { ORDER_MANUAL_STATUS_LABELS } from "../../order/api/order.api";
import { fetchUidReviewDetails, fetchUidReviewFavorites, type UidReview } from "../api/uid-review.api";
import {
  captureLabels, captureNotice, favoriteLabels, favoriteScopeNote, favoriteShare, reviewResultLabels, reviewStatusLabels,
} from "./reviewLabels";

const exportPageSize = 100;
type Row = (string | number)[];

// XLSX 字符串单元格不写公式字段，保留前导零、长 ID 和以公式字符开头的原文。
function cells(row: Row) {
  return row.map(value => typeof value === "number" ? value : { t: "s", v: value ?? "", z: "@" });
}

interface Page<T> {
  page: number;
  pageSize: number;
  total: number;
  records: T[];
}

async function readPages<P extends Page<unknown>>(
  fetchPage: (page: number) => Promise<P>,
  append: (rows: P["records"]) => void,
  signal: AbortSignal,
) {
  let count = 0;
  let first: P | undefined;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const data = await fetchPage(page);
    signal.throwIfAborted();
    first ??= data;
    const rows = data.records ?? [];
    if (data.page !== page || data.pageSize !== exportPageSize || data.total !== first.total
      || rows.length !== Math.min(exportPageSize, first.total - count)) {
      throw new Error("导出时发现分页数据不完整，请刷新复审明细后重试");
    }
    if (rows.length) append(rows);
    count += rows.length;
    if (count === first.total) return first;
  }
}

export async function exportUidReview(review: UidReview, username: string, signal: AbortSignal) {
  if (review.status !== "COMPLETED" && review.status !== "FAILED") {
    throw new Error("请等待复审结束后再导出");
  }
  const XLSX = await import("xlsx");
  const { userId, uid, date } = review;
  const key = { userId, uid, date, pageSize: exportPageSize };
  const book = XLSX.utils.book_new();
  const sheet = (title: string, widths: number[], header: Row) => {
    const tab = XLSX.utils.aoa_to_sheet([cells(header)]);
    tab["!cols"] = widths.map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(book, tab, title);
    return (rows: Row[]) => XLSX.utils.sheet_add_aoa(tab, rows.map(cells), { origin: -1 });
  };
  const stats = sheet("复审统计", [24, 116], ["统计项", "内容"]);
  const tasks = sheet("任务明细", [24, 28, 28, 23, 18, 16, 56], ["任务号", "视频 ID", "人工商品", "提交时间", "原审核", "复审结果", "原因"]);
  const videos = sheet("喜欢视频", [28, 20], ["视频 ID", "归属"]);

  const taskPage = await readPages(
    page => fetchUidReviewDetails({ ...key, page }, signal),
    rows => tasks(rows.map(row => [
      row.recordId, row.videoId || "—", row.categoryName, row.submitTime, ORDER_MANUAL_STATUS_LABELS[row.originalStatus] ?? row.originalStatus,
      reviewResultLabels[row.result], row.reason || (row.result === "PENDING" ? "复审中断，未处理" : ""),
    ])), signal,
  );
  const likes = await readPages(
    page => fetchUidReviewFavorites({ ...key, page }, signal),
    rows => videos(rows.map(row => [row.videoId, favoriteLabels[row.scope]])), signal,
  );
  if (taskPage.total !== review.total || likes.total !== likes.internal + likes.external) {
    throw new Error("复审统计与明细数量不一致，请刷新后重试");
  }

  stats([
    ["做单用户", username], ["用户 ID", userId], ["UID", uid], ["做单日期（北京时间）", date],
    ["复审状态", reviewStatusLabels[review.status]], ["复审说明", review.message],
    ["任务总数", review.total], ["已处理", review.processed], ["未处理", review.total - review.processed],
    ["通过", review.passed], ["未通过", review.rejected], ["无法判定", review.inconclusive],
    ["复审通过率", formatReviewPassRate(review)], ["通过率口径", "通过数 ÷（通过数 + 未通过数）"],
    ["喜欢列表采集状态", captureLabels[likes.status]], ["采集说明", captureNotice(likes)],
    ["已采集喜欢视频数", likes.total], ["平台内视频数", likes.internal],
    ["平台内占比", favoriteShare(likes.internal, likes.total)], ["平台外视频数", likes.external],
    ["平台外占比", favoriteShare(likes.external, likes.total)], ["统计口径", favoriteScopeNote],
  ]);
  signal.throwIfAborted();
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  XLSX.writeFile(book, `做单复审_${userId}_${safeUid}_${date}.xlsx`);
}
