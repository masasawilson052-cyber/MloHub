import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { RestaurantRole } from '../../../types/auth';
import { Order, OrderStatus } from '../../../types/domain';
import { IncomingOrdersPanel } from '../IncomingOrdersPanel';
import { KitchenBoard } from '../KitchenBoard';
import { OrderHistoryModal } from '../orders/OrderHistoryModal';

export type OrdersSubView = 'incoming' | 'cooking' | 'kitchen' | 'history';

export interface PortalOrdersWorkspaceProps {
  initialSubView?: OrdersSubView;
  orders: Order[];
  restaurantId: string;
  restaurantName: string;
  branchId?: string;
  activeBranch?: any;
  menuItems: any[];
  pendingOrderIds: Record<string, boolean>;
  failedOrderErrors: Record<string, string>;
  userRole: RestaurantRole;
  language: 'en' | 'sw';
  onAcceptOrder: (orderId: string, estimatedPrepMinutes: number) => Promise<void>;
  onRejectOrder: (orderId: string, reason: string) => Promise<void>;
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void>;
  onOpenOrder?: (orderId: string) => void;
  onSetBusyMode: (delayMinutes: 0 | 10 | 20) => Promise<void>;
  onMenuUpdated: () => Promise<void>;
}

export const PortalOrdersWorkspace: React.FC<PortalOrdersWorkspaceProps> = ({
  initialSubView = 'incoming',
  orders,
  restaurantId,
  restaurantName,
  branchId,
  activeBranch,
  menuItems,
  pendingOrderIds,
  failedOrderErrors,
  userRole,
  language,
  onAcceptOrder,
  onRejectOrder,
  onUpdateStatus,
  onDelayOrder,
  onOpenOrder,
  onSetBusyMode,
  onMenuUpdated,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [subView, setSubView] = useState<OrdersSubView>(initialSubView);
  const [historyVisible, setHistoryVisible] = useState(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const incomingOrders = orders.filter((o) => o.status === 'PENDING');
  const cookingOrders = orders.filter((o) =>
    o.status === 'ACCEPTED' || o.status === 'PREPARING' || o.status === 'READY' || o.status === 'OUT_FOR_DELIVERY'
  );

  const canSeeKitchen = userRole === 'OWNER' || userRole === 'MANAGER' || userRole === 'CHEF';

  const tabs: { id: OrdersSubView; labelKey: string; icon: keyof typeof Ionicons.glyphMap; count?: number }[] = [
    { id: 'incoming', labelKey: 'portal.orders.subIncoming', icon: 'notifications-outline', count: incomingOrders.length },
    { id: 'cooking', labelKey: 'portal.orders.subCooking', icon: 'restaurant-outline', count: cookingOrders.length },
    ...(canSeeKitchen ? [{ id: 'kitchen' as OrdersSubView, labelKey: 'portal.orders.subKitchen', icon: 'flame-outline' as const }] : []),
    { id: 'history', labelKey: 'portal.orders.subHistory', icon: 'time-outline' },
  ];

  const handleSelectTab = (id: OrdersSubView) => {
    if (id === 'history') {
      setHistoryVisible(true);
      return;
    }
    setSubView(id);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.subNavBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.subNavScroll}>
          {tabs.map((tab) => {
            const active = subView === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.subTab, active && { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}
                onPress={() => handleSelectTab(tab.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Ionicons name={tab.icon} size={16} color={active ? colors.primary : colors.textSecondary} />
                <Text style={[styles.subTabText, { color: active ? colors.primary : colors.textSecondary }]}>
                  {translate(tab.labelKey, language)}
                </Text>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <View style={[styles.countPill, { backgroundColor: active ? colors.primary : colors.surfaceInteractive }]}>
                    <Text style={[styles.countText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                      {tab.count}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {subView === 'kitchen' && canSeeKitchen ? (
        <KitchenBoard
          orders={orders}
          restaurantName={restaurantName}
          activeBranch={activeBranch}
          pendingOrderIds={pendingOrderIds}
          failedOrderErrors={failedOrderErrors}
          userRole={userRole}
          onAdvanceStatus={onUpdateStatus}
          onAcceptOrder={onAcceptOrder}
          onRejectOrder={onRejectOrder}
          onDelayOrder={onDelayOrder}
          onSetBusyMode={onSetBusyMode}
          menuItems={menuItems}
          onMenuUpdated={onMenuUpdated}
          language={language}
        />
      ) : (
        <IncomingOrdersPanel
          orders={subView === 'cooking' ? cookingOrders : orders}
          restaurantId={restaurantId}
          branchId={branchId}
          usualPrepMinutes={activeBranch?.usualPrepMinutes ?? activeBranch?.basePrepMinutes ?? 20}
          busyDelayMinutes={activeBranch?.busyDelayMinutes ?? 0}
          kitchenStaffCanAccept={activeBranch?.kitchenStaffCanAccept !== false}
          pendingOrderIds={pendingOrderIds}
          failedOrderErrors={failedOrderErrors}
          onAcceptOrder={onAcceptOrder}
          onRejectOrder={onRejectOrder}
          onUpdateStatus={onUpdateStatus}
          onDelayOrder={onDelayOrder}
          onOpenOrder={onOpenOrder}
          language={language}
          userRole={userRole}
        />
      )}

      <OrderHistoryModal
        visible={historyVisible}
        restaurantId={restaurantId}
        branchId={branchId}
        language={language}
        onClose={() => setHistoryVisible(false)}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    subNavBar: {
      width: '100%',
      borderBottomWidth: 1,
      paddingVertical: Spacing.xs,
    },
    subNavScroll: {
      paddingHorizontal: Spacing.md,
      gap: Spacing.xs,
      alignItems: 'center',
    },
    subTab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 40,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
    },
    subTabText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
    },
    countPill: {
      minWidth: 20,
      height: 20,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    countText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '800',
    },
  });
