"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { findPageTitle } from "./navigation";

/**
 * 多标签页工作区接管的路由清单。
 *
 * App Router 每次导航都会重新挂载 page 子树，缓存 layout 的 children 无效，
 * 因此这里直接登记每个路由对应的页面组件，默认由 TabWorkspace 保持挂载。
 *
 * 新增页面：在此加一条，key 与 navigation.tsx 中的路由 key 保持一致。
 */
const lazyPanel = (loader: () => Promise<{ default: ComponentType<any> }>) =>
  dynamic(loader, { ssr: false });

export const routeRegistry: Record<string, ComponentType<any>> = {
  "/manager-dashboard": lazyPanel(() =>
    import("@/app/(console)/manager-dashboard/components/ManagerDashboardPanel").then((m) => ({
      default: m.ManagerDashboardPanel,
    })),
  ),
  "/product/list": lazyPanel(() =>
    import("@/app/(console)/product/list/components/ProductManagementPanel").then((m) => ({
      default: m.ProductManagementPanel,
    })),
  ),
  "/product/overview": lazyPanel(() =>
    import("@/app/(console)/product/overview/components/ProductCategoryManagementPanel").then(
      (m) => ({ default: m.ProductCategoryManagementPanel }),
    ),
  ),
  "/upstream/community": lazyPanel(() =>
    import("@/app/(console)/upstream/community/components/UpstreamCommunityPanel").then((m) => ({
      default: m.UpstreamCommunityPanel,
    })),
  ),
  "/order/list": lazyPanel(() =>
    import("@/app/(console)/order/components/OrderManagementPanel").then((m) => ({
      default: m.OrderManagementPanel,
    })),
  ),
  "/order/records": lazyPanel(() =>
    import("@/app/(console)/order/components/OrderListPanel").then((m) => ({
      default: m.OrderListPanel,
    })),
  ),
  "/order/refund-batch": lazyPanel(() =>
    import("@/app/(console)/order/refund-batch/components/RefundBatchPanel").then((m) => ({
      default: m.RefundBatchPanel,
    })),
  ),
  "/manual/user-management": lazyPanel(() =>
    import("@/app/(console)/manual/user-management/components/ManualUserManagementPanel").then(
      (m) => ({ default: m.ManualUserManagementPanel }),
    ),
  ),
  "/manual/product-management": lazyPanel(() =>
    import(
      "@/app/(console)/manual/product-management/components/ManualProductManagementPanel"
    ).then((m) => ({ default: m.ManualProductManagementPanel })),
  ),
  "/manual/channel-management": lazyPanel(() =>
    import(
      "@/app/(console)/manual/channel-management/components/ManualChannelManagementPanel"
    ).then((m) => ({ default: m.ManualChannelManagementPanel })),
  ),
  "/manual/settle-channel-management": lazyPanel(() =>
    import(
      "@/app/(console)/manual/settle-channel-management/components/SettleChannelManagementPanel"
    ).then((m) => ({ default: m.SettleChannelManagementPanel })),
  ),
  "/manual/withdraw-settle": lazyPanel(() =>
    import("@/app/(console)/manual/withdraw-settle/components/WithdrawSettlePanel").then((m) => ({
      default: m.WithdrawSettlePanel,
    })),
  ),
  "/manual/task-statistics": lazyPanel(() =>
    import("@/app/(console)/manual/task-statistics/components/ManualTaskStatisticsPanel").then(
      (m) => ({ default: m.ManualTaskStatisticsPanel }),
    ),
  ),
  "/manual/user-monitor": lazyPanel(() =>
    import("@/app/(console)/manual/user-monitor/components/ManualUserMonitorPanel").then((m) => ({
      default: m.ManualUserMonitorPanel,
    })),
  ),
  "/manual/order-details": lazyPanel(() =>
    import("@/app/(console)/manual/order-details/components/ManualOrderDetailPanel").then((m) => ({
      default: m.ManualOrderDetailPanel,
    })),
  ),
  "/manual/drop-repair-data": lazyPanel(() =>
    import("@/app/(console)/manual/drop-repair-data/components/DropRepairDataPanel").then((m) => ({
      default: m.DropRepairDataPanel,
    })),
  ),
  "/manual/withdraw-approval": lazyPanel(() =>
    import("@/app/(console)/manual/withdraw-approval/components/ManualWithdrawApprovalPanel").then(
      (m) => ({ default: m.ManualWithdrawApprovalPanel }),
    ),
  ),
  "/integration/dy-inventory": lazyPanel(() => import("@/app/(console)/integration/dy-inventory/page")),
  "/integration/dy-device": lazyPanel(() => import("@/app/(console)/integration/dy-device/page")),
  "/integration/dy-debug": lazyPanel(() => import("@/app/(console)/integration/dy-debug/page")),
  "/integration/dy-ip": lazyPanel(() => import("@/app/(console)/integration/dy-ip/page")),
  "/reconciliation/workbench": lazyPanel(() =>
    import(
      "@/app/(console)/reconciliation/workbench/components/ReconciliationWorkbenchPanel"
    ).then((m) => ({ default: m.ReconciliationWorkbenchPanel })),
  ),
  "/reconciliation/manual-book": lazyPanel(() =>
    import("@/app/(console)/reconciliation/manual-book/components/ManualBookPanel").then((m) => ({
      default: m.ManualBookPanel,
    })),
  ),
  "/reconciliation/profit-calc": lazyPanel(() =>
    import("@/app/(console)/reconciliation/profit-calc/components/ProfitCalcPanel").then((m) => ({
      default: m.ProfitCalcPanel,
    })),
  ),
  "/user": lazyPanel(() =>
    import("@/app/(console)/user/components/UserManagementDemo").then((m) => ({
      default: m.UserManagementDemo,
    })),
  ),
  "/tenant/list": lazyPanel(() =>
    import("@/app/(console)/tenant/components/TenantManagementPanel").then((m) => ({
      default: m.TenantManagementPanel,
    })),
  ),
  "/permission": lazyPanel(() =>
    import("@/app/(console)/permission/components/PermissionManagementPanel").then((m) => ({
      default: m.PermissionManagementPanel,
    })),
  ),
};

export const DEFAULT_TAB_PATH = "/manager-dashboard";

export function isWorkspaceRoute(pathname: string): boolean {
  return Boolean(routeRegistry[pathname]);
}

export function shouldRefreshOnEnter(pathname: string): boolean {
  return pathname === "/product/overview" || pathname === "/manual/product-management";
}

/** 标签页标题复用导航配置里的名称 */
export function getTabLabel(pathname: string): string {
  return findPageTitle(pathname);
}
