import { Typography } from '../../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView, ActivityIndicator, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import {
  AdminLiveOpsRepository,
  AdminOrderPiiDetail,
} from '../../../repositories/adminLiveOps.repository';
import { translate } from '../../../i18n/translate';
import { formatMoney, formatNumber } from '../../../utils/format';

interface Props {
  orderId: string | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onClose: () => void;
}

export const OrderPiiDetailModal: React.FC<Props> = ({
  orderId,
  language,
  colors,
  onClose,
}) => {
  const isSw = language === 'sw';
  const [detail, setDetail] = useState<AdminOrderPiiDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!orderId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    setErr('');
    AdminLiveOpsRepository.inspectOrderPii(orderId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((e: any) => {
        if (active) setErr(e?.message || 'Failed to load order.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  if (!orderId) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 14 }}>
        <View style={{ maxWidth: 540, width: '100%', maxHeight: '88%', alignSelf: 'center', backgroundColor: colors.card, borderRadius: Radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View>
              <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                {detail ? `#${detail.orderNumber}` : translate("admin.orderPiiDetail.orderDetails", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.info, fontWeight: '700' }}>
                {translate("admin.orderPiiDetail.piiViewLoggedTo", isSw ? 'sw' : 'en')}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={{ padding: 6 }}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
            {loading ? (
              <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
            ) : err ? (
              <Text style={{ color: colors.danger, fontSize: Typography.bodySmall.fontSize, fontWeight: '700' }}>{err}</Text>
            ) : detail ? (
              <>
                <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, padding: 12, gap: 4 }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                    {translate("admin.orderPiiDetail.customerAuditLogged", isSw ? 'sw' : 'en')}
                  </Text>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                    {detail.customerName || '—'}
                  </Text>
                  {detail.customerPhone ? (
                    <TouchableOpacity onPress={() => void Linking.openURL(`tel:${detail.customerPhone}`)}>
                      <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.primary }}>
                         {detail.customerPhone}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {detail.deliveryAddress ? (
                    <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
                       {detail.deliveryAddress}
                    </Text>
                  ) : null}
                </View>

                <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, padding: 12, gap: 4 }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                    {translate("admin.orderPiiDetail.restaurantStatus", isSw ? 'sw' : 'en')}
                  </Text>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                    {detail.restaurantName} {detail.branchName ? `• ${detail.branchName}` : ''}
                  </Text>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
                    {detail.status} • {detail.paymentStatus} • {detail.diningOption}
                  </Text>
                  {detail.branchContactPhone ? (
                    <TouchableOpacity onPress={() => void Linking.openURL(`tel:${detail.branchContactPhone}`)}>
                      <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.primary }}>
                         {detail.branchContactPhone}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {detail.cancellationReason ? (
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '600' }}>
                      {detail.cancellationSource}: {detail.cancellationReason}
                    </Text>
                  ) : null}
                </View>

                <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, padding: 12, gap: 6 }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                    {translate("admin.orderPiiDetail.items", isSw ? 'sw' : 'en')}{' '}{translate("admin.ui.tzs")}{' '}{formatNumber(detail.totalTzs)})
                  </Text>
                  {detail.items.map((it) => (
                    <View key={it.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, flex: 1 }}>
                        {it.quantity}{translate("common.ui.x")}{' '}{it.name}
                      </Text>
                      <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>{formatMoney(it.totalPriceTzs)}
                      </Text>
                    </View>
                  ))}
                </View>

                {detail.issues.length > 0 && (
                  <View style={{ backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 12, gap: 4 }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
                      {translate("admin.orderPiiDetail.orderIssues", isSw ? 'sw' : 'en')}
                    </Text>
                    {detail.issues.map((iss) => (
                      <Text key={iss.id} style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary }}>
                        • [{iss.status}] {iss.issueType}: {iss.description}
                      </Text>
                    ))}
                  </View>
                )}

                {detail.refunds.length > 0 && (
                  <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.md, padding: 12, gap: 4 }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.warning }}>
                      {translate("admin.orderPiiDetail.refunds", isSw ? 'sw' : 'en')}
                    </Text>
                    {detail.refunds.map((rr) => (
                      <Text key={rr.id} style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary }}>
                        • [{rr.status}{translate("admin.ui.tzs2")}{' '}{formatNumber(rr.requestedAmountTzs)} ({rr.reasonCode})
                      </Text>
                    ))}
                  </View>
                )}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
