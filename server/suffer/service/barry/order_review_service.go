package barry

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	barryDTO "suffer/service/barry/dto"
)

type OrderReviewService struct {
	client *Client
}

func NewOrderReviewService(client *Client) *OrderReviewService {
	return &OrderReviewService{client: client.privateCopy()}
}

func (s *OrderReviewService) Start(ctx context.Context, orderID uint64) (*barryDTO.OrderReviewDTO, error) {
	return s.summary(ctx, orderID, barryInnerOrderReviewStartPath, "/start")
}

func (s *OrderReviewService) Get(ctx context.Context, orderID uint64) (*barryDTO.OrderReviewDTO, error) {
	return s.summary(ctx, orderID, barryInnerOrderReviewPath, "")
}

func (s *OrderReviewService) summary(ctx context.Context, orderID uint64, key, suffix string) (*barryDTO.OrderReviewDTO, error) {
	data, err := requestOrderReview[barryDTO.OrderReviewDTO](ctx, s.client, orderID, key, suffix, nil)
	if err == nil && (data.OrderID != strconv.FormatUint(orderID, 10) || data.Status == "") {
		return nil, fmt.Errorf("订单复审结果无效")
	}
	return data, err
}

func (s *OrderReviewService) Users(ctx context.Context, orderID uint64, query barryDTO.OrderReviewPageQuery) (*barryDTO.OrderReviewPageDTO[barryDTO.OrderReviewUserDTO], error) {
	values := buildValues("page", query.Page, "pageSize", query.PageSize)
	data, err := requestOrderReview[barryDTO.OrderReviewPageDTO[barryDTO.OrderReviewUserDTO]](ctx, s.client, orderID, barryInnerOrderReviewUsersPath, "/users", values)
	if err == nil && data.OrderID != strconv.FormatUint(orderID, 10) {
		return nil, fmt.Errorf("订单复审结果无效")
	}
	return data, err
}

func (s *OrderReviewService) Details(ctx context.Context, orderID uint64, query barryDTO.OrderReviewDetailQuery) (*barryDTO.OrderReviewPageDTO[barryDTO.OrderReviewDetailDTO], error) {
	// 0 是未知做单用户，按字符串传递，避免 buildValues 过滤零值。
	userID, err := strconv.ParseUint(query.UserID, 10, 63)
	if err != nil {
		return nil, fmt.Errorf("做单用户 ID 无效")
	}
	id := strconv.FormatUint(userID, 10)
	values := buildValues("page", query.Page, "pageSize", query.PageSize, "userId", id, "result", query.Result)
	data, err := requestOrderReview[barryDTO.OrderReviewPageDTO[barryDTO.OrderReviewDetailDTO]](ctx, s.client, orderID, barryInnerOrderReviewDetailsPath, "/details", values)
	if err == nil && (data.OrderID != strconv.FormatUint(orderID, 10) || data.UserID != id) {
		return nil, fmt.Errorf("订单复审明细无效")
	}
	return data, err
}

func requestOrderReview[T any](ctx context.Context, client *Client, orderID uint64, key, suffix string, query url.Values) (*T, error) {
	if orderID == 0 {
		return nil, fmt.Errorf("订单 ID 无效")
	}
	path := innerServicePathWithDefault(key, "/orderRecords/{orderId}/review"+suffix)
	if !strings.Contains(path, "{orderId}") {
		return nil, fmt.Errorf("订单复审接口配置有误")
	}
	id := strconv.FormatUint(orderID, 10)
	requestURL := strings.ReplaceAll(path, "{orderId}", id)
	response := &barryDTO.DetailResponseDTO[T]{}
	var err error
	if key == barryInnerOrderReviewStartPath {
		err = client.PostAbsolute(ctx, requestURL, nil, response)
	} else {
		err = client.GetAbsolute(ctx, requestURL, query, response)
	}
	if err != nil {
		return nil, fmt.Errorf("订单复审服务暂不可用，请稍后查询")
	}
	if !response.Success || response.Data == nil {
		return nil, responseError(response.Message, "订单复审未返回结果")
	}
	return response.Data, nil
}
