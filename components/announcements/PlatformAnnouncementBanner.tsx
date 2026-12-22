import { log } from '../../lib/log';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { openInAppBrowser } from '../../lib/inAppBrowser';
import {
  PlatformAnnouncementsRepository,
  PlatformAnnouncement,
} from '../../repositories/platformAnnouncements.repository';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { Icon, resolveIconName } from '../ui/Icon';

interface PlatformAnnouncementBannerProps {
  audience: 'CUSTOMERS' | 'RESTAURANTS';
  language?: 'en' | 'sw';
}

export const PlatformAnnouncementBanner: React.FC<PlatformAnnouncementBannerProps> = ({
  audience,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);

  useEffect(() => {
    let isMounted = true;
    const loadActive = async () => {
      try {
        const list = await PlatformAnnouncementsRepository.listActiveForAudience(audience);
        if (isMounted) {
          setAnnouncements(list);
          if (list.length > 0) {
            PlatformAnnouncementsRepository.markRead(list[0].id).catch(() => {});
          }
        }
      } catch (e) {
        log.warn('Failed to load active platform announcements:', e);
      }
    };

    loadActive();
    return () => {
      isMounted = false;
    };
  }, [audience]);

  if (announcements.length === 0) {
    return null;
  }

  // Display the highest priority active announcement
  const active = announcements[0];
  const title = (language === 'sw' && active.titleSw) ? active.titleSw : active.titleEn;
  const body = (language === 'sw' && active.bodySw) ? active.bodySw : active.bodyEn;

  const handleDismiss = async () => {
    setAnnouncements((prev) => prev.filter((a) => a.id !== active.id));
    await PlatformAnnouncementsRepository.dismiss(active.id);
  };

  const handleCta = async () => {
    if (active.ctaUrl) {
      try {
        await openInAppBrowser(active.ctaUrl);
      } catch (e) {
        log.warn('Could not open announcement URL:', active.ctaUrl);
      }
    }
  };

  const isUrgent = active.priority === 'URGENT';
  const isImportant = active.priority === 'HIGH' || active.priority === 'NORMAL';

  const containerStyle = [
    styles.container,
    isUrgent ? styles.urgentBg : isImportant ? styles.importantBg : styles.normalBg,
  ];

  const iconName = isUrgent
    ? 'alert-circle'
    : isImportant
    ? 'megaphone'
    : 'information-circle';

  const iconColor = isUrgent ? colors.error : isImportant ? colors.primary : colors.info;

  return (
    <View style={containerStyle}>
      <View style={styles.contentRow}>
        <View style={styles.leftGroup}>
          <Icon name={resolveIconName(String(iconName))} size={18} color={iconColor} style={styles.icon} />
          <View style={styles.textContainer}>
            <Text style={styles.titleText}>{title}</Text>
            <Text style={styles.bodyText} numberOfLines={2}>
              {body}
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          {active.ctaLabel && (
            <TouchableOpacity
              style={[styles.ctaButton, isUrgent ? styles.urgentCta : styles.standardCta]}
              onPress={handleCta}
            >
              <Text style={styles.ctaText}>{active.ctaLabel}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.dismissButton}
            onPress={handleDismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss Announcement"
          >
            <Icon name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    width: '100%',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    zIndex: 900,
  },
  urgentBg: {
    backgroundColor: colors.dangerSoft,
    borderBottomColor: colors.danger,
  },
  importantBg: {
    backgroundColor: colors.primarySoft,
    borderBottomColor: colors.warning,
  },
  normalBg: {
    backgroundColor: colors.infoSoft,
    borderBottomColor: colors.info,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    maxWidth: 1200,
    marginHorizontal: 'auto',
    width: '100%',
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  icon: {
    marginRight: 10,
  },
  textContainer: {
    flex: 1,
  },
  titleText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  bodyText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ctaButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  urgentCta: {
    backgroundColor: colors.error,
  },
  standardCta: {
    backgroundColor: colors.textMuted,
  },
  ctaText: {
    color: colors.onPrimary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  dismissButton: {
    padding: 4,
    borderRadius: 4,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
});
