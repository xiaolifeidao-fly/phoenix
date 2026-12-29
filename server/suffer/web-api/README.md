## DY 对接管理

Phoenix 管理端在「对账」下方提供设备库存、设备使用情况、接口调试和代理 IP 管理。服务端转发路径为 `manager → suffer/web-api → blade-dy`。设备库存及代理配置由 blade-dy 管理。

在「DY 代理 IP 管理」的「DY当前值」接口统计中点击「视频详情缺失或无效」，可查看最近出现异常的 50 个不同视频。blade-dy 跨日期、接口和节点按视频 ID 去重，每个视频只保留最近一次异常的时间、入口和完整响应。页面按这次异常的日期和接口筛选，日统计仍按实际失败次数累计。

`GET /integration/dy-ip/video-failures` 返回列表，附加 `?id=<记录 ID>` 可读取当时的完整响应正文。已有环境发布新版 blade-dy、web-api 和 manager 时，执行[视频详情异常记录权限 SQL](sql/add_dy_video_failures_resource.sql)。此权限包含上游原文，默认仅授予角色 1。

「喜欢列表」将 `POST /integration/dy-debug/favorites/list` 转发至 `/blade-dy/douyin/favorites/list`。填写同一账号的 `uid` 和 `sec_uid`，首页 `max_cursor` 填 `"0"`，翻页填返回的 `nextIndex`。已有环境可单独执行[喜欢列表调试权限 SQL](sql/add_dy_favorites_debug_resource.sql)。blade-dy 需要配置 `BLADE_DY_FAVORITES_URL` 指向 Python 的 `/appsign/video/favorite`。已启用代理分组时，请先为「DY喜欢列表」分配实例并确认有可用 IP。

视频详情调试共用原有 `POST /integration/dy-debug/video` 权限。选择「Web 优先」时，`mode=web` 转到 `/blade-dy/dy/video/get`。选择「仅 API」时，`mode=api` 转到 `/blade-dy/dy/video/getByApi`，跳过分享页。两者均接受 `{"videoId":"123"}`。省略 `mode` 时仍转到 `/blade-dy/douyin/video`。

「Web 优先」支持选择主动降级。默认「不降级」发送 `degrade=false`，保留 H.265 和失败阈值触发的自动降级。「降级」发送 `degrade=true`，直接调用签名 API。`degrade` 通过 URL 查询参数传递，请求体保持不变。

「视频分享链接转换」复用视频调试权限，`POST /integration/dy-debug/video?mode=convert` 转发至 `/blade-dy/dy/video/convert`。请求体示例为 `{"businessKey":"7685979126851757241"}`。该入口只解析作品 ID 和链接，返回 `convertValue`、`property.type` 和 `property.url`。需要作者信息时使用「分享链接转换」。

1. 在管理端数据库执行 [对接管理权限 SQL](sql/add_dy_integration_resources.sql)。脚本沿用现有角色 1，按路由登记资源，可重复执行。其他角色按需授权。注册批次的查询和创建共享同一路径权限，批次归属使用登录用户 ID。
2. 在 web-api 的 properties 或同名环境变量中设置 `BLADE_DY_INTERNAL_URL`（例如 `http://blade-dy:8081`）和 `BLADE_DY_INTEGRATION_TOKEN`。非空文件配置优先。令牌与 blade-dy 的同名配置保持一致，仅配置在服务端。地址末尾的 `/blade-dy` 前缀会自动补齐。
3. 重新构建并发布 web-api 和 manager。manager 沿用现有 `SERVER_TARGET` 和 `APP_URL_PREFIX`，无需直接访问 blade-dy。
4. 先查看设备库存与代理池，再按需测试查询。带代理出网前，确认已部署支持 `proxy` 字段的 [suffer-gateway](../../suffer-gateway/README.md)。设备注册和查询还需要 blade-dy 配置好数据库、Redis 和 dy-sign。
5. 排查调试接口超时时，可在 web-api 和 blade-dy 设置 `BLADE_DY_DIAGNOSTICS=true` 并重启，按页面返回的 `trace_id` 查找日志。诊断默认关闭。

## IP模块
```
新建表 参考Java中的模块
ip容器 对照 参考Java web-api的 com.web-api.business.query.tools.QueryIpService#getIp
```

## 设备模块
```
表已有 参考Java中的模块
设备容器 参考 Java的web-api  com.web-api.business.query.tools.QueryDeviceSupport#afterPropertiesSet
```

## 代理IP模块
```
使httpclient支持代理连接
```

// TODO: 下面获取webDeviceDTO的逻辑要抽取出来一个模块，从里面获取一个设备，每次尽可能获取不一样的设备，轮询使用
// TODO: web_device 表增加IP字段, 一个web_device 对应一个IP，这个IP失效的话，重新更新
// TODO: 获取IP的逻辑要抽取出来一个模块，从里面获取一个IP，每次尽可能获取不一样的IP，轮询使用
