import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import { serverNow } from '../../utils/eatTime';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { RestaurantEntity } from '../../types/entities';
import { RestaurantDetailAdmin } from './RestaurantDetailAdmin';
import { Restaurant360Modal } from './three60/Restaurant360Modal';
import { NewRestaurantsCohortPanel } from './NewRestaurantsCohortPanel';
import { AdminRestaurantHealthPanel } from './AdminRestaurantHealthPanel';

import { useTheme } from '../../context/ThemeContext';


import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

type RestaurantFilter = 'ALL' | 'HEALTH' | 'NEW_COHORT' | 'LAUNCH_REVIEW' | 'BASIC_SELLER' | 'VERIFIED' | 'SUSPENDED' | 'ARCHIVED';

interface RestaurantsManagerProps {
  restaurants: RestaurantEntity[];
  onSuspend: (restaurantId: string, reason: string) => Promise<void>;
  onReactivate: (restaurantId: string) => Promise<void>;
  onDelete?: (restaurantId: string) => Promise<void>;
  onArchive?: (restaurantId: string, reason: string) => Promise<void>;
  onUnarchive?: (restaurantId: string) => Promise<void>;
  onApproveLaunch?: (restaurantId: string) => Promise<void>;
  onRequestLaunchCorrections?: (restaurantId: string, reason: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const RestaurantsManager: React.FC<RestaurantsManagerProps> = ({
  restaurants,
  onSuspend,
  onReactivate,
  onDelete,
  onArchive,
  onUnarchive,
  onApproveLaunch,
  onRequestLaunchCorrections,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [filter, setFilter] = useState<RestaurantFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRestaurant, setActiveRestaurant] = useState<RestaurantEntity | null>(null);
  const [three60RestaurantId, setThree60RestaurantId] = useState<string | null>(null);

  const isRestaurantArchived = (r: RestaurantEntity) => {
    return !!((r as any).archivedAt || (r as any).archived_at);
  };

  const archivedCount = restaurants.filter(isRestaurantArchived).length;
  const activeRestaurants = restaurants.filter((r) => !isRestaurantArchived(r));

  const allCount = activeRestaurants.length;
  const launchReviewCount = activeRestaurants.filter((r) => r.launchStatus === 'GO_LIVE_REVIEW').length;
  const basicCount = activeRestaurants.filter((r) => r.sellerTier === 'BASIC_SELLER' && !r.isSuspended).length;
  const verifiedCount = activeRestaurants.filter(
    (r) => (r.sellerTier === 'VERIFIED_RESTAURANT' || r.sellerTier === 'VERIFIED_SELLER') && !r.isSuspended
  ).length;
  const suspendedCount = activeRestaurants.filter((r) => r.isSuspended || r.verificationStatus === 'SUSPENDED').length;

  const filtered = restaurants.filter((r) => {
    const isArchived = isRestaurantArchived(r);
    const isSuspended = !!r.isSuspended || r.verificationStatus === 'SUSPENDED';
    const isVerified = r.sellerTier === 'VERIFIED_RESTAURANT' || r.sellerTier === 'VERIFIED_SELLER';

    if (filter === 'ARCHIVED') {
      if (!isArchived) return false;
    } else {
      if (isArchived) return false;
      if (filter === 'LAUNCH_REVIEW' && r.launchStatus !== 'GO_LIVE_REVIEW') return false;
      if (filter === 'BASIC_SELLER' && (isVerified || isSuspended)) return false;
      if (filter === 'VERIFIED' && (!isVerified || isSuspended)) return false;
      if (filter === 'SUSPENDED' && !isSuspended) return false;
    }

    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;

    return (
      (r.name || '').toLowerCase().includes(query) ||
      (r.ownerName && r.ownerName.toLowerCase().includes(query)) ||
      (r.neighborhood || '').toLowerCase().includes(query) ||
      (r.cuisine || '').toLowerCase().includes(query)
    );
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate("admin.restaurantsManager.restaurantsVendorsDirectory", language)}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{translate("admin.ui.overseeLiveFoodSpotsEnforce")}</Text>
        </View>
      </View>

      {/* Filters & Search */}
      <View style={styles.controlsRow}>
        <View style={styles.filterPills}>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'ALL' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('ALL')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'ALL' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.all")}{allCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'HEALTH' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('HEALTH')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'HEALTH' && styles.filterPillTextActive,
              ]}
            >
              {translate("admin.restaurantsManager.healthReview", language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'NEW_COHORT' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('NEW_COHORT')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'NEW_COHORT' && styles.filterPillTextActive,
              ]}
            >
              {translate("admin.restaurantsManager.newCohort30d", language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'LAUNCH_REVIEW' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('LAUNCH_REVIEW')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'LAUNCH_REVIEW' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.launchReview")}{launchReviewCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'VERIFIED' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('VERIFIED')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'VERIFIED' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.verified")}{verifiedCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'BASIC_SELLER' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('BASIC_SELLER')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'BASIC_SELLER' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.basicSellers")}{basicCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'SUSPENDED' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('SUSPENDED')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'SUSPENDED' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.suspended")}{suspendedCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              filter === 'ARCHIVED' && styles.filterPillActive,
            ]}
            onPress={() => setFilter('ARCHIVED')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: colors.textSecondary },
                filter === 'ARCHIVED' && styles.filterPillTextActive,
              ]}
            >{translate("admin.ui.archived")}{archivedCount})
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="search" size={16} color={colors.textSecondary} />
          <TextInput
            style={[styles.searchInput, { color: colors.textPrimary }]}
            placeholder="Search name, owner, neighborhood..."
            placeholderTextColor={colors.inputPlaceholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity accessibilityLabel="Action" onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Health Board, New Cohort Table OR Grid of Restaurant Cards */}
      {filter === 'HEALTH' ? (
        <ScrollView style={{ flex: 1 }}>
          <AdminRestaurantHealthPanel language={language} onSuspend={onSuspend} />
        </ScrollView>
      ) : filter === 'NEW_COHORT' ? (
        <NewRestaurantsCohortPanel
          language={language}
          onSelectRestaurantId={(rid) => {
            const match = restaurants.find((r) => r.id === rid);
            if (match) setActiveRestaurant(match);
          }}
        />
      ) : (
      <ScrollView contentContainerStyle={styles.listContainer} showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="restaurant-outline" size={48} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{translate("admin.ui.noRestaurantsFound")}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>{translate("admin.ui.noSpotsMatchTheSelected")}</Text>
          </View>
        ) : (
          <View style={styles.cardsGrid}>
            {filtered.map((r) => {
              const isArchived = isRestaurantArchived(r);
              const isSuspended = !!r.isSuspended || r.verificationStatus === 'SUSPENDED';
              const isVerified = r.sellerTier === 'VERIFIED_RESTAURANT' || r.sellerTier === 'VERIFIED_SELLER';

              return (
                <TouchableOpacity
                  key={r.id}
                  style={[
                    styles.card,
                    { backgroundColor: colors.card, borderColor: colors.border },
                    isSuspended && styles.cardSuspended,
                    isArchived && { borderColor: colors.danger, opacity: 0.85 },
                  ]}
                  onPress={() => setActiveRestaurant(r)}
                >
                  <View style={styles.cardHeader}>
                    <View style={styles.cardTitleArea}>
                      <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {r.name}
                      </Text>
                      <Text style={[styles.cardSubtitle, { color: colors.textSecondary }]}>
                        {r.cuisine} • {r.neighborhood}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.tierBadge,
                        isArchived
                          ? { backgroundColor: colors.dangerSoft }
                          : isSuspended
                          ? styles.badgeSuspended
                          : isVerified
                          ? styles.badgeVerified
                          : styles.badgeBasic,
                      ]}
                    >
                      <Text
                        style={[
                          styles.tierBadgeText,
                          isArchived && { color: colors.danger },
                        ]}
                      >
                        {isArchived ? 'ARCHIVED' : isSuspended ? 'SUSPENDED' : isVerified ? 'VERIFIED' : 'BASIC'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardBody}>
                    <View style={styles.metaRow}>
                      <Ionicons name="person-outline" size={13} color={colors.textMuted} />
                      <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                        {r.ownerName || 'Owner on file'} ({r.ownerPhone || r.phone || '-'})
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Ionicons name="star" size={13} color={colors.warning} />
                      <Text style={styles.metaText}>
                        {r.rating} ({r.reviewsCount || 0}{' '}{translate("common.ui.reviews")}</Text>
                    </View>
                    {r.tinNumber && (
                      <View style={styles.metaRow}>
                        <Ionicons name="document-text-outline" size={13} color={colors.success} />
                        <Text style={styles.metaText}>{translate("admin.ui.tin")}{' '}{r.tinNumber}</Text>
                      </View>
                    )}
                    {(() => {
                      const confirmedAt = (r as any).pricesConfirmedAt as string | null | undefined;
                      const parsedMs = confirmedAt ? Date.parse(confirmedAt) : NaN;
                      const daysAgo = Number.isFinite(parsedMs)
                        ? Math.max(0, Math.floor((serverNow() - parsedMs) / (24 * 3600 * 1000)))
                        : null;
                      const isStale = daysAgo === null || daysAgo > 7;
                      const label =
                        daysAgo === null
                          ? translate("admin.restaurantsManager.pricesNeverConfirmed", language)
                          : daysAgo === 0
                          ? translate("admin.restaurantsManager.pricesConfirmedToday", language)
                          : translate("admin.restaurantsManager.pricesConfirmedDAgo", language, { v0: daysAgo });
                      return (
                        <View style={styles.metaRow}>
                          <Ionicons
                            name="pricetag-outline"
                            size={13}
                            color={isStale ? colors.warning : colors.success}
                          />
                          <Text
                            style={[
                              styles.metaText,
                              { color: isStale ? colors.warning : colors.textSecondary, fontWeight: isStale ? '700' : '500' },
                            ]}
                          >
                            {label}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>

                  <View style={styles.cardFooter}>
                    <View style={styles.openIndicatorRow}>
                      <View style={[styles.statusDot, r.isOpen ? styles.dotOpen : styles.dotClosed]} />
                      <Text style={styles.openText}>{r.isOpen ? 'Open Now' : 'Closed'}</Text>
                    </View>
                    <TouchableOpacity onPress={() => setThree60RestaurantId(r.id)} style={styles.inspectAction}>
                      <Text style={styles.inspectText}>{translate('admin.three60.restaurant.viewBtn', language)}</Text>
                    </TouchableOpacity>
                    <View style={styles.inspectAction}>
                      <Text style={styles.inspectText}>{translate("admin.ui.manage")}</Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
      )}

      {/* Detail Modal */}
      <RestaurantDetailAdmin
        restaurant={activeRestaurant}
        visible={!!activeRestaurant}
        onClose={() => setActiveRestaurant(null)}
        onSuspend={onSuspend}
        onReactivate={onReactivate}
        onDelete={onDelete}
        onArchive={onArchive}
        onUnarchive={onUnarchive}
        onApproveLaunch={onApproveLaunch}
        onRequestLaunchCorrections={onRequestLaunchCorrections}
        language={language}
      />
      <Restaurant360Modal
        visible={Boolean(three60RestaurantId)}
        restaurantId={three60RestaurantId}
        onClose={() => setThree60RestaurantId(null)}
      />
    </View>
  );
};


const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.appBackground,
  },
  headerRow: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  filterPills: {
    flexDirection: 'row',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterPillText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  filterPillTextActive: {
    color: colors.onPrimary,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    minWidth: 220,
    gap: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: Typography.caption.fontSize,
    color: colors.textPrimary,
    padding: 0,
  },
  listContainer: {
    padding: Spacing.lg,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxl * 2,
    gap: Spacing.sm,
  },
  emptyTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  emptySubtitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textMuted,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  card: {
    flex: 1,
    minWidth: 300,
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  cardSuspended: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.xs,
  },
  cardTitleArea: {
    flex: 1,
  },
  cardTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  tierBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  badgeBasic: {
    backgroundColor: colors.infoSoft,
  },
  badgeVerified: {
    backgroundColor: colors.successSoft,
  },
  badgeSuspended: {
    backgroundColor: colors.dangerSoft,
  },
  tierBadgeText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: colors.textPrimary,
  },
  cardBody: {
    gap: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 8,
  },
  openIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotOpen: {
    backgroundColor: colors.success,
  },
  dotClosed: {
    backgroundColor: colors.textMuted,
  },
  openText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
  },
  inspectAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  inspectText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.primary,
  },
});
