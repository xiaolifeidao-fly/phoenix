package barry

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"suffer/service/barry"
	barryDTO "suffer/service/barry/dto"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
)

func runRespondBarryAction(t *testing.T, response *barryDTO.ActionResponseDTO, err error) map[string]any {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	respondBarryAction(c, response, err, "操作失败")
	var body map[string]any
	if decodeErr := json.Unmarshal(recorder.Body.Bytes(), &body); decodeErr != nil {
		t.Fatalf("decode %q: %v", recorder.Body.String(), decodeErr)
	}
	return body
}

func TestRespondBarryActionSurfacesBusinessFailure(t *testing.T) {
	body := runRespondBarryAction(t, &barryDTO.ActionResponseDTO{Success: false, Code: "1", Message: "上级必须是管理员账号"}, nil)

	if body["success"] != false || body["message"] != "上级必须是管理员账号" {
		t.Fatalf("business failure should be shown as error: %v", body)
	}
}

func TestRespondBarryActionFallsBackWhenBarryGivesNoReason(t *testing.T) {
	body := runRespondBarryAction(t, &barryDTO.ActionResponseDTO{Success: false, Code: "1"}, nil)

	if body["success"] != false || body["message"] != "操作失败" {
		t.Fatalf("fallback message expected: %v", body)
	}
}

func TestRespondBarryActionPassesSuccessData(t *testing.T) {
	body := runRespondBarryAction(t, &barryDTO.ActionResponseDTO{Success: true, Code: "0", Data: json.RawMessage(`"用户已解封"`)}, nil)

	if body["success"] != true || body["data"] != "用户已解封" {
		t.Fatalf("success data expected: %v", body)
	}
}

func TestRespondBarryActionKeepsTransportError(t *testing.T) {
	body := runRespondBarryAction(t, nil, errors.New("barry request failed: status=502"))

	if body["success"] != false || body["error"] != "barry request failed: status=502" {
		t.Fatalf("transport error expected: %v", body)
	}
}

func TestNormalizeParentUserID(t *testing.T) {
	zero, negative, valid := int64(0), int64(-3), int64(21)
	if normalizeParentUserID(nil) != nil || normalizeParentUserID(&zero) != nil || normalizeParentUserID(&negative) != nil {
		t.Fatal("empty parent should be dropped")
	}
	if got := normalizeParentUserID(&valid); got == nil || *got != 21 {
		t.Fatalf("valid parent kept, got %v", got)
	}
}

// runResetUserDetailTotp 经路由调用 PUT /barry/user-details/totp-reset，barry 用 httptest 假冒，返回前端收到的响应体和 barry 收到的请求体。
func runResetUserDetailTotp(t *testing.T, requestBody, barryReply string) (map[string]any, []string) {
	t.Helper()
	var barryBodies []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		barryBodies = append(barryBodies, r.Method+" "+r.URL.Path+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(barryReply))
	}))
	t.Cleanup(func() {
		upstream.Close()
		viper.Reset()
	})
	viper.Set("barry.url.inner.prefix", upstream.URL)
	viper.Set("barry.url.inner.user.detail.totp.reset.suffix", "/user/detail/totp/reset")

	gin.SetMode(gin.TestMode)
	engine := gin.New()
	handler := &BarryHandler{barryService: &barry.BarryService{UserDetail: barry.NewUserDetailService(barry.NewClient())}}
	handler.registerUserRoutes(engine.Group(""))

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPut, "/barry/user-details/totp-reset", strings.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	engine.ServeHTTP(recorder, request)

	var body map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode %q: %v", recorder.Body.String(), err)
	}
	return body, barryBodies
}

func TestResetUserDetailTotpForwardsUserID(t *testing.T) {
	body, barryBodies := runResetUserDetailTotp(t, `{"userId":1843}`, `{"code":"0","data":"谷歌验证码已重置"}`)

	if len(barryBodies) != 1 || barryBodies[0] != `POST /user/detail/totp/reset {"userId":1843}` {
		t.Fatalf("barry requests = %v", barryBodies)
	}
	if body["success"] != true || body["data"] != "谷歌验证码已重置" {
		t.Fatalf("success expected: %v", body)
	}
}

func TestResetUserDetailTotpSurfacesBarryFailure(t *testing.T) {
	body, _ := runResetUserDetailTotp(t, `{"userId":999999}`, `{"code":"1","errorMsg":"用户不存在"}`)

	if body["success"] != false || body["message"] != "用户不存在" {
		t.Fatalf("barry failure should be shown: %v", body)
	}
}

func TestResetUserDetailTotpRejectsMissingUserID(t *testing.T) {
	for _, requestBody := range []string{`{}`, `{"userId":0}`, `{"userId":-1}`, `not-json`} {
		body, barryBodies := runResetUserDetailTotp(t, requestBody, `{"code":"0"}`)
		if body["success"] != false || body["message"] != "参数错误" || len(barryBodies) != 0 {
			t.Fatalf("body %s: got %v, barry requests %v", requestBody, body, barryBodies)
		}
	}
}
