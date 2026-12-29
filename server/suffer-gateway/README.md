# suffer-gateway

独立 Go 通用 HTTP 转发 API，默认由接收请求的 ECS 直接访问目标；请求省略 `relay_url` 和 `relay` 时直接执行。也支持显式选择单跳下级网关：无外网 K8s → 东京 A → 杭州 B → 结构化正向代理 → 目标。A/B 使用同一份程序。不依赖数据库、Redis 或其他 Phoenix 模块。

## 接口

`POST http://ECS内网IP:18080/forward`，外层请求使用 `Content-Type: application/json`。

```json
{
  "url": "https://provider888.com/api/v2",
  "method": "POST",
  "headers": {
    "Content-Type": "application/x-www-form-urlencoded"
  },
  "body": "key=YOUR_PLATFORM_KEY&action=balance",
  "timeout_ms": 15000
}
```

每次独立传目标 URL，不需要修改网关配置或重新部署。

| 参数 | 说明 |
| --- | --- |
| `url` | 必填，完整 HTTP/HTTPS URL，含路径及 query；不允许 URL 用户名密码或 fragment |
| `method` | 必填，GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS/TRACE/自定义 UPDATE 等；小写转换为大写，不支持 CONNECT 隧道 |
| `headers` | 可选，值为字符串或字符串数组；如 `{"Authorization":"Bearer xxx","X-Tag":["a","b"]}` |
| `body` | 可选。字符串按解码后的文本发送；对象、数组、数字、布尔值、null 按 JSON 原文发送。不传表示空请求体，`null` 表示发送文本 `null` |
| `body_encoding` | 可选，`text`（默认）或 `base64`；base64 时 body 必须是 Base64 字符串，解码为字节后发送 |
| `timeout_ms` | 可选，0/省略采用服务默认超时；覆盖连接、TLS、响应头和完整响应体读取。不能超过服务配置上限 |
| `relay_url` | 推荐，可选字符串；本次请求的完整 `http(s)://HOST[:PORT]/forward` 下级网关地址。省略或空字符串默认由当前网关执行，不需要配置映射；与非空 `relay` 同传返回 400 |
| `relay` | 兼容旧调用的可选 alias，非空时查询服务配置 `relays`；未知 alias 返回 400 |
| `proxy` | 可选，仅对本次请求生效的正向代理。传入时须提供 `port`（1–65535 的整数）及 `ip`（IPv4 或 IPv6 地址）或 `host`（DNS 主机名）。`scheme` 支持 `http`（默认）、`https`、`socks5` 和 `socks5h`。`username`、`password` 同时提供或同时省略 |
| `proxy.expire_at` | 可选，代理到期的 Unix 时间戳，单位为秒。省略或为 0 时沿用每次请求独立建连的行为。已过期返回 HTTP 400 / `proxy_expired`，负值和毫秒级时间戳返回 HTTP 400 / `invalid_request` |

普通 JSON body 若未传 Content-Type 自动设为 `application/json`；字符串 body 的 Content-Type 由调用方指定。表单中的字段值应先 URL 编码，不能直接拼接未编码的链接或 key。multipart 可以将完整 multipart 字节 Base64 编码，Content-Type 中指定对应 boundary。

HTTP Host/TLS SNI 由 url 确定，Content-Length 由实际请求体计算，这两个 header 参数不会覆盖它们。逐跳头（Connection、Transfer-Encoding 等）按 HTTP 规范移除。外层请求的 headers 不会自动带给目标，平台鉴权请显式放在参数 headers/body 中。

指定 `proxy` 时，`url` 仍填目标接口的完整 URL。HTTP 和 HTTPS 目标都支持。通过 HTTP 或 HTTPS 代理访问 HTTPS 目标时使用 CONNECT 隧道，网关仍校验目标 TLS 证书。代理认证和目标接口认证分别传入 `proxy` 和 `headers`（或目标需要的 `body`）。省略 `proxy` 时由 ECS 直连；指定代理后，代理不可用时不会回退直连。

### 临时代理连接复用

最终出网的网关按代理协议、地址、端口、认证信息和到期时间隔离连接。A 转发给 B 时保留原始 `proxy.expire_at`。该字段只在网关之间传递，不加入目标请求头。到期时间用于决定能否发起请求和复用连接，已在执行的请求仍受原超时控制。

喜欢列表例外：携带代理的 `GET https://api5-normal-m.amemv.com/aweme/v1/aweme/favorite/`（含查询参数）每次新建独立的代理隧道，请求结束后关闭，不读取或更新共享池。代理到期校验照常执行。此规则在最终出网节点生效，A → B 模式需更新 B。其他接口和网关间的连接复用保持原配置。

新代理首次请求使用独立连接。只有目标 HTTP 状态为 2xx、响应体完整且未超限、网关写回成功、请求未取消且代理仍有效时，才允许缓存。网关外层 HTTP 200 不能单独作为成功依据，网关不解析目标业务码。首次失败时关闭临时空闲连接，不占缓存名额，也不淘汰其他代理。同一代理并发首次请求仅保留首个成功的连接池。已缓存代理的失败请求不刷新空闲时间和淘汰顺序。

每个网关进程默认最多缓存 250 个代理，每个代理最多保留 2 个空闲连接。配置项 `proxy_pool_max_entries` 可设为 0 至 100000，0 关闭复用。容量满时先淘汰最近最少使用的代理。网关在每次请求前检查过期时间，每秒清理过期或闲置满 15 秒的池。清理不会中断在途请求。此限制只控制代理缓存和空闲连接，活动连接数仍随并发变化。

### 可选 A → B 单跳模式

默认 `config.example.json`、`config.a.example.json` 和 `config.b.example.json` 都没有 B 地址映射（`relays` 为空或省略），无路由字段时默认 direct。将 A/B 示例的监听地址分别替换成各自实际内网地址即可。

推荐由 blade-dy 在每次请求中传 `relay_url`，例如 `http://B_HOST:18080/forward`；同一个 A 可以连续接受 B1、B2 和 direct 请求。A 不预存 B 地址或任务信息，不保存请求路由、不维护 B 路由缓存或任务队列，也不将 relay URL 写入日志。URL 必须是完整 HTTP(S) `/forward` 地址：禁止 userinfo、query（包括空 `?`）、fragment、opaque、编码的 raw path 和其他路径；端口如指定须为 1–65535，HTTP/HTTPS 默认端口可省略。参数错误返回固定错误文本，不回显 URL 或凭据。

```json
{
  "relay_url": "http://B_HOST:18080/forward",
  "url": "https://TARGET_HOST/api",
  "method": "POST",
  "headers": {"Content-Type":"application/x-www-form-urlencoded"},
  "body": "key=PLATFORM_KEY&action=balance",
  "timeout_ms": 15000,
  "proxy": {"host":"PROXY_HOST","port":3128,"scheme":"http","username":"PROXY_USER","password":"PROXY_PASSWORD"}
}
```

A 先校验 URL、method、重复 headers、body/base64、timeout 及 proxy，再校验本次 relay_url（旧 alias 则查询兼容映射）。A 不使用目标 `proxy` 连接 B；它通过自身网络连接 B，并在转交前清空 `relay` 和 `relay_url`。B 使用原结构化 proxy 访问目标。GetIP 请求可以省略 proxy，让 B 直接出网；调用方也可对 GetIP 提供静态 proxy。其他需要代理的目标显式带上 proxy。原 URL/query、headers、body 原始字节和代理凭据会按原协议转交，响应只保留一层 ForwardResponse。

内部头 `X-Suffer-Relay-Hop: 1` 限制为单跳；收到 hop 后再指定非空 relay 或 relay_url，或外层 hop 值重复/非法，返回 400。自指向 A 的地址也只进入一次下级执行，不会递归转发。所有 `X-Suffer-*` 及逐跳 header 在目标请求/目标响应中移除。A 和 B 都不跟随重定向、不读取环境代理、不自动重试；B 断开、超时、返回外层 3xx、畸形 JSON 或超限响应时，A 返回 502/504，始终不回退 A 直接访问目标。目标返回的 3xx 仍保留为 ForwardResponse.status_code。

超时沿用原请求 context 的剩余预算，并将剩余毫秒数传给 B；A 取消时取消至 B 的请求，B 随后取消目标请求。建议 A/B 配置相同的请求超时上限，客户端 HTTP 超时略大于 timeout_ms。B 错误响应正文不会透传或写日志；错误不包含目标签名 query、请求正文、密钥或代理凭据。A 的 request_id 作为最终返回 ID。

A 的 `max_response_bytes` 校验解码后的目标 body，支持 8 MiB 原始二进制响应产生的较大 Base64 envelope；外层 JSON 限制为 `min(6 * max_response_bytes + 1 MiB, 128 MiB)`，额外容纳转义和 headers，并具有独立硬上限。A/B 的 `max_request_bytes` 都针对完整 JSON，B 应为转交时新增的元数据留出余量。默认响应限制 32 MiB。

兼容附注：旧调用仍可在配置中显式添加 `"relays":{"hangzhou":"http://B_HOST:18080/forward"}` 并发送 `"relay":"hangzhou"`。旧 alias 与动态地址使用同一 URL 校验；示例配置和新接入均推荐请求级 `relay_url`，二者同时非空返回 400。

### 返回结果

完整收到目标响应时，网关返回 HTTP 200：

```json
{
  "request_id": "...",
  "status_code": 200,
  "headers": {"Content-Type": ["application/json"]},
  "body": "{\"balance\":\"10.00\",\"currency\":\"USD\"}",
  "body_encoding": "text"
}
```

`status_code` 是目标的真实 HTTP 状态，目标 400/500 也放在此字段，不能只凭外层 HTTP 200 判断业务成功。headers 的值统一为数组，保留多值 Set-Cookie 等；body 是字符串，若目标返回 JSON，调用方再次解析 body。非 UTF-8 响应自动返回 Base64，调用方根据 body_encoding 解码可还原原始字节；UTF-8 字节返回 text。显式请求 gzip 等压缩时，压缩字节不会自动解压，需要调用方依据目标 Content-Encoding 处理。

网关参数错误返回 400，请求 JSON 超限返回 413，公网连接/读取错误或响应体超限返回 502，公网请求超时返回 504：

```json
{"request_id":"...","error":"upstream_timeout","message":"upstream request failed; acceptance of a write request is unknown"}
```

不主动跟随 3xx，状态及 Location 返回给调用方。不做业务重试；下单超时不等于平台未受理，重试前先查平台记录。接口会在大小限制内缓冲完整请求/响应，适用于 API、有限大小文件，不用于 SSE、WebSocket、无限流或 CONNECT。

## 调用示例

```bash
# GET：query 直接写在 url 中
curl http://127.0.0.1:18080/forward \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://httpbin.org/get?a=1&a=2","method":"GET"}'

# JSON POST：body 直接写对象
curl http://127.0.0.1:18080/forward \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://httpbin.org/post","method":"POST","headers":{"Content-Type":"application/json"},"body":{"name":"demo","count":10}}'

# PUT / PATCH / DELETE / UPDATE：改变 method，其余参数用法相同
curl http://127.0.0.1:18080/forward \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://httpbin.org/delete","method":"DELETE","headers":{"Authorization":"Bearer PLATFORM_TOKEN"}}'

# 经 HTTP 正向代理访问目标；无认证代理只传 ip 和 port
curl http://127.0.0.1:18080/forward \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://httpbin.org/get","method":"GET","proxy":{"ip":"192.0.2.10","port":3128,"username":"PROXY_USER","password":"PROXY_PASSWORD"}}'
```

## 构建和 ECS 部署

### 从旧版升级

- 旧版 `/etc/suffer-gateway/config.json` 可以继续使用，无需补充 `relays`。显式设置的请求大小上限保持原值。省略 `max_request_bytes` 时，新版默认上限从 16 MiB 提高到 32 MiB。
- Barry 的表单请求继续使用原有 `POST /forward`。网关会移除转发请求和响应中的 `X-Suffer-*` 头。调用方应使用 HTTP 状态码和错误码判断失败，部分错误说明已细化。
- 单网关部署先升级网关，再启用 blade-dy 的代理请求。使用两台网关时，先升级 B，再升级 A。部署脚本会重启服务，建议在低流量时段操作并保留旧发布包和配置。
- 旧网关会拒绝未知字段 `proxy.expire_at`。所有网关副本升级完成后再升级 blade-dy。回退时先回退 blade-dy，再移除旧网关不支持的配置项（如 `proxy_pool_max_entries`），最后回退网关。

### 一键脚本（推荐）

| 脚本 | 执行位置 | 用途 |
| --- | --- | --- |
| `./build.sh [amd64\|arm64]` | 开发机/构建机 | 先测试、vet，再交叉编译并生成 Linux 部署压缩包，默认 amd64 |
| `./deploy.sh [配置文件]` | ECS 解压目录 | 安装 systemd 服务、更新程序、启动并健康检查；升级保留已有配置，失败恢复旧程序/服务文件 |
| `./start.sh` | ECS | 启动并检查健康状态，已启动时不重复创建进程 |
| `./stop.sh` | ECS | 通过 systemd 停止，不影响其他 Go 进程，不取消开机启动 |

开发机打包并上传（替换 SSH 用户、ECS 地址）：

```bash
cd phoenix/server/suffer-gateway
./build.sh amd64
scp dist/suffer-gateway-linux-amd64.tar.gz USER@ECS:/tmp/
```

首次在 ECS 上部署：

```bash
mkdir -p ~/suffer-gateway-release
tar -xzf /tmp/suffer-gateway-linux-amd64.tar.gz -C ~/suffer-gateway-release
cd ~/suffer-gateway-release/suffer-gateway-linux-amd64
cp config.example.json config.json
vi config.json
# 将 listen 改为 ECS 实际内网 IP:18080
./deploy.sh ./config.json
```

ECS 需要 Bash、systemd、curl、flock（util-linux），部署账号需 root 或 sudo 权限，无需安装 Go。升级执行 `./deploy.sh` 时会沿用现有的 `/etc/suffer-gateway/config.json`。脚本先执行新程序的 `-check-config`，校验通过后再重启服务。健康检查失败时会恢复旧二进制和旧 unit，原来运行的服务会重新启动。首次部署失败时服务保持停止，已安装文件留供排查。

升级时可以直接通过 SSH 解压，命令退出后会清理本次的临时解压目录。以下命令在本地打包目录执行，以 amd64 为例：

```bash
ssh root@ECS '
  set -eu
  release_dir=$(mktemp -d /tmp/suffer-gateway-release.XXXXXX)
  cleanup() { rm -rf -- "$release_dir"; }
  trap cleanup EXIT
  tar -xzf - -C "$release_dir"
  "$release_dir/suffer-gateway-linux-amd64/deploy.sh"
' < dist/suffer-gateway-linux-amd64.tar.gz
```

正常升级或成功回滚后，脚本会删除本次的临时备份。回滚未能完成时，脚本会打印保留的备份路径，供手动恢复。

部署后管理：

```bash
sudo /opt/suffer-gateway/start.sh
sudo /opt/suffer-gateway/stop.sh
sudo journalctl -u suffer-gateway.service -f
# 修改已安装配置后：
sudo /opt/suffer-gateway/suffer-gateway -config /etc/suffer-gateway/config.json -check-config
sudo /opt/suffer-gateway/stop.sh
sudo /opt/suffer-gateway/start.sh
```

`-check-config` 只校验并打印监听地址，不启动服务，不请求公网。健康检查仅检查进程，不会向 provider888 下单。

### 手动构建与安装

需要 Go 1.21+，建议用仍受支持的最新稳定 Go 构建。

```bash
cd phoenix/server/suffer-gateway
cp config.example.json config.json
go run . -config config.json
curl http://127.0.0.1:18080/healthz

go test -race ./...
go vet ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o dist/suffer-gateway .
# ARM ECS 将 GOARCH 改为 arm64
```

配置示例默认监听本机；ECS 将 listen 改为实际内网 IP，例如：

```json
{
  "listen": "172.16.1.10:18080",
  "proxy_pool_max_entries": 250,
  "connect_timeout_seconds": 10,
  "request_timeout_seconds": 60,
  "max_request_bytes": 16777216,
  "max_response_bytes": 33554432
}
```

请求大小限制针对完整外层 JSON（Base64 本身也占容量）；响应大小限制针对上游原始字节，JSON/Base64 包装后会更大。配置变化需重启。未传 `proxy` 时直接使用 ECS 网络，不读取 HTTP_PROXY/HTTPS_PROXY。服务不限制目标域名、不做应用层鉴权，部署时监听内网地址，安全组允许 K8s 实际来源访问该端口。

上传二进制、config.example.json 和 suffer-gateway.service 至 ECS，在上传目录执行：

```bash
sudo useradd --system --no-create-home --shell /sbin/nologin suffer-gateway
sudo install -d /opt/suffer-gateway /etc/suffer-gateway
sudo install -m 0755 suffer-gateway /opt/suffer-gateway/suffer-gateway
sudo install -m 0644 config.example.json /etc/suffer-gateway/config.json
sudo vi /etc/suffer-gateway/config.json
sudo install -m 0644 suffer-gateway.service /etc/systemd/system/suffer-gateway.service
sudo systemctl daemon-reload
sudo systemctl enable --now suffer-gateway
sudo journalctl -u suffer-gateway -f
```

已有用户则跳过 useradd。启动/失败日志不打印 URL 查询参数、请求体、鉴权 header。返回 X-Suffer-Request-ID 及 JSON request_id 用于关联日志。健康检查只代表进程存活，不代表公网目标可达。SIGTERM/SIGINT 最多等待 30 秒完成在途请求。

## Barry 接入说明

这版是通用 JSON 转发 API，已替换最初的固定路由反向代理设计。不能仅将 channel_gateway_config.api_url 改成 `/forward` 就直接使用：Barry 需要将原目标 URL、POST 方法、Content-Type 以及表单正文封装成上述 JSON，发送到网关，再检查外层 HTTP 状态、响应 status_code 并解析 body。原 api_url 应保留公网平台 URL，网关地址应另外配置。

本次只实现通用服务，尚未修改 Barry 的 PanelAdapter。其 add/status/cancel 等调用接入网关后，都可以共用同一转发接口。调用方的 HTTP 超时应略大于 timeout_ms，避免网关尚未返回就被调用方提前断开。
