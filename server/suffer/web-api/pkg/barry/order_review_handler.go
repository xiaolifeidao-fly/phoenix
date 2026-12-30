package barry

import (
	commonRouter "common/middleware/routers"
	"errors"
	"slices"
	"strconv"
	barryDTO "suffer/service/barry/dto"
	webAuth "suffer/web-api/auth"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (h *BarryHandler) registerOrderReviewRoutes(engine *gin.RouterGroup) {
	engine.POST("/barry/order-review/start", h.startOrderReview)
	engine.GET("/barry/order-review", h.getOrderReview)
	engine.GET("/barry/order-review/users", h.getOrderReviewUsers)
	engine.GET("/barry/order-review/details", h.getOrderReviewDetails)
}

func (h *BarryHandler) startOrderReview(c *gin.Context) {
	var req struct {
		OrderID barryDTO.StringID `json:"orderId" binding:"required"`
	}
	if c.ShouldBindJSON(&req) != nil {
		commonRouter.ToError(c, "参数错误")
		return
	}
	if id, ok := h.reviewOrderID(c, req.OrderID.String()); ok {
		result, err := h.barryService.OrderReview.Start(c.Request.Context(), id)
		respondOrderReview(c, result, err)
	}
}

func (h *BarryHandler) getOrderReview(c *gin.Context) {
	if id, ok := h.reviewOrderID(c, c.Query("orderId")); ok {
		result, err := h.barryService.OrderReview.Get(c.Request.Context(), id)
		respondOrderReview(c, result, err)
	}
}

func (h *BarryHandler) getOrderReviewUsers(c *gin.Context) {
	var query barryDTO.OrderReviewPageQuery
	if c.ShouldBindQuery(&query) != nil {
		commonRouter.ToError(c, "复审分页参数错误")
		return
	}
	if id, ok := h.reviewOrderID(c, c.Query("orderId")); ok {
		result, err := h.barryService.OrderReview.Users(c.Request.Context(), id, query)
		respondOrderReview(c, result, err)
	}
}

func (h *BarryHandler) getOrderReviewDetails(c *gin.Context) {
	var query barryDTO.OrderReviewDetailQuery
	if c.ShouldBindQuery(&query) != nil {
		commonRouter.ToError(c, "复审明细查询参数错误")
		return
	}
	if id, ok := h.reviewOrderID(c, c.Query("orderId")); ok {
		result, err := h.barryService.OrderReview.Details(c.Request.Context(), id, query)
		respondOrderReview(c, result, err)
	}
}

// 发起复审和每次查询都校验上游订单是否属于登录用户绑定的租户。
func (h *BarryHandler) reviewOrderID(c *gin.Context, rawID string) (uint64, bool) {
	id, err := strconv.ParseUint(rawID, 10, strconv.IntSize)
	if err != nil || id == 0 {
		commonRouter.ToError(c, "订单 ID 无效")
		return 0, false
	}
	tenants, _ := c.Get(webAuth.ContextTenantIDsKey)
	tenantIDs, _ := tenants.([]uint64)
	if len(tenantIDs) == 0 {
		commonRouter.ToError(c, "订单不存在或无权访问")
		return 0, false
	}
	order, err := h.lookupReviewOrder(uint(id))
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		commonRouter.ToError(c, "无法核验订单，请稍后重试")
		return 0, false
	}
	if err != nil || order == nil || !slices.Contains(tenantIDs, order.TenantID) {
		commonRouter.ToError(c, "订单不存在或无权访问")
		return 0, false
	}
	return id, true
}

func respondOrderReview(c *gin.Context, result any, err error) {
	if err != nil {
		commonRouter.ToError(c, err.Error())
		return
	}
	commonRouter.ToJson(c, result, nil)
}
