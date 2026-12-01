import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Skeleton } from './Skeleton';
import { ErrorState } from './ErrorState';
import { EmptyState } from './EmptyState';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { ThemeColors } from '../../theme/palettes';
import {
  resolveScreenState,
  isLikelyOfflineError,
  ResolvedScreenPhase,
} from '../../utils/screenState';

export { resolveScreenState, isLikelyOfflineError };
export type { ResolvedScreenPhase };

export type ScreenStateVariant =
  | 'orders'
  | 'bookings'
  | 'quotes'
  | 'notifications'
  | 'profile'
  | 'explore';

export interface ScreenStateProps {
  variant?: ScreenStateVariant;
  isLoading?: boolean;
  error?: string | Error | null;
  isEmpty?: boolean;
  hasData?: boolean;
  onRetry?: () => void;
  errorTitle?: string;
  errorMessage?: string;
  retryLabel?: string;
  emptyIcon?: keyof typeof Ionicons.glyphMap;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyActionTitle?: string;
  onEmptyAction?: () => void;
  skeletonCount?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const ContentSkeleton: React.FC<{
  variant: ScreenStateVariant;
  count: number;
  colors: ThemeColors;
}> = ({ variant, count, colors }) => {
  const items = Array.from({ length: count });

  if (variant === 'profile') {
    return (
      <View style={skeletonStyles.wrapper}>
        <View style={[skeletonStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={skeletonStyles.row}>
            <Skeleton width={56} height={56} borderRadius={28} />
            <View style={skeletonStyles.col}>
              <Skeleton width="60%" height={18} />
              <Skeleton width="42%" height={13} style={{ marginTop: 8 }} />
            </View>
          </View>
        </View>
        {items.slice(0, 3).map((_, i) => (
          <View key={i} style={[skeletonStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Skeleton width="45%" height={15} />
            <Skeleton width="85%" height={12} style={{ marginTop: 10 }} />
          </View>
        ))}
      </View>
    );
  }

  if (variant === 'explore') {
    return (
      <View style={skeletonStyles.wrapper}>
        {items.map((_, i) => (
          <View key={i} style={[skeletonStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Skeleton width="100%" height={140} borderRadius={Radii.md} />
            <Skeleton width="65%" height={16} style={{ marginTop: 12 }} />
            <Skeleton width="40%" height={12} style={{ marginTop: 8 }} />
          </View>
        ))}
      </View>
    );
  }

  if (variant === 'notifications') {
    return (
      <View style={skeletonStyles.wrapper}>
        {items.map((_, i) => (
          <View key={i} style={[skeletonStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={skeletonStyles.row}>
              <Skeleton width={40} height={40} borderRadius={20} />
              <View style={skeletonStyles.col}>
                <Skeleton width="72%" height={14} />
                <Skeleton width="90%" height={12} style={{ marginTop: 6 }} />
                <Skeleton width="30%" height={10} style={{ marginTop: 6 }} />
              </View>
            </View>
          </View>
        ))}
      </View>
    );
  }

  // orders | bookings | quotes
  return (
    <View style={skeletonStyles.wrapper}>
      {items.map((_, i) => (
        <View key={i} style={[skeletonStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={skeletonStyles.spaceBetween}>
            <Skeleton width="48%" height={16} />
            <Skeleton width={76} height={22} borderRadius={Radii.full} />
          </View>
          <Skeleton width="75%" height={13} style={{ marginTop: 10 }} />
          <View style={[skeletonStyles.spaceBetween, { marginTop: 14 }]}>
            <Skeleton width="32%" height={14} />
            <Skeleton width={96} height={32} borderRadius={Radii.md} />
          </View>
        </View>
      ))}
    </View>
  );
};

export const ScreenState: React.FC<ScreenStateProps> = ({
  variant = 'orders',
  isLoading = false,
  error = null,
  isEmpty = false,
  hasData,
  onRetry,
  errorTitle,
  errorMessage,
  retryLabel,
  emptyIcon = 'restaurant-outline',
  emptyTitle,
  emptyMessage,
  emptyActionTitle,
  onEmptyAction,
  skeletonCount = 3,
  style,
  children,
}) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const isSw = language === 'sw';

  const phase = resolveScreenState({ isLoading, error, isEmpty, hasData });

  if (phase === 'loading') {
    return (
      <View style={style}>
        <ContentSkeleton variant={variant} count={skeletonCount} colors={colors} />
      </View>
    );
  }

  if (phase === 'error') {
    const offline = isLikelyOfflineError(error);
    const defaultTitle = offline
      ? isSw
        ? 'Hakuna Mtandao'
        : 'Connection Problem'
      : isSw
      ? 'Imeshindikana Kupakia'
      : 'Could Not Load';
    const defaultMsg = offline
      ? isSw
        ? 'Tafadhali angalia muunganisho wako wa intaneti kisha ujaribu tena.'
        : 'Please check your internet connection and try again.'
      : isSw
      ? 'Hitilafu imetokea wakati wa kupakia taarifa. Tafadhali jaribu tena.'
      : 'Something went wrong while loading this screen. Please try again.';

    return (
      <ErrorState
        title={errorTitle || defaultTitle}
        message={errorMessage || defaultMsg}
        retryTitle={retryLabel || (isSw ? 'Jaribu Tena' : 'Retry')}
        onRetry={onRetry}
        isOffline={offline}
        style={style}
      />
    );
  }

  if (phase === 'empty') {
    return (
      <EmptyState
        icon={emptyIcon}
        title={emptyTitle || (isSw ? 'Hakuna taarifa bado' : 'Nothing here yet')}
        message={emptyMessage}
        actionTitle={emptyActionTitle}
        onAction={onEmptyAction}
        style={style}
      />
    );
  }

  return <>{children}</>;
};

const skeletonStyles = StyleSheet.create({
  wrapper: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  card: {
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  col: {
    flex: 1,
  },
  spaceBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
