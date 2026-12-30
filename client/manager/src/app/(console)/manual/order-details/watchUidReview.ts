import { fetchUidReview, startUidReview, type UidReview, type UidReviewKey } from "../api/uid-review.api";

/** 选择日期只读。仅在查明该日尚无记录且操作者明确点击时才提交。 */
export function watchUidReview(key: UidReviewKey, onUpdate: (value: UidReview) => void, onError: (error: string) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  let canStart = false;
  let busy = false;

  async function load(start: boolean) {
    if (signal.aborted || busy || (start && !canStart)) return;
    clearTimeout(timer);
    canStart = false;
    busy = true;
    try {
      let data: UidReview;
      if (start) {
        try {
          data = await startUidReview(key);
        } catch (error) {
          // 提交后响应丢失时，只查询任务是否已创建。
          if (signal.aborted) return;
          data = await fetchUidReview(key, signal);
          if (data.status === "NOT_STARTED") throw error;
        }
      } else {
        data = await fetchUidReview(key, signal);
      }
      if (signal.aborted) return;
      canStart = data.status === "NOT_STARTED";
      onUpdate(data);
      if (data.status === "QUEUED" || data.status === "RUNNING") {
        timer = setTimeout(() => void load(false), 2_000);
      }
    } catch (error) {
      if (!signal.aborted) onError(error instanceof Error ? error.message : "查询做单复审失败");
    } finally {
      busy = false;
    }
  }

  void load(false);
  return {
    start: () => load(true),
    refresh: () => load(false),
    close() {
      controller.abort();
      clearTimeout(timer);
    },
  };
}
