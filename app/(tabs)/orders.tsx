import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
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
import { Spacing } from '../../theme/spacing';
import { createOrdersStyles } from '../../components/orders/ordersScreenStyles';

export default function OrdersScreen() {
  const { colors } = useTheme();
  const styles = createOrdersStyles(colors);
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const { t, language } = useLanguage();
  const { isAuthenticated, user } = useAuth();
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
    refreshOrders,
    loadMorePastOrders,
  } = useActiveOrders();

  const [activeTab, setActiveTab] = useState<'active' | 'past'>('active');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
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
          isSw
            ? `Marejesho yameombwa. Tutarudisha TZS ${amount.toLocaleString()} kwenye namba uliyolipia. Unaweza kuyafuatilia hapa.`
            : `Refund requested. We'll send TZS ${amount.toLocaleString()} back to the number you paid with. You can follow it here.`
        );
      } else {
        showToast(isSw ? 'Oda imeghairiwa.' : 'Order cancelled.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || (isSw ? 'Imeshindikana kughairi oda.' : 'Could not cancel order.'), 'error');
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
          message: isSw
            ? 'Imeshindikana kuhakiki bei za sasa za menyu. Hakuna kilichoongezwa kwenye kikapu.'
            : 'Could not verify today\'s menu prices. Nothing was added to your cart.',
          actionText: isSw ? 'Jaribu Tena' : 'Retry',
          onAction: () => handleReorder(order),
          duration: 6000,
        });
        return;
      }

      if (result.status === 'ALL_UNAVAILABLE') {
        showToast({
          type: 'warning',
          message: isSw
            ? 'Vyakula vyote vya oda hii havipatikani leo.'
            : 'All dishes from this order are currently unavailable.',
          duration: 5000,
        });
        return;
      }

      setIsCartOpen(true);
      if (result.unavailableItemNames.length > 0) {
        const skippedList = result.unavailableItemNames.join(', ');
        showToast({
          type: 'warning',
          message: isSw
            ? `Vyakula vinavyopatikana vimeongezwa kwa bei ya leo. Havipatikani leo: ${skippedList}`
            : `Available dishes added at today's prices. Unavailable today: ${skippedList}`,
          duration: 6000,
        });
      } else {
        showToast(
          isSw ? 'Vyakula vimeongezwa kwenye kikapu kwa bei ya leo.' : "Added to cart at today's prices.",
          'success'
        );
      }
    } catch (err: any) {
      showToast({
        type: 'error',
        message: err?.message || (isSw ? 'Imeshindikana kuagiza tena.' : 'Could not reorder.'),
        actionText: isSw ? 'Jaribu Tena' : 'Retry',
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
        message: isSw ? 'Imeshindikana kupakia oda zaidi.' : 'Could not load more orders.',
        actionText: isSw ? 'Jaribu Tena' : 'Retry',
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
            {isSw ? 'Tafadhali Ingia Kwanza' : 'Sign In Required'}
          </Text>
          <Text style={styles.unauthSub}>
            {isSw
              ? 'Ingia kwenye akaunti yako kuona maendeleo ya maagizo na stakabadhi.'
              : 'Sign in to view real-time kitchen progress, order history, and receipts.'}
          </Text>
          <Button
            title={isSw ? 'Ingia kwenye Akaunti' : 'Sign In'}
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
            {isSw ? 'Maagizo ya jikoni na historia ya oda' : 'Live kitchen tracking & order history'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.refreshIconBtn}
          onPress={refreshOrders}
          activeOpacity={0.7}
        >
          <Ionicons name="refresh-outline" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Top 3-way Hub Segments: Orders / Custom requests / Bookings */}
      <OrdersHubHeader activeSection="orders" />

      {/* Active vs Past Segmented Control */}
      <View style={styles.tabBarContainer}>
        <SegmentedControl<'active' | 'past'>
          options={[
            {
              value: 'active',
              label: `${isSw ? 'Zinazoendelea' : 'Active Orders'}${
                activeOrders.length > 0 ? ` (${activeOrders.length})` : ''
              }`,
            },
            {
              value: 'past',
              label: `${isSw ? 'Zilizopita' : 'Past Orders'}${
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
            ? isSw ? 'Hakuna oda inayoendelea' : 'No Active Orders'
            : isSw ? 'Hakuna historia ya oda' : 'No Order History'
        }
        emptyMessage={
          activeTab === 'active'
            ? isSw
              ? 'Gundua vyakula halisi kutoka kwa migahawa iliyo karibu nawe.'
              : 'Hungry? Discover authentic dishes prepared fresh by local verified kitchens.'
            : isSw
            ? 'Utakapokamilisha maagizo yako, stakabadhi na maelezo yataonekana hapa.'
            : 'Completed orders and digital receipts will appear here.'
        }
        emptyActionTitle={isSw ? 'Tafuta chakula' : 'Find food'}
        onEmptyAction={() => router.push('/(tabs)')}
        style={{ flex: 1 }}
      >
        <FlatList
          data={displayedOrders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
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
                  title={isSw ? 'Pakia zaidi' : 'Load more'}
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
        title={isSw ? 'Ghairi Oda' : 'Cancel Order'}
        message={
          isSw
            ? 'Je, una uhakika unataka kughairi oda hii?'
            : 'Are you sure you want to cancel this order?'
        }
        confirmLabel={isSw ? 'Ndio, Ghairi' : 'Yes, Cancel'}
        cancelLabel={isSw ? 'Hapana' : 'Keep Order'}
        confirmVariant="danger"
        isLoading={isActionLoading}
        onConfirm={handleConfirmCancel}
        onCancel={() => setOrderToCancelId(null)}
      />

      {/* Refund Requested Notice Sheet */}
      <ConfirmSheet
        visible={Boolean(cancelSuccessMsg)}
        title={isSw ? 'Marejesho Yameombwa' : 'Refund Requested'}
        message={cancelSuccessMsg || ''}
        confirmLabel={isSw ? 'Sawa' : 'OK'}
        cancelLabel={isSw ? 'Funga' : 'Close'}
        onConfirm={() => setCancelSuccessMsg(null)}
        onCancel={() => setCancelSuccessMsg(null)}
      />

      {/* Order Help & Support Modal */}
      {helpOrder && user?.id ? (
        <OrderHelpModal
          visible={Boolean(helpOrder)}
          onClose={() => setHelpOrder(null)}
          order={{
            id: helpOrder.id,
            orderNumber: helpOrder.orderNumber,
            restaurantName: helpOrder.restaurantName,
            subtotalTzs: helpOrder.subtotalTzs,
            totalTzs: helpOrder.totalTzs,
            items: helpOrder.items as any,
            userId: user.id,
          }}
          userId={user.id}
        />
      ) : null}

      {/* Retry Payment Modal */}
      {retryPaymentOrder ? (
        <PaymentRetryModal
          visible={Boolean(retryPaymentOrder)}
          order={retryPaymentOrder}
          onClose={() => setRetryPaymentOrder(null)}
          onPaymentSuccess={() => {
            setRetryPaymentOrder(null);
            refreshOrders();
          }}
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
