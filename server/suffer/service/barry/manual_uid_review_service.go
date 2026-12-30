package barry

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	barryDTO "suffer/service/barry/dto"
)

type ManualUIDReviewService struct {
	client *Client
}

func NewManualUIDReviewService(client *Client) *ManualUIDReviewService {
	return &ManualUIDReviewService{client: client.privateCopy()}
}

var reviewBeijingTime = time.FixedZone("UTC+8", 8*60*60)

func validateManualUIDReviewTarget(userID, uid string) error {
	id, err := strconv.ParseUint(userID, 10, 63)
	if err != nil || id == 0 || strconv.FormatUint(id, 10) != userID {
		return fmt.Errorf("做单用户 ID 无效")
	}
	if uid == "" || !utf8.ValidString(uid) || utf8.RuneCountInString(uid) > 255 ||
		strings.IndexFunc(uid, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
		return fmt.Errorf("UID 应为 1 至 255 个字符，不能包含空白或控制字符")
	}
	return nil
}

func validateManualUIDReviewKey(key barryDTO.ManualUIDReviewKey, now time.Time) error {
	if err := validateManualUIDReviewTarget(key.UserID, key.UID); err != nil {
		return err
	}
	day, err := time.ParseInLocation(time.DateOnly, key.Date, reviewBeijingTime)
	if err != nil || day.Year() < 1000 || day.After(now) {
		return fmt.Errorf("复审日期无效或晚于北京时间今天")
	}
	return nil
}

// 列表可以筛选未来日期。按目标对和日期生成最多 700 个有效键，避免把不同用户的 UID 交叉匹配。
func manualUIDReviewBatchKeys(query barryDTO.ManualUIDReviewBatchQuery) (map[barryDTO.ManualUIDReviewKey]struct{}, error) {
	if len(query.Targets) < 1 || len(query.Targets) > 100 {
		return nil, fmt.Errorf("请指定 1 至 100 组做单用户和 UID")
	}
	start, startErr := time.Parse(time.DateOnly, query.StartDate)
	end, endErr := time.Parse(time.DateOnly, query.EndDate)
	if startErr != nil || endErr != nil || start.Year() < 1 || end.Before(start) || end.After(start.AddDate(0, 0, 6)) {
		return nil, fmt.Errorf("复审查询日期范围应为 1 至 7 天")
	}
	var dates []string
	for day := start; !day.After(end); day = day.AddDate(0, 0, 1) {
		dates = append(dates, day.Format(time.DateOnly))
	}
	keys := make(map[barryDTO.ManualUIDReviewKey]struct{}, len(query.Targets)*len(dates))
	for _, target := range query.Targets {
		if err := validateManualUIDReviewTarget(target.UserID, target.UID); err != nil {
			return nil, err
		}
		for _, date := range dates {
			keys[barryDTO.ManualUIDReviewKey{UserID: target.UserID, UID: target.UID, Date: date}] = struct{}{}
		}
	}
	return keys, nil
}

func (s *ManualUIDReviewService) Batch(ctx context.Context, query barryDTO.ManualUIDReviewBatchQuery) ([]*barryDTO.ManualUIDReviewDTO, error) {
	keys, err := manualUIDReviewBatchKeys(query)
	if err != nil {
		return nil, err
	}
	path := innerServicePathWithDefault(barryInnerManualUIDReviewBatchPath, "/manual/uid-review/batch")
	response := &barryDTO.ListResponseDTO[barryDTO.ManualUIDReviewDTO]{}
	if err := s.client.PostAbsolute(ctx, path, query, response); err != nil {
		return nil, fmt.Errorf("UID 复审服务暂不可用，请稍后查询")
	}
	if !response.Success {
		return nil, responseError(response.Message, "UID 复审批量查询失败")
	}
	if response.Data == nil || len(response.Data) > len(keys) {
		return nil, fmt.Errorf("UID 复审批量查询结果无效")
	}
	rows := make([]*barryDTO.ManualUIDReviewDTO, 0, len(response.Data))
	for _, row := range response.Data {
		if row == nil {
			return nil, fmt.Errorf("UID 复审批量查询结果无效")
		}
		if _, ok := keys[row.ManualUIDReviewKey]; !ok {
			return nil, fmt.Errorf("UID 复审批量查询结果无效")
		}
		delete(keys, row.ManualUIDReviewKey)
		switch row.Status {
		case "NOT_STARTED":
			continue
		case "QUEUED", "RUNNING", "COMPLETED", "FAILED":
			normalizeReviewElapsedMillis(row)
			rows = append(rows, row)
		default:
			return nil, fmt.Errorf("UID 复审批量查询结果无效")
		}
	}
	return rows, nil
}

func (s *ManualUIDReviewService) Start(ctx context.Context, key barryDTO.ManualUIDReviewKey) (*barryDTO.ManualUIDReviewDTO, error) {
	return s.summary(ctx, key, barryInnerManualUIDReviewStartPath)
}

func (s *ManualUIDReviewService) Get(ctx context.Context, key barryDTO.ManualUIDReviewKey) (*barryDTO.ManualUIDReviewDTO, error) {
	return s.summary(ctx, key, barryInnerManualUIDReviewPath)
}

func (s *ManualUIDReviewService) summary(ctx context.Context, key barryDTO.ManualUIDReviewKey, config string) (*barryDTO.ManualUIDReviewDTO, error) {
	data, err := requestManualUIDReview[barryDTO.ManualUIDReviewDTO](ctx, s.client, config, key, url.Values{})
	if err != nil {
		return nil, err
	}
	if data.ManualUIDReviewKey != key || data.Status == "" {
		return nil, fmt.Errorf("UID 复审结果无效")
	}
	normalizeReviewElapsedMillis(data)
	return data, nil
}

func normalizeReviewElapsedMillis(row *barryDTO.ManualUIDReviewDTO) {
	if row.ElapsedMillis != nil && *row.ElapsedMillis < 0 {
		row.ElapsedMillis = nil
	}
}

func (s *ManualUIDReviewService) Details(ctx context.Context, query barryDTO.ManualUIDReviewDetailQuery) (*barryDTO.ManualUIDReviewPageDTO, error) {
	values := buildValues("page", query.Page, "pageSize", query.PageSize, "result", query.Result)
	data, err := requestManualUIDReview[barryDTO.ManualUIDReviewPageDTO](ctx, s.client, barryInnerManualUIDReviewDetailsPath, query.ManualUIDReviewKey, values)
	if err != nil {
		return nil, err
	}
	if data.ManualUIDReviewKey != query.ManualUIDReviewKey || data.Page != query.Page || data.PageSize != query.PageSize {
		return nil, fmt.Errorf("UID 复审明细无效")
	}
	return data, nil
}

// Favorites 只读 Barry 已采集的喜欢列表。统计和分类均取自 Barry，不能由当前页推算。
func (s *ManualUIDReviewService) Favorites(ctx context.Context, query barryDTO.ManualUIDReviewFavoritesQuery) (*barryDTO.ManualUIDReviewFavoritesDTO, error) {
	values := buildValues("page", query.Page, "pageSize", query.PageSize, "scope", query.Scope)
	data, err := requestManualUIDReview[barryDTO.ManualUIDReviewFavoritesDTO](ctx, s.client, barryInnerManualUIDReviewFavoritesPath, query.ManualUIDReviewKey, values)
	if err != nil {
		return nil, err
	}
	if data.ManualUIDReviewKey != query.ManualUIDReviewKey || data.Page != query.Page || data.PageSize != query.PageSize ||
		len(data.Records) > query.PageSize || data.Total < 0 || data.Internal < 0 || data.External < 0 {
		return nil, fmt.Errorf("喜欢列表查询结果无效")
	}
	switch data.Status {
	case "NOT_CAPTURED", "PENDING", "RUNNING", "COMPLETED", "PARTIAL", "FAILED":
	default:
		return nil, fmt.Errorf("喜欢列表采集状态无效")
	}
	for _, record := range data.Records {
		if strings.TrimSpace(record.VideoID) == "" || (record.Scope != "INTERNAL" && record.Scope != "EXTERNAL") ||
			(query.Scope != "" && record.Scope != query.Scope) {
			return nil, fmt.Errorf("喜欢列表明细无效")
		}
	}
	if data.Records == nil {
		data.Records = []barryDTO.ManualUIDReviewFavoriteDTO{}
	}
	return data, nil
}

func requestManualUIDReview[T any](ctx context.Context, client *Client, config string, key barryDTO.ManualUIDReviewKey, values url.Values) (*T, error) {
	if err := validateManualUIDReviewKey(key, time.Now()); err != nil {
		return nil, err
	}
	method, path := http.MethodGet, "/manual/uid-review"
	switch config {
	case barryInnerManualUIDReviewStartPath:
		method, path = http.MethodPost, path+"/start"
	case barryInnerManualUIDReviewDetailsPath:
		path += "/details"
	case barryInnerManualUIDReviewFavoritesPath:
		path += "/favorites"
	}
	// 单日复审的 POST 和 GET 均使用 @RequestParam，仅传递复审范围和明细筛选。
	values.Set("userId", key.UserID)
	values.Set("uid", key.UID)
	values.Set("date", key.Date)
	requestURL, err := client.buildAbsoluteURL(innerServicePathWithDefault(config, path), values)
	if err != nil {
		return nil, fmt.Errorf("UID 复审接口配置有误")
	}
	response := &barryDTO.DetailResponseDTO[T]{}
	if err := client.do(ctx, method, requestURL, nil, response); err != nil {
		return nil, fmt.Errorf("UID 复审服务暂不可用，请稍后查询")
	}
	if !response.Success || response.Data == nil {
		return nil, responseError(response.Message, "UID 复审未返回结果")
	}
	return response.Data, nil
}
