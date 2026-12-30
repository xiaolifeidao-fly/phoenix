import { fetchOrderReview, startOrderReview, type OrderReview } from "../api/order.api";

/** 每次打开先查已有复审，后续只轮询进度。关闭弹窗不撤销已经发出的复审请求。 */
export function watchOrderReview(
  orderId: number,
  onUpdate: (review: OrderReview) => void,
  onError: (message: string) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;

  async function load(first: boolean) {
    try {
      let review = await fetchOrderReview(orderId, signal);
      if (signal.aborted) return;
      if (first && review.orderId === String(orderId) && review.status === "NOT_STARTED") {
        try {
          review = await startOrderReview(orderId);
        } catch (error) {
          // 请求超时或网关错误时可能已入队，查回结果，避免重复提交。
          if (signal.aborted) return;
          review = await fetchOrderReview(orderId, signal);
          if (review.status === "NOT_STARTED") throw error;
        }
      }
      if (signal.aborted) return;
      if (review.orderId !== String(orderId) || review.status === "NOT_STARTED") {
        throw new Error("暂未查到该订单的复审记录");
      }
      onUpdate(review);
      if (review.status === "QUEUED" || review.status === "RUNNING") {
        timer = setTimeout(() => void load(false), 2_000);
      }
    } catch (error) {
      if (!signal.aborted) onError(error instanceof Error ? error.message : "获取订单复审进度失败");
    }
  }

  void load(true);
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
