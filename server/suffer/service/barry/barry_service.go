package barry

type BarryService struct {
	client *Client

	ProductType                 *ProductTypeService
	ShopGroup                   *ShopGroupService
	BridgeConfig                *BridgeConfigService
	WhitelistGroup              *WhitelistGroupService
	ProductCategory             *ProductCategoryService
	AssignConfig                *AssignConfigService
	JudgeConfig                 *JudgeConfigService
	AssignUidRule               *AssignUidRuleService
	AssignVideoRule             *AssignVideoRuleService
	AssignRefundRule            *AssignRefundRuleService
	AssignApprovalRateRule      *AssignApprovalRateRuleService
	AssignVideoUserRule         *AssignVideoUserRuleService
	AssignUidSubmitRateUserRule *AssignUidSubmitRateUserRuleService
	AssignWhitelistSwitch       *AssignWhitelistSwitchService
	AssignUidSwitch             *AssignUidSwitchService
	Channel                     *ChannelService
	UserPoint                   *UserPointService
	UserPointsAdmin             *UserPointsAdminService
	User                        *UserService
	UserWhitelist               *UserWhitelistService
	PointsRule                  *PointsRuleService
	Settle                      *SettleService
	UserDetail                  *UserDetailService
	UserWithdraw                *UserWithdrawService
	PointWithdraw               *PointWithdrawService
	WithdrawSummary             *WithdrawSummaryService
	Entry                       *EntryService
	Return                      *ReturnService
	OrderSummary                *OrderSummaryService
	ManualTaskStats             *ManualTaskStatisticsService
	Reconciliation              *ReconciliationService
	ManualOrderDetails          *ManualOrderDetailService
	ManualUIDReview             *ManualUIDReviewService
	OrderManualDetails          *OrderManualDetailService
	OrderReview                 *OrderReviewService
	OrderRealDetail             *OrderRealDetailService
	OrderFetchMonitor           *OrderFetchMonitorService
	UserAssignQueue             *UserAssignQueueService
	WorkbenchDashboardStats     *WorkbenchDashboardStatisticsService
	OrderAssign                 *OrderAssignService
	ShopDropMonitorRule         *ShopDropMonitorRuleService
	ShopDropRepair              *ShopDropRepairService
	ShopDropMonitor             *ShopDropMonitorService
}

func NewBarryService() *BarryService {
	client := NewClient()
	orderSummaryService := NewOrderSummaryService(client)
	return &BarryService{
		client:                      client,
		ProductType:                 NewProductTypeService(client),
		ShopGroup:                   NewShopGroupService(client),
		BridgeConfig:                NewBridgeConfigService(client),
		WhitelistGroup:              NewWhitelistGroupService(client),
		ProductCategory:             NewProductCategoryService(client),
		AssignConfig:                NewAssignConfigService(client),
		JudgeConfig:                 NewJudgeConfigService(client),
		AssignUidRule:               NewAssignUidRuleService(client),
		AssignVideoRule:             NewAssignVideoRuleService(client),
		AssignRefundRule:            NewAssignRefundRuleService(client),
		ShopDropMonitorRule:         NewShopDropMonitorRuleService(client),
		ShopDropRepair:              NewShopDropRepairService(client),
		ShopDropMonitor:             NewShopDropMonitorService(client),
		AssignApprovalRateRule:      NewAssignApprovalRateRuleService(client),
		AssignVideoUserRule:         NewAssignVideoUserRuleService(client),
		AssignUidSubmitRateUserRule: NewAssignUidSubmitRateUserRuleService(client),
		AssignWhitelistSwitch:       NewAssignWhitelistSwitchService(client),
		AssignUidSwitch:             NewAssignUidSwitchService(client),
		Channel:                     NewChannelService(client),
		UserPoint:                   NewUserPointService(client),
		UserPointsAdmin:             NewUserPointsAdminService(client),
		User:                        NewUserService(client),
		UserWhitelist:               NewUserWhitelistService(client),
		PointsRule:                  NewPointsRuleService(client),
		Settle:                      NewSettleService(client),
		UserDetail:                  NewUserDetailService(client),
		UserWithdraw:                NewUserWithdrawService(client),
		PointWithdraw:               NewPointWithdrawService(client),
		WithdrawSummary:             NewWithdrawSummaryService(client),
		Entry:                       NewEntryService(client),
		Return:                      NewReturnService(client),
		OrderSummary:                orderSummaryService,
		ManualTaskStats:             NewManualTaskStatisticsService(client),
		Reconciliation:              NewReconciliationService(client),
		ManualOrderDetails:          NewManualOrderDetailService(client),
		ManualUIDReview:             NewManualUIDReviewService(client),
		OrderManualDetails:          NewOrderManualDetailService(client),
		OrderReview:                 NewOrderReviewService(client),
		OrderRealDetail:             NewOrderRealDetailService(client),
		OrderFetchMonitor:           NewOrderFetchMonitorService(client),
		UserAssignQueue:             NewUserAssignQueueService(client),
		WorkbenchDashboardStats:     NewWorkbenchDashboardStatisticsService(client),
		OrderAssign:                 NewOrderAssignService(client),
	}
}

func (s *BarryService) Client() *Client {
	return s.client
}
