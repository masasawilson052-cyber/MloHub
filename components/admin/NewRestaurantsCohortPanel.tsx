import { Typography } from '../../theme/typography';
import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { AdminNewRestaurantCohortRow } from '../../types/domain';
import { GrowthRepository } from '../../repositories/growth.repository';
import { translate } from '../../i18n/translate';

interface Props {
  language?: 'en' | 'sw';
  onSelectRestaurantId?: (restaurantId: string) => void;
}

export const NewRestaurantsCohortPanel: React.FC<Props> = ({
  language = 'en',
  onSelectRestaurantId,
}) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';
  const [rows, setRows] = useState<AdminNewRestaurantCohortRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [outreachOnly, setOutreachOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await GrowthRepository.getAdminNewRestaurantsCohort(35);
      setRows(data);
    } catch (err: any) {
      setError(err?.message || (translate("admin.newRestaurantsCohort.failedToLoadNew", isSw ? 'sw' : 'en')));
    } finally {
      setLoading(false);
    }
  }, [isSw]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = outreachOnly ? rows.filter((r) => r.needsOutreach) : rows;
  const outreachCount = rows.filter((r) => r.needsOutreach).length;

  return (
    <View style={{ flex: 1, gap: 12, paddingHorizontal: 16, paddingBottom: 24 }}>
      {/* Header Controls */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
            {translate("admin.newRestaurantsCohort.newRestaurantsCohort30", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
            {translate("admin.newRestaurantsCohort.trackDaysSinceLaunch", isSw ? 'sw' : 'en')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={{
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: Radii.full,
              borderWidth: 1,
              borderColor: outreachOnly ? colors.danger : colors.border,
              backgroundColor: outreachOnly ? colors.dangerSoft : colors.card,
            }}
            onPress={() => setOutreachOnly((v) => !v)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: outreachOnly ? colors.danger : colors.textPrimary }}>
              {translate("admin.newRestaurantsCohort.needsCall", isSw ? 'sw' : 'en', { v0: outreachCount })}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: Radii.full,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
            onPress={() => void load()}
          >
            <Ionicons name="refresh" size={14} color={colors.textPrimary} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
              {translate("admin.newRestaurantsCohort.refresh", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {!!error && (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 10 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{error}</Text>
        </View>
      )}

      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : visibleRows.length === 0 ? (
        <View style={{ backgroundColor: colors.card, borderRadius: Radii.md, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name="sparkles-outline" size={32} color={colors.textMuted} />
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary, marginTop: 8 }}>
            {translate("admin.newRestaurantsCohort.noNewRestaurantsIn", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View style={{ minWidth: 780, backgroundColor: colors.card, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
            {/* Table Header */}
            <View style={{ flexDirection: 'row', backgroundColor: colors.surface, paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={{ width: 210, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.restaurantOwner", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 95, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.daysLive", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 75, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.orders", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 95, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.rating", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 85, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.missed", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 90, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.tasks", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={{ width: 130, fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textSecondary }}>
                {translate("admin.newRestaurantsCohort.outreach", isSw ? 'sw' : 'en')}
              </Text>
            </View>

            {/* Cohort Rows */}
            {visibleRows.map((row) => (
              <View
                key={row.restaurantId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  backgroundColor: row.needsOutreach ? colors.warningSoft : colors.card,
                }}
              >
                <TouchableOpacity
                  style={{ width: 210, paddingRight: 8 }}
                  onPress={() => onSelectRestaurantId?.(row.restaurantId)}
                >
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }} numberOfLines={1}>
                    {row.restaurantName}
                  </Text>
                  <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }} numberOfLines={1}>
                    {row.ownerName || '—'} • {row.neighborhood || 'Dar'}
                  </Text>
                </TouchableOpacity>

                <View style={{ width: 95 }}>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: row.isNew ? colors.info : colors.textMuted }}>
                    {translate("admin.newRestaurantsCohort.day", isSw ? 'sw' : 'en', { v0: row.daysSinceLaunch })}
                  </Text>
                  <Text style={{ fontSize: Typography.caption.fontSize, color: row.boostEligible ? colors.success : colors.warning }}>
                    {row.isNew
                      ? row.boostEligible
                        ? translate("admin.newRestaurantsCohort.boostActive", isSw ? 'sw' : 'en')
                        : translate("admin.adminRestaurantHealth.boostPaused", isSw ? 'sw' : 'en')
                      : translate("admin.newRestaurantsCohort.30dEnded", isSw ? 'sw' : 'en')}
                  </Text>
                </View>

                <Text style={{ width: 75, fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: row.ordersCount === 0 ? colors.danger : colors.textPrimary }}>
                  {row.ordersCount}
                </Text>

                <Text style={{ width: 95, fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: row.reviewsCount >= 5 && row.rating < 3.8 ? colors.danger : colors.textPrimary }}>
                  {row.reviewsCount > 0 ? `★ ${row.rating.toFixed(1)} (${row.reviewsCount})` : '—'}
                </Text>

                <Text style={{ width: 85, fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: row.missedOrdersCount > 0 ? colors.danger : colors.success }}>
                  {row.missedOrdersCount}
                </Text>

                <Text style={{ width: 90, fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: row.tasksDone >= 5 ? colors.success : colors.textPrimary }}>
                  {row.tasksDone}/{row.tasksTotal}
                </Text>

                <View style={{ width: 130, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {row.ownerPhone ? (
                    <TouchableOpacity
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        backgroundColor: row.needsOutreach ? colors.danger : colors.primarySoft,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: Radii.sm,
                      }}
                      onPress={() => void Linking.openURL(`tel:${row.ownerPhone}`)}
                    >
                      <Ionicons
                        name="call-outline"
                        size={13}
                        color={row.needsOutreach ? colors.onPrimary : colors.primary}
                      />
                      <Text
                        style={{
                          fontSize: Typography.caption.fontSize,
                          fontWeight: '800',
                          color: row.needsOutreach ? colors.onPrimary : colors.primary,
                        }}
                      >
                        {row.needsOutreach ? (translate("admin.newRestaurantsCohort.callNow", isSw ? 'sw' : 'en')) : translate("admin.liveOpsBoard.call", isSw ? 'sw' : 'en')}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted }}>—</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
};
