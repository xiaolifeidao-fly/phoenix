"use client";

import { useEffect, useState } from "react";
import { BarChartOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, DatePicker, Empty, Flex, Modal, Progress, Space, Table, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { type Dayjs } from "dayjs";
import type { VideoTypeLabels } from "@/components/VideoTypeSelect";
import { message } from "@/utils/notify";
import { fetchVideoTypeDistribution, type VideoTypeDistribution } from "../api/order.api";
import { VideoTypeTag } from "./OrderVideoMetadata";

interface DistributionProps {
  labels: VideoTypeLabels;
  categoryIds: number[];
}

export function VideoTypeDistributionButton({ labels, categoryIds }: DistributionProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={<BarChartOutlined />} onClick={() => setOpen(true)}>
        查看视频类型分配
      </Button>
      <Modal
        open={open}
        onCancel={() => setOpen(false)}
        destroyOnHidden
        width={720}
        footer={null}
        title={
          <Space>
            视频类型分配
            <span className="order-scope-tag">
              {categoryIds.length ? `已选 ${categoryIds.length} 个类目` : "全部类目"}
            </span>
          </Space>
        }
      >
        <DistributionTable labels={labels} categoryIds={categoryIds} />
      </Modal>
    </>
  );
}

const MAX_DAYS = 7;

function exceedsWeek(a: Dayjs, b: Dayjs) {
  return Math.abs(a.startOf("day").diff(b.startOf("day"), "day")) >= MAX_DAYS;
}

function today(): [Dayjs, Dayjs] {
  const date = dayjs();
  return [date, date];
}

const numberCell = (value: number) => <span className="order-num">{value.toLocaleString("zh-CN")}</span>;

function DistributionTable({ labels, categoryIds }: DistributionProps) {
  const [range, setRange] = useState(today);
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<VideoTypeDistribution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const shopCategoryIds = categoryIds.join(",") || undefined;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    setRows([]);
    fetchVideoTypeDistribution({
      startDate: range[0].format("YYYY-MM-DD"),
      endDate: range[1].format("YYYY-MM-DD"),
      shopCategoryIds,
    }, signal)
      .then((result) => {
        if (!signal.aborted) setRows(result);
      })
      .catch((err) => {
        if (!signal.aborted) setError(err instanceof Error ? err.message : "加载视频类型分配失败");
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [range, shopCategoryIds, revision]);

  const orderCount = rows.reduce((total, row) => total + row.orderCount, 0);
  const totalNum = rows.reduce((total, row) => total + row.totalNum, 0);
  const columns: ColumnsType<VideoTypeDistribution> = [
    {
      title: "视频类型",
      dataIndex: "videoType",
      render: (value) => <VideoTypeTag value={value} labels={labels} />,
    },
    {
      title: "订单占比",
      key: "share",
      width: 174,
      render: (_, row) => (
        <Progress
          size="small"
          percent={orderCount ? row.orderCount * 100 / orderCount : 0}
          format={(percent = 0) => `${percent.toFixed(1)}%`}
        />
      ),
    },
    {
      title: "订单数",
      dataIndex: "orderCount",
      width: 106,
      align: "right",
      sorter: (a, b) => a.orderCount - b.orderCount,
      render: numberCell,
    },
    {
      title: "下单量合计（total_num）",
      dataIndex: "totalNum",
      width: 194,
      align: "right",
      sorter: (a, b) => a.totalNum - b.totalNum,
      render: numberCell,
    },
  ];

  return (
    <Flex vertical gap={14} style={{ marginTop: 16 }}>
      <Flex wrap gap={10} align="center">
        <Typography.Text strong>下单日期</Typography.Text>
        <DatePicker.RangePicker
          value={range}
          allowClear={false}
          presets={[
            { label: "今天", value: today },
            { label: "昨天", value: () => [dayjs().subtract(1, "day"), dayjs().subtract(1, "day")] },
            { label: "近 7 天", value: () => [dayjs().subtract(MAX_DAYS - 1, "day"), dayjs()] },
          ]}
          disabledDate={(date, { from }) => !!from && exceedsWeek(date, from)}
          onChange={(dates) => {
            if (!dates?.[0] || !dates[1]) return;
            if (exceedsWeek(dates[0], dates[1])) {
              message.warning("下单日期范围不能超过 7 天");
              return;
            }
            setRange([dates[0], dates[1]]);
          }}
        />
        <Typography.Text type="secondary">最多 7 天，含首尾</Typography.Text>
        <Button
          style={{ marginInlineStart: "auto" }}
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          刷新
        </Button>
      </Flex>
      {error ? <Alert type="error" showIcon message={error} /> : (
        <Table<VideoTypeDistribution>
          rowKey={(row) => row.videoType ?? "missing"}
          size="small"
          loading={loading}
          columns={columns}
          dataSource={rows}
          pagination={false}
          scroll={{ x: 620, y: "45vh" }}
          locale={{ emptyText: loading ? null : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="所选日期内暂无订单" /> }}
          summary={() => rows.length > 0 && (
            <Table.Summary fixed>
              <Table.Summary.Row style={{ fontWeight: 600 }}>
                <Table.Summary.Cell index={0} colSpan={2}>合计</Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right">{numberCell(orderCount)}</Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right">{numberCell(totalNum)}</Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
      )}
      <Typography.Text type="secondary">仅按商品类目和下单日期统计，包含所有订单状态及视频类型。</Typography.Text>
    </Flex>
  );
}
