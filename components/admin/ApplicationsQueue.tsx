import { Typography } from '../../theme/typography';
import { pickLocalized } from '../../i18n/translate';
import { formatDateOnly } from '../../utils/format';
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { RestaurantApplication, RequestedChangeItem } from '../../types/domain';
import { useTheme } from '../../context/ThemeContext';
import { ApplicationDetail } from './ApplicationDetail';
import { computeApplicationWaitSla } from './application-review/reviewReasons';
import { translate } from '../../i18n/translate';

type QueueFilter = 'NEW' | 'CHANGES_REQUESTED' | 'FLAGGED' | 'APPROVED' | 'REJECTED' | 'ALL';

interface ApplicationsQueueProps {
  applications: RestaurantApplication[];
  onApprove: (appId: string) => Promise<void>;
  onReject: (appId: string, reason: string) => Promise<void>;
  onRequestChanges?: (appId: string, note: string, items?: RequestedChangeItem[]) => Promise<void>;
  onInspectRestaurant?: (restaurantId: string) => void;
  language?: 'en' | 'sw';
}

const isNewWaiting = (status: string) =>
  status === 'PENDING' || status === 'SUBMITTED' || status === 'UNDER_REVIEW';

export const ApplicationsQueue: React.FC<ApplicationsQueueProps> = ({
  applications,
  onApprove,
  onReject,
  onRequestChanges,
  onInspectRestaurant,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const [selectedFilter, setSelectedFilter] = useState<QueueFilter>('NEW');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeAppId, setActiveAppId] = useState<string | null>(null);

  const activeApp = useMemo(
    () => (activeAppId ? applications.find((a) => a.id === activeAppId) || null : null),
    [applications, activeAppId]
  );

  const counts = useMemo(
    () => ({
      NEW: applications.filter((a) => isNewWaiting(a.status)).length,
      CHANGES_REQUESTED: applications.filter((a) => a.status === 'CHANGES_REQUESTED').length,
      FLAGGED: applications.filter((a) => (a.duplicateFlags?.length || 0) > 0).length,
      APPROVED: applications.filter((a) => a.status === 'APPROVED').length,
      REJECTED: applications.filter((a) => a.status === 'REJECTED').length,
      ALL: applications.length,
    }),
    [applications]
  );

  // Oldest first (SLA review priority)
  const filteredApps = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return applications
      .filter((app) => {
        const matchesFilter =
          selectedFilter === 'ALL' ||
          (selectedFilter === 'NEW' && isNewWaiting(app.status)) ||
          (selectedFilter === 'FLAGGED' && (app.duplicateFlags?.length || 0) > 0) ||
          app.status === selectedFilter;

        if (!matchesFilter) return false;
        if (!query) return true;
        return (
          (app.businessName || '').toLowerCase().includes(query) ||
          (app.ownerName || '').toLowerCase().includes(query) ||
          (app.ownerPhone || '').includes(query) ||
          (app.neighborhood || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        const ta = new Date(a.submittedAt || a.createdAt).getTime();
        const tb = new Date(b.submittedAt || b.createdAt).getTime();
        return ta - tb;
      });
  }, [applications, selectedFilter, searchQuery]);

  const filterTabs: { id: QueueFilter; labelEn: string; labelSw: string; count: number }[] = [
    { id: 'NEW', labelEn: 'New', labelSw: 'Mpya', count: counts.NEW },
    { id: 'CHANGES_REQUESTED', labelEn: 'Changes sent back', labelSw: 'Yaliyorudishwa', count: counts.CHANGES_REQUESTED },
    { id: 'FLAGGED', labelEn: 'Flagged duplicates', labelSw: 'Alama za nakala', count: counts.FLAGGED },
    { id: 'APPROVED', labelEn: 'Approved', labelSw: 'Yaliyoidhinishwa', count: counts.APPROVED },
    { id: 'REJECTED', labelEn: 'Rejected', labelSw: 'Yaliyokataliwa', count: counts.REJECTED },
    { id: 'ALL', labelEn: 'All', labelSw: 'Yote', count: counts.ALL },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.appBackground }}>
      <View style={{ paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.sm }}>
        <Text style={{ fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          {translate("admin.applicationsQueue.applicationReviewQueue", language)}
        </Text>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, marginTop: 2 }}>
          {translate("admin.applicationsQueue.oldestFirstSlaTarget", language)}
        </Text>
      </View>

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: Spacing.lg,
          paddingBottom: Spacing.sm,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {filterTabs.map((tab) => {
            const active = selectedFilter === tab.id;
            const isFlagTab = tab.id === 'FLAGGED' && tab.count > 0;
            return (
              <TouchableOpacity
                key={tab.id}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: Radii.full,
                  backgroundColor: active
                    ? isFlagTab
                      ? colors.danger
                      : colors.primary
                    : isFlagTab
                    ? colors.dangerSoft
                    : colors.card,
                  borderWidth: 1,
                  borderColor: active
                    ? isFlagTab
                      ? colors.danger
                      : colors.primary
                    : isFlagTab
                    ? colors.danger
                    : colors.border,
                }}
                onPress={() => setSelectedFilter(tab.id)}
              >
                <Text
                  style={{
                    fontSize: Typography.caption.fontSize,
                    fontWeight: '700',
                    color: active
                      ? colors.onPrimary
                      : isFlagTab
                      ? colors.danger
                      : colors.textSecondary,
                  }}
                >
                  {pickLocalized(language, tab.labelEn, tab.labelSw)} ({tab.count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.card,
            borderRadius: Radii.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 10,
            paddingVertical: 6,
            minWidth: 210,
            gap: 6,
          }}
        >
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, padding: 0 }}
            placeholder={translate("admin.applicationsQueue.searchRestaurantOwnerPhone", language)}
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity accessibilityLabel="Action" onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: Spacing.lg, gap: 12 }}>
        {filteredApps.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 48, gap: 8 }}>
            <Ionicons name="documents-outline" size={44} color={colors.textMuted} />
            <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textSecondary }}>
              {translate("admin.applicationsQueue.noApplicationsInThis", language)}
            </Text>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {filteredApps.map((app) => {
              const sla = computeApplicationWaitSla(app.submittedAt || app.createdAt);
              const slaColor = sla.severity === 'danger' ? colors.danger : sla.severity === 'warning' ? colors.warning : colors.textSecondary;
              const slaBg = sla.severity === 'danger' ? colors.dangerSoft : sla.severity === 'warning' ? colors.warningSoft : colors.surface;
              const flagCount = app.duplicateFlags?.length || 0;

              return (
                <TouchableOpacity
                  key={app.id}
                  style={{ flex: 1, minWidth: 290, backgroundColor: colors.card, borderRadius: Radii.lg, borderWidth: 1, borderColor: flagCount > 0 ? colors.danger : colors.border, padding: 14, gap: 8, ...Shadows.sm }}
                  onPress={() => setActiveAppId(app.id)}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }} numberOfLines={1}>
                        {app.businessName || app.id}
                      </Text>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                        {[app.businessType, app.cuisineType, app.neighborhood].filter(Boolean).join(' • ')}
                      </Text>
                    </View>
                    <View style={{ backgroundColor: isNewWaiting(app.status) || app.status === 'CHANGES_REQUESTED' ? slaBg : colors.surface, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
                      <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: isNewWaiting(app.status) || app.status === 'CHANGES_REQUESTED' ? slaColor : colors.textSecondary }}>
                        {isNewWaiting(app.status) || app.status === 'CHANGES_REQUESTED'
                          ? pickLocalized(language, sla.labelEn, sla.labelSw)
                          : app.status}
                      </Text>
                    </View>
                  </View>

                  {flagCount > 0 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.dangerSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: Radii.sm }}>
                      <Ionicons name="warning" size={14} color={colors.danger} />
                      <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
                        {flagCount} {translate("admin.applicationsQueue.duplicateFlagS", language)}
                      </Text>
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="person-outline" size={14} color={colors.textSecondary} />
                    <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, fontWeight: '600' }}>
                      {app.ownerName} • {app.ownerPhone}
                    </Text>
                    {app.phoneVerifiedAt ? (
                      <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                    ) : null}
                  </View>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted }}>
                      {formatDateOnly(app.submittedAt || app.createdAt, 'en')}
                    </Text>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.primary }}>
                      {translate("admin.applicationsQueue.review", language)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <ApplicationDetail
        application={activeApp}
        visible={Boolean(activeApp)}
        onClose={() => setActiveAppId(null)}
        onApprove={onApprove}
        onReject={onReject}
        onRequestChanges={onRequestChanges}
        onInspectApplication={(targetAppId) => setActiveAppId(targetAppId)}
        onInspectRestaurant={(restId) => {
          setActiveAppId(null);
          onInspectRestaurant?.(restId);
        }}
        language={language}
      />
    </View>
  );
};
