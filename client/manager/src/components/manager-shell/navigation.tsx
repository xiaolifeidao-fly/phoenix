"use client";

import {
  AccountBookOutlined,
  ApiOutlined,
  ApartmentOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  CalculatorOutlined,
  CloudServerOutlined,
  ControlOutlined,
  DashboardOutlined,
  FileDoneOutlined,
  FormOutlined,
  GlobalOutlined,
  LinkOutlined,
  MonitorOutlined,
  ReconciliationOutlined,
  RetweetOutlined,
  ShopOutlined,
  SolutionOutlined,
  TagsOutlined,
  UnorderedListOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import type { ReactNode } from "react";

/** 分组配色，对应 globals.css 中的 manager-nav-group-heading--* */
export type NavTone = "green" | "cyan" | "blue" | "violet" | "amber" | "orange";

export interface NavNode {
  /** 分组用短 key，叶子节点用路由路径 */
  key: string;
  label: string;
  icon?: ReactNode;
  /** 分组下方的英文小标，仅分组节点使用 */
  caption?: string;
  /** 分组主色，未指定时继承品牌色 */
  tone?: NavTone;
  children?: NavNode[];
}

/**
 * 导航单一配置源：侧边栏菜单、面包屑、页面标题都由它派生，
 * 新增页面只需在这里加一条。
 */
export const navTree: NavNode[] = [
  {
    key: "/manager-dashboard",
    icon: <DashboardOutlined />,
    label: "管理工作台",
    caption: "DASHBOARD",
    tone: "green",
  },
  {
    key: "upstream",
    icon: <CloudServerOutlined />,
    label: "上游",
    caption: "UPSTREAM",
    tone: "cyan",
    children: [
      { key: "/product/list", icon: <AppstoreOutlined />, label: "商品管理" },
      { key: "/product/overview", icon: <TagsOutlined />, label: "商品类目" },
      { key: "/upstream/community", icon: <GlobalOutlined />, label: "上游社区" },
      { key: "/user", icon: <SolutionOutlined />, label: "用户管理" },
      { key: "/order/list", icon: <FileDoneOutlined />, label: "订单管理" },
      { key: "/order/refund-batch", icon: <RetweetOutlined />, label: "批量退单" },
      // 暂时隐藏：订单列表
      // { key: "/order/records", icon: <UnorderedListOutlined />, label: "订单列表" },
    ],
  },
  {
    key: "manual",
    icon: <ControlOutlined />,
    label: "人工",
    caption: "MANUAL",
    tone: "violet",
    children: [
      {
        key: "/manual/user-management",
        icon: <SolutionOutlined />,
        label: "做单用户",
      },
      {
        key: "/manual/product-management",
        icon: <ShopOutlined />,
        label: "人工商品管理",
      },
      {
        key: "/manual/product-group-management",
        icon: <LinkOutlined />,
        label: "商品分组管理",
      },
      {
        key: "/manual/channel-management",
        icon: <ApartmentOutlined />,
        label: "渠道管理",
      },
      {
        key: "/manual/settle-channel-management",
        icon: <AccountBookOutlined />,
        label: "结算通道",
      },
      {
        key: "/manual/withdraw-settle",
        icon: <WalletOutlined />,
        label: "提现和结算管理",
      },
      {
        key: "/manual/task-statistics",
        icon: <BarChartOutlined />,
        label: "任务统计",
      },
      {
        key: "/manual/user-monitor",
        icon: <BarChartOutlined />,
        label: "用户做单监控",
      },
      {
        key: "/manual/order-details",
        icon: <UnorderedListOutlined />,
        label: "做单明细",
      },
      {
        key: "/manual/drop-repair-data",
        icon: <MonitorOutlined />,
        label: "监控补单数据",
      },
      // 暂时隐藏：提现审批
      // { key: "/manual/withdraw-approval", icon: <AuditOutlined />, label: "提现审批" },
    ],
  },
  {
    key: "reconciliation",
    icon: <ReconciliationOutlined />,
    label: "对账",
    caption: "RECONCILIATION",
    tone: "amber",
    children: [
      {
        key: "/reconciliation/workbench",
        icon: <AccountBookOutlined />,
        label: "对账工作台",
      },
      {
        key: "/reconciliation/manual-book",
        icon: <FormOutlined />,
        label: "人工记账",
      },
      {
        key: "/reconciliation/profit-calc",
        icon: <CalculatorOutlined />,
        label: "利润试算",
      },
    ],
  },
  {
    key: "integration",
    icon: <ApiOutlined />,
    label: "对接管理",
    caption: "INTEGRATION",
    tone: "blue",
    children: [
      { key: "/integration/dy-inventory", icon: <AppstoreOutlined />, label: "DY 设备库存" },
      { key: "/integration/dy-device", icon: <MonitorOutlined />, label: "DY 设备使用情况" },
      { key: "/integration/dy-debug", icon: <ControlOutlined />, label: "DY 接口调试" },
      { key: "/integration/dy-ip", icon: <GlobalOutlined />, label: "DY 代理 IP 管理" },
    ],
  },
  // 暂时隐藏：系统设置（租户管理 / 角色资源）
  // {
  //   key: "system",
  //   icon: <SafetyCertificateOutlined />,
  //   label: "系统设置",
  //   children: [
  //     { key: "/tenant/list", label: "租户管理" },
  //     { key: "/permission", label: "角色资源" },
  //   ],
  // },
];

/**
 * 未在侧边栏展示、但仍需要正确面包屑与标题的页面。
 */
const hiddenRoutes: Record<string, string[]> = {
  "/tenant/list": ["系统设置", "租户管理"],
  "/permission": ["系统设置", "角色资源"],
  "/manual/withdraw-approval": ["人工", "提现审批"],
};

/** 找出当前路径在导航树中的祖先链，用于面包屑与展开态 */
export function findNavTrail(pathname: string): string[] {
  for (const node of navTree) {
    if (node.key === pathname) {
      return [node.label];
    }
    const child = node.children?.find((item) => item.key === pathname);
    if (child) {
      return [node.label, child.label];
    }
  }
  return hiddenRoutes[pathname] ?? [];
}

/** 当前路径所属的父级分组 key，供菜单默认展开使用 */
export function findOpenKeys(pathname: string): string[] {
  const parent = navTree.find((node) =>
    node.children?.some((child) => child.key === pathname),
  );
  return parent ? [parent.key] : [];
}

/** 页面标题 = 面包屑末级 */
export function findPageTitle(pathname: string): string {
  const trail = findNavTrail(pathname);
  return trail.at(-1) ?? "管理控制台";
}
