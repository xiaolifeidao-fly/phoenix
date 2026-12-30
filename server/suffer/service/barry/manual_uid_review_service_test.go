package barry

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	barryDTO "suffer/service/barry/dto"

	"github.com/spf13/viper"
)

func TestManualUIDReviewKey(t *testing.T) {
	// 北京时间 2024 年 2 月 29 日零点。
	now := time.Date(2024, 2, 28, 16, 0, 0, 0, time.UTC)
	key := barryDTO.ManualUIDReviewKey{UserID: "9223372036854775807", UID: strings.Repeat("测", 255), Date: "2024-02-29"}
	if err := validateManualUIDReviewKey(key, now); err != nil {
		t.Fatal(err)
	}
	if validateManualUIDReviewKey(key, now.Add(-time.Second)) == nil {
		t.Fatal("allowed a future date in Beijing")
	}
	for _, value := range []string{"", "0", "-1", "+1", "1.0", "9223372036854775808"} {
		bad := key
		bad.UserID = value
		if validateManualUIDReviewKey(bad, now) == nil {
			t.Fatal("accepted invalid user ID")
		}
	}
	for _, value := range []string{"", " x", "a\tb", "测\u3000试", "a\x00b", "a\x7fb", strings.Repeat("a", 256)} {
		bad := key
		bad.UID = value
		if validateManualUIDReviewKey(bad, now) == nil {
			t.Fatal("accepted invalid UID")
		}
	}
	for _, value := range []string{"", "2023-02-29", "2024-2-29", "2024-02-29T00:00:00", "0000-01-01", "0999-12-31"} {
		bad := key
		bad.Date = value
		if validateManualUIDReviewKey(bad, now) == nil {
			t.Fatal("accepted invalid date")
		}
	}
}

func TestManualUIDReviewConcurrentReads(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"code":"0","data":{"userId":"7","uid":"001","date":"2024-02-29","status":"RUNNING"}}`))
	}))
	defer server.Close()
	defer viper.Reset()
	viper.Set(barryInnerPrefixPath, server.URL)
	client := NewClient()
	service := NewManualUIDReviewService(client)
	if client.redactPayload || !service.client.redactPayload {
		t.Fatal("review must use its own private client")
	}
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := service.Get(context.Background(), barryDTO.ManualUIDReviewKey{UserID: "7", UID: "001", Date: "2024-02-29"})
			if err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
}

func TestManualUIDReviewBatchKeys(t *testing.T) {
	q := barryDTO.ManualUIDReviewBatchQuery{StartDate: "9999-12-25", EndDate: "9999-12-31"}
	for i := 1; i <= 100; i++ {
		q.Targets = append(q.Targets, barryDTO.ManualUIDReviewTarget{UserID: strconv.Itoa(i), UID: "00" + strconv.Itoa(i)})
	}
	keys, err := manualUIDReviewBatchKeys(q)
	if err != nil || len(keys) != 700 {
		t.Fatalf("expected 100 pairs over 7 future calendar days, got %d keys: %v", len(keys), err)
	}
	for _, day := range []string{q.StartDate, q.EndDate} {
		if _, ok := keys[barryDTO.ManualUIDReviewKey{UserID: "1", UID: "001", Date: day}]; !ok {
			t.Fatal("missing inclusive endpoint")
		}
	}
	q.Targets = append(q.Targets, q.Targets[0])
	if _, err := manualUIDReviewBatchKeys(q); err == nil {
		t.Fatal("accepted 101 targets")
	}
}
