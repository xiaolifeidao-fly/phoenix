package integration

import (
	"bytes"
	"common/middleware/routers"
	"common/middleware/vipper"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
)

type Handler struct{}

var dyDebugPaths = []string{"/douyin/user/convert", "/douyin/user/convert_uid", "/douyin/user/info", "/douyin/video", "/douyin/following/list", "/douyin/favorites/list"}

const (
	dyVideoConvert = "/dy/video/convert"
	dyVideoWeb     = "/dy/video/get"
	dyVideoAPI     = "/dy/video/getByApi"
)

// Only translate known registration reasons. Upstream error details can contain credentials.
var dyRegistrationMessages = map[string]string{
	"invalid_input":          "设备生成参数无效，请检查设备名称和环境 JSON",
	"dependency_unavailable": "设备初始化所需的服务连接不可用，本台未进入入库步骤",
	"deadline_exceeded":      "本台设备在入库前已超过服务处理时限",
	"request_canceled":       "设备生成请求在入库前已取消",
	"inventory_write_failed": "设备已完成初始化，但写入库存时报错，请先核对库存",
	"initialization_failed":  "设备初始化未完成，本台未进入入库步骤",
}

var bladeClient = &http.Client{
	Timeout:       75 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	Transport:     &http.Transport{IdleConnTimeout: 90 * time.Second},
}

func (Handler) RegisterHandler(group *gin.RouterGroup) {
	for _, route := range []struct{ method, path string }{
		{"GET", "overview"}, {"GET", "video-failures"}, {"GET", "proxies"}, {"GET", "ips"}, {"GET", "instances"},
		{"POST", "instances/save"}, {"POST", "instances/delete"}, {"POST", "instances/resume"},
	} {
		group.Handle(route.method, "/integration/dy-ip/"+route.path, forward("/internal/integration/dy-ip/"+route.path))
	}
	group.GET("/integration/dy-device/inventory", forward("/internal/integration/dy-device/inventory"))
	group.POST("/integration/dy-device/inventory/delete", forward("/internal/integration/dy-device/inventory/delete"))
	group.GET("/integration/dy-device/inventory/cleanup", forward(dyCleanupPath))
	group.POST("/integration/dy-device/inventory/cleanup", forward(dyCleanupPath))
	group.POST("/integration/dy-device/register", forward("/internal/integration/dy-device/register"))
	group.GET("/integration/dy-device/register/progress", forward("/internal/integration/dy-device/register/progress"))
	for _, method := range []string{http.MethodPost, http.MethodGet} {
		group.Handle(method, "/integration/dy-device/register/batches", forward(dyRegistrationBatchesPath))
	}
	group.GET("/integration/dy-device/register/batches/:id", forwardBatch(""))
	group.POST("/integration/dy-device/register/batches/:id/stop", forwardBatch("/stop"))
	for _, path := range []string{"overview", "records", "dead"} {
		group.GET("/integration/dy-device/"+path, forward("/internal/integration/dy-device/"+path))
	}
	for _, path := range dyDebugPaths {
		group.POST("/integration/dy-debug/"+strings.TrimPrefix(path, "/douyin/"), forward(path))
	}
}

const dyCleanupPath = "/internal/integration/dy-device/inventory/cleanup"
const dyRegistrationBatchesPath = "/internal/integration/dy-device/register/batches"

// Keep the ID a single segment before URL.JoinPath normalizes the path.
var batchID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,96}$`)

func forwardBatch(suffix string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.Param("id")
		if !batchID.MatchString(id) {
			c.Header("Cache-Control", "no-store")
			routers.ToError(c, "注册批次编号无效")
			return
		}
		forward(dyRegistrationBatchesPath + "/" + id + suffix)(c)
	}
}

func isDYRegistrationBatch(path string) bool {
	return path == dyRegistrationBatchesPath || strings.HasPrefix(path, dyRegistrationBatchesPath+"/")
}

type dyBatchError struct {
	status  int
	message string
}

func (e *dyBatchError) Error() string { return e.message }

func registrationBatchError(code string) error {
	switch code {
	case "invalid_batch_request":
		return &dyBatchError{http.StatusBadRequest, "注册批次参数无效，请检查批次编号、名称和设备数量"}
	case "registration_batch_conflict":
		return &dyBatchError{http.StatusConflict, "注册批次编号已存在且参数不同，请刷新后重试"}
	case "registration_batch_not_found":
		return &dyBatchError{http.StatusNotFound, "注册批次不存在，请刷新后重试"}
	case "registration_batch_queue_full":
		return &dyBatchError{http.StatusServiceUnavailable, "注册批次队列已满，请稍后重试"}
	default:
		// Both unavailable and unknown failures use a bounded message; never expose upstream details.
		return &dyBatchError{http.StatusServiceUnavailable, "注册批次服务暂不可用，请稍后重试"}
	}
}

func forward(path string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		if isDYRegistrationBatch(path) && c.GetUint64("auth.userId") == 0 {
			c.JSON(http.StatusForbidden, gin.H{"success": false, "code": 1, "data": nil, "message": routers.DefaultFailRes, "error": "请登录后操作注册批次"})
			return
		}
		data, err := callBlade(c, path)
		var batchError *dyBatchError
		if isDYRegistrationBatch(path) && errors.As(err, &batchError) {
			c.JSON(batchError.status, gin.H{"success": false, "code": 1, "data": nil, "message": routers.DefaultFailRes, "error": batchError.message})
			return
		}
		routers.ToJson(c, data, err)
	}
}

func callBlade(c *gin.Context, path string) (json.RawMessage, error) {
	// Reuse the video debug permission. Only fixed targets can be selected.
	videoDebug := path == "/douyin/video"
	if videoDebug {
		switch c.Query("mode") {
		case "convert":
			path = dyVideoConvert
		case "web":
			path = dyVideoWeb
		case "api":
			path = dyVideoAPI
		case "":
			// Preserve the original endpoint for existing clients.
		default:
			return nil, errors.New("视频调试方式无效")
		}
	}
	traceID, diagnostics := beginDYDiagnostics(c, path)
	defer diagnostics.finish()
	const service = "blade-dy"
	const addressKey = "BLADE_DY_INTERNAL_URL"
	const tokenKey = "BLADE_DY_INTEGRATION_TOKEN"
	address := bladeSetting(addressKey)
	base, err := url.Parse(address)
	if err != nil || base.Hostname() == "" || (base.Scheme != "http" && base.Scheme != "https") || base.User != nil || base.RawQuery != "" || base.Fragment != "" {
		return nil, fmt.Errorf("请配置 %s 内网地址", addressKey)
	}
	bodyLimit := int64(16 << 10)
	if isDYRegistrationBatch(path) {
		bodyLimit = 32 << 10
	}
	if !strings.HasSuffix(strings.TrimRight(base.Path, "/"), "/blade-dy") {
		base = base.JoinPath("/blade-dy")
	}
	target := base.JoinPath(path)
	// Preserve inventory filters and batch limits; never forward browser headers.
	target.RawQuery = c.Request.URL.RawQuery
	// Phoenix also accepts a login token in the query string.
	if q := target.Query(); q.Has("token") || videoDebug {
		q.Del("token")
		if videoDebug {
			q.Del("mode")
		}
		target.RawQuery = q.Encode()
	}
	req, err := http.NewRequestWithContext(c.Request.Context(), c.Request.Method, target.String(), http.MaxBytesReader(c.Writer, c.Request.Body, bodyLimit))
	if err != nil {
		return nil, fmt.Errorf("无法建立 %s 请求", service)
	}
	req.Header.Set("Content-Type", "application/json")
	if isDYRegistrationBatch(path) || path == dyCleanupPath {
		owner := c.GetUint64("auth.userId")
		if owner == 0 {
			if path == dyCleanupPath {
				return nil, errors.New("请登录后操作设备清理")
			}
			return nil, &dyBatchError{http.StatusForbidden, "请登录后操作注册批次"}
		}
		req.Header.Set("X-Registration-Owner", strconv.FormatUint(owner, 10))
	}
	if traceID != "" {
		req.Header.Set(dyTraceHeader, traceID)
	}
	if strings.HasPrefix(path, "/internal/") {
		token := bladeSetting(tokenKey)
		if token == "" {
			return nil, fmt.Errorf("未配置 %s", tokenKey)
		}
		req.Header.Set("X-Blade-Token", token)
	}
	client := bladeClient
	if path == "/internal/integration/dy-device/register" {
		longClient := *bladeClient
		longClient.Timeout = 11 * time.Minute
		client = &longClient
	}
	req = diagnostics.attach(req, client)
	resp, err := client.Do(req)
	if err != nil {
		diagnostics.result(dyErrorClass(err), err)
		diagnostics.event("client_do_error", map[string]any{"error_class": dyErrorClass(err)})
		// Log the transport cause without the forwarded query or credentials.
		var requestErr *url.Error
		if errors.As(err, &requestErr) {
			err = requestErr.Err
		}
		if isDYDebug(path) {
			// Preserve ordinary error visibility even with detailed diagnostics off.
			log.Printf("blade-dy request failed trace_id=%s error_class=%s", traceID, dyErrorClass(err))
		} else {
			log.Printf("%s request failed method=%s host=%s path=%s: %v", service, req.Method, target.Host, path, err)
		}
		var dnsErr *net.DNSError
		var netErr net.Error
		switch {
		case errors.As(err, &netErr) && netErr.Timeout():
			return nil, fmt.Errorf("连接 %s 或等待接口响应超时", service)
		case errors.As(err, &dnsErr):
			return nil, fmt.Errorf("管理端无法解析 %s 服务地址，请检查内网 DNS 配置", service)
		case errors.Is(err, syscall.ECONNREFUSED):
			return nil, fmt.Errorf("%s 拒绝连接，请检查服务状态和端口", service)
		default:
			return nil, fmt.Errorf("%s 内网连接失败，请查看管理端服务日志", service)
		}
	}
	defer resp.Body.Close()
	diagnostics.event("response_headers", map[string]any{"http_status": resp.StatusCode})
	if resp.StatusCode != http.StatusOK {
		diagnostics.result("http_status")
		diagnostics.event("body_read_skipped", map[string]any{"http_status": resp.StatusCode})
		if isDYRegistrationBatch(path) {
			var failure struct {
				Code  int
				Error string
			}
			if json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&failure) == nil && failure.Code != 0 {
				return nil, registrationBatchError(failure.Error)
			}
			return nil, registrationBatchError("registration_batch_unavailable")
		}
		if strings.HasPrefix(path, "/internal/integration/dy-device/") {
			var failure struct {
				Code   int
				Error  string
				Reason string
			}
			if json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&failure) == nil && failure.Code != 0 {
				if path == "/internal/integration/dy-device/register" {
					if failure.Error == "invalid_registration_request" {
						return nil, errors.New(dyRegistrationMessages["invalid_input"])
					}
					if message, known := dyRegistrationMessages[failure.Reason]; failure.Error == "device_registration_failed" && known {
						return nil, errors.New(message)
					}
				}
				if path != "/internal/integration/dy-device/register/progress" {
					switch failure.Error {
					case "invalid_cleanup_request":
						return nil, errors.New("请检查清理方式和起止范围")
					case "cleanup_busy":
						return nil, errors.New("已有设备清理任务正在执行，请稍后重试")
					case "cleanup_expired":
						return nil, errors.New("清理预览已失效，请重新预览")
					case "cleanup_failed":
						return nil, errors.New("设备清理请求失败，请重新预览并核对库存")
					case "device_has_sessions":
						return nil, errors.New("该设备仍有关联会话，请先删除对应会话")
					case "inventory_record_not_found":
						return nil, errors.New("该记录已不存在，请刷新库存")
					case "inventory_delete_failed":
						return nil, errors.New("库存删除失败，请刷新后重试")
					case "device_registration_failed", "invalid_request", "invalid_inventory_request", "device_inventory_failed":
						return nil, errors.New(failure.Error)
					}
				}
			}
		}
		return nil, fmt.Errorf("%s 返回 HTTP %d", service, resp.StatusCode)
	}
	var raw json.RawMessage
	var responseReader io.Reader = resp.Body
	var observed *dyBodyReader
	if diagnostics != nil {
		observed = &dyBodyReader{Reader: resp.Body}
		responseReader = observed
		diagnostics.event("body_read_start", nil)
	}
	decodeErr := json.NewDecoder(responseReader).Decode(&raw)
	if observed != nil {
		outcome := "success"
		if decodeErr != nil {
			outcome = "invalid_json"
		}
		if observed.err != nil {
			outcome = "body_read_error"
		}
		diagnostics.result(outcome, observed.err)
		diagnostics.event("body_read_done", map[string]any{"bytes_read": observed.bytes, "outcome": outcome, "error_class": dyErrorClass(observed.err)})
	}
	if decodeErr != nil {
		return nil, fmt.Errorf("%s 响应格式异常", service)
	}
	var result struct {
		Code  *int
		Data  json.RawMessage
		Error string
	}
	if json.Unmarshal(raw, &result) != nil || result.Code == nil {
		diagnostics.result("invalid_envelope")
		return nil, fmt.Errorf("%s 响应格式异常", service)
	}
	if isDYDebug(path) {
		// Preserve large integer values verbatim in the debug viewer.
		var pretty bytes.Buffer
		if err := json.Indent(&pretty, raw, "", "  "); err != nil {
			return nil, err
		}
		return json.Marshal(pretty.String())
	}
	if *result.Code != 0 {
		if isDYRegistrationBatch(path) {
			return nil, registrationBatchError(result.Error)
		}
		if path == "/internal/integration/dy-device/register/progress" {
			return nil, errors.New("设备注册进度暂不可用")
		}
		return nil, errors.New(result.Error)
	}
	return result.Data, nil
}

func bladeSetting(key string) string {
	if value := strings.TrimSpace(vipper.GetString(key)); value != "" {
		return value
	}
	return strings.TrimSpace(os.Getenv(key))
}
