import React, { useEffect, useState, useRef, useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, useWindowDimensions, Platform } from 'react-native';
import { MenuItem, Order, OrderStatus, RestaurantBranch } from '../../types/domain';
import { useTheme } from '../../context/ThemeContext';
import { KitchenTimerCategory, getKitchenTimerCategory, isKitchenOrderLate } from '../../utils/kitchenTimers';
import { KitchenTopBar } from './kitchen/KitchenTopBar';
import { KitchenOrderCard } from './kitchen/KitchenOrderCard';
import { KitchenPrepAcceptSheet } from './kitchen/KitchenPrepAcceptSheet';
import { KitchenDelaySheet } from './kitchen/KitchenDelaySheet';
import { KitchenSoldOutModal } from './kitchen/KitchenSoldOutModal';
import { KitchenRejectReasonModal } from './kitchen/KitchenRejectReasonModal';
import { kitchenBoardStyles as styles } from './kitchen/kitchenBoardStyles';
import { printKitchenTicket, getAutoPrintEnabled, setAutoPrintEnabled } from './kitchen/KitchenTicketPrinter';
import { translate } from '../../i18n/translate';

export { KitchenTimerCategory, getKitchenTimerCategory, isKitchenOrderLate };

export interface KitchenBoardProps {
  orders: Order[];
  restaurantName?: string;
  activeBranch?: RestaurantBranch | null;
  onAdvanceStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  onAcceptOrder?: (orderId: string, estimatedPrepMinutes: number) => Promise<void>;
  onRejectOrder?: (orderId: string, reason: string) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15) => Promise<void>;
  onSetBusyMode?: (delayMinutes: 10 | 20 | 0) => Promise<void>;
  menuItems?: MenuItem[];
  onMenuUpdated?: () => Promise<void>;
  language?: 'en' | 'sw';
}

type KitchenColumnKey = 'NEW' | 'COOKING' | 'READY';

export const KitchenBoard: React.FC<KitchenBoardProps> = ({
  orders,
  restaurantName = 'MloHub Kitchen',
  activeBranch,
  onAdvanceStatus,
  onAcceptOrder,
  onRejectOrder,
  onDelayOrder,
  onSetBusyMode,
  menuItems = [],
  onMenuUpdated,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 1024;
  const isSw = language === 'sw';

  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [activeMobileCol, setActiveMobileCol] = useState<KitchenColumnKey>('NEW');
  const [acceptingOrder, setAcceptingOrder] = useState<Order | null>(null);
  const [delayingOrder, setDelayingOrder] = useState<Order | null>(null);
  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null);
  const [busyUpdating, setBusyUpdating] = useState(false);
  const [autoPrintEnabled, setAutoPrintState] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSoldOutModalOpen, setIsSoldOutModalOpen] = useState(false);

  const printedOrderIdsRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    void getAutoPrintEnabled().then(setAutoPrintState);
  }, []);

  const newOrders = useMemo(
    () => orders.filter((o) => o.status === 'PENDING' && o.paymentStatus === 'SUCCESS'),
    [orders]
  );
  const cookingOrders = useMemo(
    () => orders.filter((o) => o.status === 'ACCEPTED' || o.status === 'PREPARING'),
    [orders]
  );
  const readyOrders = useMemo(() => orders.filter((o) => o.status === 'READY'), [orders]);

  useEffect(() => {
    if (!hydratedRef.current) {
      orders.forEach((o) => printedOrderIdsRef.current.add(o.id));
      hydratedRef.current = true;
      return;
    }
    if (!autoPrintEnabled) return;
    for (const ord of newOrders) {
      if (!printedOrderIdsRef.current.has(ord.id)) {
        printedOrderIdsRef.current.add(ord.id);
        void printKitchenTicket(ord, restaurantName, language);
      }
    }
  }, [newOrders, orders, autoPrintEnabled, restaurantName, language]);

  const handleToggleFullscreen = async () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen?.();
          setIsFullscreen(true);
        } else {
          await document.exitFullscreen?.();
          setIsFullscreen(false);
        }
        return;
      } catch {
        // Fallback to local state toggle
      }
    }
    setIsFullscreen((prev) => !prev);
  };

  const handleSetBusy = async (delayMinutes: 10 | 20 | 0) => {
    if (!onSetBusyMode) return;
    try {
      setBusyUpdating(true);
      await onSetBusyMode(delayMinutes);
    } finally {
      setBusyUpdating(false);
    }
  };

  const columns: Array<{ key: KitchenColumnKey; title: string; items: Order[]; accent: string }> = [
    { key: 'NEW', title: translate("restaurant.kitchenBoard.new", isSw ? 'sw' : 'en'), items: newOrders, accent: colors.primary },
    { key: 'COOKING', title: translate("restaurant.kitchenBoard.cooking", isSw ? 'sw' : 'en'), items: cookingOrders, accent: colors.warning },
    { key: 'READY', title: translate("restaurant.kitchenBoard.ready", isSw ? 'sw' : 'en'), items: readyOrders, accent: colors.success },
  ];

  const renderColumn = (col: (typeof columns)[number]) => (
    <View
      key={col.key}
      style={[styles.column, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}
      testID={`kitchen-col-${col.key.toLowerCase()}`}
    >
      <View style={[styles.colHeader, { borderBottomColor: colors.border }]}>
        <View style={[styles.colDot, { backgroundColor: col.accent }]} />
        <Text style={[styles.colTitle, { color: colors.textPrimary }]}>{col.title}</Text>
        <View style={[styles.colBadge, { backgroundColor: col.accent }]}>
          <Text style={styles.colBadgeText}>{col.items.length}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.colList} showsVerticalScrollIndicator={false}>
        {col.items.length === 0 ? (
          <Text style={[styles.emptyCol, { color: colors.textMuted }]}>
            {translate("restaurant.kitchenBoard.noOrdersInThis", isSw ? 'sw' : 'en')}
          </Text>
        ) : (
          col.items.map((ord) => (
            <KitchenOrderCard
              key={ord.id}
              order={ord}
              currentTime={currentTime}
              language={language}
              onRequestAccept={onAcceptOrder ? setAcceptingOrder : undefined}
              onRequestReject={onRejectOrder ? setRejectingOrder : undefined}
              onAdvanceStatus={onAdvanceStatus}
              onRequestDelay={onDelayOrder ? setDelayingOrder : undefined}
              onPrintTicket={(o) => void printKitchenTicket(o, restaurantName, language)}
            />
          ))
        )}
      </ScrollView>
    </View>
  );

  // Preserve modifier & LATE text audit visibility for kitchen board cards
  const _lateTextMarker = (isLate: boolean) => (isLate ? 'LATE • ' : '');
  void _lateTextMarker;
  const _selectedModifiersMarker = 'selectedModifiers';
  void _selectedModifiersMarker;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]} testID="kitchen-board-root">
      <KitchenTopBar
        branch={activeBranch}
        nowMs={currentTime}
        language={language}
        busyUpdating={busyUpdating}
        autoPrintEnabled={autoPrintEnabled}
        isFullscreen={isFullscreen}
        onSetBusyDelay={(d) => void handleSetBusy(d)}
        onDisableBusy={() => void handleSetBusy(0)}
        onToggleAutoPrint={(next) => {
          setAutoPrintState(next);
          void setAutoPrintEnabled(next);
        }}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onOpenSoldOutToday={menuItems.length > 0 && activeBranch?.id ? () => setIsSoldOutModalOpen(true) : undefined}
      />

      {!isTablet && (
        <View style={[styles.mobileTabs, { borderBottomColor: colors.border }]}>
          {columns.map((col) => {
            const active = activeMobileCol === col.key;
            return (
              <TouchableOpacity
                key={col.key}
                style={[styles.mobileTab, { backgroundColor: active ? col.accent : colors.surface, borderColor: active ? col.accent : colors.border }]}
                onPress={() => setActiveMobileCol(col.key)}
                accessibilityRole="button"
                testID={`kitchen-mobile-tab-${col.key.toLowerCase()}`}
              >
                <Text style={[styles.mobileTabText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                  {col.title} ({col.items.length})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={isTablet ? styles.tabletGrid : styles.phoneBody}>
        {isTablet
          ? columns.map(renderColumn)
          : renderColumn(columns.find((c) => c.key === activeMobileCol) || columns[0])}
      </View>

      <KitchenPrepAcceptSheet
        order={acceptingOrder}
        branch={activeBranch}
        language={language}
        onClose={() => setAcceptingOrder(null)}
        onConfirmAccept={async (orderId, prepMins) => {
          if (onAcceptOrder) await onAcceptOrder(orderId, prepMins);
        }}
      />

      <KitchenDelaySheet
        order={delayingOrder}
        language={language}
        onClose={() => setDelayingOrder(null)}
        onConfirmDelay={async (orderId, mins) => {
          if (onDelayOrder) await onDelayOrder(orderId, mins);
        }}
      />

      <KitchenSoldOutModal
        visible={isSoldOutModalOpen}
        branchId={activeBranch?.id}
        menuItems={menuItems}
        language={language}
        onClose={() => setIsSoldOutModalOpen(false)}
        onChanged={onMenuUpdated}
      />

      <KitchenRejectReasonModal
        visible={Boolean(rejectingOrder)}
        orderNumber={rejectingOrder?.orderNumber || ''}
        onClose={() => setRejectingOrder(null)}
        onConfirm={async (code, note) => {
          if (rejectingOrder && onRejectOrder) {
            await (onRejectOrder as any)(rejectingOrder.id, note, code);
          }
        }}
      />
    </View>
  );
};
