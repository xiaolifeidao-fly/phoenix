"use client";

import { getData, getDataList, getPage, instance, unwrapApiResponse, type ApiResponse } from "@/utils/axios";
import type { EatMode, PointsRule } from "./product.api";
import type { SettleCurrency } from "./settle.api";

export class ManualPaymentMethodRecord {
  id = 0;

  type = "";

  name = "";

  account = "";
}

export class ManualUserRecord {
  id = 0;

  username = "";

  originalPassword = "";

  channel = "";

  inventCode = "";

  alipayName = "";

  alipayAccount = "";

  role = "";

  paymentMethods: ManualPaymentMethodRecord[] = [];

  /** 当前余额（user_points.active_points），单位：积分 */
  activePoints = 0;

  /** 当前冻结金额（user_points.block_points），单位：积分 */
  blockPoints = 0;

  /** 结算方式，未配置为空 */
  settleCurrency?: SettleCurrency;

  settleChannelId?: number;

  settleChannelName?: string;

  /** 历史封禁次数，只增不减；解封后不归零，不代表当前是否封禁（看 banned）。 */
  banCount = 0;

  /** 当前是否封禁 */
  banned = false;

  /** 是否因输错密码次数过多被登录锁定，可在操作栏解锁 */
  loginLocked = false;

  /** 是否已绑定网页登录谷歌验证码，已绑定的可在操作栏重置 */
  totpBound = false;

  createdTime?: string;

  updatedTime?: string;
}

/** 新增人工用户时可选的上级：所选渠道下未封禁的管理员。 */
export class ManualUserParentOptionRecord {
  id = 0;

  username = "";

  channel = "";
}

/** 全部账号积分汇总。 */
export class ManualUserPointsSummaryRecord {
  activePoints = 0;

  blockPoints = 0;

  /** 可用 + 冻结 */
  totalPoints = 0;

  accountNum = 0;
}

export class BarryAppUserRecord {
  userId = "";

  username = "";

  channel = "";

  name = "";

  phone = "";

  status = "";

  group = "";

  groupName = "";

  shopCategoryId = "";
}

export class BarryUserWhitelistRecord {
  id = 0;

  userId = "";

  username = "";

  channel = "";

  name = "";

  group = "";

  groupName = "";

  shopCategoryId = "";

  status = "";

  active = true;

  minRecentApprovalRate?: number;

  /** 审核通过率上限，留空表示不限上限 */
  maxRecentApprovalRate?: number;

  recentApprovalRateDays?: number;

  dailyAssignTimeRanges = "";

  fetchTaskLoopNum?: number;

  /** 吃量比例 0~1，留空取商品全局值 */
  eatRatio?: number;

  /** 审核加积分方式，留空取商品全局值 */
  eatMode?: EatMode;

  /** 绑定的价格策略组，留空走商品默认组 */
  scoreGroupId?: number;

  /** 视频删除是否给审核成功，留空取商品全局值 */
  deleteApprove?: boolean;

  /** 设置隐私（含未授权）是否给审核成功，留空取商品全局值 */
  secretApprove?: boolean;
}

export interface ManualUserListQuery {
  channel?: string;
  username?: string;
  pageIndex?: number;
  pageSize?: number;
}

export interface BarryAppUserListQuery {
  pageIndex?: number;
  pageSize?: number;
  userId?: string | number;
  username?: string;
  name?: string;
  phone?: string;
  status?: string;
  channel?: string;
  group?: string;
  shopCategoryId?: string | number;
}

export interface BarryUserWhitelistQuery {
  pageIndex?: number;
  pageSize?: number;
  shopCategoryId: string | number;
  group?: string;
  userId?: string;
  username?: string;
  status?: string;
}

export interface BarryUserWhitelistPayload {
  userId: number;
  shopCategoryId: number;
  group?: string;
  updatePolicy?: boolean;
  minRecentApprovalRate?: number;
  maxRecentApprovalRate?: number;
  recentApprovalRateDays?: number;
  dailyAssignTimeRanges?: string;
  fetchTaskLoopNum?: number;
}

export interface AdjustManualUserPointsPayload {
  userId: number;
  /** 正数增加、负数扣减，单位：积分。只作用于可用余额。 */
  points: number;
  description: string;
  /** 前端生成，重复提交同一个 serial 服务端只会生效一次。 */
  serial?: string;
}

export interface ManualUserPointsSummaryQuery {
  /** 更新时间下界，格式 YYYY-MM-DD HH:mm:ss；留空表示全部账号。 */
  updatedTime?: string;
  /** 逗号分隔的排除用户ID。 */
  excludedUserIds?: string;
}

export interface CreateManualUserPayload {
  username: string;
  password: string;
  channel?: string;
  inventCode?: string;
  alipayName?: string;
  alipayAccount?: string;
  role?: string;
  /** 上级用户ID，选填；barry 校验必须是同渠道、未封禁的管理员 */
  parentUserId?: number;
}

export interface UpdateManualUserPayload {
  username: string;
  channel?: string;
  inventCode?: string;
  alipayName?: string;
  alipayAccount?: string;
  role?: string;
}

export interface ChangeManualUserPasswordPayload {
  username: string;
  password: string;
}

export async function fetchManualUsers(query?: ManualUserListQuery) {
  return getPage(ManualUserRecord, "/barry/user-details", query as Record<string, string | number | undefined> | undefined);
}

export async function fetchManualUserPaymentMethods(query: ManualUserListQuery) {
  return getDataList(ManualPaymentMethodRecord, "/barry/user-details/payment-methods", {
    channel: query.channel?.trim() || undefined,
    username: query.username?.trim(),
  });
}

export type ManualPaymentType = "ALIPAY" | "WECHAT" | "WALLET";

export const MANUAL_PAYMENT_TYPE_OPTIONS: { value: ManualPaymentType; label: string }[] = [
  { value: "ALIPAY", label: "支付宝" },
  { value: "WECHAT", label: "微信" },
  { value: "WALLET", label: "钱包地址" },
];

export interface SaveManualUserPaymentMethodPayload {
  userId: number;
  type: ManualPaymentType;
  name?: string;
  account: string;
}

/** 新增 / 修改用户支付方式：同一类型已存在时覆盖，不受 App 端「只能绑定一次」限制。 */
export async function saveManualUserPaymentMethod(payload: SaveManualUserPaymentMethodPayload) {
  const response = await instance.post<ApiResponse<string | null>>("/barry/user-details/payment-methods/save", payload);
  return unwrapApiResponse(response.data);
}

export async function fetchBarryAppUsers(query?: BarryAppUserListQuery) {
  return getPage(BarryAppUserRecord, "/barry/users", {
    pageIndex: query?.pageIndex ?? 1,
    pageSize: query?.pageSize ?? 20,
    userId: query?.userId,
    username: query?.username,
    name: query?.name,
    phone: query?.phone,
    status: query?.status,
    channel: query?.channel?.trim() || undefined,
    group: query?.group?.trim() || undefined,
    shopCategoryId: query?.shopCategoryId,
  });
}

export async function fetchBarryUserWhitelists(query: BarryUserWhitelistQuery) {
  return getPage(BarryUserWhitelistRecord, "/barry/user-whitelists", {
    pageIndex: query.pageIndex ?? 1,
    pageSize: query.pageSize ?? 10,
    shopCategoryId: query.shopCategoryId,
    group: query.group?.trim() || undefined,
    userId: query.userId?.trim() || undefined,
    username: query.username?.trim() || undefined,
    status: query.status?.trim() || undefined,
  });
}

export async function saveBarryUserWhitelist(payload: BarryUserWhitelistPayload) {
  const response = await instance.post<ApiResponse<BarryUserWhitelistRecord | null>>("/barry/user-whitelists", payload);
  return unwrapApiResponse(response.data);
}

/** 只改白名单用户的积分配置，不改白名单状态；已剔除（失效）的用户同样可配。scoreGroupId 为 null 走商品默认组。 */
export async function updateBarryUserWhitelistPointsRule(id: number, rule: PointsRule & { scoreGroupId: number | null }) {
  const response = await instance.put<ApiResponse<BarryUserWhitelistRecord | null>>(`/barry/user-whitelists/${id}/points-rule`, rule);
  return unwrapApiResponse(response.data);
}

export async function updateBarryUserWhitelistStatus(id: number, active: boolean) {
  const response = await instance.put<ApiResponse<BarryUserWhitelistRecord | null>>(`/barry/user-whitelists/${id}/status`, {
    active,
  });
  return unwrapApiResponse(response.data);
}

export async function updateBarryUserWhitelistGroup(id: number, group: string) {
  const response = await instance.put<ApiResponse<BarryUserWhitelistRecord | null>>(`/barry/user-whitelists/${id}/group`, { group });
  return unwrapApiResponse(response.data);
}

export async function fetchManualUserDetail(username: string) {
  return getData(ManualUserRecord, "/barry/user-details/detail", { username });
}

export async function createManualUser(payload: CreateManualUserPayload) {
  const response = await instance.post<ApiResponse<string | null>>("/barry/user-details", payload);
  return unwrapApiResponse(response.data);
}

export async function updateManualUser(payload: UpdateManualUserPayload) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details", payload);
  return unwrapApiResponse(response.data);
}

export async function changeManualUserPassword(payload: ChangeManualUserPasswordPayload) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/password", payload);
  return unwrapApiResponse(response.data);
}

/** 封禁做单用户：置为封禁，秘钥、密码都换成随机值，旧秘钥立即失效。 */
export async function banManualUser(userId: number) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/ban", { userId });
  return unwrapApiResponse(response.data);
}

/** 解封做单用户：只把状态改回可用，密码和秘钥沿用封禁时换的值，同时解除登录锁定。 */
export async function unbanManualUser(userId: number) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/unban", { userId });
  return unwrapApiResponse(response.data);
}

/** 解除登录锁定（输错密码次数过多被锁），返回 barry 的处理结果说明。 */
export async function unlockManualUserLogin(userId: number) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/unlock", { userId });
  return unwrapApiResponse(response.data);
}

/** 重置网页登录谷歌验证码：清掉绑定并踢掉已登录的网页，用户下次网页登录不用验证码，可重新绑定。 */
export async function resetManualUserTotp(userId: number) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/totp-reset", { userId });
  return unwrapApiResponse(response.data);
}

/** 新增人工用户时「上级」下拉框的选项：该渠道下未封禁的管理员。 */
export async function fetchManualUserParentOptions(channel: string) {
  return getDataList(ManualUserParentOptionRecord, "/barry/user-details/parent-options", { channel: channel.trim() });
}

/** 重置做单用户秘钥(pubToken)：旧秘钥立即失效，返回新秘钥。 */
export async function resetManualUserPubToken(userId: number) {
  const response = await instance.put<ApiResponse<string | null>>("/barry/user-details/pub-token", { userId });
  return unwrapApiResponse(response.data);
}

export async function adjustManualUserPoints(payload: AdjustManualUserPointsPayload) {
  const response = await instance.post<ApiResponse<string | null>>("/barry/user-points/adjust", payload);
  return unwrapApiResponse(response.data);
}

export async function fetchManualUserPointsSummary(query?: ManualUserPointsSummaryQuery) {
  return getData(ManualUserPointsSummaryRecord, "/barry/user-points/summary", {
    updatedTime: query?.updatedTime?.trim() || undefined,
    excludedUserIds: query?.excludedUserIds?.trim() || undefined,
  });
}

/** 积分来源，与 barry PointsSource 一致 */
export type ManualPointsSource = "TASK_APPROVE" | "CHILDREN" | "MANUAL_ADJUST" | "WITHDRAW";

export const MANUAL_POINTS_SOURCE_LABEL: Record<ManualPointsSource, string> = {
  TASK_APPROVE: "任务审核",
  CHILDREN: "徒弟奖励",
  MANUAL_ADJUST: "人工调整",
  WITHDRAW: "提现",
};

/** 积分汇总 / 明细的日期区间最长天数（barry 同样校验） */
export const MANUAL_POINTS_HISTORY_MAX_DAYS = 93;

/** 某一天（按流水时间）的积分变动，带符号：入账为正，提现、扣减为负 */
export class ManualUserPointsDailyRecord {
  date = "";

  taskPoints = 0;

  childrenPoints = 0;

  adjustPoints = 0;

  withdrawPoints = 0;

  /** 枚举外来源的旧数据 */
  otherPoints = 0;

  netPoints = 0;
}

export class ManualUserPointsRecord {
  id = 0;

  /** YYYY-MM-DD HH:mm:ss */
  createdTime?: string;

  points = 0;

  /** 变动后的可用积分快照，部分来源没有 */
  balancePoints?: number;

  source?: string;

  sourceName?: string;

  description?: string;

  serial?: string;

  childrenUserId?: number;

  disposeStatus?: string;

  /** 做单日期，只有做单产生的积分才有 */
  taskDate?: string;
}

export interface ManualUserPointsHistoryQuery {
  userId: number;
  startDate: string;
  endDate: string;
}

export function fetchManualUserPointsDaily(query: ManualUserPointsHistoryQuery) {
  return getDataList(ManualUserPointsDailyRecord, "/barry/user-points/daily", { ...query });
}

export function fetchManualUserPointsRecords(
  query: ManualUserPointsHistoryQuery & { source?: ManualPointsSource; page: number; pageSize: number },
) {
  return getPage(ManualUserPointsRecord, "/barry/user-points/records", { ...query });
}
