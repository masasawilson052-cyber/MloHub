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

export interface IncomingOrderCardProps {
  order: Order;
  isPending?: boolean;
  errorMessage?: string;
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
  order, isPending = false, errorMessage, orderIssues, setOrderIssues, expandedDetailIds, setExpandedDetailIds,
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
                  {order.status === 'PENDING' && order.paymentStatus === 'SUCCESS' && order.acceptByAt ? (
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
                      ) : (
                        <Badge label="PAYMENT PENDING" variant="warning" size="sm" />
                      )
                    ) : (
                      <>
                        {getStatusBadge(order.status)}
                        <Badge
                          label={order.paymentStatus === 'SUCCESS' ? 'Paid' : order.paymentStatus}
                          variant={order.paymentStatus === 'SUCCESS' ? 'success' : 'neutral'}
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
                        <Text style={styles.itemQty}>{item.quantity}{translate("ui.lit.k349")}</Text>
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
                        <Text style={{ paddingLeft: 28, fontSize: Typography.caption.fontSize, fontStyle: 'italic', color: colors.textMuted, marginTop: 2 }}>{translate("ui.lit.k198")}{' '}{item.specialNotes}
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

              {/* Bill & Actions */}
              <View style={styles.orderFooter}>
                <View>
                  <Text style={styles.totalLabel}>{translate('portal.orders.restaurantEarnings', language)}</Text>
                  <Text style={styles.totalVal}>{formatTzs((order.subtotalTzs ?? order.totalTzs) + (order.fulfillmentType === 'Delivery' ? (order.deliveryFeeTzs || 0) : 0))}</Text>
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
                  {expandedDetailIds[order.id] ? (
                    <View style={{ marginTop: 4, gap: 2 }}>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                        {translate('portal.orders.customerTotal', language)}: {formatTzs(order.totalTzs)}
                      </Text>
                      {order.fulfillmentType === 'Delivery' && typeof order.deliveryFeeTzs === 'number' && order.deliveryFeeTzs > 0 ? (
                        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                          {translate("restaurant.earningsTransactions.deliveryFeePaidTo", language)}: {formatTzs(order.deliveryFeeTzs)}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {errorMessage ? (
                  <View style={styles.unpaidWarningBox}>
                    <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
                    <Text style={[styles.unpaidWarningText, { color: colors.danger }]}>
                      {errorMessage}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.actionsRow}>
                  {order.status === 'PENDING' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    <>
                      {order.paymentStatus === 'SUCCESS' ? (
                        <>
                          <TouchableOpacity
                            style={[styles.rejectBtn, isPending && { opacity: 0.55 }]}
                            disabled={isPending}
                            onPress={() => {
                              onOpenOrder?.(order.id);
                              setRejectionReason('Sold out');
                              setCustomReason('');
                              setRejectingOrder(order);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={translate("restaurant.incomingOrders.reject", language)}
                          >
                            <Text style={styles.rejectBtnText}>
                              {translate("restaurant.incomingOrders.reject2", language)}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.acceptBtn, isPending && { opacity: 0.55 }]}
                            disabled={isPending}
                            onPress={() => { setAcceptingOrder(order); setPrepMinutes(20); setIsCustomPrep(false); setCustomPrepMinutesText(''); }}
                            accessibilityRole="button"
                            accessibilityLabel={translate("restaurant.incomingOrders.acceptSetPrepTime", language)}
                          >
                            <Text style={styles.acceptBtnText}>
                              {isPending
                                ? translate("portal.orders.sending", language)
                                : translate("restaurant.incomingOrders.acceptOrder", language)}
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <View style={styles.unpaidWarningBox}>
                          <Ionicons name="time-outline" size={14} color={colors.warning} />
                          <Text style={styles.unpaidWarningText}>
                            {translate("restaurant.incomingOrders.waitingForCustomerPayment", language)}
                          </Text>
                        </View>
                      )}
                    </>
                  )}

                  {order.status === 'ACCEPTED' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER' || userRole === 'CHEF') && (
                    <TouchableOpacity
                      style={[styles.actionTransitionBtn, isPending && { opacity: 0.55 }]}
                      disabled={isPending}
                      onPress={() => onUpdateStatus(order.id, 'PREPARING')}
                    >
                      <Ionicons name="flame" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>
                        {isPending ? translate("portal.orders.sending", language) : translate("ui.lit.k280")}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {order.status === 'PREPARING' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER' || userRole === 'CHEF') && (
                    <TouchableOpacity
                      style={[styles.actionTransitionBtn, { backgroundColor: colors.success }, isPending && { opacity: 0.55 }]}
                      disabled={isPending}
                      onPress={() => onUpdateStatus(order.id, 'READY')}
                    >
                      <Ionicons name="bag-check" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>
                        {isPending ? translate("portal.orders.sending", language) : translate("ui.lit.k172")}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {order.status === 'READY' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    order.fulfillmentType === 'Delivery' ? (
                      <TouchableOpacity
                        style={[styles.actionTransitionBtn, { backgroundColor: colors.info }]}
                        onPress={() => onUpdateStatus(order.id, 'OUT_FOR_DELIVERY')}
                        accessibilityRole="button"
                        accessibilityLabel="Dispatch Order"
                      >
                        <Ionicons name="bicycle" size={16} color={colors.white} />
                        <Text style={styles.actionTransitionText}>{translate("ui.lit.k095")}</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.actionTransitionBtn, { backgroundColor: colors.primaryDark }]}
                        onPress={() => onUpdateStatus(order.id, 'COMPLETED')}
                        accessibilityRole="button"
                        accessibilityLabel="Hand to Customer"
                      >
                        <Ionicons name="checkmark-done" size={16} color={colors.white} />
                        <Text style={styles.actionTransitionText}>{translate("ui.lit.k131")}</Text>
                      </TouchableOpacity>
                    )
                  )}

                  {order.status === 'OUT_FOR_DELIVERY' && (!userRole || userRole === 'OWNER' || userRole === 'MANAGER') && (
                    <TouchableOpacity
                      style={[styles.actionTransitionBtn, { backgroundColor: colors.primaryDark }]}
                      onPress={() => onUpdateStatus(order.id, 'COMPLETED')}
                      accessibilityRole="button"
                      accessibilityLabel="Delivered / Complete"
                    >
                      <Ionicons name="checkmark-done" size={16} color={colors.white} />
                      <Text style={styles.actionTransitionText}>{translate("ui.lit.k081")}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
);
