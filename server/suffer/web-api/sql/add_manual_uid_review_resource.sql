-- 人工 > 做单明细。按用户、UID 和日期复审，默认仅授予管理员角色 1。
INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id,
  resource_type, resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), api.name, api.code, 0,
  'RESOURCE', api.resource_url, '', '', '', '', '', 0
FROM (
  SELECT '查询 UID 复审进度和结果' AS name, 'barryManualUidReview' AS code, '/barry/manual-uid-review' AS resource_url
  UNION ALL SELECT '发起 UID 复审', 'barryManualUidReviewStart', '/barry/manual-uid-review/start'
  UNION ALL SELECT '查询 UID 复审明细', 'barryManualUidReviewDetails', '/barry/manual-uid-review/details'
) AS api
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new r WHERE r.resource_url = api.resource_url AND r.active = 1
);

INSERT INTO role_resource_new (
  active, created_time, updated_time, role_id, resource_id
)
SELECT 1, NOW(), NOW(), 1, r.id
FROM resource_new r
WHERE r.resource_url IN (
  '/barry/manual-uid-review', '/barry/manual-uid-review/start', '/barry/manual-uid-review/details'
)
  AND r.active = 1
  AND NOT EXISTS (
    SELECT 1 FROM role_resource_new rr
    WHERE rr.role_id = 1 AND rr.resource_id = r.id AND rr.active = 1
  );
