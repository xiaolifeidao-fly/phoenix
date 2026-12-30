package barry

import (
	commonRouter "common/middleware/routers"
	barryDTO "suffer/service/barry/dto"

	"github.com/gin-gonic/gin"
)

func (h *BarryHandler) registerManualUIDReviewRoutes(engine *gin.RouterGroup) {
	engine.GET("/barry/manual-uid-review", h.getManualUIDReview)
	// 权限按 URL 匹配。批量读取复用查询权限，发起任务仍需单独的 /start 权限。
	engine.POST("/barry/manual-uid-review", h.batchManualUIDReviews)
	engine.POST("/barry/manual-uid-review/start", h.startManualUIDReview)
	engine.GET("/barry/manual-uid-review/details", h.getManualUIDReviewDetails)
	engine.GET("/barry/manual-uid-review/favorites", h.getManualUIDReviewFavorites)
}

func (h *BarryHandler) batchManualUIDReviews(c *gin.Context) {
	var query barryDTO.ManualUIDReviewBatchQuery
	if c.ShouldBindJSON(&query) != nil {
		commonRouter.ToError(c, "UID 复审批量查询参数错误")
		return
	}
	data, err := h.barryService.ManualUIDReview.Batch(c.Request.Context(), query)
	respondOrderReview(c, data, err)
}

func (h *BarryHandler) getManualUIDReview(c *gin.Context) {
	var key barryDTO.ManualUIDReviewKey
	if c.ShouldBindQuery(&key) != nil {
		commonRouter.ToError(c, "请指定做单用户、UID 和复审日期")
		return
	}
	data, err := h.barryService.ManualUIDReview.Get(c.Request.Context(), key)
	respondOrderReview(c, data, err)
}

func (h *BarryHandler) startManualUIDReview(c *gin.Context) {
	var key barryDTO.ManualUIDReviewKey
	if c.ShouldBindJSON(&key) != nil {
		commonRouter.ToError(c, "请指定做单用户、UID 和复审日期")
		return
	}
	data, err := h.barryService.ManualUIDReview.Start(c.Request.Context(), key)
	respondOrderReview(c, data, err)
}

func (h *BarryHandler) getManualUIDReviewDetails(c *gin.Context) {
	var query barryDTO.ManualUIDReviewDetailQuery
	if c.ShouldBindQuery(&query) != nil {
		commonRouter.ToError(c, "UID 复审明细查询参数错误")
		return
	}
	data, err := h.barryService.ManualUIDReview.Details(c.Request.Context(), query)
	respondOrderReview(c, data, err)
}

func (h *BarryHandler) getManualUIDReviewFavorites(c *gin.Context) {
	var query barryDTO.ManualUIDReviewFavoritesQuery
	if c.ShouldBindQuery(&query) != nil {
		commonRouter.ToError(c, "喜欢列表查询参数错误")
		return
	}
	data, err := h.barryService.ManualUIDReview.Favorites(c.Request.Context(), query)
	respondOrderReview(c, data, err)
}
