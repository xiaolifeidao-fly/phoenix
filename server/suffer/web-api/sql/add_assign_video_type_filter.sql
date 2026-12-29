-- Barry 库。发布服务前执行一次，已有视频规则默认不按类型过滤。
-- 保留 ad_filter_enabled 兼容旧客户端。命中任一 shop_property 中的 video_type 编号即排除。
ALTER TABLE assign_video_rule
  ADD COLUMN video_type_filter_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '视频类型过滤开关',
  ADD COLUMN video_types VARCHAR(1024) NULL COMMENT '排除的视频类型编号，逗号分隔';

ALTER TABLE assign_video_user_rule
  ADD COLUMN video_type_filter_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '视频类型过滤开关',
  ADD COLUMN video_types VARCHAR(1024) NULL COMMENT '排除的视频类型编号，逗号分隔';
