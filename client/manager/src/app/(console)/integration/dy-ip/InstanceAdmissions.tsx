import { Card, Table, Tooltip, Typography } from "antd";
import type { InstanceStats } from "./api";
import { admissionRow } from "./pool-stats";

const count = (value?: number) => value?.toLocaleString("zh-CN") ?? "—";

export function InstanceAdmissions({ instances, label }: { instances: InstanceStats[]; label: string }) {
  return (
    <Card size="small" title={`${label}实例入池情况`}>
      <Typography.Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
        入池率 = 新增入池 ÷ 已统计拉取。按拉取时的分组统计，同组续期只延长有效期。升级前缺少明细的拉取单列为「未覆盖」。
      </Typography.Text>
      <Table size="small" rowKey="name" dataSource={instances.map(admissionRow)} pagination={false}
        style={{ fontVariantNumeric: "tabular-nums" }} scroll={{ x: 1120 }}
        locale={{ emptyText: "所选日期和分组暂无实例拉取记录" }}
        columns={[
          { title: "实例名称", dataIndex: "name", fixed: "left", width: 140, ellipsis: true },
          { title: <Tooltip title="供应商返回且通过格式校验的 IP 条数，含重复地址。拉取失败单独统计。">拉取总数</Tooltip>, align: "right", dataIndex: "fetched", render: count },
          { title: "已统计拉取", align: "right", dataIndex: "tracked", render: count },
          { title: <Tooltip title="升级前或旧版本拉取的 IP 缺少入池明细。">未覆盖</Tooltip>, align: "right", dataIndex: "untracked", render: count },
          { title: "新增入池", align: "right", dataIndex: "admitted", render: count },
          { title: "入池率", align: "right", dataIndex: "rate" },
          { title: "未新增入池原因", children: [
            { title: "合计", align: "right", dataIndex: "notAdmitted", render: count },
            { title: <Tooltip title="同组已有相同 IP 和端口，本次延长了有效期。">同组续期</Tooltip>,
              align: "right", dataIndex: "renewed", render: count },
            { title: <Tooltip title="同组已有相同 IP 和端口，本次未延长有效期。">同组重复未续期</Tooltip>,
              width: 126, align: "right", dataIndex: "duplicate", render: count },
            { title: <Tooltip title="相同 IP 和端口在其他分组仍然有效。">其他组占用</Tooltip>,
              align: "right", dataIndex: "other_group", render: count },
            { title: <Tooltip title="剩余有效期不超过安全余量，默认 10 秒。">有效期过短</Tooltip>,
              align: "right", dataIndex: "short_ttl", render: count },
          ] },
        ]} />
    </Card>
  );
}
