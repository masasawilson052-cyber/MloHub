import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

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
            <Ionicons name="cloud-offline" size={18} color="#FFFFFF" />
            <Text style={styles.offlineText}>
              {isSw
                ? 'Hakuna mtandao: unaweza kukosa maagizo'
                : 'Offline: you may miss orders'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={onReconnect}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={isSw ? 'Unganisha tena' : 'Reconnect'}
            testID="offline-reconnect-button"
          >
            <Text style={styles.retryBtnText}>{isSw ? 'Unganisha tena' : 'Reconnect'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {needsAudioReunlock && (
        <TouchableOpacity
          style={styles.audioBar}
          onPress={onReunlockAudio}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={isSw ? 'Gusa kuwasha sauti ya zamu' : 'Tap to re-enable shift sound'}
          testID="reunlock-audio-bar"
        >
          <Ionicons name="volume-high" size={16} color="#92400E" />
          <Text style={styles.audioBarText}>
            {isSw
              ? 'Gusa hapa kuwasha sauti ya kengele ya zamu baada ya kupakia upya ukurasa.'
              : 'Tap here to re-enable new-order alert sound after page reload.'}
          </Text>
        </TouchableOpacity>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  offlineBar: {
    width: '100%',
    backgroundColor: '#DC2626',
    borderBottomWidth: 1,
    borderBottomColor: '#991B1B',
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
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    flex: 1,
  },
  retryBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.sm,
  },
  retryBtnText: {
    color: '#B91C1C',
    fontSize: 12.5,
    fontWeight: '800',
  },
  audioBar: {
    width: '100%',
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  audioBarText: {
    color: '#92400E',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
});
