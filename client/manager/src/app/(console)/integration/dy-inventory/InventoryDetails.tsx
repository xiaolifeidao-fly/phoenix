"use client";

import { useState } from "react";
import { App, Button, Card, Form, Input, Modal, Select, Space, Table, Tabs, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { deleteDYInventoryRecord, type DYInventory, type InventoryFilter, type InventoryRow, type InventorySource } from "./api";

const sources = {
  dy_web_device_customer: "自注册 Web 设备",
  dy_device: "采集设备",
  dy_session: "登录会话",
} satisfies Record<InventorySource, string>;

const states: Record<string, string> = { ready: "可用", expired: "已过期", invalid: "无效", disabled: "已停用" };
const colors: Record<string, string> = { ready: "success", active: "success", expired: "warning", invalid: "error" };
const display = (value?: string) => value || "—";
const dateText = (value?: string) => value ? new Date(value).toLocaleString() : "—";
const statusCell = (value: string) => <Tag color={colors[value]}>{value === "active" ? "有效" : states[value] ?? display(value)}</Tag>;

const columns: Record<InventorySource, TableColumnsType<InventoryRow>> = {
  dy_web_device_customer: [
    { title: "名称", dataIndex: "name", render: display },
    { title: "状态", dataIndex: "status", render: statusCell },
    { title: "WebID", dataIndex: "webid", render: display },
    { title: "User-Agent", dataIndex: "user_agent", ellipsis: true, width: 220 },
    { title: "注册时间", dataIndex: "registered_at", render: dateText },
    { title: "到期时间", dataIndex: "expires_at", render: dateText },
  ],
  dy_device: [
    { title: "WebID", dataIndex: "webid", render: display },
    { title: "操作系统", dataIndex: "os_name", render: display },
    { title: "浏览器", dataIndex: "browser_name", render: display },
    { title: "浏览器版本", dataIndex: "browser_version", render: display },
    { title: "创建时间", dataIndex: "created_at", render: dateText },
  ],
  dy_session: [
    { title: "设备 ID", dataIndex: "device_id", width: 184 },
    { title: "账号 ID", dataIndex: "account_user_id", render: display },
    { title: "状态", dataIndex: "status", render: statusCell },
    { title: "登录时间", dataIndex: "logged_in_at", render: dateText },
    { title: "最近验证", dataIndex: "last_validated_at", render: dateText },
    { title: "到期时间", dataIndex: "expires_at", render: dateText },
  ],
};

type Props = {
  filter: InventoryFilter; onFilter: (value: InventoryFilter) => void;
  data?: DYInventory; loading: boolean; onDeleted: () => void;
};

export function InventoryDetails({ filter, onFilter, data, loading, onDeleted }: Props) {
  const { message } = App.useApp();
  const [target, setTarget] = useState<{ source: InventorySource; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const source = filter.source;
  async function confirmDelete() {
    if (!target || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteDYInventoryRecord(target.source, target.id);
      setTarget(null);
      message.success(`已删除${sources[target.source]} #${target.id}`);
      onDeleted();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "删除失败，请重试");
    } finally {
      setDeleting(false);
    }
  }

  return <Card id="dy-device-list" title="库存明细">
    <Tabs activeKey={source} onChange={key => onFilter({ source: key as InventorySource, offset: 0, limit: filter.limit })}
      items={Object.entries(sources).map(([key, label]) => ({ key, label }))} />
    {source === "dy_web_device_customer" && <Space direction="vertical" size="middle" style={{ width: "100%", marginBottom: 16 }}>
      <Space wrap>{(["ready", "expired", "disabled", "invalid"] as const).map(key =>
        <Tag key={key} color={colors[key]}>{states[key]} {data?.summary[key] ?? "—"}</Tag>)}</Space>
      <Form layout="inline" style={{ gap: 8 }} onFinish={values =>
        onFilter({ source, limit: filter.limit, offset: 0, status: values.status, name: values.name?.trim() || undefined, webid: values.webid?.trim() || undefined })}>
        <Form.Item name="status"><Select allowClear aria-label="设备状态" placeholder="设备状态" style={{ width: 140 }}
          options={Object.entries(states).map(([value, label]) => ({ value, label }))} /></Form.Item>
        <Form.Item name="name"><Input allowClear aria-label="设备名称" placeholder="设备名称（精确匹配）" /></Form.Item>
        <Form.Item name="webid"><Input allowClear aria-label="WebID" placeholder="WebID（精确匹配）" /></Form.Item>
        <Button htmlType="submit" type="primary">查询</Button>
      </Form>
    </Space>}
    <Table<InventoryRow> key={source} rowKey="id" loading={loading} dataSource={data?.items ?? []}
      locale={{ emptyText: loading ? "正在读取库存…" : "暂无库存记录" }} scroll={{ x: source === "dy_device" ? 900 : 1200 }}
      pagination={{ current: Math.floor(filter.offset / filter.limit) + 1, pageSize: filter.limit, total: data?.total ?? 0,
        showSizeChanger: true, showTotal: total => `共 ${total} 条`,
        onChange: (page, size) => onFilter({ ...filter, limit: size, offset: size === filter.limit ? (page - 1) * size : 0 }) }}
      columns={[
        { title: "ID", dataIndex: "id", width: 184 }, ...columns[source],
        { title: "更新时间", dataIndex: "updated_at", render: dateText },
        { title: "操作", width: 76, fixed: "right", render: (_, row) =>
          <Button type="link" danger onClick={() => { setDeleteError(""); setTarget({ source, id: row.id }); }}>删除</Button> },
      ]} />
    <Modal open={!!target} title="永久删除库存记录" okText="永久删除" cancelText="取消"
      okButtonProps={{ danger: true }} cancelButtonProps={{ disabled: deleting }} confirmLoading={deleting}
      closable={!deleting} maskClosable={!deleting} keyboard={!deleting}
      onOk={() => void confirmDelete()} onCancel={() => setTarget(null)}>
      {target && <p>确认从 <strong>{target.source}</strong> 删除 ID 为 <strong>{target.id}</strong> 的记录？删除后无法恢复。</p>}
      {deleteError && <Typography.Text type="danger" role="alert">{deleteError}</Typography.Text>}
    </Modal>
  </Card>;
}
