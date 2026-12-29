package order

import (
	"context"
	"fmt"
	"strings"
	"time"

	orderDTO "suffer/service/order/dto"
	orderRepository "suffer/service/order/repository"

	"gorm.io/gorm"
)

// 起止日期均计入 7 天，查询用次日零点作为排他上界。
func videoTypeDistributionRange(startDate, endDate string) (time.Time, time.Time, error) {
	start, err := time.ParseInLocation(time.DateOnly, strings.TrimSpace(startDate), time.Local)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("开始日期格式应为 YYYY-MM-DD")
	}
	last, err := time.ParseInLocation(time.DateOnly, strings.TrimSpace(endDate), time.Local)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("结束日期格式应为 YYYY-MM-DD")
	}
	if last.Before(start) {
		return time.Time{}, time.Time{}, fmt.Errorf("结束日期不能早于开始日期")
	}
	end := last.AddDate(0, 0, 1)
	if end.After(start.AddDate(0, 0, 7)) {
		return time.Time{}, time.Time{}, fmt.Errorf("下单日期范围不能超过 7 天")
	}
	return start, end, nil
}

func videoTypeDistributionQuery(conn *gorm.DB, start, end time.Time, categoryIDs []uint64) *gorm.DB {
	q := conn.Model(&orderRepository.OrderRecord{}).
		Where("order_record.active = 1").
		Where("order_record.created_time >= ? AND order_record.created_time < ?", start.Format(time.DateTime), end.Format(time.DateTime))
	if len(categoryIDs) > 0 {
		q = q.Where("order_record.shop_category_id IN ?", categoryIDs)
	}
	// 下单请求的 totalNum 存在 order_num。保留未返回类型的订单，单独汇总为 NULL 组。
	return withVideoMetadata(q, orderDTO.OrderRecordQueryDTO{}).
		Select("video.video_type, COUNT(*) AS order_count, COALESCE(SUM(order_record.order_num), 0) AS total_num").
		Group("video.video_type").
		Order("order_count DESC, video.video_type ASC")
}

func (s *OrderService) ListVideoTypeDistribution(ctx context.Context, query orderDTO.VideoTypeDistributionQueryDTO) ([]orderDTO.VideoTypeDistributionDTO, error) {
	start, end, err := videoTypeDistributionRange(query.StartDate, query.EndDate)
	if err != nil {
		return nil, err
	}
	categoryIDs := parseCategoryIDs(query.ShopCategoryIDs)
	if query.ShopCategoryIDs != "" && len(categoryIDs) == 0 {
		return nil, fmt.Errorf("商品类目参数错误")
	}
	conn := s.orderRecordRepository.Db
	if conn == nil {
		return nil, fmt.Errorf("database is not initialized")
	}
	rows := make([]orderDTO.VideoTypeDistributionDTO, 0)
	err = videoTypeDistributionQuery(conn.WithContext(ctx), start, end, categoryIDs).Find(&rows).Error
	return rows, err
}
