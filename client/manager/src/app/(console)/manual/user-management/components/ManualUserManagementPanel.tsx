"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dayjs, { type Dayjs } from "dayjs";
import {
  CheckCircleOutlined,
  CreditCardOutlined,
  DatabaseOutlined,
  EditOutlined,
  EyeOutlined,
  HistoryOutlined,
  KeyOutlined,
  AccountBookOutlined,
  MobileOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StopOutlined,
  UnlockOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import {
  Button,
  DatePicker,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { message } from "@/utils/notify";
import type { ColumnsType } from "antd/es/table";
import { WorkspaceDrawer } from "@/components/manager-shell/WorkspaceDrawer";
import { fetchManualChannels, type ManualChannelRecord } from "../../api/channel.api";
import {
  adjustManualUserPoints,
  banManualUser,
  changeManualUserPassword,
  createManualUser,
  fetchBarryAppUsers,
  fetchManualUserDetail,
  fetchManualUserParentOptions,
  fetchManualUserPaymentMethods,
  fetchManualUserPointsSummary,
  fetchManualUsers,
  resetManualUserPubToken,
  resetManualUserTotp,
  saveManualUserPaymentMethod,
  MANUAL_PAYMENT_TYPE_OPTIONS,
  type ManualPaymentMethodRecord,
  type ManualPaymentType,
  type ManualUserParentOptionRecord,
  type ManualUserPointsSummaryRecord,
  type ManualUserRecord,
  unbanManualUser,
  unlockManualUserLogin,
  updateManualUser,
} from "../../api/user.api";
import {
  fetchSettleChannels,
  fetchUserSettleConfig,
  resolveSettleCurrencyText,
  saveUserSettleConfig,
  settleCurrencyOptions,
  type SettleChannelRecord,
  type SettleCurrency,
} from "../../api/settle.api";
import { UserPointsHistoryDrawer } from "./UserPointsHistoryDrawer";
import { readExcludedUsers, writeExcludedUsers, type ExcludedPointsUser } from "../excluded-points-users";

const { Text } = Typography;

/** barry 的积分是整数，10000 积分 = 1 元（见 ScoreController：100 元 = 1000000 积分）。 */
const POINTS_PER_YUAN = 10000;

const SUMMARY_TIME_FORMAT = "YYYY-MM-DD HH:mm:ss";

interface AdjustPointsFormValues {
  points: number;
  description: string;
}

// 与 barry UserRole 保持一致；角色为空的老账号在 App 登录时按普通用户处理
const USER_ROLE_OPTIONS = [
  { value: "user", label: "普通用户" },
  { value: "admin", label: "管理员" },
];

function formatUserRole(role?: string) {
  if (!role) return "普通用户";
  return USER_ROLE_OPTIONS.find((item) => item.value === role)?.label ?? role;
}

interface UserFormValues {
  username: string;
  password?: string;
  channel?: string;
  /** 上级用户ID，只在新增普通用户时可选 */
  parentUserId?: number;
  inventCode?: string;
  alipayName?: string;
  alipayAccount?: string;
  role?: string;
}

interface SettleFormValues {
  settleCurrency?: SettleCurrency;
  settleChannelId?: number | null;
  remark?: string;
}

interface PaymentFormValues {
  type: ManualPaymentType;
  name?: string;
  account: string;
}

function formatPaymentType(type?: string) {
  if (!type) return "-";
  return MANUAL_PAYMENT_TYPE_OPTIONS.find((item) => item.value === type)?.label ?? type;
}

interface PasswordFormValues {
  password: string;
  confirmPassword: string;
}

export function ManualUserManagementPanel() {
  const [form] = Form.useForm<UserFormValues>();
  const [passwordForm] = Form.useForm<PasswordFormValues>();
  const [users, setUsers] = useState<ManualUserRecord[]>([]);
  const [channels, setChannels] = useState<ManualChannelRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [channelLoading, setChannelLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManualUserRecord | null>(null);
  const [parentOptions, setParentOptions] = useState<ManualUserParentOptionRecord[]>([]);
  const [parentLoading, setParentLoading] = useState(false);
  const [passwordDrawerOpen, setPasswordDrawerOpen] = useState(false);
  const [passwordUser, setPasswordUser] = useState<ManualUserRecord | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [passwordViewDrawerOpen, setPasswordViewDrawerOpen] = useState(false);
  const [passwordViewUser, setPasswordViewUser] = useState<ManualUserRecord | null>(null);
  const [passwordViewLoading, setPasswordViewLoading] = useState(false);
  const [pubTokenResult, setPubTokenResult] = useState<{ username: string; pubToken: string } | null>(null);
  const [paymentDrawerOpen, setPaymentDrawerOpen] = useState(false);
  const [paymentUser, setPaymentUser] = useState<ManualUserRecord | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<ManualPaymentMethodRecord[]>([]);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentForm] = Form.useForm<PaymentFormValues>();
  const paymentFormType = Form.useWatch("type", paymentForm);
  const [filters, setFilters] = useState({
    channel: "",
    keyword: "",
  });
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });

  // 调整积分
  const [adjustPointsForm] = Form.useForm<AdjustPointsFormValues>();
  const [adjustDrawerOpen, setAdjustDrawerOpen] = useState(false);
  // 积分明细（汇总 + 明细）抽屉，null 为关闭
  const [pointsHistoryUser, setPointsHistoryUser] = useState<ManualUserRecord | null>(null);
  const [adjustUser, setAdjustUser] = useState<ManualUserRecord | null>(null);
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [adjustPointsPreview, setAdjustPointsPreview] = useState<number | null>(null);
  // 弹框打开时生成一次的会话标记。serial = 会话标记 + 实际金额，
  // 这样"同一笔重试"是幂等的，而"改了金额再提交"会被当成新的一笔。
  const adjustSessionRef = useRef<string>("");

  // 结算配置
  const [settleForm] = Form.useForm<SettleFormValues>();
  const [settleDrawerOpen, setSettleDrawerOpen] = useState(false);
  const [settleUser, setSettleUser] = useState<ManualUserRecord | null>(null);
  const [settleLoading, setSettleLoading] = useState(false);
  const [settleSubmitting, setSettleSubmitting] = useState(false);
  const [settleChannels, setSettleChannels] = useState<SettleChannelRecord[]>([]);
  // 打开时已绑定的通道：停用了也要能在下拉里显示并原样保留
  const [settleBoundChannelId, setSettleBoundChannelId] = useState<number | null>(null);

  // 查看所有账号余额
  const [summaryDrawerOpen, setSummaryDrawerOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const summaryRequestSeqRef = useRef(0);
  const [summary, setSummary] = useState<ManualUserPointsSummaryRecord | null>(null);
  const [summaryUpdatedTime, setSummaryUpdatedTime] = useState<Dayjs | null>(null);
  const [excludedUsers, setExcludedUsers] = useState<ExcludedPointsUser[]>([]);
  const [excludeOptions, setExcludeOptions] = useState<ExcludedPointsUser[]>([]);
  const [excludeSearching, setExcludeSearching] = useState(false);
  const excludeSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 只认最后一次搜索的结果，避免先发后到的响应把下拉刷回旧关键字
  const excludeSearchSeqRef = useRef(0);

  const loadUsers = async (pageIndex = pagination.current, pageSize = pagination.pageSize) => {
    setLoading(true);
    try {
      const result = await fetchManualUsers({
        channel: filters.channel.trim() || undefined,
        username: filters.keyword.trim() || undefined,
        pageIndex,
        pageSize,
      });
      setUsers(result.data);
      setPagination((current) => ({ ...current, current: pageIndex, pageSize, total: result.total }));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载人工用户失败");
      setUsers([]);
      setPagination((current) => ({ ...current, total: 0 }));
    } finally {
      setLoading(false);
    }
  };

  const loadChannels = async () => {
    setChannelLoading(true);
    try {
      const result = await fetchManualChannels();
      setChannels(result);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载渠道选项失败");
      setChannels([]);
    } finally {
      setChannelLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
    void loadChannels();
  }, []);

  // 排除用户是偏好设置，只落在当前浏览器，不写后端。
  useEffect(() => {
    setExcludedUsers(readExcludedUsers());
  }, []);

  useEffect(
    () => () => {
      if (excludeSearchTimerRef.current) {
        clearTimeout(excludeSearchTimerRef.current);
      }
    },
    [],
  );

  const watchedChannel = Form.useWatch("channel", form);
  const watchedRole = Form.useWatch("role", form);
  // 只有新增普通用户时才能选上级（管理员不挂上级，编辑不改上下级关系）
  const parentSelectable = modalOpen && !editingUser && watchedRole !== "admin";

  // 换渠道就清掉已选的上级，重新拉该渠道的管理员；只认最后一次请求的结果
  useEffect(() => {
    if (!parentSelectable) {
      return;
    }
    form.setFieldValue("parentUserId", undefined);
    const channel = (watchedChannel || "").trim();
    if (!channel) {
      setParentOptions([]);
      return;
    }
    let cancelled = false;
    setParentLoading(true);
    fetchManualUserParentOptions(channel)
      .then((result) => {
        if (!cancelled) {
          setParentOptions(result);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setParentOptions([]);
          message.error(error instanceof Error ? error.message : "加载上级失败");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setParentLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [form, parentSelectable, watchedChannel]);

  const parentSelectOptions = useMemo(
    () => parentOptions.map((item) => ({ label: `${item.username}（ID ${item.id}）`, value: item.id })),
    [parentOptions],
  );

  const channelOptions = useMemo(
    () =>
      channels.map((item) => ({
        label: item.name ? `${item.name}${item.code ? ` (${item.code})` : ""}` : item.code,
        value: item.code,
      })),
    [channels],
  );

  const channelNameMap = useMemo(
    () =>
      new Map(
        channels.map((item) => [
          item.code,
          item.name ? `${item.name}${item.code ? ` (${item.code})` : ""}` : item.code,
        ]),
      ),
    [channels],
  );

  const stats = useMemo(
    () => [
      { label: "人工用户总数", value: pagination.total },
      { label: "当前页数量", value: users.length },
    ],
    [pagination.total, users],
  );

  const openCreateModal = () => {
    setEditingUser(null);
    form.setFieldsValue({
      username: "",
      password: "",
      channel: "",
      parentUserId: undefined,
      inventCode: "",
      alipayName: "",
      alipayAccount: "",
      role: "user",
    });
    setModalOpen(true);
  };

  const openEditModal = async (record: ManualUserRecord) => {
    setSubmitting(true);
    try {
      const detail = await fetchManualUserDetail(record.username);
      setEditingUser(detail);
      form.setFieldsValue(toFormValues(detail));
      setModalOpen(true);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载用户详情失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    const values = await form.validateFields();
    const payload = {
      username: values.username.trim(),
      channel: values.channel?.trim() || undefined,
      inventCode: values.inventCode?.trim() || undefined,
      alipayName: values.alipayName?.trim() || undefined,
      alipayAccount: values.alipayAccount?.trim() || undefined,
      role: values.role?.trim() || undefined,
    };

    setSubmitting(true);
    try {
      if (editingUser) {
        await updateManualUser(payload);
      } else {
        await createManualUser({
          ...payload,
          password: values.password!.trim(),
          parentUserId: values.role === "admin" ? undefined : values.parentUserId ?? undefined,
        });
      }
      message.success(editingUser ? "人工用户已更新" : "人工用户已创建");
      setModalOpen(false);
      setEditingUser(null);
      await loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存人工用户失败");
    } finally {
      setSubmitting(false);
    }
  };

  const openChangePasswordDrawer = (record: ManualUserRecord) => {
    setPasswordUser(record);
    passwordForm.resetFields();
    setPasswordDrawerOpen(true);
  };

  const openPasswordViewDrawer = async (record: ManualUserRecord) => {
    setPasswordViewUser(null);
    setPasswordViewDrawerOpen(true);
    setPasswordViewLoading(true);
    try {
      setPasswordViewUser(await fetchManualUserDetail(record.username));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载用户密码失败");
      setPasswordViewDrawerOpen(false);
    } finally {
      setPasswordViewLoading(false);
    }
  };

  const handleBanUser = async (record: ManualUserRecord) => {
    try {
      await banManualUser(record.id);
      message.success("用户已封禁");
      await loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "封禁用户失败");
    }
  };

  const handleUnbanUser = async (record: ManualUserRecord) => {
    try {
      await unbanManualUser(record.id);
      message.success("用户已解封，密码已换成封禁时的新密码，请在「查看密码」里查看后告知用户");
      await loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "解封用户失败");
    }
  };

  const handleUnlockLogin = async (record: ManualUserRecord) => {
    try {
      const result = await unlockManualUserLogin(record.id);
      message.success(result || "已解除登录锁定");
      await loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "解除登录锁定失败");
    }
  };

  const handleResetTotp = async (record: ManualUserRecord) => {
    try {
      const result = await resetManualUserTotp(record.id);
      message.success(result || "谷歌验证码已重置");
      await loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "重置谷歌验证码失败");
    }
  };

  const handleResetPubToken = async (record: ManualUserRecord) => {
    try {
      const pubToken = await resetManualUserPubToken(record.id);
      message.success("秘钥已重置");
      setPubTokenResult({ username: record.username, pubToken: pubToken ?? "" });
    } catch (error) {
      message.error(error instanceof Error ? error.message : "重置秘钥失败");
    }
  };

  const handlePasswordSubmit = async () => {
    if (!passwordUser) {
      return;
    }
    const values = await passwordForm.validateFields();
    setPasswordSubmitting(true);
    try {
      await changeManualUserPassword({
        username: passwordUser.username,
        password: values.password.trim(),
      });
      message.success("密码已修改");
      setPasswordDrawerOpen(false);
      setPasswordUser(null);
      passwordForm.resetFields();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "修改密码失败");
    } finally {
      setPasswordSubmitting(false);
    }
  };

  // 表单按类型回填：该类型已有记录就是修改，没有就是新增。
  const fillPaymentForm = (type: ManualPaymentType, methods: ManualPaymentMethodRecord[]) => {
    const existing = methods.find((item) => item.type === type);
    paymentForm.setFieldsValue({ type, name: existing?.name || "", account: existing?.account || "" });
  };

  const loadPaymentMethods = async (record: ManualUserRecord) => {
    setPaymentLoading(true);
    try {
      const result = await fetchManualUserPaymentMethods({
        username: record.username,
        channel: record.channel || undefined,
      });
      setPaymentMethods(result);
      return result;
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载支付信息失败");
      return [];
    } finally {
      setPaymentLoading(false);
    }
  };

  const openPaymentDrawer = async (record: ManualUserRecord) => {
    setPaymentUser(record);
    setPaymentMethods([]);
    paymentForm.resetFields();
    setPaymentDrawerOpen(true);
    const result = await loadPaymentMethods(record);
    fillPaymentForm((result[0]?.type as ManualPaymentType) || "ALIPAY", result);
  };

  const closePaymentDrawer = () => {
    setPaymentDrawerOpen(false);
    setPaymentUser(null);
    setPaymentMethods([]);
    paymentForm.resetFields();
  };

  const handlePaymentSubmit = async () => {
    if (!paymentUser) return;
    const values = await paymentForm.validateFields();
    setPaymentSubmitting(true);
    try {
      await saveManualUserPaymentMethod({
        userId: paymentUser.id,
        type: values.type,
        name: values.name?.trim() || undefined,
        account: values.account.trim(),
      });
      message.success(`${formatPaymentType(values.type)}已保存`);
      const result = await loadPaymentMethods(paymentUser);
      fillPaymentForm(values.type, result);
      // 支付宝信息同时显示在用户编辑表单里，刷新列表保持一致
      if (values.type === "ALIPAY") void loadUsers();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存支付方式失败");
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const openAdjustPointsDrawer = (record: ManualUserRecord) => {
    setAdjustUser(record);
    setAdjustPointsPreview(null);
    adjustSessionRef.current = Date.now().toString(36);
    adjustPointsForm.resetFields();
    setAdjustDrawerOpen(true);
  };

  const closeAdjustPointsDrawer = () => {
    setAdjustDrawerOpen(false);
    setAdjustUser(null);
    setAdjustPointsPreview(null);
    adjustPointsForm.resetFields();
  };

  const handleAdjustPointsSubmit = async () => {
    if (!adjustUser) {
      return;
    }
    const values = await adjustPointsForm.validateFields();
    setAdjustSubmitting(true);
    try {
      await adjustManualUserPoints({
        userId: adjustUser.id,
        points: Number(values.points),
        description: values.description.trim(),
        serial: buildAdjustSerial(adjustUser.id, adjustSessionRef.current, Number(values.points)),
      });
      message.success("积分调整成功");
      closeAdjustPointsDrawer();
      await loadUsers(pagination.current);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "积分调整失败");
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const openSettleDrawer = async (record: ManualUserRecord) => {
    setSettleUser(record);
    setSettleBoundChannelId(null);
    settleForm.resetFields();
    setSettleDrawerOpen(true);
    setSettleLoading(true);
    try {
      const [channelList, config] = await Promise.all([fetchSettleChannels(), fetchUserSettleConfig(record.id)]);
      setSettleChannels(channelList);
      setSettleBoundChannelId(config?.settleChannelId ?? null);
      settleForm.setFieldsValue({
        settleCurrency: config?.settleCurrency,
        settleChannelId: config?.settleChannelId ?? null,
        remark: config?.remark ?? "",
      });
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载结算配置失败");
    } finally {
      setSettleLoading(false);
    }
  };

  const closeSettleDrawer = () => {
    setSettleDrawerOpen(false);
    setSettleUser(null);
    settleForm.resetFields();
  };

  const handleSettleSubmit = async () => {
    if (!settleUser) {
      return;
    }
    const values = await settleForm.validateFields();
    if (!values.settleCurrency) {
      return;
    }
    setSettleSubmitting(true);
    try {
      await saveUserSettleConfig(settleUser.id, {
        settleCurrency: values.settleCurrency,
        settleChannelId: values.settleChannelId ?? null,
        remark: values.remark?.trim() || undefined,
      });
      message.success("结算配置已保存");
      closeSettleDrawer();
      await loadUsers(pagination.current);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存结算配置失败");
    } finally {
      setSettleSubmitting(false);
    }
  };

  const settleChannelOptions = settleChannels
    .filter((item) => item.enabled || item.id === settleBoundChannelId)
    .map((item) => ({
      label: `${item.name}（代收 ${formatRate(item.collectFeeRate)} / 代付 ${formatRate(item.payoutFeeRate)}）${
        item.enabled ? "" : " · 已停用"
      }`,
      value: item.id,
    }));

  const openSummaryDrawer = () => {
    setSummaryDrawerOpen(true);
    void loadSummary();
  };

  const loadSummary = async () => {
    const seq = ++summaryRequestSeqRef.current;
    setSummaryLoading(true);
    try {
      const result = await fetchManualUserPointsSummary({
        updatedTime: summaryUpdatedTime ? summaryUpdatedTime.format(SUMMARY_TIME_FORMAT) : undefined,
        excludedUserIds: excludedUsers.map((item) => item.userId).join(","),
      });
      if (seq === summaryRequestSeqRef.current) setSummary(result);
    } catch (error) {
      if (seq !== summaryRequestSeqRef.current) return;
      message.error(error instanceof Error ? error.message : "统计账号余额失败");
      setSummary(null);
    } finally {
      if (seq === summaryRequestSeqRef.current) setSummaryLoading(false);
    }
  };

  // 排除用户下拉：按用户名模糊搜索 barry app_user，防抖 300ms。
  const searchExcludeCandidates = (keyword: string) => {
    if (excludeSearchTimerRef.current) {
      clearTimeout(excludeSearchTimerRef.current);
    }
    const seq = ++excludeSearchSeqRef.current;
    setExcludeSearching(false);
    const normalized = keyword.trim();
    if (!normalized) {
      setExcludeOptions([]);
      return;
    }
    excludeSearchTimerRef.current = setTimeout(() => {
      setExcludeSearching(true);
      fetchBarryAppUsers({ username: normalized, pageIndex: 1, pageSize: 20 })
        .then((page) => {
          if (seq !== excludeSearchSeqRef.current) {
            return;
          }
          setExcludeOptions(
            (Array.isArray(page.data) ? page.data : [])
              .map((user) => ({ userId: Number(user.userId), username: user.username || String(user.userId) }))
              .filter((user) => Number.isSafeInteger(user.userId) && user.userId > 0),
          );
        })
        .catch((error: unknown) => {
          if (seq !== excludeSearchSeqRef.current) {
            return;
          }
          message.error(error instanceof Error ? error.message : "搜索用户失败");
          setExcludeOptions([]);
        })
        .finally(() => {
          if (seq === excludeSearchSeqRef.current) {
            setExcludeSearching(false);
          }
        });
    }, 300);
  };

  const changeExcludedUsers = (next: ExcludedPointsUser[]) => {
    summaryRequestSeqRef.current += 1;
    setSummaryLoading(false);
    setExcludedUsers(next);
    writeExcludedUsers(next);
    // 条件变了就先清空结果，避免旧数字配新条件被误读
    setSummary(null);
  };

  const paymentColumns: ColumnsType<ManualPaymentMethodRecord> = [
    {
      title: "类型",
      dataIndex: "type",
      width: 100,
      render: (value?: string) => formatPaymentType(value),
    },
    {
      title: "名称",
      dataIndex: "name",
      width: 140,
      render: (value?: string) => value || "-",
    },
    {
      title: "账号",
      dataIndex: "account",
      render: (value?: string) => <Text style={{ wordBreak: "break-all" }}>{value || "-"}</Text>,
    },
    {
      title: "操作",
      key: "action",
      width: 80,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => fillPaymentForm(record.type as ManualPaymentType, paymentMethods)}
        >
          修改
        </Button>
      ),
    },
  ];

  const columns: ColumnsType<ManualUserRecord> = [
    {
      title: "用户名",
      dataIndex: "username",
      width: 180,
      render: (value: string, record) => (
        <Space direction="vertical" size={2}>
          <Text style={{ color: "var(--manager-text)", fontWeight: 600 }}>{value || "-"}</Text>
          <Text type="secondary">{formatUserRole(record.role)}</Text>
          {record.banned ? (
            <Tooltip title="当前处于封禁状态：不能登录、不能取任务，可在操作栏解封">
              <Tag color="red" style={{ marginInlineEnd: 0, width: "fit-content" }}>
                已封禁
              </Tag>
            </Tooltip>
          ) : null}
          {record.loginLocked ? (
            <Tooltip title="输错密码次数过多被锁定登录，可在操作栏解锁">
              <Tag color="orange" style={{ marginInlineEnd: 0, width: "fit-content" }}>
                登录锁定
              </Tag>
            </Tooltip>
          ) : null}
          {record.banCount > 0 ? (
            <Tooltip title="历史封禁次数，解封后不会归零">
              <Tag style={{ marginInlineEnd: 0, width: "fit-content" }}>封禁过 {record.banCount} 次</Tag>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
    {
      title: "用户ID",
      dataIndex: "id",
      width: 120,
      render: (value: number) => value || "-",
    },
    {
      title: "渠道 / 邀请码",
      key: "channel",
      width: 180,
      render: (_, record) => (
        <Space direction="vertical" size={2}>
          <Text>{resolveChannelLabel(record.channel, channelNameMap)}</Text>
          <Text type="secondary">{record.inventCode || "无邀请码"}</Text>
        </Space>
      ),
    },
    {
      title: "当前余额",
      dataIndex: "activePoints",
      width: 160,
      align: "right",
      render: (value?: number) => <PointsCell value={value} />,
    },
    {
      title: "当前冻结金额",
      dataIndex: "blockPoints",
      width: 160,
      align: "right",
      render: (value?: number) => <PointsCell value={value} />,
    },
    {
      title: "结算方式",
      key: "settle",
      width: 160,
      render: (_, record) =>
        record.settleCurrency ? (
          <Space direction="vertical" size={2}>
            <Tag color={record.settleCurrency === "USDT" ? "cyan" : "gold"} style={{ marginInlineEnd: 0, width: "fit-content" }}>
              {resolveSettleCurrencyText(record.settleCurrency)}
            </Tag>
            <Text type="secondary">{record.settleChannelName || "未选通道"}</Text>
          </Space>
        ) : (
          <Text type="secondary">未配置</Text>
        ),
    },
    {
      title: "更新时间",
      dataIndex: "updatedTime",
      width: 180,
      render: (value?: string) => formatDateTime(value),
    },
    {
      title: "操作",
      key: "actions",
      fixed: "right",
      // 动作带文字会超宽，表格是 table-layout: fixed，超出的按钮会直接画到固定列外面。
      // 和渠道、商品列表一致改成图标 + Tooltip：最多 11 个按钮（封禁/解封二选一，被锁时多一个解锁，绑了谷歌验证时多一个重置），
      // 34px 按钮 × 11 + 间距 4 × 10 + 单元格左右内边距 32 = 446，列宽留到 468，缩放或主题调 controlHeight 时也不会顶破。
      width: 468,
      render: (_, record) => (
        <Space size={4} wrap={false}>
          <Tooltip title="编辑">
            <Button type="text" aria-label="编辑" icon={<EditOutlined />} onClick={() => void openEditModal(record)} />
          </Tooltip>
          <Tooltip title="查看密码">
            <Button
              type="text"
              aria-label="查看密码"
              icon={<EyeOutlined />}
              onClick={() => void openPasswordViewDrawer(record)}
            />
          </Tooltip>
          <Tooltip title="修改密码">
            <Button
              type="text"
              aria-label="修改密码"
              icon={<KeyOutlined />}
              onClick={() => openChangePasswordDrawer(record)}
            />
          </Tooltip>
          <Popconfirm
            title="重置秘钥"
            description="旧秘钥立即失效，用户要换新秘钥才能继续取任务"
            okText="确认重置"
            cancelText="取消"
            onConfirm={() => handleResetPubToken(record)}
          >
            <Tooltip title="修改秘钥">
              <Button type="text" aria-label="修改秘钥" icon={<SafetyCertificateOutlined />} />
            </Tooltip>
          </Popconfirm>
          {record.banned ? (
            <Popconfirm
              title="解封用户"
              description="只把账号改回可用，密码和秘钥沿用封禁时换的新值；解封后在「查看密码」里查看密码告诉用户"
              okText="确认解封"
              cancelText="取消"
              onConfirm={() => handleUnbanUser(record)}
            >
              <Tooltip title="解封">
                <Button type="text" aria-label="解封" icon={<CheckCircleOutlined />} />
              </Tooltip>
            </Popconfirm>
          ) : (
            <Popconfirm
              title="封禁用户"
              description="账号置为封禁，秘钥和密码都换成随机值，用户立即无法取任务和登录；可随时解封"
              okText="确认封禁"
              okButtonProps={{ danger: true }}
              cancelText="取消"
              onConfirm={() => handleBanUser(record)}
            >
              <Tooltip title="封禁">
                <Button type="text" danger aria-label="封禁" icon={<StopOutlined />} />
              </Tooltip>
            </Popconfirm>
          )}
          {record.loginLocked ? (
            <Popconfirm
              title="解除登录锁定"
              description="清掉输错密码造成的锁定，用户可以马上重新登录；如果客户端还在用错的密码，会再次被锁"
              okText="确认解锁"
              cancelText="取消"
              onConfirm={() => handleUnlockLogin(record)}
            >
              <Tooltip title="解锁登录">
                <Button type="text" aria-label="解锁登录" icon={<UnlockOutlined />} />
              </Tooltip>
            </Popconfirm>
          ) : null}
          {record.totpBound ? (
            <Popconfirm
              title="重置谷歌验证"
              description="清除该用户绑定的谷歌验证码：下次网页登录不再需要验证码，可以重新绑定；已登录的网页会被踢下线"
              okText="确认重置"
              cancelText="取消"
              onConfirm={() => handleResetTotp(record)}
            >
              <Tooltip title="重置谷歌验证">
                <Button type="text" aria-label="重置谷歌验证" icon={<MobileOutlined />} />
              </Tooltip>
            </Popconfirm>
          ) : null}
          <Tooltip title="支付信息">
            <Button
              type="text"
              aria-label="支付信息"
              icon={<CreditCardOutlined />}
              onClick={() => void openPaymentDrawer(record)}
            />
          </Tooltip>
          <Tooltip title="调整积分">
            <Button
              type="text"
              aria-label="调整积分"
              icon={<WalletOutlined />}
              onClick={() => openAdjustPointsDrawer(record)}
            />
          </Tooltip>
          <Tooltip title="积分明细">
            <Button
              type="text"
              aria-label="积分明细"
              icon={<HistoryOutlined />}
              onClick={() => setPointsHistoryUser(record)}
            />
          </Tooltip>
          <Tooltip title="结算配置">
            <Button
              type="text"
              aria-label="结算配置"
              icon={<AccountBookOutlined />}
              onClick={() => void openSettleDrawer(record)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div className="manager-page-stack">
      <section className="manager-stats-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        {stats.map((item) => (
          <div key={item.label} className="manager-data-card">
            <div className="manager-section-label">{item.label}</div>
            <div className="manager-display-title" style={{ fontSize: 32, marginTop: 12 }}>
              {item.value}
            </div>
          </div>
        ))}
      </section>

      <section className="manager-data-card manager-toolbar-panel">
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "space-between" }}>
          <Space wrap size={12}>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              className="manager-filter-input"
              placeholder="选择渠道"
              value={filters.channel}
              options={channelOptions}
              loading={channelLoading}
              onChange={(value) => setFilters((current) => ({ ...current, channel: value ?? "" }))}
              style={{ width: 200, maxWidth: "100%", height: 44 }}
            />
            <Input
              className="manager-filter-input"
              placeholder="搜索用户名、角色或邀请码"
              prefix={<SearchOutlined />}
              value={filters.keyword}
              onChange={(event) => setFilters((current) => ({ ...current, keyword: event.target.value }))}
              style={{ width: 320, maxWidth: "100%", height: 44 }}
            />
            <Button type="primary" onClick={() => void loadUsers(1)}>
              查询
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => void loadUsers(1)}>
              刷新
            </Button>
          </Space>

          <Space>
            <Button icon={<DatabaseOutlined />} onClick={openSummaryDrawer}>
              查看所有账号余额
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>
              新增人工用户
            </Button>
          </Space>
        </div>

        <Table
          rowKey={(record) => `${record.id || 0}-${record.username}`}
          loading={loading}
          dataSource={users}
          columns={columns}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showSizeChanger: false,
            onChange: (page, pageSize) => void loadUsers(page, pageSize),
          }}
          // 各列宽度合计 1420，和 scroll.x 保持一致，避免列被压缩后内容溢出
          scroll={{ x: 1456 }}
          style={{ marginTop: 20 }}
        />
      </section>

      <WorkspaceDrawer
        title={editingUser ? "编辑人工用户" : "新增人工用户"}
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingUser(null);
        }}
        okText={editingUser ? "保存更新" : "创建用户"}
        submitting={submitting}
        width={600}
        onSubmit={handleSubmit}
      >
        <Form className="manager-form-skin" form={form} layout="vertical" initialValues={{ role: "user" }} preserve={false}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: "请输入用户名" }]}>
            <Input placeholder="请输入 Barry 用户名" disabled={Boolean(editingUser)} />
          </Form.Item>
          {!editingUser && (
            <Form.Item name="password" label="密码" rules={[{ required: true, message: "请输入密码" }]}>
              <Input.Password placeholder="请输入密码" />
            </Form.Item>
          )}
          <Form.Item
            name="channel"
            label="渠道"
            rules={editingUser ? undefined : [{ required: true, message: "请选择渠道" }]}
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="请选择渠道"
              options={channelOptions}
              loading={channelLoading}
            />
          </Form.Item>
          {parentSelectable ? (
            <Form.Item
              name="parentUserId"
              label="上级"
              extra="选填。只能选所选渠道的管理员，不选就没有上级；绑定后该用户做任务，上级有提成。"
            >
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={watchedChannel ? "不选则没有上级" : "请先选择渠道"}
                disabled={!watchedChannel}
                options={parentSelectOptions}
                loading={parentLoading}
                notFoundContent={parentLoading ? "加载中..." : "该渠道没有可选的管理员"}
              />
            </Form.Item>
          ) : null}
          <Form.Item name="inventCode" label="邀请码">
            <Input placeholder="请输入邀请码" />
          </Form.Item>
          <Form.Item name="alipayName" label="支付宝姓名">
            <Input placeholder="请输入支付宝实名" />
          </Form.Item>
          <Form.Item name="alipayAccount" label="支付宝账号">
            <Input placeholder="请输入支付宝账号" />
          </Form.Item>
          <Form.Item
            name="role"
            label="角色"
            rules={[{ required: true, message: "请选择角色" }]}
            extra="管理员可以作为同渠道用户的上级（新增用户时选择）。"
          >
            <Select options={USER_ROLE_OPTIONS} placeholder="请选择角色" />
          </Form.Item>
        </Form>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={settleUser ? `结算配置 · ${settleUser.username}` : "结算配置"}
        open={settleDrawerOpen}
        onClose={closeSettleDrawer}
        okText="保存配置"
        submitting={settleSubmitting}
        width={520}
        onSubmit={handleSettleSubmit}
      >
        <Form className="manager-form-skin" form={settleForm} layout="vertical" preserve={false} disabled={settleLoading}>
          <Form.Item name="settleCurrency" label="结算方式" rules={[{ required: true, message: "请选择结算方式" }]}>
            <Radio.Group options={settleCurrencyOptions} optionType="button" buttonStyle="solid" />
          </Form.Item>
          <Form.Item name="settleChannelId" label="结算通道" extra="只能选择启用中的通道，可在「人工 - 结算通道」维护。">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="不指定通道"
              loading={settleLoading}
              options={settleChannelOptions}
            />
          </Form.Item>
          <Form.Item name="remark" label="备注" rules={[{ max: 255, message: "备注不能超过 255 个字符" }]}>
            <Input.TextArea rows={3} placeholder="例如：U 地址、结算周期等说明" />
          </Form.Item>
        </Form>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={passwordUser ? `修改密码 · ${passwordUser.username}` : "修改密码"}
        open={passwordDrawerOpen}
        onClose={() => {
          setPasswordDrawerOpen(false);
          setPasswordUser(null);
          passwordForm.resetFields();
        }}
        okText="确认修改"
        submitting={passwordSubmitting}
        width={480}
        onSubmit={handlePasswordSubmit}
      >
        <Form className="manager-form-skin" form={passwordForm} layout="vertical" preserve={false}>
          <Form.Item name="password" label="新密码" rules={[{ required: true, message: "请输入新密码" }]}>
            <Input.Password placeholder="请输入新密码" autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label="确认新密码"
            dependencies={["password"]}
            rules={[
              { required: true, message: "请再次输入新密码" },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  return !value || getFieldValue("password") === value
                    ? Promise.resolve()
                    : Promise.reject(new Error("两次输入的密码不一致"));
                },
              }),
            ]}
          >
            <Input.Password placeholder="请再次输入新密码" autoComplete="new-password" />
          </Form.Item>
        </Form>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={pubTokenResult ? `新秘钥 · ${pubTokenResult.username}` : "新秘钥"}
        open={pubTokenResult !== null}
        cancelText="关闭"
        width={480}
        onClose={() => setPubTokenResult(null)}
      >
        <Form className="manager-form-skin" layout="vertical">
          <Form.Item label="秘钥（pubToken）" extra="旧秘钥已失效，请把新秘钥发给用户">
            <Typography.Paragraph copyable={{ text: pubTokenResult?.pubToken }} style={{ marginBottom: 0 }}>
              <Text code>{pubTokenResult?.pubToken}</Text>
            </Typography.Paragraph>
          </Form.Item>
        </Form>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={passwordViewUser ? `用户密码 · ${passwordViewUser.username}` : "用户密码"}
        open={passwordViewDrawerOpen}
        cancelText="关闭"
        width={480}
        onClose={() => {
          setPasswordViewDrawerOpen(false);
          setPasswordViewUser(null);
        }}
      >
        {passwordViewLoading ? (
          <Text type="secondary">正在加载...</Text>
        ) : (
          <Form className="manager-form-skin" layout="vertical">
            <Form.Item
              label="密码"
              extra={passwordViewUser?.banned ? "该用户已封禁；解封后再打开这里，看到的就是登录密码" : undefined}
            >
              <Input.Password value={passwordViewUser?.originalPassword || ""} readOnly visibilityToggle />
            </Form.Item>
          </Form>
        )}
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={adjustUser ? `调整积分 · ${adjustUser.username}` : "调整积分"}
        open={adjustDrawerOpen}
        okText="确认调整"
        submitting={adjustSubmitting}
        width={560}
        onClose={closeAdjustPointsDrawer}
        onSubmit={handleAdjustPointsSubmit}
      >
        {adjustUser ? (
          <>
            <Descriptions size="small" column={1} style={{ marginBottom: 20 }}>
              <Descriptions.Item label="用户名">{adjustUser.username || "-"}</Descriptions.Item>
              <Descriptions.Item label="用户ID">{adjustUser.id || "-"}</Descriptions.Item>
              <Descriptions.Item label="当前余额">
                {`${formatPoints(adjustUser.activePoints)}（${formatPointsAsYuan(adjustUser.activePoints)}）`}
              </Descriptions.Item>
              <Descriptions.Item label="当前冻结金额">
                {`${formatPoints(adjustUser.blockPoints)}（${formatPointsAsYuan(adjustUser.blockPoints)}）`}
              </Descriptions.Item>
            </Descriptions>
            <Form<AdjustPointsFormValues>
              className="manager-form-skin"
              form={adjustPointsForm}
              layout="vertical"
              preserve={false}
              onValuesChange={(changed) => {
                if ("points" in changed) {
                  const next = Number(changed.points);
                  setAdjustPointsPreview(Number.isFinite(next) ? next : null);
                }
              }}
            >
              <Form.Item
                name="points"
                label="调整积分"
                extra={buildAdjustPreview(adjustPointsPreview, adjustUser.activePoints)}
                rules={[
                  { required: true, message: "请输入调整积分" },
                  {
                    validator: (_, value) => {
                      if (value === null || value === undefined || value === "") {
                        // 交给 required 规则报"请输入调整积分"，否则 Number(null) === 0 会误报"不能为 0"
                        return Promise.resolve();
                      }
                      const points = Number(value);
                      if (!Number.isFinite(points) || points === 0) {
                        return Promise.reject(new Error("调整积分不能为 0"));
                      }
                      if (!Number.isSafeInteger(points)) {
                        return Promise.reject(new Error("调整积分必须是整数"));
                      }
                      if (Number(adjustUser.activePoints || 0) + points < 0) {
                        return Promise.reject(new Error("扣减后余额不能为负"));
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <InputNumber
                  style={{ width: "100%" }}
                  precision={0}
                  step={POINTS_PER_YUAN}
                  placeholder="正数增加，负数扣减，单位：积分"
                />
              </Form.Item>
              <Form.Item
                name="description"
                label="调整原因"
                rules={[{ required: true, whitespace: true, message: "请输入调整原因" }]}
              >
                <Input.TextArea rows={3} maxLength={200} showCount placeholder="会记录到用户的积分明细里" />
              </Form.Item>
            </Form>
            <Text type="secondary">
              提交后会产生一条积分明细，并同步更新账户余额；冻结金额由提现流程维护，此处不会改动。
            </Text>
          </>
        ) : null}
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title="所有账号余额"
        open={summaryDrawerOpen}
        cancelText="关闭"
        width={760}
        onClose={() => {
          summaryRequestSeqRef.current += 1;
          setSummaryLoading(false);
          setSummaryDrawerOpen(false);
        }}
      >
        <div className="manager-page-stack">
          <section className="manager-data-card manager-toolbar-panel">
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Space wrap size={12} align="start">
                <DatePicker
                  showTime
                  format={SUMMARY_TIME_FORMAT}
                  value={summaryUpdatedTime}
                  placeholder="更新时间 ≥（留空=全部账号）"
                  style={{ width: 260 }}
                  onChange={(value) => {
                    summaryRequestSeqRef.current += 1;
                    setSummaryLoading(false);
                    setSummaryUpdatedTime(value);
                    // 条件变了就先清空结果，避免旧数字配新条件被误读
                    setSummary(null);
                  }}
                />
                <Button type="primary" loading={summaryLoading} onClick={() => void loadSummary()}>
                  统计
                </Button>
                <Button
                  disabled={excludedUsers.length === 0}
                  onClick={() => changeExcludedUsers([])}
                >
                  清空排除
                </Button>
              </Space>
              <Text type="secondary">仅统计该时间之后有积分变动的账号（user_points 更新时间）。</Text>
              <Select<number[]>
                mode="multiple"
                allowClear
                showSearch
                filterOption={false}
                loading={excludeSearching}
                placeholder="排除哪些用户（按用户名搜索，选择结果会保存在本机）"
                style={{ width: "100%" }}
                value={excludedUsers.map((item) => item.userId)}
                options={buildExcludeOptions(excludedUsers, excludeOptions)}
                onSearch={searchExcludeCandidates}
                onChange={(userIds) => {
                  const known = new Map(
                    [...excludedUsers, ...excludeOptions].map((item) => [item.userId, item.username]),
                  );
                  changeExcludedUsers(
                    userIds.map((userId) => ({ userId, username: known.get(userId) || String(userId) })),
                  );
                }}
                onBlur={() => setExcludeOptions([])}
              />
              <Text type="secondary">{`已排除 ${excludedUsers.length} 个用户，排除偏好只保存在当前浏览器。`}</Text>
            </Space>
          </section>

          <section
            className="manager-stats-grid"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
          >
            {[
              { label: "剩余总余额（余额 + 冻结）", value: summary?.totalPoints },
              { label: "其中：可用余额", value: summary?.activePoints },
              { label: "其中：冻结余额", value: summary?.blockPoints },
            ].map((item) => (
              <div key={item.label} className="manager-data-card">
                <div className="manager-section-label">{item.label}</div>
                <div className="manager-display-title" style={{ fontSize: 28, marginTop: 12 }}>
                  {summaryLoading ? "统计中..." : summary === null ? "—" : formatPoints(item.value)}
                </div>
                <Text type="secondary">
                  {summaryLoading ? " " : summary === null ? "点击「统计」查看" : formatPointsAsYuan(item.value)}
                </Text>
              </div>
            ))}
            <div className="manager-data-card">
              <div className="manager-section-label">统计账号数</div>
              <div className="manager-display-title" style={{ fontSize: 28, marginTop: 12 }}>
                {summaryLoading ? "统计中..." : summary === null ? "—" : Number(summary.accountNum || 0).toLocaleString("zh-CN")}
              </div>
              <Text type="secondary">{summaryUpdatedTime ? "该时间之后有变动的账号" : "全部账号"}</Text>
            </div>
          </section>
        </div>
      </WorkspaceDrawer>

      <WorkspaceDrawer
        title={paymentUser ? `支付信息 · ${paymentUser.username}` : "支付信息"}
        open={paymentDrawerOpen}
        cancelText="关闭"
        okText="保存支付方式"
        submitting={paymentSubmitting}
        okDisabled={paymentLoading}
        width={620}
        onClose={closePaymentDrawer}
        onSubmit={handlePaymentSubmit}
      >
        <div className="manager-section-label" style={{ marginBottom: 8 }}>已绑定</div>
        <Table<ManualPaymentMethodRecord>
          rowKey={(record) => `${record.id || 0}-${record.type}-${record.account}`}
          loading={paymentLoading}
          dataSource={paymentMethods}
          columns={paymentColumns}
          pagination={false}
          locale={{ emptyText: "暂无支付方式，可在下方新增" }}
        />

        <div className="manager-section-label" style={{ margin: "24px 0 8px" }}>
          {paymentMethods.some((item) => item.type === paymentFormType) ? "修改支付方式" : "新增支付方式"}
        </div>
        <Form className="manager-form-skin" form={paymentForm} layout="vertical" disabled={paymentLoading}>
          <Form.Item name="type" label="类型" rules={[{ required: true, message: "请选择支付方式类型" }]}>
            <Radio.Group
              options={MANUAL_PAYMENT_TYPE_OPTIONS}
              optionType="button"
              buttonStyle="solid"
              onChange={(event) => fillPaymentForm(event.target.value as ManualPaymentType, paymentMethods)}
            />
          </Form.Item>
          <Form.Item
            name="name"
            label={paymentFormType === "WALLET" ? "名称（可选）" : "账号名称"}
            rules={paymentFormType === "WALLET" ? [] : [{ required: true, whitespace: true, message: "请输入账号名称" }]}
          >
            <Input placeholder={paymentFormType === "WECHAT" ? "微信名称" : paymentFormType === "WALLET" ? "钱包备注" : "支付宝实名"} maxLength={64} />
          </Form.Item>
          <Form.Item
            name="account"
            label={paymentFormType === "WALLET" ? "钱包地址" : "账号"}
            rules={[{ required: true, whitespace: true, message: "请输入账号" }]}
          >
            <Input placeholder={paymentFormType === "WALLET" ? "钱包地址" : "收款账号"} maxLength={128} />
          </Form.Item>
          <Text type="secondary">同一类型只保留一条，已存在时保存会覆盖原来的信息。</Text>
        </Form>
      </WorkspaceDrawer>

      <UserPointsHistoryDrawer user={pointsHistoryUser} onClose={() => setPointsHistoryUser(null)} />
    </div>
  );
}

function toFormValues(record: ManualUserRecord): UserFormValues {
  return {
    username: record.username,
    channel: record.channel || "",
    inventCode: record.inventCode || "",
    alipayName: record.alipayName || "",
    alipayAccount: record.alipayAccount || "",
    role: record.role || "user",
  };
}

function formatDateTime(value?: string) {
  if (!value) {
    return "-";
  }
  return value.replace("T", " ").replace("Z", "");
}

function formatPoints(value?: number) {
  return `${Number(value || 0).toLocaleString("zh-CN")} 积分`;
}

function formatPointsAsYuan(value?: number) {
  return `≈ ¥${(Number(value || 0) / POINTS_PER_YUAN).toFixed(2)}`;
}

function PointsCell({ value }: { value?: number }) {
  return (
    <Space direction="vertical" size={0} style={{ alignItems: "flex-end" }}>
      <Text style={{ color: "var(--manager-text)", fontWeight: 600 }}>{formatPoints(value)}</Text>
      <Text type="secondary">{formatPointsAsYuan(value)}</Text>
    </Space>
  );
}

function buildAdjustPreview(points: number | null, currentPoints?: number) {
  if (points === null || !Number.isFinite(points) || points === 0) {
    return "正数增加、负数扣减，只作用于可用余额。";
  }
  const direction = points > 0 ? "增加" : "扣减";
  const magnitude = Math.abs(points);
  const nextPoints = Number(currentPoints || 0) + points;
  return `${direction} ${magnitude.toLocaleString("zh-CN")} 积分（${formatPointsAsYuan(magnitude)}），调整后余额 ${formatPoints(nextPoints)}`;
}

/** serial 落库列是 varchar(50)，这里 base36 时间戳 + 金额，长度远小于上限。 */
function buildAdjustSerial(userId: number, session: string, points: number) {
  return `ADJ_${userId}_${session}_${points}`.slice(0, 50);
}

function buildExcludeOptions(selected: ExcludedPointsUser[], candidates: ExcludedPointsUser[]) {
  // 已选项必须始终在 options 里，否则 antd 只显示裸 userId 而不是用户名。
  const merged = new Map(candidates.map((item) => [item.userId, item.username]));
  selected.forEach((item) => merged.set(item.userId, item.username));
  return Array.from(merged.entries()).map(([userId, username]) => ({
    label: `${username}（${userId}）`,
    value: userId,
  }));
}

function resolveChannelLabel(channel: string | undefined, channelNameMap: Map<string, string>) {
  if (!channel) {
    return "-";
  }
  return channelNameMap.get(channel) || channel;
}

/** 0.045 → 4.5% */
function formatRate(rate?: number) {
  return rate == null ? "-" : `${Number((Number(rate) * 100).toFixed(4))}%`;
}
