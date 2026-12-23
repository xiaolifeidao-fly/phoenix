import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

export interface DYDevice {
  id: string; name: string; status: string; webid: string; user_agent: string;
  registered_at: string; expires_at?: string; created_at: string; updated_at: string;
}
export type InventorySource = "dy_web_device_customer" | "dy_device" | "dy_session";
export class ImportedDevice {
  id!: string; webid!: string; os_name!: string; browser_name!: string; browser_version!: string;
  created_at!: string; updated_at!: string;
}
export class InventorySession {
  id!: string; device_id!: string; account_user_id!: string; status!: string;
  logged_in_at!: string | null; last_validated_at!: string | null; expires_at!: string | null;
  created_at!: string; updated_at!: string;
}
export type InventoryRow = DYDevice | ImportedDevice | InventorySession;
export interface DYInventory {
  items: InventoryRow[]; total: number;
  counts: { dy_device: number; dy_session: number };
  summary: { total: number; ready: number; expired: number; disabled: number; invalid: number };
}
export interface InventoryFilter { source: InventorySource; status?: string; name?: string; webid?: string; limit: number; offset: number; }
export async function getDYInventory(params: InventoryFilter) {
  const { data } = await instance.get<ApiResponse<DYInventory>>("/integration/dy-device/inventory", { params });
  return unwrapApiResponse(data);
}
export async function deleteDYInventoryRecord(source: InventorySource, id: string) {
  const { data } = await instance.post<ApiResponse<boolean>>("/integration/dy-device/inventory/delete", { source, id });
  return unwrapApiResponse(data);
}

export function createDYRegistrationProgressId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // getRandomValues is also available on HTTP intranet pages where randomUUID is absent.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface RegistrationProgress {
  progress_id: string;
  status: "running" | "succeeded" | "failed";
  stage: string;
  step: number;
  total_steps: 7;
  attempt: number;
  max_attempts: 6;
  started_at: string;
  updated_at: string;
  elapsed_ms: number;
  device_id?: string;
  reason?: string;
}
export async function getDYRegistrationProgress(progressId: string) {
  const { data } = await instance.get<ApiResponse<RegistrationProgress | null>>("/integration/dy-device/register/progress", { params: { progress_id: progressId }, timeout: 10000 });
  return unwrapApiResponse(data);
}
export interface DYRegistrationBatchDevice {
  id: string;
  index?: number;
  status: "queued" | "running" | "succeeded" | "failed" | "skipped" | "unknown";
  device_id?: string;
  detail?: string;
  progress?: RegistrationProgress;
  elapsed_ms?: number;
}
export interface DYRegistrationBatch {
  id: string;
  name: string;
  status: "queued" | "running" | "stopping" | "completed" | "stopped";
  started_at: string;
  updated_at: string;
  total?: number;
  counts?: Record<DYRegistrationBatchDevice["status"], number>;
  devices: DYRegistrationBatchDevice[];
}
export interface DYRegistrationBatchInput {
  batch_id: string;
  name: string;
  count: number;
  device?: Record<string, unknown>;
}
const registrationBatchesPath = "/integration/dy-device/register/batches";
export async function createDYRegistrationBatch(input: DYRegistrationBatchInput) {
  const { data } = await instance.post<ApiResponse<DYRegistrationBatch>>(registrationBatchesPath, input);
  return unwrapApiResponse(data);
}
export async function getDYRegistrationBatches() {
  const { data } = await instance.get<ApiResponse<{ items: DYRegistrationBatch[] }>>(registrationBatchesPath);
  return unwrapApiResponse(data).items;
}
export async function getDYRegistrationBatch(id: string) {
  const { data } = await instance.get<ApiResponse<DYRegistrationBatch | null>>(`${registrationBatchesPath}/${encodeURIComponent(id)}`);
  return unwrapApiResponse(data);
}
export async function stopDYRegistrationBatch(id: string) {
  const { data } = await instance.post<ApiResponse<DYRegistrationBatch>>(`${registrationBatchesPath}/${encodeURIComponent(id)}/stop`);
  return unwrapApiResponse(data);
}

export async function registerDYDevice(name: string, device?: Record<string, unknown>, progressId?: string) {
  const { data } = await instance.post<ApiResponse<Pick<DYDevice, "id" | "name" | "status" | "registered_at" | "expires_at">>>("/integration/dy-device/register", { name, ...(device ? { device } : {}), ...(progressId ? { progress_id: progressId } : {}) }, { timeout: 660000 });
  return unwrapApiResponse(data);
}
