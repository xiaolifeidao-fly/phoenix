import type { UidReviewFavoritesPage } from "../api/uid-review.api";

export const reviewStatusLabels = {
  NOT_STARTED: "未发起", QUEUED: "排队中", RUNNING: "复审中", COMPLETED: "复审完成", FAILED: "复审失败",
};

export const reviewResultLabels = {
  PASSED: "通过", REJECTED: "未通过", INCONCLUSIVE: "无法判定", PENDING: "未处理",
};

export const favoriteLabels = { INTERNAL: "平台内", EXTERNAL: "平台外" };

export const captureLabels = {
  NOT_CAPTURED: "未采集", PENDING: "待采集", RUNNING: "采集中",
  COMPLETED: "采集完成", PARTIAL: "部分采集", FAILED: "采集失败",
};

export function captureNotice({ status, message }: Pick<UidReviewFavoritesPage, "status" | "message">) {
  if (status === "NOT_CAPTURED") return message || "该次复审未保存喜欢视频快照，无法查看历史列表。";
  if (message) return message;
  if (status === "PARTIAL") return "未能采集完整列表，数量和占比仅统计已采集的视频。";
  if (status === "FAILED") return "喜欢列表采集失败，无法确认完整的视频数量。";
  return "";
}

export function favoriteShare(count: number, total: number) {
  return total > 0 ? `${(100 * count / total).toFixed(2)}%` : "—";
}

export const favoriteScopeNote = "喜欢视频按视频 ID 去重。平台内指该用户和 UID 在所选做单日已提交、纳入本次复审的任务视频，其余为平台外。";
