import { watchReview } from "@/components/review/watchReview";
import { canRetryUidReviewQuery, fetchUidReview, startUidReview, type UidReview, type UidReviewKey } from "../api/uid-review.api";

export function watchUidReview(key: UidReviewKey, onUpdate: (value: UidReview) => void, onError: (error: string) => void) {
  return watchReview(
    signal => fetchUidReview(key, signal),
    () => startUidReview(key),
    onUpdate,
    onError,
    {
      // 异步查询确认当天没有有效提交时会退回未发起，允许用户稍后重新确认。
      isEmptyResult: review => review.total === 0 && !!review.message?.trim(),
      retryQuery: canRetryUidReviewQuery,
    },
  );
}
