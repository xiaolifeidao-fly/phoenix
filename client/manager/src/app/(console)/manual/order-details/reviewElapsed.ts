export function formatReviewElapsed(millis: number) {
  const seconds = Math.floor(millis / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}

// 两次状态查询之间用单调时钟补齐整秒。后台标签页恢复时按实际间隔追上，不累计定时器误差。
export function watchReviewElapsed(elapsedMillis: number, onTick: (millis: number) => void) {
  const origin = performance.now() - elapsedMillis;
  let timer: ReturnType<typeof setTimeout>;
  function tick() {
    const current = performance.now() - origin;
    onTick(current);
    timer = setTimeout(tick, Math.ceil(1000 - current % 1000));
  }
  tick();
  return () => clearTimeout(timer);
}
