import { watchReview } from "@/components/review/watchReview";
import { fetchUidReview, startUidReview, type UidReview, type UidReviewKey } from "../api/uid-review.api";

export function watchUidReview(key: UidReviewKey, onUpdate: (value: UidReview) => void, onError: (error: string) => void) {
  return watchReview(
    signal => fetchUidReview(key, signal),
    () => startUidReview(key),
    onUpdate,
    onError,
  );
}
