import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { AttentionCenter, AttentionAlert } from './AttentionCenter';
import { RestaurantTab } from './RestaurantSidebar';
import { DailySummaryCard } from './overview/DailySummaryCard';
import { PortalRatingSummary, RestaurantDailyPerformance } from '../../types/domain';
import { formatCanonicalRating } from '../../utils/ratingFormat';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './overview/dashboardStyles';
import { translate } from '../../i18n/translate';
import { eatHour, serverNow } from '../../utils/eatTime';

export interface DashboardMetrics {
  ordersTodayCount?: number;
  foodSalesTzs?: number;
  restaurantNetTzs?: number;
  averagePrepTimeMinutes?: number;
  // Compatibility fields
  openOrdersCount: number;
  cookingOrdersCount: number;
  reservationsTodayCount: number;
  itemsNeedingVerificationCount: number;
  unavailableItemsCount: number;
  todaySalesTzs: number;
  averageRating: number;
  totalReviewsCount: number;
}

export interface DashboardOverviewProps {
  restaurantName: string;
  metrics: DashboardMetrics;
  dailyPerformance?: RestaurantDailyPerformance | null;
  ratingSummary?: PortalRatingSummary | null;
  canViewEarnings?: boolean;
  alerts: AttentionAlert[];
  onNavigateTab: (tab: RestaurantTab) => void;
  onQuickVerifyMenu?: () => void;
  onPauseOrders?: () => void;
  onAddDish?: () => void;
  isOrdersPaused?: boolean;
  language?: 'en' | 'sw';
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  restaurantName,
  metrics,
  dailyPerformance = null,
  ratingSummary = null,
  canViewEarnings = false,
  alerts,
  onNavigateTab,
  onQuickVerifyMenu,
  onPauseOrders,
  onAddDish,
  isOrdersPaused = false,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const getGreeting = () => {
    const hour = eatHour(serverNow());
    if (hour < 12) return translate("restaurant.dashboardOver.goodMorning", language);
    if (hour < 17) return translate("restaurant.dashboardOver.goodAfternoon", language);
    return translate("restaurant.dashboardOver.goodEvening", language);
  };

  const ordersToday = dailyPerformance?.ordersCount ?? metrics.ordersTodayCount ?? metrics.openOrdersCount;
  const showFinanceMetrics = Boolean(dailyPerformance?.canViewFinance && dailyPerformance.foodSalesTzs !== null);
  const foodSales = dailyPerformance?.foodSalesTzs ?? 0;
  const restaurantNet = dailyPerformance?.netEarningsTzs ?? 0;
  const prepTime = metrics.averagePrepTimeMinutes ?? 25;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContainer}
    >
      {/* Operating Header Greeting */}
      <View style={styles.greetingCard}>
        <View style={styles.greetingLeft}>
          <Text style={styles.greetingTitle}>
            {getGreeting()}, <Text style={styles.greetingName}>{restaurantName}</Text> 
          </Text>
          <Text style={styles.greetingSubtitle}>
            {translate("restaurant.dashboardOver.liveOperationalSummaryIncoming", language)}
          </Text>
        </View>

        {onQuickVerifyMenu && (
          <TouchableOpacity
            style={styles.verifyActionBtn}
            onPress={onQuickVerifyMenu}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Verify Menu Prices"
          >
            <Ionicons name="shield-checkmark" size={16} color={colors.onPrimary} />
            <Text style={styles.verifyActionBtnText}>
              {translate("restaurant.dashboardOver.verifyMenuFreshness", language)}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 4 Canonical Quick Actions */}
      <View style={styles.quickActionsSection}>
        <Text style={styles.sectionHeading}>
          {translate("restaurant.dashboardOver.quickActions", language)}
        </Text>
        <View style={styles.quickActionsRow}>
          {/* Action 1: Pause / Resume Orders */}
          <TouchableOpacity
            style={[
              styles.quickActionBtn,
              isOrdersPaused && { backgroundColor: colors.warningSoft, borderColor: colors.warning },
            ]}
            onPress={onPauseOrders || (() => onNavigateTab('settings'))}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={isOrdersPaused ? 'Resume Orders' : 'Pause Orders'}
          >
            <View
              style={[
                styles.quickActionIconWrap,
                { backgroundColor: isOrdersPaused ? colors.warningSoft : colors.primarySoft },
              ]}
            >
              <Ionicons
                name={isOrdersPaused ? 'play-circle-outline' : 'pause-circle-outline'}
                size={18}
                color={isOrdersPaused ? colors.warning : colors.primary}
              />
            </View>
            <Text style={styles.quickActionLabel}>
              {isOrdersPaused
                ? translate("restaurant.dashboardOver.resumeOrders", language)
                : translate("restaurant.dashboardOver.pauseOrders", language)}
            </Text>
          </TouchableOpacity>

          {/* Action 2: Sold-out Items */}
          <TouchableOpacity
            style={styles.quickActionBtn}
            onPress={() => onNavigateTab('menu')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Sold-out Items"
          >
            <View style={[styles.quickActionIconWrap, { backgroundColor: colors.dangerSoft }]}>
              <Ionicons name="cube-outline" size={18} color={colors.danger} />
            </View>
            <Text style={styles.quickActionLabel}>
              {translate("restaurant.dashboardOver.soldOutItems", language)}
            </Text>
          </TouchableOpacity>

          {/* Action 3: Add Dish */}
          <TouchableOpacity
            style={styles.quickActionBtn}
            onPress={onAddDish || (() => onNavigateTab('menu'))}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Add Dish"
          >
            <View style={[styles.quickActionIconWrap, { backgroundColor: colors.successSoft }]}>
              <Ionicons name="add-circle-outline" size={18} color={colors.success} />
            </View>
            <Text style={styles.quickActionLabel}>
              {translate("restaurant.dashboardOver.addDish", language)}
            </Text>
          </TouchableOpacity>

          {/* Action 4: View Earnings (Owner only) */}
          {canViewEarnings && (
            <TouchableOpacity
              style={styles.quickActionBtn}
              onPress={() => onNavigateTab('earnings')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="View Earnings"
            >
              <View style={[styles.quickActionIconWrap, { backgroundColor: colors.infoSoft }]}>
                <Ionicons name="cash-outline" size={18} color={colors.info} />
              </View>
              <Text style={styles.quickActionLabel}>
                {translate("restaurant.dashboardOver.viewEarnings", language)}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Authoritative Daily Performance Summary Card ("Today" / "Leo") */}
      <DailySummaryCard summary={dailyPerformance} language={language} />

      {/* Actionable Attention Center (Priorities 1 - 4) */}
      <AttentionCenter alerts={alerts} onNavigateTab={onNavigateTab} language={language} />

      {/* 4 Canonical Dashboard Metrics Grid */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionHeading}>
          {translate("restaurant.dashboardOver.todaySOperationalMetrics", language)}
        </Text>
      </View>

      <View style={styles.metricsGrid}>
        {/* Metric 1: Orders Today */}
        <TouchableOpacity
          style={[styles.metricCard, ordersToday > 0 && styles.metricCardAlert]}
          onPress={() => onNavigateTab('orders')}
          activeOpacity={0.8}
        >
          <View style={styles.metricTop}>
            <Text style={styles.metricLabel}>
              {translate("restaurant.dashboardOver.ordersToday", language)}
            </Text>
            <View style={[styles.iconPill, { backgroundColor: colors.warningSoft }]}>
              <Ionicons name="receipt-outline" size={18} color={colors.warning} />
            </View>
          </View>
          <Text style={[styles.metricValue, ordersToday > 0 && { color: colors.warning }]}>
            {ordersToday}
          </Text>
          <Text style={styles.metricSub}>
            {ordersToday > 0
              ? translate("restaurant.dashboardOver.ordersReceivedToday", language)
              : translate("restaurant.dashboardOver.queueIsClear", language)}
          </Text>
        </TouchableOpacity>

        {/* Metric 2: Food Sales (visible only when authorized for finance) */}
        {showFinanceMetrics && (
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => canViewEarnings && onNavigateTab('earnings')}
            activeOpacity={canViewEarnings ? 0.8 : 1}
          >
            <View style={styles.metricTop}>
              <Text style={styles.metricLabel}>
                {translate("restaurant.dashboardOver.foodSales", language)}
              </Text>
              <View style={[styles.iconPill, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name="restaurant-outline" size={18} color={colors.primary} />
              </View>
            </View>
            <Text style={styles.metricValue}>{formatTzs(foodSales)}</Text>
            <Text style={styles.metricSub}>
              {translate("restaurant.dashboardOver.grossFoodBillingsToday", language)}
            </Text>
          </TouchableOpacity>
        )}

        {/* Metric 3: Restaurant Net (visible only when authorized for finance) */}
        {showFinanceMetrics && (
          <TouchableOpacity
            style={styles.metricCard}
            onPress={() => canViewEarnings && onNavigateTab('earnings')}
            activeOpacity={canViewEarnings ? 0.8 : 1}
          >
            <View style={styles.metricTop}>
              <Text style={styles.metricLabel}>
                {translate("restaurant.dashboardOver.netEarnings", language)}
              </Text>
              <View style={[styles.iconPill, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="cash-outline" size={18} color={colors.success} />
              </View>
            </View>
            <Text style={[styles.metricValue, { color: colors.success }]}>
              {formatTzs(restaurantNet)}
            </Text>
            <Text style={styles.metricSub}>
              {translate("restaurant.dashboardOver.netPayoutAfterCommission", language)}
            </Text>
          </TouchableOpacity>
        )}

        {/* Metric 4: Average Prep Time */}
        <TouchableOpacity
          style={styles.metricCard}
          onPress={() => onNavigateTab('kitchen')}
          activeOpacity={0.8}
        >
          <View style={styles.metricTop}>
            <Text style={styles.metricLabel}>
              {translate("restaurant.dashboardOver.averagePrepTime", language)}
            </Text>
            <View style={[styles.iconPill, { backgroundColor: colors.infoSoft }]}>
              <Ionicons name="time-outline" size={18} color={colors.info} />
            </View>
          </View>
          <Text style={styles.metricValue}>{prepTime}{translate("portal.ui.m")}</Text>
          <Text style={styles.metricSub}>
            {translate("restaurant.dashboardOver.targetCookingElapsedTime", language)}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Secondary Status Badges: Kitchen cooking & reservations */}
      <View style={[styles.metricsGrid, { marginTop: Spacing.sm }]}>
        <TouchableOpacity
          style={styles.secondaryCard}
          onPress={() => onNavigateTab('kitchen')}
          activeOpacity={0.8}
        >
          <View style={styles.secondaryCardInner}>
            <Ionicons name="flame" size={16} color={colors.accent} />
            <Text style={styles.secondaryText}>
              {metrics.cookingOrdersCount} {translate("restaurant.dashboardOver.activeCookingInKitchen", language)}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryCard}
          onPress={() => onNavigateTab('reservations')}
          activeOpacity={0.8}
        >
          <View style={styles.secondaryCardInner}>
            <Ionicons name="calendar-outline" size={16} color={colors.info} />
            <Text style={styles.secondaryText}>
              {metrics.reservationsTodayCount} {translate("restaurant.dashboardOver.tableBookingsToday", language)}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryCard}
          onPress={() => onNavigateTab('reviews')}
          activeOpacity={0.8}
        >
          <View style={styles.secondaryCardInner}>
            <Ionicons name="star" size={16} color={colors.warning} />
            <Text style={styles.secondaryText}>
              {formatCanonicalRating(
                ratingSummary ?? { average: metrics.averageRating, count: metrics.totalReviewsCount ?? 0 },
                language
              )}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};
