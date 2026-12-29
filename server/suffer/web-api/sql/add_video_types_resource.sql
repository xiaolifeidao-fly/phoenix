-- 在 Phoenix 管理端权限库（surfer）中执行。GET /video-types 供视频策略和订单查询共用。
-- 只增加查询枚举的权限，已有授权不重复插入。不会授予订单查询或策略编辑权限。
START TRANSACTION;

INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id,
  resource_type, resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), '视频类型枚举查询', 'listVideoTypes', 0,
       'RESOURCE', '/video-types', '', '', '', '', '', 0
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new WHERE resource_url = '/video-types' AND active = 1
);

-- 管理员和已拥有订单查询或视频策略接口权限的有效角色。
-- 同一路径若有多条记录，和鉴权逻辑一样取首条有效资源。
INSERT INTO role_resource_new (active, created_time, updated_time, role_id, resource_id)
SELECT 1, NOW(), NOW(), roles.id, target.id
FROM `role` roles
JOIN (
  SELECT 1 AS role_id
  UNION
  SELECT rr.role_id
  FROM role_resource_new rr
  JOIN (
    SELECT MIN(id) AS id FROM resource_new
    WHERE active = 1 AND resource_url IN (
      '/order-records', '/barry/assign-video-rules', '/barry/assign-video-user-rules'
    )
    GROUP BY resource_url
  ) src ON src.id = rr.resource_id
  WHERE rr.active = 1
) allowed ON allowed.role_id = roles.id
CROSS JOIN (
  SELECT id FROM resource_new
  WHERE resource_url = '/video-types' AND active = 1
  ORDER BY id LIMIT 1
) target
LEFT JOIN role_resource_new existing
  ON existing.role_id = roles.id AND existing.resource_id = target.id AND existing.active = 1
WHERE roles.active = 1 AND existing.resource_id IS NULL;

COMMIT;

SELECT r.id, r.code, r.resource_url, rr.role_id
FROM resource_new r
LEFT JOIN role_resource_new rr ON rr.resource_id = r.id AND rr.active = 1
WHERE r.resource_url = '/video-types' AND r.active = 1
ORDER BY r.id, rr.role_id;
