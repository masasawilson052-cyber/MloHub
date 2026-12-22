import React, { useState, useEffect } from 'react';
import { View, Text, FlatList, RefreshControl, TouchableOpacity, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useCartInteraction } from '../../hooks/useCartInteraction';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { Order } from '../../types/domain';
import { OrderRepository } from '../../repositories/orders.repository';
import { executeOrderAgain } from '../../services/cart/reorderOrder';
import { markRatingOrderHandled } from '../../services/reviews/ratingTags';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { setActiveOrderNumber, subscribeActiveOrderRefresh } from '../../utils/activeOrderScreen';

import { OrderCard } from '../../components/orders/OrderCard';
import { OrdersHubHeader } from '../../components/orders/OrdersHubHeader';
import { OrderDetailSheet } from '../../components/orders/OrderDetailSheet';
import { OrderRatingSheet } from '../../components/orders/OrderRatingSheet';
import { PaymentRetryModal } from '../../components/checkout/PaymentRetryModal';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { OrderHelpModal } from '../../components/orders/help/OrderHelpModal';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { ScreenState } from '../../components/ui/ScreenState';
import { Button } from '../../components/ui/Button';
import { BookingsEntryRow } from '../../components/orders/BookingsEntryRow';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { Spacing } from '../../theme/spacing';
import { createOrdersStyles } from '../../components/orders/ordersScreenStyles';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { checkAndRequestCompletedOrderReview } from '../../lib/storeReviewPrompt';
import { authStorage } from '../../lib/authStorage';
import { OfflineOrdersBanner } from '../../components/orders/OfflineOrdersBanner';

export default function OrdersScreen() {
  const { colors } = useTheme();
  const styles = createOrdersStyles(colors);
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const { t, language } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const { isOnline } = useNetworkStatus();
  const { setIsCartOpen } = useCart();
  const { requestAddToCart } = useCartInteraction();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const {
    allOrders,
    activeOrders,
    pastOrders,
    hasMorePastOrders,
    isLoading,
    isRefreshing,
    isLoadingMorePast,
    error,
    lastUpdated,
    refreshOrders,
    loadMorePastOrders,
  } = useActiveOrders();

  useEffect(() => {
    checkAndRequestCompletedOrderReview({ isAuthenticated, activeOrders, pastOrders, storage: authStorage });
  }, [isAuthenticated, pastOrders, activeOrders]);

  const [activeTab, setActiveTab] = useState<'active' | 'past'>('active');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  useEffect(() => {
    setActiveOrderNumber(selectedOrder?.orderNumber ?? null);
    return () => setActiveOrderNumber(null);
  }, [selectedOrder?.orderNumber]);
  useEffect(() => subscribeActiveOrderRefresh(() => { void refreshOrders(); }), [refreshOrders]);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Help & Cancel states
  const [orderToCancelId, setOrderToCancelId] = useState<string | null>(null);
  const [cancelSuccessMsg, setCancelSuccessMsg] = useState<string | null>(null);
  const [helpOrder, setHelpOrder] = useState<Order | null>(null);

  // Rating & Payment states
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [retryPaymentOrder, setRetryPaymentOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (params.orderId && allOrders.length > 0) {
      const match = allOrders.find((o) => o.id === params.orderId);
      if (match) setSelectedOrder(match);
    }
  }, [params.orderId, allOrders]);

  useEffect(() => {
    if (selectedOrder) {
      const fresh = allOrders.find((o) => o.id === selectedOrder.id);
      if (fresh) setSelectedOrder(fresh);
    }
  }, [allOrders]);

  const handleCancelOrder = async (orderId: string) => {
    setOrderToCancelId(orderId);
  };

  const handleConfirmCancel = async () => {
    if (!orderToCancelId) return;
    setIsActionLoading(true);
    try {
      const orderObj = allOrders.find((o) => o.id === orderToCancelId) || selectedOrder;
      const res = await OrderRepository.cancelCustomerOrder(orderToCancelId, 'Cancelled by customer');
      setOrderToCancelId(null);
      setSelectedOrder(null);
      await refreshOrders();
      if (res.refundRequestId || (orderObj && orderObj.paymentStatus === 'SUCCESS')) {
        const amount = orderObj?.totalTzs || 0;
        setCancelSuccessMsg(
          translate("customer.orders.refundRequestedWeLl", isSw ? 'sw' : 'en', { v0: formatNumber(amount) })
        );
      } else {
        showToast(translate("customer.orders.orderCancelled", isSw ? 'sw' : 'en'), 'info');
      }
    } catch (err: any) {
      showToast(err?.message || (translate("customer.orders.couldNotCancelOrder", isSw ? 'sw' : 'en')), 'error');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReorder = async (order: Order) => {
    if (!order.items || order.items.length === 0 || isActionLoading) return;
    setIsActionLoading(true);
    try {
      const result = await executeOrderAgain({
        order,
        addToCart: requestAddToCart,
      });

      if (result.status === 'LOOKUP_FAILED') {
        showToast({
          type: 'error',
          message: translate("customer.orders.couldNotVerifyToday", isSw ? 'sw' : 'en'),
          actionText: translate("customer.orders.retry", isSw ? 'sw' : 'en'),
          onAction: () => handleReorder(order),
          duration: 6000,
        });
        return;
      }

      if (result.status === 'ALL_UNAVAILABLE') {
        showToast({
          type: 'warning',
          message: translate("customer.orders.allDishesFromThis", isSw ? 'sw' : 'en'),
          duration: 5000,
        });
        return;
      }

      setIsCartOpen(true);
      if (result.unavailableItemNames.length > 0) {
        const skippedList = result.unavailableItemNames.join(', ');
        showToast({
          type: 'warning',
          message: translate("customer.orders.availableDishesAddedAt", isSw ? 'sw' : 'en', { v0: skippedList }),
          duration: 6000,
        });
      } else {
        showToast(
          translate("customer.orders.addedToCartAt", isSw ? 'sw' : 'en'),
          'success'
        );
      }
    } catch (err: any) {
      showToast({
        type: 'error',
        message: err?.message || (translate("customer.orders.couldNotReorder", isSw ? 'sw' : 'en')),
        actionText: translate("customer.orders.retry", isSw ? 'sw' : 'en'),
        onAction: () => handleReorder(order),
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleLoadMore = async () => {
    try {
      await loadMorePastOrders();
    } catch {
      showToast({
        type: 'error',
        message: translate("customer.orders.couldNotLoadMore", isSw ? 'sw' : 'en'),
        actionText: translate("customer.orders.retry", isSw ? 'sw' : 'en'),
        onAction: handleLoadMore,
      });
    }
  };

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.unauthContainer}>
          <Ionicons name="lock-closed-outline" size={48} color={colors.primary} />
          <Text style={styles.unauthTitle}>
            {translate("customer.orders.signInRequired", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={styles.unauthSub}>
            {translate("customer.orders.signInToView", isSw ? 'sw' : 'en')}
          </Text>
          <Button
            title={translate("customer.orders.signIn", isSw ? 'sw' : 'en')}
            onPress={() => router.push('/auth/login?type=customer')}
            variant="primary"
            size="lg"
            fullWidth={true}
            style={{ marginTop: Spacing.md }}
          />
        </View>
      </SafeAreaView>
    );
  }

  const displayedOrders = activeTab === 'active' ? activeOrders : pastOrders;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Top Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>{t('tabOrders')}</Text>
          <Text style={styles.headerSub}>
            {translate("customer.orders.liveKitchenTrackingOrder", isSw ? 'sw' : 'en')}
          </Text>
        </View>
        <TouchableOpacity accessibilityLabel="Refresh"
          style={styles.refreshIconBtn}
          onPress={refreshOrders}
          activeOpacity={0.7}
        >
          <Ionicons name="refresh-outline" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Top 3-way Hub Segments: Orders / Custom requests / Bookings */}
      <OrdersHubHeader activeSection="orders" />

      <OfflineOrdersBanner isOnline={isOnline} lastUpdated={lastUpdated} />

      {/* Active vs Past Segmented Control */}
      <View style={styles.tabBarContainer}>
        <BookingsEntryRow />
        <SegmentedControl<'active' | 'past'>
          options={[
            {
              value: 'active',
              label: `${translate("customer.orders.activeOrders", isSw ? 'sw' : 'en')}${
                activeOrders.length > 0 ? ` (${activeOrders.length})` : ''
              }`,
            },
            {
              value: 'past',
              label: `${translate("customer.orders.pastOrders", isSw ? 'sw' : 'en')}${
                pastOrders.length > 0 ? ` (${pastOrders.length})` : ''
              }`,
            },
          ]}
          selectedValue={activeTab}
          onValueChange={(val: 'active' | 'past') => setActiveTab(val)}
        />
      </View>

      {/* Main Content Area via ScreenState (failed request NEVER falls through to empty) */}
      <ScreenState
        variant="orders"
        isLoading={isLoading && allOrders.length === 0}
        error={allOrders.length === 0 ? error : null}
        isEmpty={displayedOrders.length === 0}
        hasData={displayedOrders.length > 0}
        onRetry={refreshOrders}
        emptyIcon={activeTab === 'active' ? 'restaurant-outline' : 'receipt-outline'}
        emptyTitle={
          activeTab === 'active'
            ? translate("customer.orders.noActiveOrders", isSw ? 'sw' : 'en')
            : translate("customer.orders.noOrderHistory", isSw ? 'sw' : 'en')
        }
        emptyMessage={
          activeTab === 'active'
            ? translate("customer.orders.hungryDiscoverAuthenticDishes", isSw ? 'sw' : 'en')
            : translate("customer.orders.completedOrdersAndDigital", isSw ? 'sw' : 'en')
        }
        emptyActionTitle={translate("customer.orders.findFood", isSw ? 'sw' : 'en')}
        onEmptyAction={() => router.push('/(tabs)')}
        style={{ flex: 1 }}
      >
        <FlatList
          data={displayedOrders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: useTabBarInset() + 16 }]}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refreshOrders} />}
          renderItem={({ item }) => (
            <OrderCard
              order={item}
              onPress={() => setSelectedOrder(item)}
              onRate={item.status === 'COMPLETED' ? () => setReviewOrder(item) : undefined}
              onReorder={item.status === 'COMPLETED' ? () => handleReorder(item) : undefined}
              onPayNow={() => setRetryPaymentOrder(item)}
            />
          )}
          ListFooterComponent={
            activeTab === 'past' && hasMorePastOrders ? (
              <View style={{ paddingVertical: Spacing.md }}>
                <Button
                  title={translate("customer.orders.loadMore", isSw ? 'sw' : 'en')}
                  variant="outline"
                  loading={isLoadingMorePast}
                  onPress={handleLoadMore}
                  fullWidth
                />
              </View>
            ) : null
          }
        />
      </ScreenState>

      {/* Order Detail Sheet */}
      <OrderDetailSheet
        order={selectedOrder}
        visible={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        onCancelOrder={handleCancelOrder}
        onOpenHelp={(ord) => setHelpOrder(ord)}
        onRefresh={refreshOrders}
        isRefreshing={isRefreshing}
      />

      {/* Confirmation Sheet for Order Cancellation */}
      <ConfirmSheet
        visible={Boolean(orderToCancelId)}
        title={translate("customer.orders.cancelOrder", isSw ? 'sw' : 'en')}
        message={
          translate("customer.orders.areYouSureYou", isSw ? 'sw' : 'en')
        }
        confirmLabel={translate("customer.orders.yesCancel", isSw ? 'sw' : 'en')}
        cancelLabel={translate("customer.orders.keepOrder", isSw ? 'sw' : 'en')}
        confirmVariant="danger"
        isLoading={isActionLoading}
        onConfirm={handleConfirmCancel}
        onCancel={() => setOrderToCancelId(null)}
      />

      {/* Refund Requested Notice Sheet */}
      <ConfirmSheet
        visible={Boolean(cancelSuccessMsg)}
        title={translate("customer.orders.refundRequested", isSw ? 'sw' : 'en')}
        message={cancelSuccessMsg || ''}
        confirmLabel={translate("customer.orders.ok", isSw ? 'sw' : 'en')}
        cancelLabel={translate("customer.orders.close", isSw ? 'sw' : 'en')}
        onConfirm={() => setCancelSuccessMsg(null)}
        onCancel={() => setCancelSuccessMsg(null)}
      />

      {helpOrder && user?.id ? (
        <OrderHelpModal
          visible={Boolean(helpOrder)}
          onClose={() => setHelpOrder(null)}
          order={{ id: helpOrder.id, orderNumber: helpOrder.orderNumber, restaurantName: helpOrder.restaurantName, subtotalTzs: helpOrder.subtotalTzs, totalTzs: helpOrder.totalTzs, items: helpOrder.items as any, userId: user.id }}
          userId={user.id}
        />
      ) : null}

      {retryPaymentOrder ? (
        <PaymentRetryModal
          visible={Boolean(retryPaymentOrder)}
          order={retryPaymentOrder}
          onClose={() => setRetryPaymentOrder(null)}
          onPaymentSuccess={() => { setRetryPaymentOrder(null); refreshOrders(); }}
        />
      ) : null}

      {/* One-Tap Order Rating Sheet */}
      <OrderRatingSheet
        order={reviewOrder}
        visible={Boolean(reviewOrder)}
        onDismissNotNow={() => setReviewOrder(null)}
        onSubmitted={async (orderId) => {
          if (user?.id) await markRatingOrderHandled(user.id, orderId);
          setReviewOrder(null);
        }}
        onOpenHelp={(ord) => setHelpOrder(ord)}
      />
    </SafeAreaView>
  );
}
