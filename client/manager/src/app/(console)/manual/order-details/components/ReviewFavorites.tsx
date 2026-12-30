"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Empty, Flex, Space, Spin, Table, Tag, Typography } from "antd";
import { reviewPageSize } from "@/components/review/ReviewTable";
import {
  canRetryUidReviewQuery, fetchUidReviewFavorites,
  type FavoriteScope, type UidReview, type UidReviewFavorite, type UidReviewFavoritesPage,
} from "../../api/uid-review.api";
import { captureLabels, captureNotice, favoriteLabels, favoriteScopeNote, favoriteShare } from "../reviewLabels";

const { Text } = Typography;

export function VideoId({ value }: { value?: string }) {
  if (!value) return <>—</>;
  return (
    <Text copyable={{ text: value, tooltips: ["复制视频 ID", "已复制"] }} style={{ overflowWrap: "anywhere" }}>
      {/^\d+$/.test(value)
        ? <a href={`https://www.douyin.com/video/${value}`} target="_blank" rel="noopener noreferrer">{value}</a>
        : value}
    </Text>
  );
}

export function ReviewFavorites({ review }: { review: UidReview }) {
  const { userId, uid, date } = review;
  const terminal = review.status === "COMPLETED" || review.status === "FAILED";
  const [scope, setScope] = useState<FavoriteScope>();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UidReviewFavoritesPage>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    setError("");
    async function load() {
      try {
        const next = await fetchUidReviewFavorites({ userId, uid, date, scope, page, pageSize: reviewPageSize }, signal);
        if (signal.aborted) return;
        setError("");
        setData(next);
        if (!terminal && (next.status === "PENDING" || next.status === "RUNNING")) {
          timer = setTimeout(load, 2_000);
        }
      } catch (err) {
        if (signal.aborted) return;
        if (!terminal && canRetryUidReviewQuery(err)) {
          setError("喜欢视频暂时无法更新，正在自动重试。");
          timer = setTimeout(load, 2_000);
        } else {
          setError(err instanceof Error ? err.message : "查询喜欢视频失败");
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [userId, uid, date, terminal, page, scope, revision]);

  const warning = error && (
    <Alert type="warning" showIcon message={error} action={
      <Button size="small" onClick={() => setRevision(value => value + 1)}>重新查询</Button>
    } />
  );
  if (!data) return warning || <Spin size="small" />;

  const total = data.internal + data.external;
  const notice = captureNotice(data);
  const incomplete = data.status === "FAILED" || data.status === "PARTIAL";
  const collecting = data.status === "PENDING" || data.status === "RUNNING";
  const options = [
    { label: "全部", value: undefined, count: total },
    { label: favoriteLabels.INTERNAL, value: "INTERNAL", count: data.internal },
    { label: favoriteLabels.EXTERNAL, value: "EXTERNAL", count: data.external },
  ] as const;

  return (
    <Flex vertical gap={12}>
      {warning}
      <Flex align="center" gap={10} wrap>
        <Tag color={incomplete ? "warning" : data.status === "COMPLETED" ? "success" : collecting ? "processing" : "default"}>
          {captureLabels[data.status]}
        </Tag>
        {total > 0 && (
          <Space wrap>
            {options.map(item => (
              <Button
                key={item.label}
                size="small"
                type={scope === item.value ? "primary" : "default"}
                aria-pressed={scope === item.value}
                onClick={() => {
                  if (scope === item.value && page === 1) return;
                  setData(undefined);
                  setScope(item.value);
                  setPage(1);
                }}
              >
                {item.label} {item.count}{item.value && `（${favoriteShare(item.count, total)}）`}
              </Button>
            ))}
          </Space>
        )}
        {!total && data.status === "COMPLETED" && <Text>全部 0 · 平台内 0 · 平台外 0</Text>}
      </Flex>
      {notice && <Alert type={incomplete ? "warning" : "info"} showIcon message={notice} />}
      <Text type="secondary">{favoriteScopeNote}</Text>
      {(total > 0 || data.status === "COMPLETED") && (
        <Table<UidReviewFavorite>
          rowKey="videoId"
          size="small"
          dataSource={data.records ?? []}
          columns={[
            { title: "视频 ID", dataIndex: "videoId", render: value => <VideoId value={value} /> },
            {
              title: "归属", dataIndex: "scope", width: 180,
              render: (value: FavoriteScope) => <Tag color={value === "INTERNAL" ? "green" : "default"}>{favoriteLabels[value]}</Tag>,
            },
          ]}
          scroll={{ y: "clamp(155px, 34vh, 400px)" }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的喜欢视频" /> }}
          pagination={{
            current: page, pageSize: reviewPageSize, total: data.total, showSizeChanger: false,
            showTotal: count => `共 ${count} 条`,
            onChange: next => {
              if (page === next) return;
              setData(undefined);
              setPage(next);
            },
          }}
        />
      )}
    </Flex>
  );
}
