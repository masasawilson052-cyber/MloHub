import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

export interface BranchAutoPausedBannerProps {
  visible: boolean;
  branchName?: string;
  missedCount?: number;
  language: 'en' | 'sw';
  onResume: () => Promise<void>;
}

export const BranchAutoPausedBanner: React.FC<BranchAutoPausedBannerProps> = ({
  visible,
  branchName,
  missedCount = 2,
  language,
  onResume,
}) => {
  const [resuming, setResuming] = useState(false);

  if (!visible) return null;

  const isSw = language === 'sw';
  const count = Math.max(1, missedCount || 2);

  const handleResume = async () => {
    try {
      setResuming(true);
      await onResume();
    } finally {
      setResuming(false);
    }
  };

  return (
    <View style={styles.banner} accessibilityRole="alert" testID="branch-auto-paused-banner">
      <View style={styles.leftRow}>
        <Ionicons name="pause-circle" size={22} color={Colors.white} />
        <View style={styles.textWrap}>
          <Text style={styles.title}>
            {translate("restaurant.branchAutoPausedBanner.storePausedAfterMissed", isSw ? 'sw' : 'en', { v0: count })}
          </Text>
          <Text style={styles.subtitle}>
            {translate("restaurant.branchAutoPausedBanner.customersCannotPlaceOrders", isSw ? 'sw' : 'en', { v0: branchName ? `${branchName} • ` : '' })}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.resumeBtn}
        onPress={handleResume}
        disabled={resuming}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={translate("restaurant.branchAutoPausedBanner.resumeTakingOrders", isSw ? 'sw' : 'en')}
        testID="resume-auto-paused-branch-button"
      >
        {resuming ? (
          <ActivityIndicator size="small" color={Colors.error} />
        ) : (
          <Text style={styles.resumeBtnText}>
            {translate("restaurant.branchAutoPausedBanner.resumeTakingOrders", isSw ? 'sw' : 'en')}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    width: '100%',
    backgroundColor: Colors.error,
    borderBottomWidth: 2,
    borderBottomColor: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
    minWidth: 220,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    color: Colors.white,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.errorLight,
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    marginTop: 1,
  },
  resumeBtn: {
    backgroundColor: Colors.white,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radii.md,
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resumeBtnText: {
    color: Colors.error,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
});
