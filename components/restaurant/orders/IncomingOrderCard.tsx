import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order, OrderStatus } from '../../../types/domain';
import { RestaurantRole } from '../../../types/auth';
import { Badge } from '../../ui/Badge';
import { OrderIssueResponseCard } from '../OrderIssueResponseCard';
import { OrderAcceptCountdown } from '../alerts/OrderAcceptCountdown';
import { OrderIssue } from '../../../repositories/orderIssues.repository';
import { supabase } from '../../../lib/supabase';
import { formatTzs } from '../../../utils/formatters';
import { formatDateTime } from '../../../utils/format';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { translate } from '../../../i18n/translate';
import { formatDropoffPreferenceLabel, formatUtensilsLabel } from '../../../utils/arrivalWindow';
import { OrderActionBar } from './OrderActionBar';
import { PortalWorkspaceRepository } from '../../../repositories/portalWorkspace.repository';
import { printKitchenTicketUnified } from '../../../utils/webBluetoothPrinter';

export interface IncomingOrderCardProps {
  order: Order;
  usualPrepMinutes?: number;
  busyDelayMinutes?: number;
  kitchenStaffCanAccept?: boolean;
  isPending?: boolean;
  errorMessage?: string;
  onAcceptOrder?: (orderId: string, prepMinutes: number) => Promise<void>;
  onDelayOrder?: (orderId: string, minutes: 5 | 10 | 15 | 30) => Promise<void>;
  orderIssues: Record<string, OrderIssue>;
  setOrderIssues: React.Dispatch<React.SetStateAction<Record<string, OrderIssue>>>;
  expandedDetailIds: Record<string, boolean>;
  setExpandedDetailIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  getStatusBadge: (status: OrderStatus) => React.ReactNode;
  onOpenOrder?: (orderId: string) => void;
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  setAcceptingOrder: (o: Order | null) => void;
  setPrepMinutes: (v: number) => void;
  setIsCustomPrep: (v: boolean) => void;
  setCustomPrepMinutesText: (v: string) => void;
  setRejectingOrder: (o: Order | null) => void;
  setRejectionReason: (v: string) => void;
  setCustomReason: (v: string) => void;
  userRole?: RestaurantRole;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: any;
}

export const IncomingOrderCard: React.FC<IncomingOrderCardProps> = ({
  order, usualPrepMinutes = 20, busyDelayMinutes = 0, kitchenStaffCanAccept = true,
  isPending = false, errorMessage, onAcceptOrder, onDelayOrder, orderIssues, setOrderIssues, expandedDetailIds, setExpandedDetailIds,
  getStatusBadge, onOpenOrder, onUpdateStatus, setAcceptingOrder, setPrepMinutes,
  setIsCustomPrep, setCustomPrepMinutesText, setRejectingOrder, setRejectionReason,
  setCustomReason, userRole, language, colors, styles,
}) => (
            <View key={order.id} style={styles.orderCard}>
              <View style={styles.orderCardHeader}>
                <View style={styles.orderMetaLeft}>
                  <Text style={styles.orderNumber}>#{order.orderNumber}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons
                      name={order.fulfillmentType === 'Delivery' ? 'bicycle-outline' : order.fulfillmentType === 'Takeaway' ? 'bag-handle-outline' : 'restaurant-outline'}
                      size={14}
                      color={colors.textSecondary}
                    />
                    <Text style={styles.orderFulfillment}>{order.fulfillmentType}</Text>
                  </View>
                  {order.status === 'PENDING' &&
                  (order.paymentStatus === 'SUCCESS' || order.paymentStatus === 'PENDING_CASH') &&
                  order.acceptByAt ? (
                    <View style={{ marginTop: 6 }}>
                      <OrderAcceptCountdown acceptByAt={order.acceptByAt} language={language} />
                    </View>
                  ) : null}
                </View>
                <View style={styles.orderMetaRight}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {order.status === 'PENDING' ? (
                      order.paymentStatus === 'SUCCESS' ? (
                        <Badge label="NEW • PAID" variant="success" size="sm" />
                      ) : order.paymentStatus === 'PENDING_CASH' ? (
                        <Badge label={translate('cash.portal.pendingCashBadge', language)} variant="info" size="sm" />
                      ) : (
                        <Badge label="PAYMENT PENDING" variant="warning" size="sm" />
                      )
                    ) : (
                      <>
                        {getStatusBadge(order.status)}
                        <Badge
                          label={
                            order.paymentStatus === 'SUCCESS'
                              ? 'Paid'
                              : order.paymentStatus === 'PENDING_CASH'
                                ? translate('cash.portal.pendingCashBadge', language)
                                : order.paymentStatus
                          }
                          variant={
                            order.paymentStatus === 'SUCCESS'
                              ? 'success'
                              : order.paymentStatus === 'PENDING_CASH'
                                ? 'info'
                                : 'neutral'
                          }
                          size="sm"
                        />
                      </>
                    )}
                  </View>
                  <Text style={styles.orderTime}>
                    {formatDateTime(order.createdAt, language)}
                  </Text>
                </View>
              </View>

              {/* Items Snapshot */}
              <View style={styles.itemsList}>
                {(order.items || []).map((item, idx) => {
                  const mods = Array.isArray((item as any).selectedModifiers)
                    ? (item as any).selectedModifiers
                    : Array.isArray((item as any).selected_modifiers)
                    ? (item as any).selected_modifiers
                    : [];
                  return (
                    <View key={item.id || idx} style={{ marginBottom: 4 }}>
                      <View style={styles.itemRow}>
                        <Text style={styles.itemQty}>{item.quantity}{translate("common.ui.x")}</Text>
                        <Text style={styles.itemName} numberOfLines={1}>
                          {item.itemNameSnapshot}
                        </Text>
                        <Text style={styles.itemPrice}>
                          {formatTzs(item.subtotal || item.priceSnapshot * item.quantity)}
                        </Text>
                      </View>
                      {mods.length > 0 && (
                        <View style={{ paddingLeft: 28, marginTop: 2, gap: 1 }}>
                          {mods.map((mod: any, mIdx: number) => {
                            const modLabel =
                              mod.option_name || mod.optionName || mod.name || '';
                            const modGroup =
                              mod.group_name || mod.groupName || '';
                            const delta = Number(mod.price_delta_tzs ?? mod.priceDeltaTzs ?? 0);
                            if (!modLabel) return null;
                            return (
                              <Text
                                key={mod.option_id || mod.optionId || mIdx}
                                style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}
                              >
                                + {modGroup ? `${modGroup}: ` : ''}{modLabel}
                                {delta > 0 ? ` (+${formatTzs(delta)})` : ''}
                              </Text>
                            );
                          })}
                        </View>
                      )}
                      {item.specialNotes ? (
                        <Text style={{ paddingLeft: 28, fontSize: Typography.caption.fontSize, fontStyle: 'italic', color: colors.textMuted, marginTop: 2 }}>{translate("common.ui.note")}{' '}{item.specialNotes}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {order.specialInstructions && (
                <View style={styles.notesBox}>
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.notesText}>{order.specialInstructions}</Text>
                </View>
              )}

              {order.dropoffPreference ? (
                <View style={styles.notesBox}>
                  <Ionicons name="walk-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.notesText}>{formatDropoffPreferenceLabel(order.dropoffPreference, language)}</Text>
                </View>
              ) : null}
              {order.wantsUtensils ? (
                <View style={styles.notesBox}>
                  <Ionicons name="restaurant-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.notesText}>{formatUtensilsLabel(order.wantsUtensils, language)}</Text>
                </View>
              ) : null}

              {/* Customer Reported Issue Card */}
              {orderIssues[order.id] ? (
                <OrderIssueResponseCard
                  issue={orderIssues[order.id]}
                  onResponded={async () => {
                    const { data } = await supabase
                      .from('order_issues')
                      .select('*')
                      .eq('order_id', order.id)
                      .maybeSingle();
                    if (data) {
                      setOrderIssues((prev) => ({ ...prev, [order.id]: data as OrderIssue }));
                    }
                  }}
                  language={language}
                />
              ) : null}

              {/* Bill & Actions (server-computed earnings breakdown only) */}
              <View style={styles.orderFooter}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <Text style={styles.totalLabel}>{translate('portal.earnings.youReceive', language)}</Text>
                  <Text style={styles.totalVal}>
                    {formatTzs(order.earningsBreakdown ? order.earningsBreakdown.youReceiveTzs : 0)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setExpandedDetailIds((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
                    accessibilityRole="button"
                    accessibilityLabel={translate('portal.orders.showDetails', language)}
                    style={{ marginTop: 4 }}
                  >
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.primary, fontWeight: '600' }}>
                      {expandedDetailIds[order.id] ? translate('portal.orders.hideDetails', language) : translate('portal.orders.showDetails', language)}
                    </Text>
                  </TouchableOpacity>
                  {expandedDetailIds[order.id] && order.earningsBreakdown ? (
                    <View style={{ marginTop: 6, gap: 3, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.divider }}>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                        {`${translate('portal.earnings.foodValue', language)}: ${formatTzs(order.earningsBreakdown.foodValueTzs)}`}
                      </Text>
                      {order.earningsBreakdown.deliveryFeeShareTzs > 0 ? (
                        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                          {`${translate('portal.earnings.deliveryShare', language)}: ${formatTzs(order.earningsBreakdown.deliveryFeeShareTzs)}`}
                        </Text>
                      ) : null}
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                        {`${translate('portal.earnings.commission', language)} (${order.earningsBreakdown.commissionReason}): -${formatTzs(order.earningsBreakdown.commissionTzs)}`}
                      </Text>
                      {order.earningsBreakdown.refundsTzs > 0 ? (
                        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger }}>
                          {`${translate('portal.earnings.refunds', language)}: -${formatTzs(order.earningsBreakdown.refundsTzs)}`}
                        </Text>
                      ) : null}
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary, fontWeight: '700' }}>
                        {`${translate('portal.earnings.youReceive', language)}: ${formatTzs(order.earningsBreakdown.youReceiveTzs)}`}
                      </Text>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted, marginTop: 2 }}>
                        {`${translate('portal.earnings.customerPaid', language)}: ${formatTzs(order.earningsBreakdown.customerTotalTzs)}`}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 }}>
                        <TouchableOpacity
                          onPress={() => {
                            void (async () => {
                              const nextCount = (order.printCount ?? 0) + 1;
                              await PortalWorkspaceRepository.incrementOrderPrintCount(order.id).catch(() => null);
                              await printKitchenTicketUnified(
                                {
                                  orderNumber: order.orderNumber,
                                  restaurantName: 'MloHub Kitchen',
                                  fulfillmentType: order.fulfillmentType,
                                  createdAtLabel: formatDateTime(order.createdAt, language),
                                  readyByLabel: order.estimatedReadyAt ? formatDateTime(order.estimatedReadyAt, language) : undefined,
                                  deliveryArea: order.fulfillmentType === 'Delivery' ? order.deliveryAddress : undefined,
                                  specialInstructions: order.specialInstructions,
                                  printCount: nextCount,
                                  items: (order.items || []).map((it) => ({
                                    name: it.itemNameSnapshot,
                                    quantity: it.quantity,
                                    modifiers: Array.isArray((it as any).selectedModifiers)
                                      ? (it as any).selectedModifiers
                                          .map((m: any) => m.option_name || m.optionName || m.name || '')
                                          .filter(Boolean)
                                      : [],
                                    notes: it.specialNotes,
                                  })),
                                },
                                { paperWidthMm: 80, language, printerMode: 'BROWSER' }
                              ).catch(() => null);
                            })();
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={translate('portal.printer.reprint', language)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: colors.border,
                          }}
                        >
                          <Ionicons name="print-outline" size={14} color={colors.primary} />
                          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.primary, fontWeight: '700' }}>
                            {translate('portal.printer.reprint', language)}
                          </Text>
                        </TouchableOpacity>
                        {(order.printCount ?? 0) > 0 ? (
                          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted }}>
                            {translate('portal.printer.printedCount', language, { count: order.printCount ?? 0 })}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>

                <OrderActionBar
                  order={order}
                  usualPrepMinutes={usualPrepMinutes}
                  busyDelayMinutes={busyDelayMinutes}
                  kitchenStaffCanAccept={kitchenStaffCanAccept}
                  userRole={userRole}
                  isPending={isPending}
                  errorMessage={errorMessage}
                  language={language}
                  onAcceptOrder={onAcceptOrder}
                  onRejectOrder={(o) => {
                    onOpenOrder?.(o.id);
                    setRejectionReason('Sold out');
                    setCustomReason('');
                    setRejectingOrder(o);
                  }}
                  onAdvanceStatus={onUpdateStatus}
                  onDelayOrder={onDelayOrder}
                />
              </View>
            </View>
);
