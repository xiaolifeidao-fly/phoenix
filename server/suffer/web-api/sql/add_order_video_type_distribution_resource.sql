-- 在 Phoenix 管理端权限库（surfer）中执行。GET /order-video-type-distribution。
-- 仅授权有效的管理员（role_id = 1）和已拥有订单查询权限的有效角色，可重复执行。
START TRANSACTION;

INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id,
  resource_type, resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), '订单视频类型分配查询', 'listOrderVideoTypeDistribution', 0,
       'RESOURCE', '/order-video-type-distribution', '', '', '', '', '', 0
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new WHERE resource_url = '/order-video-type-distribution' AND active = 1
);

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
    SELECT id FROM resource_new
    WHERE resource_url = '/order-records' AND active = 1
    ORDER BY id LIMIT 1
  ) src ON src.id = rr.resource_id
  WHERE rr.active = 1
) allowed ON allowed.role_id = roles.id
CROSS JOIN (
  SELECT id FROM resource_new
  WHERE resource_url = '/order-video-type-distribution' AND active = 1
  ORDER BY id LIMIT 1
) target
LEFT JOIN role_resource_new existing
  ON existing.role_id = roles.id AND existing.resource_id = target.id AND existing.active = 1
WHERE roles.active = 1 AND existing.resource_id IS NULL;

COMMIT;

SELECT r.id, r.code, r.resource_url, rr.role_id
FROM resource_new r
LEFT JOIN role_resource_new rr ON rr.resource_id = r.id AND rr.active = 1
WHERE r.resource_url = '/order-video-type-distribution' AND r.active = 1
ORDER BY r.id, rr.role_id;
