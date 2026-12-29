package order

import (
	"strings"
	"testing"
	"time"

	orderDTO "suffer/service/order/dto"

	"gorm.io/driver/mysql"
	"gorm.io/gorm"
)

func TestVideoTypeDistributionRange(t *testing.T) {
	for _, tc := range []struct {
		start, end, exclusive string
	}{
		{"2024-02-29", "2024-02-29", "2024-03-01"},
		{"2026-12-27", "2027-01-02", "2027-01-03"},
		{"2026-12-27", "2027-01-03", ""},
		{"2026-12-27", "2026-12-26", ""},
		{"2026-02-29", "2026-03-01", ""},
		{"", "2026-12-27", ""},
		{"2026-12-27", "", ""},
	} {
		t.Run(tc.start+"_"+tc.end, func(t *testing.T) {
			start, end, err := videoTypeDistributionRange(tc.start, tc.end)
			if tc.exclusive == "" {
				if err == nil {
					t.Fatal("invalid date range accepted")
				}
				return
			}
			if err != nil || start.Format(time.DateTime) != tc.start+" 00:00:00" || end.Format(time.DateTime) != tc.exclusive+" 00:00:00" {
				t.Fatalf("unexpected range [%v, %v), err=%v", start, end, err)
			}
		})
	}
}

func TestVideoTypeDistributionQuery(t *testing.T) {
	conn, err := gorm.Open(mysql.New(mysql.Config{SkipInitializeWithVersion: true}),
		&gorm.Config{DryRun: true, DisableAutomaticPing: true})
	if err != nil {
		t.Fatal(err)
	}
	start, end, err := videoTypeDistributionRange("2026-12-27", "2027-01-02")
	if err != nil {
		t.Fatal(err)
	}
	for _, ids := range [][]uint64{nil, {10, 11}} {
		sql := conn.ToSQL(func(tx *gorm.DB) *gorm.DB {
			return videoTypeDistributionQuery(tx, start, end, ids).Find(&[]orderDTO.VideoTypeDistributionDTO{})
		})
		for _, clause := range []string{
			"COUNT(*) AS order_count", "COALESCE(SUM(order_record.order_num), 0) AS total_num",
			"LEFT JOIN order_record_ext_param AS video ON video.order_record_id = order_record.id AND video.active = 1",
			"order_record.active = 1", "order_record.created_time >= '2026-12-27 00:00:00'",
			"order_record.created_time < '2027-01-03 00:00:00'", "GROUP BY `video`.`video_type`",
			"ORDER BY order_count DESC, video.video_type ASC",
		} {
			if !strings.Contains(sql, clause) {
				t.Errorf("missing %q in %s", clause, sql)
			}
		}
		if strings.Contains(sql, "order_record.shop_category_id IN (10,11)") != (len(ids) > 0) {
			t.Errorf("unexpected category filter for %v: %s", ids, sql)
		}
	}
}
