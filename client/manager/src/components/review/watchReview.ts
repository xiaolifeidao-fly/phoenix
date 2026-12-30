/** 打开、重查和轮询只读。确认尚无复审记录后，只有显式调用 start 才会提交。 */
export function watchReview<T extends { status: string }>(
  query: (signal: AbortSignal) => Promise<T>,
  submit: () => Promise<T>,
  onUpdate: (value: T) => void,
  onError: (message: string) => void,
  options?: {
    isEmptyResult?: (value: T) => boolean;
    retryQuery?: (error: unknown) => boolean;
  },
) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  let canStart = false;
  let busy = false;
  let hasReview = false;
  let active = false;

  async function load(start: boolean) {
    if (signal.aborted || busy || (start && !canStart)) return;
    clearTimeout(timer);
    canStart = false;
    busy = true;
    try {
      let data: T;
      if (start) {
        try {
          data = await submit();
        } catch (error) {
          // 提交后响应丢失时，只查询任务是否已创建。
          if (signal.aborted) return;
          data = await query(signal);
          if (data.status === "NOT_STARTED") throw error;
        }
      } else {
        data = await query(signal);
      }
      if (signal.aborted) return;
      if (data.status === "NOT_STARTED" && (start || hasReview) && !options?.isEmptyResult?.(data)) {
        throw new Error("暂未查到已发起的复审，请重新查询");
      }
      hasReview = data.status !== "NOT_STARTED";
      canStart = !hasReview;
      active = data.status === "QUEUED" || data.status === "RUNNING";
      onUpdate(data);
    } catch (error) {
      if (signal.aborted) return;
      const retry = active && options?.retryQuery?.(error);
      onError(retry ? "复审进度暂时无法更新，正在自动重试。" : error instanceof Error ? error.message : "获取复审状态失败");
      if (!retry) return;
    } finally {
      busy = false;
    }
    if (active && !signal.aborted) timer = setTimeout(() => void load(false), 2_000);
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
