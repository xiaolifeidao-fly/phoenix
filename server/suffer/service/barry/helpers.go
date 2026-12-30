package barry

import (
	"strconv"
	"strings"

	"common/middleware/vipper"
)

const (
	barryInnerPrefixPath                     = "barry.url.inner.prefix"
	barryInnerShopSuffixPath                 = "barry.url.inner.shop.suffix"
	barryInnerShopGroupListPath              = "barry.url.inner.shop.groups.suffix"
	barryInnerAllShopGroupListPath           = "barry.url.inner.shop.groups.all.suffix"
	barryInnerShopGroupSavePath              = "barry.url.inner.shop.groups.save.suffix"
	barryInnerShopGroupDeletePath            = "barry.url.inner.shop.groups.delete.suffix"
	barryInnerManualListSuffixPath           = "barry.url.inner.manual.list.suffix"
	barryInnerManualSaveSuffixPath           = "barry.url.inner.manual.save.suffix"
	barryInnerManualDeleteSuffixPath         = "barry.url.inner.manual.delete.suffix"
	barryInnerManualExpireSuffixPath         = "barry.url.inner.manual.expire.suffix"
	barryInnerManualActiveSuffixPath         = "barry.url.inner.manual.active.suffix"
	barryInnerManualScoreChangeSuffixPath    = "barry.url.inner.manual.score.change.suffix"
	barryInnerBridgeConfigListPath           = "barry.url.inner.bridge.config.list.suffix"
	barryInnerBridgeConfigSavePath           = "barry.url.inner.bridge.config.save.suffix"
	barryInnerBridgeConfigDeletePath         = "barry.url.inner.bridge.config.delete.suffix"
	barryInnerBridgeConfigActivePath         = "barry.url.inner.bridge.config.active.suffix"
	barryInnerBridgeConfigDisablePath        = "barry.url.inner.bridge.config.disable.suffix"
	barryInnerBridgeConfigResetPath          = "barry.url.inner.bridge.config.reset.suffix"
	barryInnerAssignConfigListPath           = "barry.url.inner.assign.config.list.suffix"
	barryInnerAssignConfigSavePath           = "barry.url.inner.assign.config.save.suffix"
	barryInnerJudgeConfigListPath            = "barry.url.inner.judge.config.list.suffix"
	barryInnerJudgeConfigSavePath            = "barry.url.inner.judge.config.save.suffix"
	barryInnerAssignUidRuleGetPath           = "barry.url.inner.assign.uid.rule.get.suffix"
	barryInnerAssignUidRuleSavePath          = "barry.url.inner.assign.uid.rule.save.suffix"
	barryInnerAssignVideoRuleGetPath         = "barry.url.inner.assign.video.rule.get.suffix"
	barryInnerAssignVideoRuleSavePath        = "barry.url.inner.assign.video.rule.save.suffix"
	barryInnerAssignRefundRuleGetPath        = "barry.url.inner.assign.refund.rule.get.suffix"
	barryInnerAssignRefundRuleSavePath       = "barry.url.inner.assign.refund.rule.save.suffix"
	barryInnerAssignApprovalRateRuleGetPath  = "barry.url.inner.assign.approval.rate.rule.get.suffix"
	barryInnerAssignApprovalRateRuleSavePath = "barry.url.inner.assign.approval.rate.rule.save.suffix"

	barryInnerAssignVideoUserRuleListPath           = "barry.url.inner.assign.video.user.rule.list.suffix"
	barryInnerAssignVideoUserRuleSavePath           = "barry.url.inner.assign.video.user.rule.save.suffix"
	barryInnerAssignVideoUserRuleDeletePath         = "barry.url.inner.assign.video.user.rule.delete.suffix"
	barryInnerAssignUidSubmitRateUserRuleListPath   = "barry.url.inner.assign.uid.submit.rate.user.rule.list.suffix"
	barryInnerAssignUidSubmitRateUserRuleSavePath   = "barry.url.inner.assign.uid.submit.rate.user.rule.save.suffix"
	barryInnerAssignUidSubmitRateUserRuleDeletePath = "barry.url.inner.assign.uid.submit.rate.user.rule.delete.suffix"

	barryInnerAssignWhitelistSwitchGetPath                    = "barry.url.inner.assign.whitelist.switch.get.suffix"
	barryInnerAssignWhitelistSwitchSavePath                   = "barry.url.inner.assign.whitelist.switch.save.suffix"
	barryInnerAssignWhitelistApprovalRateGetPath              = "barry.url.inner.assign.whitelist.approval.rate.get.suffix"
	barryInnerAssignWhitelistApprovalRateSavePath             = "barry.url.inner.assign.whitelist.approval.rate.save.suffix"
	barryInnerAssignUidSwitchGetPath                          = "barry.url.inner.assign.uid.switch.get.suffix"
	barryInnerAssignUidSwitchSavePath                         = "barry.url.inner.assign.uid.switch.save.suffix"
	barryInnerAppUserListPath                                 = "barry.url.inner.app.user.list.suffix"
	barryInnerUserWhitelistListPath                           = "barry.url.inner.user.whitelist.list.suffix"
	barryInnerUserWhitelistSavePath                           = "barry.url.inner.user.whitelist.save.suffix"
	barryInnerUserWhitelistActivePath                         = "barry.url.inner.user.whitelist.active.suffix"
	barryInnerUserWhitelistGroupPath                          = "barry.url.inner.user.whitelist.group.suffix"
	barryInnerUserPointsRuleSavePath                          = "barry.url.inner.user.whitelist.points.rule.save.suffix"
	barryInnerPointsRuleGetPath                               = "barry.url.inner.points.rule.get.suffix"
	barryInnerPointsRuleSavePath                              = "barry.url.inner.points.rule.save.suffix"
	barryInnerPointsRuleScoreConfigPath                       = "barry.url.inner.points.rule.score.config.suffix"
	barryInnerReconManualDimensionPath                        = "barry.url.inner.reconciliation.manual.dimension.suffix"
	barryInnerReconLedgerListPath                             = "barry.url.inner.reconciliation.ledger.list.suffix"
	barryInnerReconLedgerSummaryPath                          = "barry.url.inner.reconciliation.ledger.summary.suffix"
	barryInnerReconLedgerSavePath                             = "barry.url.inner.reconciliation.ledger.save.suffix"
	barryInnerReconLedgerDeletePath                           = "barry.url.inner.reconciliation.ledger.delete.suffix"
	barryInnerReconLedgerSyncWithdrawPath                     = "barry.url.inner.reconciliation.ledger.sync.withdraw.suffix"
	barryInnerReconLedgerUpstreamSumsPath                     = "barry.url.inner.reconciliation.ledger.upstream.sums.suffix"
	barryInnerReconManualDimensionDailyPath                   = "barry.url.inner.reconciliation.manual.dimension.daily.suffix"
	barryInnerReconManualPendingEstimatePath                  = "barry.url.inner.reconciliation.manual.pending.estimate.suffix"
	barryInnerReconLedgerDailyPath                            = "barry.url.inner.reconciliation.ledger.daily.suffix"
	barryInnerReconLedgerSnapshotsPath                        = "barry.url.inner.reconciliation.ledger.snapshots.suffix"
	barryInnerSettleChannelListPath                           = "barry.url.inner.settle.channel.list.suffix"
	barryInnerSettleChannelSavePath                           = "barry.url.inner.settle.channel.save.suffix"
	barryInnerUserSettleGetPath                               = "barry.url.inner.user.settle.get.suffix"
	barryInnerUserSettleSavePath                              = "barry.url.inner.user.settle.save.suffix"
	barryInnerWhitelistGroupListPath                          = "barry.url.inner.whitelist.group.list.suffix"
	barryInnerWhitelistGroupSavePath                          = "barry.url.inner.whitelist.group.save.suffix"
	barryInnerWhitelistGroupDeletePath                        = "barry.url.inner.whitelist.group.delete.suffix"
	barryInnerUserPointsAdjustPath                            = "barry.url.inner.point.user.adjust.suffix"
	barryInnerUserPointsSummaryPath                           = "barry.url.inner.point.summary.suffix"
	barryInnerUserPointsDailyPath                             = "barry.url.inner.point.user.daily.suffix"
	barryInnerUserPointsRecordsPath                           = "barry.url.inner.point.user.records.suffix"
	barryInnerChannelDetailListPath                           = "barry.url.inner.channel.detail.list.suffix"
	barryInnerChannelDetailSavePath                           = "barry.url.inner.channel.detail.save.list.suffix"
	barryInnerChannelDetailUpdatePath                         = "barry.url.inner.channel.detail.update.list.suffix"
	barryInnerUserDetailBasicListPath                         = "barry.url.inner.user.detail.basic.list.suffix"
	barryInnerUserDetailListPath                              = "barry.url.inner.user.detail.list.suffix"
	barryInnerUserDetailFindPath                              = "barry.url.inner.user.detail.find.suffix"
	barryInnerUserDetailSavePath                              = "barry.url.inner.user.detail.save.suffix"
	barryInnerUserDetailUpdatePath                            = "barry.url.inner.user.detail.update.suffix"
	barryInnerUserDetailPasswordUpdatePath                    = "barry.url.inner.user.detail.password.update.suffix"
	barryInnerUserDetailBanPath                               = "barry.url.inner.user.detail.ban.suffix"
	barryInnerUserDetailPubTokenResetPath                     = "barry.url.inner.user.detail.pub.token.reset.suffix"
	barryInnerUserDetailUnbanPath                             = "barry.url.inner.user.detail.unban.suffix"
	barryInnerUserDetailUnlockPath                            = "barry.url.inner.user.detail.unlock.suffix"
	barryInnerUserDetailTotpResetPath                         = "barry.url.inner.user.detail.totp.reset.suffix"
	barryInnerUserDetailParentsPath                           = "barry.url.inner.user.detail.parents.suffix"
	barryInnerUserPaymentMethodListPath                       = "barry.url.inner.user.payment.method.list.suffix"
	barryInnerUserPaymentMethodSavePath                       = "barry.url.inner.user.payment.method.save.suffix"
	barryInnerRecordSummaryPath                               = "barry.url.inner.record.summary.suffix"
	barryInnerManualTaskStatisticsPath                        = "barry.url.inner.manual.task.statistics.suffix"
	barryInnerManualOrderDetailsPath                          = "barry.url.inner.manual.order.details.suffix"
	barryInnerManualOrderDetailSecUidPath                     = "barry.url.inner.manual.order.details.sec.uid.suffix"
	barryInnerManualUIDReviewPath                             = "barry.url.inner.manual.uid.review.suffix"
	barryInnerManualUIDReviewBatchPath                        = "barry.url.inner.manual.uid.review.batch.suffix"
	barryInnerManualUIDReviewStartPath                        = "barry.url.inner.manual.uid.review.start.suffix"
	barryInnerManualUIDReviewDetailsPath                      = "barry.url.inner.manual.uid.review.details.suffix"
	barryInnerManualUIDReviewFavoritesPath                    = "barry.url.inner.manual.uid.review.favorites.suffix"
	barryInnerOrderStatisticsPath                             = "barry.url.inner.statistics.suffix"
	barryWorkbenchManualSubmittedGroupCodePath                = "barry.workbench.dashboard.manual.submitted.group.code"
	barryInnerWorkbenchDashboardUserOverviewPath              = "barry.url.inner.workbench.dashboard.user.overview.suffix"
	barryInnerWorkbenchDashboardUserOnlineOverviewPath        = "barry.url.inner.workbench.dashboard.user.online.overview.suffix"
	barryInnerWorkbenchDashboardTaskRemainingPath             = "barry.url.inner.workbench.dashboard.task.remaining.suffix"
	barryInnerWorkbenchDashboardManualSubmittedPath           = "barry.url.inner.workbench.dashboard.manual.submitted.suffix"
	barryInnerWorkbenchDashboardManualSubmittedComparisonPath = "barry.url.inner.workbench.dashboard.manual.submitted.comparison.suffix"
	barryInnerWorkbenchDashboardManualSpeedPath               = "barry.url.inner.workbench.dashboard.manual.speed.suffix"
	barryInnerWorkbenchDashboardPendingDetectionCountPath     = "barry.url.inner.workbench.dashboard.pending.detection.count.suffix"
	barryInnerWorkbenchDashboardFetchAssignmentMonitorPath    = "barry.url.inner.workbench.dashboard.fetch.assignment.monitor.suffix"
	barryInnerWorkbenchDashboardDelayAssignmentCountPath      = "barry.url.inner.workbench.dashboard.delay.assignment.count.suffix"
	barryInnerWorkbenchDashboardFetchSlowMonitorPath          = "barry.url.inner.workbench.dashboard.fetch.slow.monitor.suffix"
	barryInnerWorkbenchDashboardInletSpeedPath                = "barry.url.inner.workbench.dashboard.inlet.speed.suffix"
	barryInnerWorkbenchDashboardActualCompletedPath           = "barry.url.inner.workbench.dashboard.actual.completed.suffix"
	barryInnerWorkbenchDashboardBridgeDailyStatisticsPath     = "barry.url.inner.workbench.dashboard.bridge.daily.statistics.suffix"
	barryInnerWorkbenchDashboardBridgeTypesPath               = "barry.url.inner.workbench.dashboard.bridge.types.suffix"
	barryInnerManualTaskStatisticsUsersPath                   = "barry.url.inner.manual.task.statistics.users.suffix"
	barryInnerOrderFetchMonitorUsersPath                      = "barry.url.inner.order.fetch.monitor.users.suffix"
	barryInnerOrderFetchMonitorUIDsPath                       = "barry.url.inner.order.fetch.monitor.uids.suffix"
	barryInnerUserAssignQueueUIDPath                          = "barry.url.inner.order.assign.queue.uid.suffix"
	barryInnerUserFetchTaskPath                               = "barry.url.inner.order.fetch.task.suffix"
	barryInnerUserWithdrawRecordPath                          = "barry.url.inner.point.user.withdraw.record.suffix"
	barryInnerUserWithdrawAccountPath                         = "barry.url.inner.point.user.withdraw.account.suffix"
	barryInnerUserWithdrawFinishPath                          = "barry.url.inner.point.user.withdraw.finish.suffix"
	barryInnerUserWithdrawCancelPath                          = "barry.url.inner.point.user.withdraw.cancel.suffix"
	barryInnerPointWithdrawSummaryPath                        = "barry.url.inner.point.withdraw.summary.suffix"
	barryInnerPointWithdrawSummaryAccountPath                 = "barry.url.inner.point.withdraw.summary.account.suffix"
	barryInnerPointWithdrawSummaryFinishPath                  = "barry.url.inner.point.withdraw.summary.finish.suffix"
	barryInnerOrderStopAssignPath                             = "barry.url.inner.order.stop.assign.suffix"
	barryInnerOrderManualDetailsPath                          = "barry.url.inner.order.manual.details.suffix"
	barryInnerOrderManualDetailUsersPath                      = "barry.url.inner.order.manual.detail.users.suffix"
	barryInnerOrderReviewStartPath                            = "barry.url.inner.order.review.start.suffix"
	barryInnerOrderReviewPath                                 = "barry.url.inner.order.review.suffix"
	barryInnerOrderReviewUsersPath                            = "barry.url.inner.order.review.users.suffix"
	barryInnerOrderReviewDetailsPath                          = "barry.url.inner.order.review.details.suffix"
	barryInnerOrderRealDetailPath                             = "barry.url.inner.order.real.detail.suffix"

	barryInnerShopDropMonitorRuleGetPath  = "barry.url.inner.shop.drop.monitor.rule.get.suffix"
	barryInnerShopDropMonitorRuleSavePath = "barry.url.inner.shop.drop.monitor.rule.save.suffix"
	barryInnerShopDropRepairSummaryPath   = "barry.url.inner.shop.drop.repair.summary.suffix"
	barryInnerShopDropRepairQueryPath     = "barry.url.inner.shop.drop.repair.query.suffix"
	barryInnerShopDropMonitorSummaryPath  = "barry.url.inner.shop.drop.monitor.summary.suffix"
	barryInnerShopDropMonitorQueryPath    = "barry.url.inner.shop.drop.monitor.query.suffix"
	barryInnerShopDropMonitorRecordPath   = "barry.url.inner.shop.drop.monitor.record.suffix"
	barryInnerShopDropMonitorRuntimePath  = "barry.url.inner.shop.drop.monitor.runtime.suffix"
	barryInnerShopDropMonitorJobPath      = "barry.url.inner.shop.drop.monitor.job.suffix"
)

func servicePath(configKey string) string {
	return strings.TrimSpace(vipper.GetString(configKey))
}

func innerServicePath(configKey string) string {
	prefix := strings.TrimRight(strings.TrimSpace(vipper.GetString(barryInnerPrefixPath)), "/")
	suffix := strings.TrimSpace(vipper.GetString(configKey))
	if prefix == "" {
		return ""
	}
	if suffix == "" {
		return prefix
	}
	return prefix + "/" + strings.TrimLeft(suffix, "/")
}

// innerServicePathWithDefault 配置里没有这一项时用默认路径: 线上若挂载了自己的配置文件, 漏加新配置项也不会请求错地址.
func innerServicePathWithDefault(configKey, defaultSuffix string) string {
	if strings.TrimSpace(vipper.GetString(configKey)) != "" {
		return innerServicePath(configKey)
	}
	prefix := strings.TrimRight(strings.TrimSpace(vipper.GetString(barryInnerPrefixPath)), "/")
	if prefix == "" {
		return ""
	}
	return prefix + "/" + strings.TrimLeft(defaultSuffix, "/")
}

func configuredInnerServicePath(configKey string) string {
	if strings.TrimSpace(vipper.GetString(configKey)) == "" {
		return ""
	}
	return innerServicePath(configKey)
}

func intToString(value int) string {
	return strconv.Itoa(value)
}

func int64ToString(value int64) string {
	return strconv.FormatInt(value, 10)
}
