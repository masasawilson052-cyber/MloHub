import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import {
  AssignedDeliveryOrder,
  DeliveryRepository,
} from '../../../repositories/delivery.repository';
import {
  buildGoogleMapsDirectionsUrl,
  canSubmitUnverifiedFallback,
  resolveDeliveryCardPhase,
} from '../../../lib/deliveryScreenLogic';
import { openInAppBrowser } from '../../../lib/inAppBrowser';
import { formatTzs } from '../../../utils/format';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';

export const DeliveriesScreen: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<AssignedDeliveryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [enteringCodeId, setEnteringCodeId] = useState<string | null>(null);
  const [fallbackOrderId, setFallbackOrderId] = useState<string | null>(null);
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [photoInputs, setPhotoInputs] = useState<Record<string, string>>({});

  const loadOrders = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await DeliveryRepository.listAssignedOrders();
      setOrders(rows);
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('portal.delivery.loadError') });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleMarkArrived = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const arrivedAt = await DeliveryRepository.markArrived(orderId);
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === orderId ? { ...o, deliveryArrivedAt: arrivedAt || new Date().toISOString() } : o
        )
      );
      showToast({ type: 'success', message: t('portal.delivery.arrivedSent') });
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('portal.delivery.actionFailed') });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitCode = async (order: AssignedDeliveryOrder) => {
    const code = (codeInputs[order.orderId] || '').trim();
    if (order.requiresHandoffCode && code.length !== 4) {
      showToast({ type: 'error', message: t('portal.delivery.enterFourDigits') });
      return;
    }
    setBusyOrderId(order.orderId);
    try {
      const res = await DeliveryRepository.completeDelivery({
        orderId: order.orderId,
        code: order.requiresHandoffCode ? code : undefined,
        cashCollectedTzs: order.amountToCollectTzs > 0 ? order.amountToCollectTzs : undefined,
      });
      if (!res.success) {
        if (res.locked) {
          setOrders((prev) =>
            prev.map((o) => (o.orderId === order.orderId ? { ...o, handoffLocked: true } : o))
          );
          showToast({ type: 'error', message: t('portal.delivery.codeLockedMsg') });
        } else {
          showToast({
            type: 'error',
            message: t('portal.delivery.wrongCodeMsg', { remaining: res.attemptsRemaining ?? 0 }),
          });
        }
        return;
      }
      showToast({ type: 'success', message: t('portal.delivery.completedSuccess') });
      setEnteringCodeId(null);
      await loadOrders(true);
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('portal.delivery.actionFailed') });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitUnverified = async (order: AssignedDeliveryOrder) => {
    const photoUrl = (photoInputs[order.orderId] || '').trim();
    const note = (noteInputs[order.orderId] || '').trim();
    if (!canSubmitUnverifiedFallback({ photoUrl, note })) {
      showToast({ type: 'error', message: t('portal.delivery.fallbackRequired') });
      return;
    }
    setBusyOrderId(order.orderId);
    try {
      const res = await DeliveryRepository.completeDelivery({
        orderId: order.orderId,
        unverifiedPhotoUrl: photoUrl,
        unverifiedNote: note,
        cashCollectedTzs: order.amountToCollectTzs > 0 ? order.amountToCollectTzs : undefined,
      });
      if (res.success) {
        showToast({ type: 'info', message: t('portal.delivery.unverifiedCompleted') });
        setFallbackOrderId(null);
        await loadOrders(true);
      }
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('portal.delivery.actionFailed') });
    } finally {
      setBusyOrderId(null);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadOrders(true)} />
      }
    >
      <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
        {t('portal.delivery.screenTitle')}
      </Text>

      {orders.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="bicycle-outline" size={40} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
            {t('portal.delivery.emptyTitle')}
          </Text>
          <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
            {t('portal.delivery.emptySub')}
          </Text>
        </View>
      ) : (
        orders.map((order) => {
          const isBusy = busyOrderId === order.orderId;
          const phase = resolveDeliveryCardPhase({
            order,
            isEnteringCode: enteringCodeId === order.orderId,
            isUnverifiedFallback: fallbackOrderId === order.orderId,
          });
          return (
            <View
              key={order.orderId}
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <View style={styles.cardHeader}>
                <Text style={[styles.orderNum, { color: colors.textPrimary }]}>
                  #{order.orderNumber}
                </Text>
                <Text style={[styles.itemsBadge, { color: colors.primary }]}>
                  {t('portal.delivery.itemsCount', { count: order.itemsCount })}
                </Text>
              </View>

              <Text style={[styles.customerName, { color: colors.textPrimary }]}>
                {order.customerFirstName}
              </Text>
              {order.deliveryAddress ? (
                <Text style={[styles.addressText, { color: colors.textSecondary }]}>
                  {order.deliveryAddress}
                </Text>
              ) : null}
              {order.landmark ? (
                <Text style={[styles.landmarkText, { color: colors.textPrimary }]}>
                  {t('portal.delivery.landmarkPrefix')}: {order.landmark}
                </Text>
              ) : null}

              {order.amountToCollectTzs > 0 && (
                <View style={[styles.cashBanner, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
                  <Ionicons name="cash-outline" size={20} color={colors.warning} />
                  <Text style={[styles.cashText, { color: colors.textPrimary }]}>
                    {t('portal.delivery.collectCash', { amount: formatTzs(order.amountToCollectTzs) })}
                  </Text>
                </View>
              )}

              <View style={styles.rowButtons}>
                {order.customerPhoneMasked ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={[styles.largeBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => void Linking.openURL(`tel:${order.customerPhoneMasked}`)}
                  >
                    <Ionicons name="call-outline" size={20} color={colors.primary} />
                    <Text style={[styles.largeBtnText, { color: colors.textPrimary }]}>
                      {t('portal.delivery.callCustomer')} ({order.customerPhoneMasked})
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.largeBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
                  onPress={() =>
                    void openInAppBrowser(
                      buildGoogleMapsDirectionsUrl({
                        lat: order.deliveryLat,
                        lng: order.deliveryLng,
                        address: order.deliveryAddress,
                      })
                    )
                  }
                >
                  <Ionicons name="navigate-outline" size={20} color={colors.primary} />
                  <Text style={[styles.largeBtnText, { color: colors.textPrimary }]}>
                    {t('portal.delivery.directions')}
                  </Text>
                </TouchableOpacity>
              </View>

              {phase === 'EN_ROUTE' && (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={isBusy}
                  style={[styles.primaryLargeBtn, { backgroundColor: colors.info }]}
                  onPress={() => void handleMarkArrived(order.orderId)}
                >
                  <Ionicons name="location-outline" size={22} color={colors.onPrimary} />
                  <Text style={[styles.primaryLargeText, { color: colors.onPrimary }]}>
                    {t('portal.delivery.arrivedBtn')}
                  </Text>
                </TouchableOpacity>
              )}

              {(phase === 'EN_ROUTE' || phase === 'ARRIVED') && (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={isBusy}
                  style={[styles.primaryLargeBtn, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    if (order.requiresHandoffCode) {
                      setEnteringCodeId(order.orderId);
                    } else {
                      void handleSubmitCode(order);
                    }
                  }}
                >
                  <Ionicons name="checkmark-circle-outline" size={22} color={colors.onPrimary} />
                  <Text style={[styles.primaryLargeText, { color: colors.onPrimary }]}>
                    {order.requiresHandoffCode
                      ? t('portal.delivery.enterCodeBtn')
                      : t('portal.delivery.completeBtn')}
                  </Text>
                </TouchableOpacity>
              )}

              {phase === 'ENTER_CODE' && (
                <View style={styles.codeBox}>
                  <TextInput
                    style={[styles.codeInput, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                    value={codeInputs[order.orderId] || ''}
                    onChangeText={(v) => setCodeInputs((p) => ({ ...p, [order.orderId]: v.replace(/\D/g, '').slice(0, 4) }))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="1234"
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={isBusy}
                    style={[styles.primaryLargeBtn, { backgroundColor: colors.success }]}
                    onPress={() => void handleSubmitCode(order)}
                  >
                    <Text style={[styles.primaryLargeText, { color: colors.onPrimary }]}>
                      {t('portal.delivery.verifyAndComplete')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setFallbackOrderId(order.orderId)}
                  >
                    <Text style={[styles.linkText, { color: colors.textSecondary }]}>
                      {t('portal.delivery.cantGetCode')}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {phase === 'LOCKED' && (
                <View style={[styles.cashBanner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
                  <Ionicons name="lock-closed-outline" size={20} color={colors.danger} />
                  <Text style={[styles.cashText, { color: colors.danger }]}>
                    {t('portal.delivery.codeLockedMsg')}
                  </Text>
                </View>
              )}

              {phase === 'UNVERIFIED_FALLBACK' && (
                <View style={styles.codeBox}>
                  <TextInput
                    style={[styles.noteInput, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                    value={photoInputs[order.orderId] || ''}
                    onChangeText={(v) => setPhotoInputs((p) => ({ ...p, [order.orderId]: v }))}
                    placeholder={t('portal.delivery.photoPlaceholder')}
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                  <TextInput
                    style={[styles.noteInput, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                    value={noteInputs[order.orderId] || ''}
                    onChangeText={(v) => setNoteInputs((p) => ({ ...p, [order.orderId]: v }))}
                    placeholder={t('portal.delivery.notePlaceholder')}
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={isBusy}
                    style={[styles.primaryLargeBtn, { backgroundColor: colors.warning }]}
                    onPress={() => void handleSubmitUnverified(order)}
                  >
                    <Text style={[styles.primaryLargeText, { color: colors.onPrimary }]}>
                      {t('portal.delivery.submitUnverified')}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 40 },
  headerTitle: { ...Typography.title, fontWeight: '700' },
  emptyCard: { padding: Spacing.xl, borderRadius: 16, borderWidth: 1, alignItems: 'center', gap: 8 },
  emptyTitle: { ...Typography.body, fontWeight: '700' },
  emptySub: { ...Typography.bodySmall, textAlign: 'center' },
  card: { padding: Spacing.md, borderRadius: 16, borderWidth: 1, gap: 10 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { ...Typography.body, fontWeight: '700' },
  itemsBadge: { ...Typography.bodySmall, fontWeight: '700' },
  customerName: { ...Typography.heading3, fontWeight: '700' },
  addressText: { ...Typography.bodySmall },
  landmarkText: { ...Typography.bodySmall, fontWeight: '600' },
  cashBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, borderWidth: 1 },
  cashText: { ...Typography.bodySmall, fontWeight: '700', flex: 1 },
  rowButtons: { gap: 8 },
  largeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12, paddingHorizontal: 14 },
  largeBtnText: { ...Typography.bodySmall, fontWeight: '700' },
  primaryLargeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 54, borderRadius: 12, paddingHorizontal: 16 },
  primaryLargeText: { ...Typography.body, fontWeight: '700' },
  codeBox: { gap: 10, marginTop: 4 },
  codeInput: { borderWidth: 1, borderRadius: 12, padding: 14, textAlign: 'center', ...Typography.title, fontWeight: '700', letterSpacing: 6 },
  noteInput: { borderWidth: 1, borderRadius: 10, padding: 12, ...Typography.bodySmall },
  linkText: { ...Typography.bodySmall, textAlign: 'center', textDecorationLine: 'underline', paddingVertical: 6 },
});
