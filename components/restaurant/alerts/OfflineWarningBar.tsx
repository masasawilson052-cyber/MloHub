import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';

export interface OfflineWarningBarProps {
  isOffline: boolean;
  needsAudioReunlock: boolean;
  language: 'en' | 'sw';
  onReconnect: () => void;
  onReunlockAudio: () => void;
}

export const OfflineWarningBar: React.FC<OfflineWarningBarProps> = ({
  isOffline,
  needsAudioReunlock,
  language,
  onReconnect,
  onReunlockAudio,
}) => {
  const isSw = language === 'sw';

  return (
    <>
      {isOffline && (
        <View style={styles.offlineBar} accessibilityRole="alert" testID="offline-warning-bar">
          <View style={styles.rowLeft}>
            <Ionicons name="cloud-offline" size={18} color={Colors.white} />
            <Text style={styles.offlineText}>
              {translate("restaurant.offlineWarning.offlineYouMayMiss", isSw ? 'sw' : 'en')}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={onReconnect}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={translate("restaurant.offlineWarning.reconnect", isSw ? 'sw' : 'en')}
            testID="offline-reconnect-button"
          >
            <Text style={styles.retryBtnText}>{translate("restaurant.offlineWarning.reconnect", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {needsAudioReunlock && (
        <TouchableOpacity
          style={styles.audioBar}
          onPress={onReunlockAudio}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={translate("restaurant.offlineWarning.tapToReEnable", isSw ? 'sw' : 'en')}
          testID="reunlock-audio-bar"
        >
          <Ionicons name="volume-high" size={16} color={Colors.warning} />
          <Text style={styles.audioBarText}>
            {translate("restaurant.offlineWarning.tapHereToRe", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  offlineBar: {
    width: '100%',
    backgroundColor: Colors.error,
    borderBottomWidth: 1,
    borderBottomColor: Colors.error,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
    minWidth: 200,
  },
  offlineText: {
    color: Colors.white,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    flex: 1,
  },
  retryBtn: {
    backgroundColor: Colors.white,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.sm,
  },
  retryBtnText: {
    color: Colors.error,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  audioBar: {
    width: '100%',
    backgroundColor: Colors.warningLight,
    borderBottomWidth: 1,
    borderBottomColor: Colors.warning,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  audioBarText: {
    color: Colors.warning,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    textAlign: 'center',
  },
});
