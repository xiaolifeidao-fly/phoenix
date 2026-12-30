"use client";

import { isAxiosError } from "axios";
import { instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";
import type { OrderReview, OrderReviewResult } from "../../order/api/order.api";

export interface UidReviewKey {
  userId: string;
  uid: string;
  date: string;
}

export type UidReview = UidReviewKey & Omit<OrderReview, "orderId"> & {
  /** 从受理开始的总耗时，包含排队。旧版接口没有此字段。 */
  elapsedMillis?: number;
};

export interface UidReviewListQuery {
  startDate: string;
  endDate: string;
  targets: Pick<UidReviewKey, "userId" | "uid">[];
}

export interface UidReviewDetail {
  recordId: string;
  videoId?: string;
  categoryName: string;
  submitTime: string;
  originalStatus: string;
  result: OrderReviewResult;
  reason: string;
}

interface UidReviewDetailsQuery extends UidReviewKey {
  page: number;
  pageSize: number;
  result?: OrderReviewResult;
}

interface UidReviewPage extends UidReviewKey {
  page: number;
  pageSize: number;
  total: number;
  records: UidReviewDetail[];
}

const path = "/barry/manual-uid-review";

// 仅在轮询中重试临时网络或网关故障，权限、身份和业务校验失败仍由用户处理。
export function canRetryUidReviewQuery(error: unknown) {
  if (!isAxiosError(error)) return false;
  if (error.response) return error.response.status === 408 || error.response.status >= 500;
  return error.code === "ERR_NETWORK" || error.code === "ECONNABORTED" || error.code === "ETIMEDOUT";
}

// 查询路径接收一页用户与 UID 的配对，只有 /start 能发起复审。
export async function fetchUidReviewList(query: UidReviewListQuery, signal: AbortSignal) {
  const response = await instance.post<ApiResponse<UidReview[]>>(path, query, { signal });
  return unwrapApiResponse(response.data);
}

function verifyReview<T extends UidReviewKey>(key: UidReviewKey, response: ApiResponse<T>) {
  const data = unwrapApiResponse(response);
  if (data?.userId !== key.userId || data.uid !== key.uid || data.date !== key.date) {
    throw new Error("复审数据与当前用户、UID 或做单日期不匹配");
  }
  return data;
}

export async function fetchUidReview(key: UidReviewKey, signal: AbortSignal) {
  const response = await instance.get<ApiResponse<UidReview>>(path, { params: key, signal });
  return verifyReview(key, response.data);
}

export async function startUidReview(key: UidReviewKey) {
  const response = await instance.post<ApiResponse<UidReview>>(`${path}/start`, key);
  return verifyReview(key, response.data);
}

export async function fetchUidReviewDetails(query: UidReviewDetailsQuery, signal: AbortSignal) {
  const response = await instance.get<ApiResponse<UidReviewPage>>(`${path}/details`, { params: query, signal });
  return verifyReview(query, response.data);
}

export type FavoriteScope = "INTERNAL" | "EXTERNAL";

export interface UidReviewFavorite {
  videoId: string;
  scope: FavoriteScope;
}

export interface UidReviewFavoritesPage extends UidReviewKey {
  status: "NOT_CAPTURED" | "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";
  message: string;
  internal: number;
  external: number;
  page: number;
  pageSize: number;
  total: number;
  records: UidReviewFavorite[];
}

export async function fetchUidReviewFavorites(
  query: UidReviewKey & { page: number; pageSize: number; scope?: FavoriteScope },
  signal: AbortSignal,
) {
  const response = await instance.get<ApiResponse<UidReviewFavoritesPage>>(`${path}/favorites`, { params: query, signal });
  const data = verifyReview(query, response.data);
  if (data.page !== query.page || data.pageSize !== query.pageSize) {
    throw new Error("喜欢视频与当前页不匹配");
  }
  return data;
}
