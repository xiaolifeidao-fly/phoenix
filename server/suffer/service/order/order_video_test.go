package order

import (
	"encoding/json"
	"strings"
	"testing"

	orderDTO "suffer/service/order/dto"
	orderRepository "suffer/service/order/repository"

	"gorm.io/driver/mysql"
	"gorm.io/gorm"
)

func TestVideoFilterAndResponse(t *testing.T) {
	conn, err := gorm.Open(mysql.New(mysql.Config{SkipInitializeWithVersion: true}),
		&gorm.Config{DryRun: true, DisableAutomaticPing: true})
	if err != nil {
		t.Fatal(err)
	}
	flag, kind := false, 4
	for _, tc := range []struct {
		name              string
		query             orderDTO.OrderRecordQueryDTO
		wantSQL, wantJSON string
	}{
		{"legacy", orderDTO.OrderRecordQueryDTO{AdsUnknown: true, VideoTypeMissing: true},
			"video.is_ads IS NULL AND video.video_type IS NULL", `"isAds":null,"videoType":null`},
		{"explicit false", orderDTO.OrderRecordQueryDTO{IsAds: &flag, VideoType: &kind},
			"video.is_ads = ? AND video.video_type = ?", `"isAds":false,"videoType":4`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			stmt := withVideoMetadata(conn.Model(&orderRepository.OrderRecord{}), tc.query).Find(&[]orderListRow{}).Statement
			sql := stmt.SQL.String()
			if !strings.Contains(sql, "LEFT JOIN order_record_ext_param") || !strings.Contains(sql, tc.wantSQL) {
				t.Fatal(sql)
			}
			if tc.query.IsAds != nil && (len(stmt.Vars) != 2 || stmt.Vars[0] != false || stmt.Vars[1] != 4) {
				t.Fatalf("unexpected args: %v", stmt.Vars)
			}
			row := orderListRow{IsAds: tc.query.IsAds, VideoType: tc.query.VideoType}
			row.ShopName = "example"
			item := row.toDTO()
			data, err := json.Marshal(item)
			if err != nil || item.ShopName != row.ShopName || !strings.Contains(string(data), tc.wantJSON) {
				t.Fatalf("order response: %s, %v", data, err)
			}
		})
	}
}
