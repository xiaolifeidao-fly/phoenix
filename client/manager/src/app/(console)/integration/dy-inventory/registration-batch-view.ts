import type { DYRegistrationBatch, DYRegistrationBatchDevice } from "./api";

export const registrationDetailLimit = 100;

export function validBatchCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function maxBatchNameBytes(count: unknown) {
  // Reserve room for the server's absolute device sequence suffix.
  return validBatchCount(count) && count > 1 ? Math.min(120, 127 - String(count).length) : 120;
}

export function batchTotal(batch: DYRegistrationBatch) {
  return batch.total ?? batch.devices.length;
}

export function batchCounts(batch: DYRegistrationBatch) {
  if (batch.counts) return batch.counts;
  // Compatibility while a previous server version still returns the full small batch.
  const counts = { queued: 0, running: 0, succeeded: 0, failed: 0, skipped: 0, unknown: 0 };
  for (const row of batch.devices) counts[row.status]++;
  return counts;
}

export function recentBatchDevices(batch: DYRegistrationBatch): Array<DYRegistrationBatchDevice & { index: number }> {
  return batch.devices.map((row, index) => ({ ...row, index: row.index ?? index + 1 }))
    .filter(row => row.status !== "queued")
    .sort((a, b) => b.index - a.index)
    .slice(0, registrationDetailLimit);
}
