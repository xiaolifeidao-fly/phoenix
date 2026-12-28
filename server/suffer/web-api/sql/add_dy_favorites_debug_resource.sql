-- 已部署对接管理的环境只需补充这一项，默认授予管理端角色 1。
START TRANSACTION;

INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id, resource_type,
  resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), 'DY 喜欢列表测试', 'dyIntegrationDebugFavorites', 0, 'RESOURCE',
       '/integration/dy-debug/favorites/list', '', '', '', '', '', 0
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new WHERE resource_url = '/integration/dy-debug/favorites/list' AND active = 1
);

INSERT INTO role_resource_new (active, created_time, updated_time, role_id, resource_id)
SELECT 1, NOW(), NOW(), 1, r.id
FROM resource_new r
WHERE r.resource_url = '/integration/dy-debug/favorites/list' AND r.active = 1
  AND NOT EXISTS (
    SELECT 1 FROM role_resource_new rr
    WHERE rr.role_id = 1 AND rr.resource_id = r.id AND rr.active = 1
  );

COMMIT;
