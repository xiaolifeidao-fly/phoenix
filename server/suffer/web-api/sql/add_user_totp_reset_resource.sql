-- 做单用户「重置谷歌验证」API 资源，默认授权管理员角色（role_id = 1）。可重复执行。
-- 重置：清掉该用户绑定的网页登录谷歌验证码并踢掉已登录的网页，下次网页登录不再需要验证码，可重新绑定（换手机或被人抢先绑定时用）。

INSERT INTO resource_new (
  active, created_time, updated_time, name, code, parent_id,
  resource_type, resource_url, page_url, component, redirect, menu_name, meta, sort_id
)
SELECT 1, NOW(), NOW(), '重置做单用户谷歌验证', 'resetBarryUserTotp', 0,
  'RESOURCE', '/barry/user-details/totp-reset', '', '', '', '', '', 0
WHERE NOT EXISTS (
  SELECT 1 FROM resource_new WHERE resource_url = '/barry/user-details/totp-reset' AND active = 1
);

INSERT INTO role_resource_new (active, created_time, updated_time, role_id, resource_id)
SELECT 1, NOW(), NOW(), 1, r.id
FROM resource_new r
WHERE r.active = 1
  AND r.resource_url = '/barry/user-details/totp-reset'
  AND NOT EXISTS (
    SELECT 1 FROM role_resource_new rr
    WHERE rr.role_id = 1 AND rr.resource_id = r.id AND rr.active = 1
  );
