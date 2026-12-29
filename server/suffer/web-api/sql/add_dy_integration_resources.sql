-- 对接管理权限按 Gin 路由匹配，GET 与 POST 共用同一路径的资源。沿用管理端 role_id = 1。
START TRANSACTION;

INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id, resource_type,
  resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), t.name, t.code, 0, 'RESOURCE', t.url, '', '', '', '', '', 0
FROM (
  SELECT 'DY 代理池概览' AS name, 'dyIntegrationIpOverview' AS code, '/integration/dy-ip/overview' AS url
  UNION ALL SELECT 'DY 视频详情异常记录', 'dyIntegrationIpVideoFailures', '/integration/dy-ip/video-failures'
  UNION ALL SELECT 'DY 当前代理池', 'dyIntegrationIpProxies', '/integration/dy-ip/proxies'
  UNION ALL SELECT 'DY 代理历史兼容接口', 'dyIntegrationIpHistory', '/integration/dy-ip/ips'
  UNION ALL SELECT 'DY 代理实例列表', 'dyIntegrationIpInstances', '/integration/dy-ip/instances'
  UNION ALL SELECT 'DY 保存代理实例', 'dyIntegrationIpSave', '/integration/dy-ip/instances/save'
  UNION ALL SELECT 'DY 删除代理实例', 'dyIntegrationIpDelete', '/integration/dy-ip/instances/delete'
  UNION ALL SELECT 'DY 恢复代理实例', 'dyIntegrationIpResume', '/integration/dy-ip/instances/resume'
  UNION ALL SELECT 'DY 设备使用概览', 'dyIntegrationDeviceOverview', '/integration/dy-device/overview'
  UNION ALL SELECT 'DY 设备使用记录', 'dyIntegrationDeviceRecords', '/integration/dy-device/records'
  UNION ALL SELECT 'DY 失效设备与会话', 'dyIntegrationDeviceDead', '/integration/dy-device/dead'
  UNION ALL SELECT 'DY 设备库存查询', 'dyIntegrationInventory', '/integration/dy-device/inventory'
  UNION ALL SELECT 'DY 删除设备库存', 'dyIntegrationInventoryDelete', '/integration/dy-device/inventory/delete'
  UNION ALL SELECT 'DY 批量清理 Web 设备', 'dyIntegrationInventoryCleanup', '/integration/dy-device/inventory/cleanup'
  UNION ALL SELECT 'DY 单台设备注册', 'dyIntegrationRegister', '/integration/dy-device/register'
  UNION ALL SELECT 'DY 单台注册进度', 'dyIntegrationRegisterProgress', '/integration/dy-device/register/progress'
  UNION ALL SELECT 'DY 设备注册批次列表与创建', 'dyIntegrationBatches', '/integration/dy-device/register/batches'
  UNION ALL SELECT 'DY 设备注册批次详情', 'dyIntegrationBatchDetail', '/integration/dy-device/register/batches/:id'
  UNION ALL SELECT 'DY 停止设备注册批次', 'dyIntegrationBatchStop', '/integration/dy-device/register/batches/:id/stop'
  UNION ALL SELECT 'DY 分享链接转换测试', 'dyIntegrationDebugConvert', '/integration/dy-debug/user/convert'
  UNION ALL SELECT 'DY 主页UID转换测试', 'dyIntegrationDebugConvertUID', '/integration/dy-debug/user/convert_uid'
  UNION ALL SELECT 'DY 用户信息测试', 'dyIntegrationDebugInfo', '/integration/dy-debug/user/info'
  UNION ALL SELECT 'DY 视频信息测试', 'dyIntegrationDebugVideo', '/integration/dy-debug/video'
  UNION ALL SELECT 'DY 喜欢列表测试', 'dyIntegrationDebugFavorites', '/integration/dy-debug/favorites/list'
  UNION ALL SELECT 'DY 关注列表测试', 'dyIntegrationDebugFollowing', '/integration/dy-debug/following/list'
) t
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new r WHERE r.resource_url = t.url AND r.active = 1
);

INSERT INTO role_resource_new (active, created_time, updated_time, role_id, resource_id)
SELECT 1, NOW(), NOW(), 1, r.id
FROM resource_new r
WHERE r.resource_url IN (
  '/integration/dy-ip/overview',
  '/integration/dy-ip/video-failures',
  '/integration/dy-ip/proxies',
  '/integration/dy-ip/ips',
  '/integration/dy-ip/instances',
  '/integration/dy-ip/instances/save',
  '/integration/dy-ip/instances/delete',
  '/integration/dy-ip/instances/resume',
  '/integration/dy-device/overview',
  '/integration/dy-device/records',
  '/integration/dy-device/dead',
  '/integration/dy-device/inventory',
  '/integration/dy-device/inventory/delete',
  '/integration/dy-device/inventory/cleanup',
  '/integration/dy-device/register',
  '/integration/dy-device/register/progress',
  '/integration/dy-device/register/batches',
  '/integration/dy-device/register/batches/:id',
  '/integration/dy-device/register/batches/:id/stop',
  '/integration/dy-debug/user/convert',
  '/integration/dy-debug/user/convert_uid',
  '/integration/dy-debug/user/info',
  '/integration/dy-debug/video',
  '/integration/dy-debug/following/list',
  '/integration/dy-debug/favorites/list'
)
  AND r.active = 1
  AND NOT EXISTS (
    SELECT 1 FROM role_resource_new rr
    WHERE rr.role_id = 1 AND rr.resource_id = r.id AND rr.active = 1
  );

COMMIT;
