"use client";

import { getDataList, getPage, instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";

export class ManualProductTypeRecord {
  id = 0;

  name = "";

  code = "";

  shopGroupId = 0;

  status = "";
}

export class ManualProductRecord {
  id = 0;

  name = "";

  code = "";

  score = 0;

  status = "";

  /** 用户端是否展示：ACTIVE 展示，其余不展示 */
  showStatus = "";

  shopGroupId = 0;

  shopTypeModelList: ManualProductTypeRecord[] = [];

  createdTime?: string;

  updatedTime?: string;
}

export class AssignConfigRecord {
  id = 0;

  shopTypeId = 0;

  queueCode = "";

  strategyName = "";

  assignModel = "";

  assignType = "";

  queueSize = 0;

  assignScale = 0;

  expireTimes = 0;

  loopNum = 0;

  speedByHour = 0;

  assignNum = 0;

  batchAssignNum = 0;

  allowAssignTime = "";

  monitorOrder = false;

  checkNowNum = false;

  todayDistinct = false;
}

export class JudgeConfigRecord {
  id = 0;

  shopTypeId = 0;

  judgeType = "";

  againJudgeType = "";

  againJudgeFlag = false;

  againJudgeDelayTimes = 0;

  assignConfigId = 0;
}

export interface ManualProductListQuery {
  pageIndex?: number;
  pageSize?: number;
  code?: string;
  name?: string;
  status?: string;
  shopGroupId?: number;
  shopTypeCode?: string;
}

export interface ManualProductPayload {
  shopGroupId: number;
  name: string;
  code: string;
  score: number;
  status?: string;
  showStatus?: string;
  shopTypeCodeList?: string[];
}

export interface AssignConfigPayload {
  id?: number;
  shopTypeId: number;
  queueCode: string;
  strategyName: string;
  assignModel: string;
  assignType?: string;
  queueSize: number;
  assignScale: number;
  expireTimes: number;
  loopNum: number;
  speedByHour?: number;
  assignNum?: number;
  batchAssignNum?: number;
  allowAssignTime: string;
  monitorOrder?: boolean;
  checkNowNum?: boolean;
  todayDistinct?: boolean;
}

export interface JudgeConfigPayload {
  id?: number;
  shopTypeId: number;
  judgeType: string;
  againJudgeType?: string;
  againJudgeFlag: boolean;
  againJudgeDelayTimes?: number;
  assignConfigId: number;
}

export async function fetchManualProductTypes() {
  return getDataList(ManualProductTypeRecord, "/barry/product-types", {
    pageIndex: 1,
    pageSize: 500,
  });
}

export async function fetchManualProducts(query?: ManualProductListQuery) {
  return getDataList(ManualProductRecord, "/barry/product-categories", {
    pageIndex: 1,
    pageSize: 500,
    ...query,
  } as Record<string, string | number | undefined>);
}

export async function createManualProduct(payload: ManualProductPayload) {
  const response = await instance.post<ApiResponse<ManualProductRecord | null>>("/barry/product-categories", payload);
  return unwrapApiResponse(response.data);
}

export async function updateManualProduct(id: number, payload: ManualProductPayload) {
  const response = await instance.put<ApiResponse<ManualProductRecord | null>>(`/barry/product-categories/${id}`, payload);
  return unwrapApiResponse(response.data);
}

export async function deleteManualProduct(id: number) {
  const response = await instance.delete<ApiResponse<ManualProductRecord | null>>(`/barry/product-categories/${id}`);
  return unwrapApiResponse(response.data);
}

export async function expireManualProduct(id: number) {
  const response = await instance.put<ApiResponse<ManualProductRecord | null>>(`/barry/product-categories/${id}/expire`);
  return unwrapApiResponse(response.data);
}

export async function activateManualProduct(id: number) {
  const response = await instance.put<ApiResponse<ManualProductRecord | null>>(`/barry/product-categories/${id}/active`);
  return unwrapApiResponse(response.data);
}

/** 人工商品积分（价格）变更流水，createdBy 是操作人 */
export class ManualProductScoreChangeRecord {
  id!: number;

  shopCategoryId = 0;

  shopCategoryCode = "";

  shopCategoryName = "";

  oldScore: number | null = null;

  newScore: number | null = null;

  createdBy?: string;

  createdTime?: string;
}

export interface ManualProductScoreChangeQuery extends Record<string, string | number | undefined> {
  pageIndex?: number;
  pageSize?: number;
  shopCategoryId?: number;
}

/** 人工商品调价历史，barry 按时间倒序分页；不传 shopCategoryId 查全部 */
export async function fetchManualProductScoreChanges(query: ManualProductScoreChangeQuery) {
  return getPage(ManualProductScoreChangeRecord, "/barry/product-category-score-changes", query);
}

export class VideoUserRuleRecord {
  id = 0;

  shopCategoryId = 0;

  userId = 0;

  username = "";

  urlFilterEnabled = false;

  urlKeywords = "";

  urlIncludeEnabled = false;

  urlIncludeKeywords = "";

  videoTypeFilterEnabled = false;

  videoTypes = "";
}

export class AssignUidRuleRecord {
  id = 0;

  shopCategoryId = 0;

  enabled = false;

  minFansNum = 0;

  recentApprovalRateDays = 3;

  minRecentApprovalRate = 0;

  minItemNum = 0;

  minInteractRate?: number;

  submitRateEnabled = false;

  submitRateUrlKeywords = "";

  minSubmitRate = 0;

  minSampleNum = 5;
}

export class AssignUidSubmitRateUserRuleRecord {
  id = 0;

  shopCategoryId = 0;

  userId = 0;

  username = "";

  submitRateEnabled = false;

  submitRateUrlKeywords = "";

  minSubmitRate = 0;

  minSampleNum = 5;
}

export class AssignVideoRuleRecord {
  id = 0;

  shopCategoryId = 0;

  enabled = false;

  urlFilterEnabled = false;

  urlKeywords = "";

  urlIncludeEnabled = false;

  urlIncludeKeywords = "";

  videoTypeFilterEnabled = false;

  videoTypes = "";
}

export class AssignRefundRuleRecord {
  id = 0;

  shopCategoryId = 0;

  enabled = false;

  refundRoundThreshold = 0;

  exceptionRoundThreshold = 0;
}

export class AssignApprovalRateRuleRecord {
  id = 0;

  shopCategoryId = 0;

  enabled = false;

  minFansNum = 0;

  recentApprovalRateDays = 3;

  minRecentApprovalRate = 0;

  minDailySubmitNum = 10;

  dailyAssignTimeRanges = "";

  whitelistShopCategoryIds = "";
}

export class AssignSwitchRecord {
  enabled = false;
}

export interface AssignUidRulePayload {
  id?: number;
  shopCategoryId: number;
  enabled: boolean;
  minFansNum: number;
  minItemNum: number;
  minInteractRate?: number;
  submitRateEnabled: boolean;
  submitRateUrlKeywords?: string;
  minSubmitRate: number;
  minSampleNum: number;
}

export interface AssignUidSubmitRateUserRulePayload {
  id?: number;
  shopCategoryId: number;
  userId: number;
  submitRateEnabled: boolean;
  submitRateUrlKeywords?: string;
  minSubmitRate: number;
  minSampleNum: number;
}

export interface AssignVideoRulePayload {
  id?: number;
  shopCategoryId: number;
  enabled: boolean;
  urlFilterEnabled: boolean;
  urlKeywords?: string;
  urlIncludeEnabled: boolean;
  urlIncludeKeywords?: string;
  videoTypeFilterEnabled: boolean;
  videoTypes: string;
}

export interface VideoUserRulePayload {
  id?: number;
  shopCategoryId: number;
  userId: number;
  urlFilterEnabled: boolean;
  urlKeywords?: string;
  urlIncludeEnabled: boolean;
  urlIncludeKeywords?: string;
  videoTypeFilterEnabled: boolean;
  videoTypes: string;
}

export interface AssignRefundRulePayload {
  id?: number;
  shopCategoryId: number;
  enabled: boolean;
  refundRoundThreshold: number;
  exceptionRoundThreshold: number;
}

export interface AssignApprovalRateRulePayload {
  id?: number;
  shopCategoryId: number;
  enabled: boolean;
  minFansNum: number;
  recentApprovalRateDays: number;
  minRecentApprovalRate: number;
  minDailySubmitNum: number;
  dailyAssignTimeRanges?: string;
  whitelistShopCategoryIds?: string;
}

export interface AssignSwitchPayload {
  shopCategoryId: number;
  enabled: boolean;
}

export async function fetchAssignConfigsByShopTypeId(shopTypeId: number) {
  return getDataList(AssignConfigRecord, "/barry/assign-configs", { shopTypeId });
}

export async function fetchJudgeConfigsByShopTypeId(shopTypeId: number) {
  return getDataList(JudgeConfigRecord, "/barry/judge-configs", { shopTypeId });
}

export async function fetchAssignUidRule(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignUidRuleRecord | null>>(
    "/barry/assign-uid-rules",
    { params: { shopCategoryId } },
  );
  return unwrapApiResponse(response.data);
}

export async function saveAssignUidRule(payload: AssignUidRulePayload) {
  const response = await instance.post<ApiResponse<AssignUidRuleRecord | null>>(
    "/barry/assign-uid-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function fetchAssignVideoRule(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignVideoRuleRecord | null>>(
    "/barry/assign-video-rules",
    { params: { shopCategoryId } },
  );
  return unwrapApiResponse(response.data);
}

export async function saveAssignVideoRule(payload: AssignVideoRulePayload) {
  const response = await instance.post<ApiResponse<AssignVideoRuleRecord | null>>(
    "/barry/assign-video-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function fetchAssignRefundRule(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignRefundRuleRecord | null>>(
    "/barry/assign-refund-rules",
    { params: { shopCategoryId } },
  );
  return unwrapApiResponse(response.data);
}

export async function saveAssignRefundRule(payload: AssignRefundRulePayload) {
  const response = await instance.post<ApiResponse<AssignRefundRuleRecord | null>>(
    "/barry/assign-refund-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function fetchAssignApprovalRateRule(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignApprovalRateRuleRecord | null>>(
    "/barry/assign-approval-rate-rules",
    { params: { shopCategoryId } },
  );
  return unwrapApiResponse(response.data);
}

export async function saveAssignApprovalRateRule(payload: AssignApprovalRateRulePayload) {
  const response = await instance.post<ApiResponse<AssignApprovalRateRuleRecord | null>>(
    "/barry/assign-approval-rate-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function fetchAssignWhitelistSwitch(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignSwitchRecord | null>>(
    "/barry/assign-whitelist-switch",
    { params: { shopCategoryId } },
  );
  const data = unwrapApiResponse(response.data);
  return Boolean(data?.enabled);
}

export async function saveAssignWhitelistSwitch(payload: AssignSwitchPayload) {
  const response = await instance.post<ApiResponse<unknown>>(
    "/barry/assign-whitelist-switch",
    payload,
  );
  return unwrapApiResponse(response.data);
}

/** 白名单全局审核通过率区间；maxRecentApprovalRate 为 null 表示不限上限。 */
export async function fetchAssignWhitelistApprovalRate(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<{ minRecentApprovalRate: number; maxRecentApprovalRate: number | null; recentApprovalRateDays: number | null } | null>>("/barry/assign-whitelist-approval-rate", { params: { shopCategoryId } });
  return unwrapApiResponse(response.data) ?? { minRecentApprovalRate: 0, maxRecentApprovalRate: null, recentApprovalRateDays: 3 };
}

export async function saveAssignWhitelistApprovalRate(shopCategoryId: number, minRecentApprovalRate: number, maxRecentApprovalRate: number | null, recentApprovalRateDays: number | null) {
  const response = await instance.post<ApiResponse<unknown>>("/barry/assign-whitelist-approval-rate", { shopCategoryId, minRecentApprovalRate, maxRecentApprovalRate, recentApprovalRateDays });
  return unwrapApiResponse(response.data);
}

/** 积分配置-审核加积分方式（字段沿用 eatMode）：按提交量 = 审核成功、失败都加积分；按审核 = 只有审核成功才加积分。 */
export type EatMode = "SUBMIT_COUNT" | "APPROVE";

/** 人工商品积分配置；eatRatio 为 0~1 小数，提交任务时按比例吃量。各项互不相关，null 表示未配置。 */
export interface PointsRule {
  eatRatio: number | null;
  eatMode: EatMode | null;
  /** 二次审核判为视频删除的单是否给审核成功 */
  deleteApprove: boolean | null;
  /** 二次审核判为设置隐私（含未授权）的单是否给审核成功 */
  secretApprove: boolean | null;
}

/** 价格档位 ID 0 固定表示商品原价，取价时实时用商品积分。 */
export const BASE_SCORE_OPTION_ID = 0;

export interface ScoreOption {
  id: number;
  score: number;
}

export interface ScoreGroupItem {
  optionId: number;
  /** 权重，组内按占比随机，不要求合计为 1 */
  weight: number;
}

export interface ScoreGroup {
  id: number;
  name: string;
  /** 商品默认组：用户没绑组时用它，最多一个 */
  defaultGroup: boolean;
  items: ScoreGroupItem[];
}

/**
 * 人工商品价格档位 + 策略组：领任务时按用户绑定的组（没绑走默认组，都没有用原价）按权重随机积分。
 * 档位与组共用 seq 分配 ID，删掉的 ID 不再复用。
 */
export interface ScoreConfig {
  seq?: number | null;
  options: ScoreOption[];
  groups: ScoreGroup[];
}

export async function fetchPointsRule(shopCategoryId: number): Promise<PointsRule & { scoreConfig: ScoreConfig | null }> {
  const response = await instance.get<ApiResponse<(PointsRule & { scoreConfig?: ScoreConfig | null }) | null>>("/barry/points-rules", {
    params: { shopCategoryId },
  });
  const data = unwrapApiResponse(response.data);
  return {
    eatRatio: data?.eatRatio ?? null,
    eatMode: data?.eatMode ?? null,
    deleteApprove: data?.deleteApprove ?? null,
    secretApprove: data?.secretApprove ?? null,
    scoreConfig: data?.scoreConfig ?? null,
  };
}

/** 整份替换价格档位与策略组；档位、组都为空表示清空（只用原价）。 */
export async function saveScoreConfig(shopCategoryId: number, scoreConfig: ScoreConfig) {
  const response = await instance.put<ApiResponse<(PointsRule & { scoreConfig?: ScoreConfig | null }) | null>>(
    "/barry/points-rules/score-config",
    { shopCategoryId, scoreConfig },
  );
  return unwrapApiResponse(response.data);
}

export async function savePointsRule(shopCategoryId: number, rule: PointsRule) {
  const response = await instance.post<ApiResponse<PointsRule | null>>("/barry/points-rules", { shopCategoryId, ...rule });
  return unwrapApiResponse(response.data);
}

export async function fetchAssignUidSwitch(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<AssignSwitchRecord | null>>(
    "/barry/assign-uid-switch",
    { params: { shopCategoryId } },
  );
  const data = unwrapApiResponse(response.data);
  return Boolean(data?.enabled);
}

export async function saveAssignUidSwitch(payload: AssignSwitchPayload) {
  const response = await instance.post<ApiResponse<unknown>>(
    "/barry/assign-uid-switch",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function fetchVideoUserRules(shopCategoryId: number) {
  return getDataList(VideoUserRuleRecord, "/barry/assign-video-user-rules", { shopCategoryId });
}

export async function saveVideoUserRule(payload: VideoUserRulePayload) {
  const response = await instance.post<ApiResponse<VideoUserRuleRecord | null>>(
    "/barry/assign-video-user-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function deleteVideoUserRule(shopCategoryId: number, userId: number) {
  const response = await instance.delete<ApiResponse<VideoUserRuleRecord | null>>(
    "/barry/assign-video-user-rules",
    { params: { shopCategoryId, userId } },
  );
  return unwrapApiResponse(response.data);
}

export async function fetchAssignUidSubmitRateUserRules(shopCategoryId: number) {
  return getDataList(
    AssignUidSubmitRateUserRuleRecord,
    "/barry/assign-uid-submit-rate-user-rules",
    { shopCategoryId },
  );
}

export async function saveAssignUidSubmitRateUserRule(payload: AssignUidSubmitRateUserRulePayload) {
  const response = await instance.post<ApiResponse<AssignUidSubmitRateUserRuleRecord | null>>(
    "/barry/assign-uid-submit-rate-user-rules",
    payload,
  );
  return unwrapApiResponse(response.data);
}

export async function deleteAssignUidSubmitRateUserRule(shopCategoryId: number, userId: number) {
  const response = await instance.delete<ApiResponse<AssignUidSubmitRateUserRuleRecord | null>>(
    "/barry/assign-uid-submit-rate-user-rules",
    { params: { shopCategoryId, userId } },
  );
  return unwrapApiResponse(response.data);
}

export async function saveAssignConfig(payload: AssignConfigPayload) {
  const response = await instance.post<ApiResponse<AssignConfigRecord | null>>("/barry/assign-configs", payload);
  return unwrapApiResponse(response.data);
}

export async function saveJudgeConfig(payload: JudgeConfigPayload) {
  const response = await instance.post<ApiResponse<JudgeConfigRecord | null>>("/barry/judge-configs", payload);
  return unwrapApiResponse(response.data);
}

/**
 * 已完成单掉量监控配置, 挂在人工商品上.
 * 有效期/等待期/首检延迟/阈值/补单开关都在这里配, 建档时会把生效值快照进任务, 改配置只影响新任务.
 */
export class DropMonitorRuleRecord {
  id = 0;

  shopCategoryId = 0;

  enabled = false;

  /** 有效期(分钟), 从完成时刻起算 */
  validMinute = 4320;

  /** 等待期(分钟) */
  intervalMinute = 360;

  /** 阶梯等待期, 格式 经过小时:等待分钟, 如 24:360,72:1440; 空=固定等待期 */
  intervalSteps = "";

  /** 首检延迟(分钟): 完成后隔多久做第一次检测 */
  firstCheckDelayMinute = 360;

  /** 连续多少次无掉量即提前收档; 空=不启用 */
  stableEndTimes?: number;

  /** 掉量阈值-按单量 */
  dropThresholdNum?: number;

  /** 掉量阈值-按比例(乘本单总量) */
  dropThresholdRatio?: number;

  repairEnabled = false;

  repairMaxTimes = 1;

  repairMinNum?: number;

  /** 掉量超过本单总量的该比例就不补 */
  repairMaxDropRatio?: number;

  /** 当前值跌破进单起始值就不补 */
  repairSkipBelowStart = true;

  minTotalNum?: number;

  /** 起始值高于该值的单不监控 */
  maxStartNum?: number;

  remark = "";
}

export interface DropMonitorRulePayload {
  id?: number;
  shopCategoryId: number;
  enabled: boolean;
  validMinute: number;
  intervalMinute: number;
  intervalSteps?: string;
  firstCheckDelayMinute: number;
  stableEndTimes?: number;
  dropThresholdNum?: number;
  dropThresholdRatio?: number;
  repairEnabled: boolean;
  repairMaxTimes: number;
  repairMinNum?: number;
  repairMaxDropRatio?: number;
  repairSkipBelowStart: boolean;
  minTotalNum?: number;
  maxStartNum?: number;
  remark?: string;
}

export async function fetchDropMonitorRule(shopCategoryId: number) {
  const response = await instance.get<ApiResponse<DropMonitorRuleRecord | null>>("/barry/drop-monitor-rules", {
    params: { shopCategoryId },
  });
  return unwrapApiResponse(response.data);
}

export async function saveDropMonitorRule(payload: DropMonitorRulePayload) {
  const response = await instance.post<ApiResponse<DropMonitorRuleRecord | null>>("/barry/drop-monitor-rules", payload);
  return unwrapApiResponse(response.data);
}
