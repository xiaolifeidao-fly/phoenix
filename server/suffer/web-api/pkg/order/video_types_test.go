package order

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	orderService "suffer/service/order"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestListVideoTypes(t *testing.T) {
	engine := gin.New()
	group := engine.Group("")
	var route string
	group.Use(func(c *gin.Context) { route = c.FullPath() })
	(&OrderHandler{}).RegisterHandler(group)

	w := httptest.NewRecorder()
	engine.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/video-types", nil))
	if route != "/video-types" || w.Code != http.StatusOK {
		t.Fatalf("unexpected permission route %q or status %d", route, w.Code)
	}
	var response struct {
		Success bool `json:"success"`
		Data    []struct {
			Value int    `json:"value"`
			Label string `json:"label"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if !response.Success || len(response.Data) == 0 {
		t.Fatalf("unexpected response: %s", w.Body.String())
	}
	previous := -1
	labels := make(map[int]string)
	for _, item := range response.Data {
		if item.Value <= previous || strings.TrimSpace(item.Label) == "" {
			t.Fatalf("expected distinct ordered codes with names, got %+v after %d", item, previous)
		}
		labels[item.Value] = item.Label
		previous = item.Value
	}
	for _, code := range []int{2, 3, 4, 11, 15, 10024, 10025, 13002, 13010, 13017, 13046, 13095} {
		if labels[code] == "" {
			t.Errorf("missing video type %d", code)
		}
	}
	if labels[2] != "地点/门店" || labels[13017] != "游戏" {
		t.Errorf("unexpected video type labels: %v", labels)
	}
}

func TestVideoTypeDistributionRejectsEightDays(t *testing.T) {
	engine := gin.New()
	(&OrderHandler{orderService: &orderService.OrderService{}}).RegisterHandler(engine.Group(""))
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/order-video-type-distribution?startDate=2026-12-01&endDate=2026-12-08", nil)
	engine.ServeHTTP(w, req)
	var response struct {
		Success bool   `json:"success"`
		Error   string `json:"error"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if w.Code != http.StatusOK || response.Success || !strings.Contains(response.Error, "7 天") {
		t.Fatalf("unexpected response: %s", w.Body.String())
	}
}
