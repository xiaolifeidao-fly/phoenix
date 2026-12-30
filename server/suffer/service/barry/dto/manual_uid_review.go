package dto

// ManualUIDReviewKey 用户、UID 和北京时间日期共同确定一次复审。UID 必须保留前导零。
type ManualUIDReviewKey struct {
	UserID string `json:"userId" form:"userId" binding:"required"`
	UID    string `json:"uid" form:"uid" binding:"required"`
	Date   string `json:"date" form:"date" binding:"required"`
}

type ManualUIDReviewTarget struct {
	UserID string `json:"userId"`
	UID    string `json:"uid"`
}

type ManualUIDReviewBatchQuery struct {
	StartDate string                  `json:"startDate"`
	EndDate   string                  `json:"endDate"`
	Targets   []ManualUIDReviewTarget `json:"targets"`
}

type ManualUIDReviewDetailQuery struct {
	ManualUIDReviewKey
	OrderReviewPageQuery
	Result string `form:"result" binding:"omitempty,oneof=PASSED REJECTED INCONCLUSIVE PENDING"`
}

type ManualUIDReviewFavoritesQuery struct {
	ManualUIDReviewKey
	OrderReviewPageQuery
	Scope string `form:"scope" binding:"omitempty,oneof=INTERNAL EXTERNAL"`
}

type ManualUIDReviewFavoriteDTO struct {
	VideoID string `json:"videoId"`
	Scope   string `json:"scope"`
}

type ManualUIDReviewFavoritesDTO struct {
	ManualUIDReviewKey
	Page     int                          `json:"page"`
	PageSize int                          `json:"pageSize"`
	Total    int64                        `json:"total"`
	Records  []ManualUIDReviewFavoriteDTO `json:"records"`
	Status   string                       `json:"status"`
	Message  string                       `json:"message"`
	Internal int64                        `json:"internal"`
	External int64                        `json:"external"`
}

type ManualUIDReviewDTO struct {
	ManualUIDReviewKey
	Status        string `json:"status"`
	Total         int64  `json:"total"`
	Processed     int64  `json:"processed"`
	Passed        int64  `json:"passed"`
	Rejected      int64  `json:"rejected"`
	Inconclusive  int64  `json:"inconclusive"`
	Message       string `json:"message"`
	ElapsedMillis *int64 `json:"elapsedMillis,omitempty"` // 旧版 Barry 未返回耗时，区别于实际耗时 0 毫秒。
}

type ManualUIDReviewPageDTO struct {
	ManualUIDReviewKey
	Page     int                        `json:"page"`
	PageSize int                        `json:"pageSize"`
	Total    int64                      `json:"total"`
	Records  []ManualUIDReviewDetailDTO `json:"records"`
}

// 人工做单明细仅展示审核依据，过滤 Barry 响应中的上游订单和租户等额外字段。
type ManualUIDReviewDetailDTO struct {
	RecordID       string `json:"recordId"`
	VideoID        string `json:"videoId"`
	CategoryName   string `json:"categoryName"`
	SubmitTime     string `json:"submitTime"`
	OriginalStatus string `json:"originalStatus"`
	Result         string `json:"result"`
	Reason         string `json:"reason"`
}
