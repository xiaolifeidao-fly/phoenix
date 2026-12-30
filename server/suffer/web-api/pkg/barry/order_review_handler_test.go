package barry

import (
	"bytes"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"suffer/service/barry"
	barryDTO "suffer/service/barry/dto"
	orderDTO "suffer/service/order/dto"
	webAuth "suffer/web-api/auth"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
	"gorm.io/gorm"
)

func orderReviewEngine(t *testing.T, upstream http.HandlerFunc) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	server := httptest.NewServer(upstream)
	t.Cleanup(server.Close)
	t.Cleanup(viper.Reset)
	viper.Set("barry.url.inner.prefix", server.URL)
	h := &BarryHandler{
		barryService: &barry.BarryService{OrderReview: barry.NewOrderReviewService(barry.NewClient())},
		lookupReviewOrder: func(id uint) (*orderDTO.OrderRecordDTO, error) {
			switch id {
			case 123, 124, 125:
				return &orderDTO.OrderRecordDTO{TenantID: 42}, nil
			case 126:
				return &orderDTO.OrderRecordDTO{TenantID: 43}, nil
			default:
				return nil, gorm.ErrRecordNotFound
			}
		},
	}
	engine := gin.New()
	engine.Use(func(c *gin.Context) { c.Set(webAuth.ContextTenantIDsKey, []uint64{41, 42}) })
	h.registerOrderReviewRoutes(engine.Group(""))
	return engine
}

func TestOrderReviewRoutes(t *testing.T) {
	var forwarded atomic.Int32
	engine := orderReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
		forwarded.Add(1)
		w.Header().Set("Content-Type", "application/json")
		switch r.Method + " " + r.URL.RequestURI() {
		case "POST /orderRecords/123/review/start":
			_, _ = w.Write([]byte(`{"code":"0","data":{"orderId":"123","status":"QUEUED","total":4},"errorMsg":"操作成功"}`))
		case "GET /orderRecords/123/review":
			_, _ = w.Write([]byte(`{"code":"0","data":{"orderId":"123","status":"RUNNING","total":4,"processed":3,"passed":1,"rejected":1,"inconclusive":1,"message":"复审中"},"errorMsg":"操作成功"}`))
		case "POST /orderRecords/124/review/start":
			_, _ = w.Write([]byte(`{"code":"1","errorMsg":"没有可复审的做单明细"}`))
		case "GET /orderRecords/124/review":
			_, _ = w.Write([]byte(`{"code":"1","data":null,"errorMsg":"订单没有对应的商品"}`))
		case "GET /orderRecords/125/review":
			_, _ = w.Write([]byte(`{"code":"0","data":{"orderId":"123","status":"COMPLETED"}}`))
		default:
			t.Errorf("unexpected Barry request %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	})
	const path = "/barry/order-review"
	cases := []struct {
		method, url, body, message string
		want                       *barryDTO.OrderReviewDTO
		calls                      int32
	}{
		{"POST", path + "/start", `{"orderId":123}`, "", &barryDTO.OrderReviewDTO{OrderID: "123", Status: "QUEUED", Total: 4}, 1},
		{"GET", path + "?orderId=123", "", "", &barryDTO.OrderReviewDTO{OrderID: "123", Status: "RUNNING", Total: 4, Processed: 3, Passed: 1, Rejected: 1, Inconclusive: 1, Message: "复审中"}, 1},
		{"POST", path + "/start", `{"orderId":"124"}`, "没有可复审的做单明细", nil, 1},
		{"GET", path + "?orderId=124", "", "订单没有对应的商品", nil, 1},
		{"GET", path + "?orderId=125", "", "订单复审结果无效", nil, 1},
		{"POST", path + "/start", `{"orderId":126,"tenantId":43}`, "订单不存在或无权访问", nil, 0},
		{"GET", path + "?orderId=126&tenantId=43", "", "订单不存在或无权访问", nil, 0},
		{"POST", path + "/start", `{"orderId":127}`, "订单不存在或无权访问", nil, 0},
		{"POST", path + "/start", `{}`, "参数错误", nil, 0},
		{"POST", path + "/start", `{"orderId":-1}`, "订单 ID 无效", nil, 0},
		{"GET", path + "?orderId=123%2Fstart", "", "订单 ID 无效", nil, 0},
		{"GET", path + "?orderId=0", "", "订单 ID 无效", nil, 0},
		{"GET", path + "/users?orderId=126", "", "订单不存在或无权访问", nil, 0},
		{"GET", path + "/details?orderId=126&userId=0", "", "订单不存在或无权访问", nil, 0},
		{"GET", path + "/users?orderId=123&page=0", "", "复审分页参数错误", nil, 0},
		{"GET", path + "/users?orderId=123&pageSize=101", "", "复审分页参数错误", nil, 0},
		{"GET", path + "/details?orderId=123&userId=0&pageSize=0", "", "复审明细查询参数错误", nil, 0},
		{"GET", path + "/details?orderId=123&userId=0&result=UNKNOWN", "", "复审明细查询参数错误", nil, 0},
		{"GET", path + "/details?orderId=123", "", "复审明细查询参数错误", nil, 0},
		{"GET", path + "/details?orderId=123&userId=-1", "", "做单用户 ID 无效", nil, 0},
		{"GET", path + "/details?orderId=123&userId=9223372036854775808", "", "做单用户 ID 无效", nil, 0},
	}
	for _, tc := range cases {
		t.Run(tc.method+" "+tc.url+" "+tc.body, func(t *testing.T) {
			before := forwarded.Load()
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest(tc.method, tc.url, strings.NewReader(tc.body)))
			var reply struct {
				Success bool
				Message string
				Data    *barryDTO.OrderReviewDTO
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &reply); err != nil {
				t.Fatal(err)
			}
			if tc.want == nil {
				if reply.Success || reply.Data != nil || reply.Message != tc.message {
					t.Fatalf("want error %q, got %s", tc.message, recorder.Body)
				}
			} else if !reply.Success || reply.Data == nil || *reply.Data != *tc.want {
				t.Fatalf("want %+v, got %s", tc.want, recorder.Body)
			}
			if n := forwarded.Load() - before; n != tc.calls {
				t.Fatalf("want %d Barry requests, got %d", tc.calls, n)
			}
		})
	}
}

func TestOrderReviewRequiresTenantScope(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Set(webAuth.ContextRoleIDsKey, []uint64{1})
		c.Set(webAuth.ContextTenantIDsKey, []uint64{})
	})
	h := &BarryHandler{barryService: &barry.BarryService{}}
	h.registerOrderReviewRoutes(engine.Group(""))
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest("GET", "/barry/order-review?orderId=123", nil))
	if !strings.Contains(recorder.Body.String(), "订单不存在或无权访问") {
		t.Fatalf("expected access denied, got %s", recorder.Body)
	}
}

func TestOrderReviewPages(t *testing.T) {
	const users = `{"orderId":"123","page":1,"pageSize":10,"total":1,"records":[{"userId":"9223372036854775807","username":"用户甲","total":5,"processed":4,"passed":2,"rejected":1,"inconclusive":1}]}`
	const details = `{"orderId":"123","userId":"9223372036854775807","page":2,"pageSize":100,"total":101,"records":[{"recordId":"9007199254740993","uid":"0000123","result":"REJECTED","reason":"未找到目标作品"}]}`
	const unknown = `{"orderId":"123","userId":"0","page":1,"pageSize":10,"total":0,"records":[]}`
	for _, tc := range []struct{ path, target, data string }{
		{"/users?orderId=123", "/users?page=1&pageSize=10", users},
		{"/details?orderId=123&userId=9223372036854775807&page=2&pageSize=100&result=REJECTED", "/details?page=2&pageSize=100&result=REJECTED&userId=9223372036854775807", details},
		{"/details?orderId=123&userId=0", "/details?page=1&pageSize=10&userId=0", unknown},
	} {
		t.Run(tc.path, func(t *testing.T) {
			engine := orderReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.RequestURI() != "/orderRecords/123/review"+tc.target {
					t.Errorf("unexpected Barry request %s %s", r.Method, r.URL)
				}
				_, _ = w.Write([]byte(`{"code":"0","data":` + tc.data + `,"errorMsg":"操作成功"}`))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest("GET", "/barry/order-review"+tc.path, nil))
			var want any
			var reply struct {
				Success bool
				Data    any
			}
			if json.Unmarshal([]byte(tc.data), &want) != nil || json.Unmarshal(recorder.Body.Bytes(), &reply) != nil || !reply.Success || !reflect.DeepEqual(reply.Data, want) {
				t.Fatal("review page response did not preserve the expected fields")
			}
		})
	}
}

func TestOrderReviewDetailsProtectUID(t *testing.T) {
	var logs bytes.Buffer
	defer log.SetOutput(log.Writer())
	log.SetOutput(&logs)
	for _, tc := range []struct {
		status int
		reply  string
	}{
		{500, `{"uid":"uid-private"}`},
		{200, `{"code":"1","errorMsg":"uid-private"}`},
		{200, `{"code":"0","data":{"uid":"uid-private"`},
		{200, `{"code":"0","data":{"orderId":"123","userId":"2","records":[{"uid":"uid-private"}]}}`},
	} {
		engine := orderReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(tc.status)
			_, _ = w.Write([]byte(tc.reply))
		})
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest("GET", "/barry/order-review/details?orderId=123&userId=1", nil))
		if !strings.Contains(recorder.Body.String(), `"success":false`) || strings.Contains(logs.String(), "uid-private") {
			t.Fatal("expected the request to fail without logging UID")
		}
	}
}
