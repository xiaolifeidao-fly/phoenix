package barry

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"suffer/service/barry"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
)

func manualUIDReviewEngine(t *testing.T, upstream http.HandlerFunc) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	server := httptest.NewServer(upstream)
	t.Cleanup(server.Close)
	t.Cleanup(viper.Reset)
	viper.Set("barry.url.inner.prefix", server.URL)
	h := &BarryHandler{barryService: &barry.BarryService{ManualUIDReview: barry.NewManualUIDReviewService(barry.NewClient())}}
	engine := gin.New()
	h.registerManualUIDReviewRoutes(engine.Group(""))
	return engine
}

const manualReviewPath = "/barry/manual-uid-review"
const manualReviewQuery = "?userId=7&uid=001%2B%26x&date=2024-02-29"
const manualReviewKey = `"userId":"7","uid":"001+&x","date":"2024-02-29"`

func TestManualUIDReviewRoutes(t *testing.T) {
	const summary = `{"code":"0","data":{` + manualReviewKey + `,"status":"RUNNING","total":4,"processed":3,"passed":1,"rejected":1,"inconclusive":1,"message":"复审中","orderId":"private"}}`
	const details = `{"code":"0","data":{` + manualReviewKey + `,"page":1,"pageSize":10,"total":1,"records":[{"recordId":"9007199254740993","videoId":"009007199254740995","categoryName":"示例","submitTime":"2024-02-29 01:02:03","originalStatus":"CHECKED","result":"REJECTED","reason":"未找到目标作品","tenantId":"private","orderId":"private"}]}}`
	for _, tc := range []struct{ method, path, body, target, data, want string }{
		{"POST", "/start", `{` + manualReviewKey + `,"orderId":"private"}`, "/start", summary, `"processed":3`},
		{"GET", manualReviewQuery + "&orderId=private", "", "", summary, `"status":"RUNNING"`},
		{"GET", "/details" + manualReviewQuery + "&result=REJECTED", "", "/details", details, `"reason":"未找到目标作品"`},
	} {
		t.Run(tc.method+tc.target, func(t *testing.T) {
			engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body)
				q := r.URL.Query()
				if r.Method != tc.method || r.URL.Path != "/manual/uid-review"+tc.target || len(body) != 0 ||
					q.Get("userId") != "7" || q.Get("uid") != "001+&x" || q.Get("date") != "2024-02-29" || q.Has("orderId") {
					t.Error("unexpected method, path, body or review key")
				}
				if tc.target == "/details" && (q.Get("result") != "REJECTED" || q.Get("page") != "1" || q.Get("pageSize") != "10") {
					t.Error("invalid result filter or pagination")
				}
				_, _ = w.Write([]byte(tc.data))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest(tc.method, manualReviewPath+tc.path, strings.NewReader(tc.body)))
			body := recorder.Body.String()
			if !strings.Contains(body, `"success":true`) || !strings.Contains(body, tc.want) || strings.Contains(body, "private") {
				t.Fatal("lost review fields or leaked order/tenant fields")
			}
			if tc.target == "/details" && !strings.Contains(body, `"videoId":"009007199254740995"`) {
				t.Fatal("manual review details must preserve video ID as a string")
			}
		})
	}
}

func TestManualUIDReviewElapsedMillis(t *testing.T) {
	const batch = `{"startDate":"2024-02-29","endDate":"2024-02-29","targets":[{"userId":"7","uid":"001+&x"}]}`
	for _, tc := range []struct{ name, method, path, body, elapsed, want string }{
		{"start", "POST", "/start", `{` + manualReviewKey + `}`, "0", "0"},
		{"single", "GET", manualReviewQuery, "", "4294967301", "4294967301"},
		{"legacy", "GET", manualReviewQuery, "", "", ""},
		{"negative", "GET", manualReviewQuery, "", "-1", ""},
		{"batch", "POST", "", batch, "9234", "9234"},
		{"batch zero", "POST", "", batch, "0", "0"},
		{"batch null", "POST", "", batch, "null", ""},
		{"batch negative", "POST", "", batch, "-1", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data := `{` + manualReviewKey + `,"status":"RUNNING"`
			if tc.elapsed != "" {
				data += `,"elapsedMillis":` + tc.elapsed
			}
			data += "}"
			if tc.path == "" {
				data = "[" + data + "]"
			}
			engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(`{"code":"0","data":` + data + `}`))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest(tc.method, manualReviewPath+tc.path, strings.NewReader(tc.body)))
			body := recorder.Body.String()
			if !strings.Contains(body, `"status":"RUNNING"`) || strings.Contains(body, `"elapsedMillis"`) != (tc.want != "") ||
				(tc.want != "" && !strings.Contains(body, `"elapsedMillis":`+tc.want)) {
				t.Fatalf("expected unchanged status and optional elapsedMillis %q", tc.want)
			}
		})
	}
}

func TestManualUIDReviewBeforeSnapshot(t *testing.T) {
	for _, tc := range []struct{ method, status, message string }{
		{"POST", "QUEUED", ""},
		{"GET", "RUNNING", "正在准备复审明细"},
		{"GET", "NOT_STARTED", "该日没有已提交的做单记录"},
		{"GET", "FAILED", "生成复审快照失败"},
	} {
		t.Run(tc.status, func(t *testing.T) {
			path, body, target := manualReviewQuery, "", "/manual/uid-review"
			if tc.method == "POST" {
				path, body, target = "/start", `{`+manualReviewKey+`}`, target+"/start"
			}
			var calls atomic.Int32
			engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.Method != tc.method || r.URL.Path != target {
					t.Error("unexpected upstream request before the snapshot is ready")
				}
				_, _ = w.Write([]byte(`{"code":"0","data":{` + manualReviewKey + `,"status":"` + tc.status + `","total":0,"processed":0,"message":"` + tc.message + `"}}`))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest(tc.method, manualReviewPath+path, strings.NewReader(body)))
			var reply struct {
				Success bool
				Data    struct {
					Status, Message  string
					Total, Processed *int
				}
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &reply); err != nil {
				t.Fatal(err)
			}
			data := reply.Data
			if calls.Load() != 1 || !reply.Success || data.Status != tc.status || data.Message != tc.message ||
				data.Total == nil || *data.Total != 0 || data.Processed == nil || *data.Processed != 0 {
				t.Fatalf("expected one upstream request and unchanged %s response with zero counts", tc.status)
			}
		})
	}
}

func TestManualUIDReviewBadRequestsStayLocal(t *testing.T) {
	engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
		t.Error("invalid request reached Barry")
	})
	for _, tc := range []struct{ method, path, body string }{
		{"GET", "?uid=001&date=2024-02-29", ""},
		{"GET", "?userId=0&uid=001&date=2024-02-29", ""},
		{"GET", "?userId=7&uid=001%20&date=2024-02-29", ""},
		{"GET", "?userId=7&uid=001&date=9999-12-31", ""},
		{"POST", "/start", `{"userId":7,"uid":"001","date":"2024-02-29"}`},
		{"POST", "/start", `{"userId":"7","uid":"001","date":"2023-02-29"}`},
		{"GET", "/details" + manualReviewQuery + "&page=0", ""},
		{"GET", "/details" + manualReviewQuery + "&pageSize=101", ""},
		{"GET", "/details" + manualReviewQuery + "&result=CHECKED", ""},
		{"GET", "/favorites" + manualReviewQuery + "&scope=OTHER", ""},
		{"GET", "/favorites" + manualReviewQuery + "&page=0", ""},
		{"GET", "/favorites" + manualReviewQuery + "&pageSize=101", ""},
		{"GET", "/favorites?userId=7&uid=001&date=9999-12-31", ""},
	} {
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest(tc.method, manualReviewPath+tc.path, strings.NewReader(tc.body)))
		if !strings.Contains(recorder.Body.String(), `"success":false`) {
			t.Fatal("expected invalid input to be rejected")
		}
	}
}

func TestManualUIDReviewFavorites(t *testing.T) {
	const target = manualReviewPath + "/favorites" + manualReviewQuery
	t.Run("filtered export page", func(t *testing.T) {
		engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
			query := r.URL.Query()
			if r.Method != "GET" || r.URL.Path != "/manual/uid-review/favorites" || len(query) != 6 ||
				query.Get("userId") != "7" || query.Get("uid") != "001+&x" || query.Get("date") != "2024-02-29" ||
				query.Get("page") != "2" || query.Get("pageSize") != "100" || query.Get("scope") != "EXTERNAL" {
				t.Error("incorrect favorites request")
			}
			_, _ = w.Write([]byte(`{"code":"0","data":{` + manualReviewKey + `,"page":2,"pageSize":100,"status":"PARTIAL","message":"部分采集","total":101,"internal":500,"external":101,"records":[{"videoId":"009007199254740993","scope":"EXTERNAL","orderId":"private"}]}}`))
		})
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest("GET", target+"&scope=EXTERNAL&page=2&pageSize=100&orderId=private", nil))
		body := recorder.Body.String()
		for _, field := range []string{`"success":true`, `"total":101`, `"internal":500`, `"external":101`, `"status":"PARTIAL"`, `"message":"部分采集"`, `"videoId":"009007199254740993"`, `"scope":"EXTERNAL"`} {
			if !strings.Contains(body, field) || strings.Contains(body, "private") {
				t.Fatal("lost scan status, counts or video fields, or leaked order data")
			}
		}
	})
	t.Run("not yet captured", func(t *testing.T) {
		engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
			query := r.URL.Query()
			if query.Has("scope") || query.Get("page") != "1" || query.Get("pageSize") != "10" {
				t.Error("expected unfiltered first page")
			}
			_, _ = w.Write([]byte(`{"code":"0","data":{` + manualReviewKey + `,"page":1,"pageSize":10,"status":"NOT_CAPTURED","records":null}}`))
		})
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest("GET", target, nil))
		if !strings.Contains(recorder.Body.String(), `"records":[]`) || !strings.Contains(recorder.Body.String(), `"status":"NOT_CAPTURED"`) {
			t.Fatal("expected empty unscanned favorites")
		}
	})
	const data = `{"code":"0","data":{` + manualReviewKey + `,"page":1,"pageSize":10,"total":1,"internal":1,"external":0,"status":"COMPLETED","records":[{"videoId":"001","scope":"INTERNAL"}]}}`
	for _, tc := range []struct{ field, from, to string }{
		{"user", `"userId":"7"`, `"userId":"8"`},
		{"uid", "001+&x", "other"},
		{"date", "2024-02-29", "2024-03-01"},
		{"page", `"page":1`, `"page":2`},
		{"page size", `"pageSize":10`, `"pageSize":100`},
		{"scope", "INTERNAL", "EXTERNAL"},
		{"scan status", "COMPLETED", "UNKNOWN"},
	} {
		t.Run("reject "+tc.field, func(t *testing.T) {
			engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(strings.Replace(data, tc.from, tc.to, 1)))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest("GET", target+"&scope=INTERNAL", nil))
			if !strings.Contains(recorder.Body.String(), `"success":false`) || strings.Contains(recorder.Body.String(), "videoId") {
				t.Fatal("invalid favorites response must be rejected")
			}
		})
	}
}

func TestManualUIDReviewChecksScopeAndProtectsLogs(t *testing.T) {
	var logs bytes.Buffer
	defer log.SetOutput(log.Writer())
	log.SetOutput(&logs)
	for _, tc := range []struct{ path, data string }{
		{"", `{"code":"1","errorMsg":"该日没有已提交的做单记录"}`},
		{"", `{"code":"0","data":{"userId":"8","uid":"private-uid","date":"2024-02-29","status":"RUNNING"}}`},
		{"", `{"code":"0","data":{"userId":"7","uid":"wrong","date":"2024-02-29","status":"RUNNING"}}`},
		{"/details", `{"code":"0","data":{"userId":"7","uid":"private-uid","date":"2024-03-01","page":1,"pageSize":10}}`},
		{"/details", `{"code":"0","data":{"uid":"private-uid"`},
	} {
		engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(tc.data))
		})
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest("GET", manualReviewPath+tc.path+"?userId=7&uid=private-uid&date=2024-02-29", nil))
		var reply struct {
			Success bool
			Data    any
			Message string
		}
		if json.Unmarshal(recorder.Body.Bytes(), &reply) != nil || reply.Success || reply.Data != nil || strings.Contains(logs.String(), "private-uid") {
			t.Fatal("expected invalid or mismatched reply to fail without logging UID")
		}
		if strings.Contains(tc.data, "errorMsg") && reply.Message != "该日没有已提交的做单记录" {
			t.Fatal("Barry business error was lost")
		}
	}
}

func TestManualUIDReviewBatchRangeAndScope(t *testing.T) {
	const query = `{"startDate":"2024-02-28","endDate":"2024-03-01","targets":[{"userId":"7","uid":"001"},{"userId":"8","uid":"private-uid"}]}`
	const first = `{"userId":"7","uid":"001","date":"2024-02-28","status":"RUNNING","total":5,"processed":3,"passed":2,"rejected":1}`
	const last = `{"userId":"8","uid":"private-uid","date":"2024-03-01","status":"COMPLETED","total":1,"processed":1,"passed":1}`
	var logs bytes.Buffer
	defer log.SetOutput(log.Writer())
	log.SetOutput(&logs)
	for _, tc := range []struct {
		name, response string
		wantCount      int
	}{
		{"existing", `{"code":"0","data":[` + first + `,` + last + `,{"userId":"7","uid":"001","date":"2024-02-29","status":"NOT_STARTED"}]}`, 2},
		{"before snapshot", `{"code":"0","data":[` + first + `,
			{"userId":"8","uid":"private-uid","date":"2024-02-28","status":"QUEUED","total":0},
			{"userId":"8","uid":"private-uid","date":"2024-02-29","status":"RUNNING","total":0},
			{"userId":"8","uid":"private-uid","date":"2024-03-01","status":"FAILED","total":0}
		]}`, 4},
		{"empty", `{"code":"0","data":[]}`, 0},
		{"crossed", `{"code":"0","data":[` + first + `,{"userId":"7","uid":"private-uid","date":"2024-02-29","status":"RUNNING"}]}`, -1},
		{"outside range", `{"code":"0","data":[{"userId":"7","uid":"001","date":"2024-03-02","status":"RUNNING"}]}`, -1},
		{"duplicate", `{"code":"0","data":[` + first + `,` + first + `]}`, -1},
		{"invalid", `{"code":"0","data":[null]}`, -1},
		{"business error", `{"code":"1","errorMsg":"private-uid"}`, -1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body)
				if r.Method != "POST" || r.URL.RequestURI() != "/manual/uid-review/batch" || string(body) != query {
					t.Error("expected only the read-only batch endpoint with the two exact target pairs")
				}
				_, _ = w.Write([]byte(tc.response))
			})
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, httptest.NewRequest("POST", manualReviewPath, strings.NewReader(query)))
			var reply struct {
				Success bool
				Data    []struct {
					UserID, UID, Date        string
					Total, Processed, Passed int
				}
			}
			if json.Unmarshal(recorder.Body.Bytes(), &reply) != nil || strings.Contains(logs.String(), "private-uid") {
				t.Fatal("invalid response or UID logged")
			}
			if tc.wantCount < 0 {
				if reply.Success || reply.Data != nil {
					t.Fatal("invalid batch must not return any rows")
				}
				return
			}
			if !reply.Success || reply.Data == nil || len(reply.Data) != tc.wantCount {
				t.Fatal("wrong number of existing review summaries")
			}
			if tc.wantCount > 0 && (reply.Data[0].UID != "001" || reply.Data[0].Processed != 3 || reply.Data[0].Passed != 2 || reply.Data[1].UserID != "8") {
				t.Fatal("review key or progress counts changed")
			}
		})
	}
}

func TestManualUIDReviewInvalidBatchStaysLocal(t *testing.T) {
	engine := manualUIDReviewEngine(t, func(w http.ResponseWriter, r *http.Request) {
		t.Error("invalid batch reached Barry")
	})
	const valid = `{"startDate":"2024-02-29","endDate":"2024-02-29","targets":[{"userId":"7","uid":"001"}]}`
	for _, body := range []string{
		`{"startDate":"2024-02-29","endDate":"2024-02-29","targets":[]}`,
		strings.Replace(valid, "2024-02-29", "2024-02-22", 1),
		strings.Replace(valid, "2024-02-29", "2024-03-01", 1),
		strings.ReplaceAll(valid, "2024-02-29", "2023-02-29"),
		strings.Replace(valid, `"7"`, `7`, 1),
		strings.Replace(valid, `"7"`, `"0"`, 1),
		strings.Replace(valid, `"001"`, `" 001"`, 1),
	} {
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest("POST", manualReviewPath, strings.NewReader(body)))
		if !strings.Contains(recorder.Body.String(), `"success":false`) {
			t.Fatal("invalid batch was accepted")
		}
	}
}
