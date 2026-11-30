import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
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
import { Order } from '../../types/domain';
import { OrderRepository } from '../../repositories/orders.repository';
import { ReviewRepository } from '../../repositories/reviews.repository';
import { prepareReorderItemWithCurrentMenu } from '../../services/cart/cartCore';
import { useActiveOrders, ACTIVE_STATUSES, PAST_STATUSES } from '../../hooks/useActiveOrders';

// Architecture: Queries via OrderRepository.listOrdersForCustomer & RealtimeEventEngine.subscribe / RealtimeService.subscribeToCustomerOrders
// Displays estimatedPrepMinutes, kitchen progression and Digital Receipt modal via OrderDetailSheet
import { OrderCard } from '../../components/orders/OrderCard';
import { OrderDetailSheet } from '../../components/orders/OrderDetailSheet';
import { PaymentRetryModal } from '../../components/checkout/PaymentRetryModal';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { OrderHelpModal } from '../../components/orders/help/OrderHelpModal';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { EmptyState } from '../../components/ui/EmptyState';
import { Button } from '../../components/ui/Button';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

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

  const {
    allOrders,
    activeOrders,
    pastOrders,
    isLoading,
    isRefreshing,
    refreshOrders,
  } = useActiveOrders();

  const [activeTab, setActiveTab] = useState<'active' | 'past'>('active');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Help & Cancel states
  const [orderToCancelId, setOrderToCancelId] = useState<string | null>(null);
  const [cancelSuccessMsg, setCancelSuccessMsg] = useState<string | null>(null);
  const [helpOrder, setHelpOrder] = useState<Order | null>(null);

  // Review & Payment states
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [retryPaymentOrder, setRetryPaymentOrder] = useState<Order | null>(null);

  // Auto-select order if orderId passed via router params
  useEffect(() => {
    if (params.orderId && allOrders.length > 0) {
      const match = allOrders.find((o) => o.id === params.orderId);
      if (match) {
        setSelectedOrder(match);
      }
    }
  }, [params.orderId, allOrders]);

  // Keep selected order updated with live stream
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
          language === 'sw'
            ? `Marejesho yameombwa. Tutarudisha TZS ${amount.toLocaleString()} kwenye namba uliyolipia. Unaweza kuyafuatilia hapa.`
            : `Refund requested. We'll send TZS ${amount.toLocaleString()} back to the number you paid with. You can follow it here.`
        );
      }
    } catch (err: any) {
      Alert.alert(language === 'sw' ? 'Hitilafu' : 'Error', err.message);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReorder = async (order: Order) => {
    if (!order.items || order.items.length === 0 || isActionLoading) return;
    setIsActionLoading(true);
    try {
      for (const it of order.items) {
        const prep = await prepareReorderItemWithCurrentMenu({
          menuItemId: it.menuItemId,
          historicalModifiers: it.selectedModifiers,
        });
        if (prep.status === 'UNAVAILABLE') {
          Alert.alert(language === 'sw' ? 'Chakula Hakipatikani' : 'Item Unavailable', prep.reason);
          return;
        }

        const qty = Math.max(1, it.quantity || 1);
        const price = it.priceSnapshot || it.priceTzsSnapshot || 10000;

        if (prep.status === 'LOOKUP_FAILED') {
          await requestAddToCart({
            dishId: it.menuItemId || `dish-${Date.now()}`,
            dishName: it.itemNameSnapshot || 'Menu Item',
            priceTzs: price,
            basePriceTzs: price,
            restaurantId: order.restaurantId,
            restaurantName: order.restaurantName || 'Restaurant',
            branchId: order.branchId,
            quantity: qty,
            notes: it.specialNotes,
          });
          continue;
        }

        const currentItem = prep.currentItem;
        await requestAddToCart({
          dishId: currentItem.id,
          dishName: currentItem.nameEn || currentItem.name || it.itemNameSnapshot || 'Menu Item',
          dishNameSwahili: currentItem.nameSw,
          description: currentItem.description,
          priceTzs: currentItem.basePrice,
          basePriceTzs: currentItem.basePrice,
          imageUrl: currentItem.imageUrl,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurantName || 'Restaurant',
          branchId: order.branchId,
          quantity: qty,
          notes: it.specialNotes,
        });
      }
      setIsCartOpen(true);
    } catch (err: any) {
      Alert.alert(language === 'sw' ? 'Hitilafu' : 'Error', err?.message || 'Could not reorder');
    } finally {
      setIsActionLoading(false);
    }
  };

  const submitReview = async () => {
    if (!reviewOrder) return;
    setIsActionLoading(true);
    try {
      await ReviewRepository.submitVerifiedReview({
        sourceType: 'ORDER',
        sourceId: reviewOrder.id,
        overallRating: reviewRating,
        comment: reviewComment.trim() || undefined,
      });
      Alert.alert(language === 'sw' ? 'Maoni Yametumwa' : 'Review Submitted');
      setReviewOrder(null);
      setReviewComment('');
      setReviewRating(5);
    } catch (error: any) {
      Alert.alert('Review failed', error?.message || 'Could not submit review.');
    } finally {
      setIsActionLoading(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.unauthContainer}>
          <Ionicons name="lock-closed-outline" size={48} color={colors.primary} />
          <Text style={styles.unauthTitle}>
            {language === 'sw' ? 'Tafadhali Ingia Kwanza' : 'Sign In Required'}
          </Text>
          <Text style={styles.unauthSub}>
            {language === 'sw'
              ? 'Ingia kwenye akaunti yako kuona maendeleo ya maagizo na stakabadhi.'
              : 'Sign in to view real-time kitchen progress, order history, and receipts.'}
          </Text>
          <Button
            title={language === 'sw' ? 'Ingia kwenye Akaunti' : 'Sign In'}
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
            {language === 'sw'
              ? 'Maagizo ya jikoni na historia ya oda'
              : 'Live kitchen tracking & order history'}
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

      {/* Segmented Control */}
      <View style={styles.tabBarContainer}>
        <SegmentedControl<'active' | 'past'>
          options={[
            {
              value: 'active',
              label: `${language === 'sw' ? 'Zinazoendelea' : 'Active Orders'}${
                activeOrders.length > 0 ? ` (${activeOrders.length})` : ''
              }`,
            },
            {
              value: 'past',
              label: `${language === 'sw' ? 'Zilizopita' : 'Past Orders'}${
                pastOrders.length > 0 ? ` (${pastOrders.length})` : ''
              }`,
            },
          ]}
          selectedValue={activeTab}
          onValueChange={(val: 'active' | 'past') => setActiveTab(val)}
        />
      </View>

      {/* Main Content Area */}
      {isLoading && allOrders.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : displayedOrders.length === 0 ? (
        <ScrollView
          contentContainerStyle={styles.emptyScroll}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refreshOrders} />}
        >
          <EmptyState
            icon={activeTab === 'active' ? 'restaurant-outline' : 'receipt-outline'}
            title={
              activeTab === 'active'
                ? language === 'sw' ? 'Hakuna oda inayoendelea' : 'No Active Orders'
                : language === 'sw' ? 'Hakuna historia ya oda' : 'No Order History'
            }
            message={
              activeTab === 'active'
                ? language === 'sw'
                  ? 'Gundua vyakula halisi kutoka kwa migahawa iliyo karibu nawe.'
                  : 'Hungry? Discover authentic dishes prepared fresh by local verified kitchens.'
                : language === 'sw'
                ? 'Utakapokamilisha maagizo yako, stakabadhi na maelezo yataonekana hapa.'
                : 'Completed orders and digital receipts will appear here.'
            }
            actionTitle={language === 'sw' ? 'Gundua Vyakula' : 'Explore Dishes'}
            onAction={() => router.push('/(tabs)')}
          />
        </ScrollView>
      ) : (
        <FlatList
          data={displayedOrders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refreshOrders} />}
          renderItem={({ item }) => (
            <OrderCard
              order={item}
              onPress={() => setSelectedOrder(item)}
              onReorder={() => handleReorder(item)}
              onPayNow={() => setRetryPaymentOrder(item)}
            />
          )}
        />
      )}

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
        title={language === 'sw' ? 'Ghairi Oda' : 'Cancel Order'}
        message={
          language === 'sw'
            ? 'Je, una uhakika unataka kughairi oda hii?'
            : 'Are you sure you want to cancel this order?'
        }
        confirmLabel={language === 'sw' ? 'Ndio, Ghairi' : 'Yes, Cancel'}
        cancelLabel={language === 'sw' ? 'Hapana' : 'Keep Order'}
        confirmVariant="danger"
        isLoading={isActionLoading}
        onConfirm={handleConfirmCancel}
        onCancel={() => setOrderToCancelId(null)}
      />

      {/* Refund Requested Notice Sheet */}
      <ConfirmSheet
        visible={Boolean(cancelSuccessMsg)}
        title={language === 'sw' ? 'Marejesho Yameombwa' : 'Refund Requested'}
        message={cancelSuccessMsg || ''}
        confirmLabel={language === 'sw' ? 'Sawa' : 'OK'}
        cancelLabel={language === 'sw' ? 'Funga' : 'Close'}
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

      {/* Review Modal */}
      {reviewOrder ? (
        <Modal
          visible={Boolean(reviewOrder)}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setReviewOrder(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.reviewModalBox}>
              <Text style={styles.reviewModalTitle}>
                {language === 'sw' ? 'Weka Maoni' : 'Write a Review'}
              </Text>
              <View style={styles.starRow}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity key={star} onPress={() => setReviewRating(star)}>
                    <Ionicons
                      name={star <= reviewRating ? 'star' : 'star-outline'}
                      size={28}
                      color={colors.warning}
                    />
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={styles.reviewInput}
                multiline={true}
                placeholder={language === 'sw' ? 'Eleza uzoefu wako...' : 'Share your experience...'}
                placeholderTextColor={colors.textMuted}
                value={reviewComment}
                onChangeText={setReviewComment}
              />
              <View style={styles.reviewActionRow}>
                <Button
                  title={language === 'sw' ? 'Ghairi' : 'Cancel'}
                  variant="outline"
                  onPress={() => setReviewOrder(null)}
                  style={{ flex: 1, marginRight: Spacing.sm }}
                />
                <Button
                  title={language === 'sw' ? 'Tuma' : 'Submit'}
                  variant="primary"
                  onPress={submitReview}
                  loading={isActionLoading}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}
