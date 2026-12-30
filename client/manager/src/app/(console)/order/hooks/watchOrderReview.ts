import { watchReview } from "@/components/review/watchReview";
import { fetchOrderReview, startOrderReview, type OrderReview } from "../api/order.api";

export function watchOrderReview(
  orderId: number,
  onUpdate: (review: OrderReview) => void,
  onError: (message: string) => void,
) {
  return watchReview(
    signal => fetchOrderReview(orderId, signal),
    () => startOrderReview(orderId),
    onUpdate,
    onError,
  );
}
