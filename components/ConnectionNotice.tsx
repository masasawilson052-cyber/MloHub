import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { subscribeOnReconnect, useConnection } from '../hooks/useConnection';
import { Spacing } from '../theme/spacing';
import { Typography } from '../theme/typography';
import { Icon } from './ui/Icon';

export interface ConnectionNoticeProps {
  scope?: 'browsing' | 'orders';
  savedAt?: number | null;
  onRetry?: () => void;
}

function formatSavedTime(savedAt?: number | null): string {
  const d = savedAt ? new Date(savedAt) : new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const ConnectionNotice: React.FC<ConnectionNoticeProps> = ({
  scope = 'browsing',
  savedAt,
  onRetry,
}) => {
  const { status } = useConnection();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
    }
    return subscribeOnReconnect(() => {
      showToast({
        message: t('backOnline'),
        type: 'success',
        duration: 2000,
      });
    });
  }, [showToast, t]);

  if (status === 'online') return null;

  const isOffline = status === 'offline';
  const timeStr = formatSavedTime(savedAt);
  const message = isOffline
    ? scope === 'orders'
      ? t('offlineOrders', { time: timeStr })
      : t('offlineBrowsing', { time: timeStr })
    : t('slowConnection');

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: isOffline ? colors.dangerSoft : colors.warningSoft,
          borderBottomColor: isOffline ? colors.error : colors.warning,
        },
      ]}
      accessibilityRole="alert"
      testID="offline-banner"
    >
      <Icon
        name={isOffline ? 'warning' : 'clock'}
        size={15}
        color={isOffline ? colors.error : colors.warning}
      />
      <Text
        style={[
          styles.text,
          { color: colors.textPrimary },
        ]}
        numberOfLines={2}
      >
        {message}
      </Text>
      {!isOffline && onRetry ? (
        <TouchableOpacity onPress={onRetry} accessibilityRole="button">
          <Text style={[styles.retry, { color: colors.primary }]}>
            {t('slowConnectionRetry')}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderBottomWidth: 1,
  },
  text: {
    ...Typography.caption,
    flex: 1,
  },
  retry: {
    ...Typography.label,
  },
});
