package order

import (
	commonRouter "common/middleware/routers"
	orderDTO "suffer/service/order/dto"

	"github.com/gin-gonic/gin"
)

type videoTypeOption struct {
	Value int    `json:"value"`
	Label string `json:"label"`
}

// 分配策略和订单查询共用的挂载类型，编号取自 anchor_info.type，按编号升序维护。
// 这里只列出已知编号，未知编号仍可自定义输入。
var videoTypes = []videoTypeOption{
	{2, "地点/门店"},
	{3, "购物/同款"},
	{4, "小程序"},
	{11, "影视"},
	{15, "应用关联"},
	{10024, "预约/留资"},
	{10025, "咨询"},
	{13002, "短剧"},
	{13010, "本地生活"},
	{13017, "游戏"},
	{13046, "预告"},
	{13095, "好物清单"},
}

func (h *OrderHandler) listVideoTypes(c *gin.Context) {
	commonRouter.ToJson(c, videoTypes, nil)
}

func (h *OrderHandler) listVideoTypeDistribution(c *gin.Context) {
	var query orderDTO.VideoTypeDistributionQueryDTO
	if c.ShouldBindQuery(&query) != nil {
		commonRouter.ToError(c, "参数错误")
		return
	}
	rows, err := h.orderService.ListVideoTypeDistribution(c.Request.Context(), query)
	commonRouter.ToJson(c, rows, err)
}
