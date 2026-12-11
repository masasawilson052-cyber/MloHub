import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PwaService } from '../../services/pwa.service';

interface WebPushAlertButtonProps {
  variant?: 'customer' | 'kitchen';
}

export const WebPushAlertButton: React.FC<WebPushAlertButtonProps> = ({ variant = 'customer' }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !PwaService.isWebPushSupported()) return;
    PwaService.init();
    let mounted = true;
    PwaService.getCurrentSubscription().then((sub) => {
      if (mounted && sub) setSubscribed(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (Platform.OS !== 'web' || !PwaService.isWebPushSupported() || !user?.id) {
    return null;
  }

  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';

  const handleEnable = async () => {
    setBusy(true);
    try {
      const res = await PwaService.subscribeWebPush(user.id);
      if (res.success) {
        setSubscribed(true);
        showToast({
          message: isSw
            ? 'Arifa za skrini iliyofungwa zimewashwa!'
            : 'Background & lock-screen alerts enabled!',
          type: 'success',
        });
      } else {
        showToast({
          message:
            res.error ||
            (isSw ? 'Imeshindikana kuwasha arifa.' : 'Could not turn on browser alerts.'),
          type: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  if (subscribed) {
    return (
      <View
        style={[
          styles.row,
          { backgroundColor: colors.successSoft, borderColor: colors.success },
        ]}
      >
        <Ionicons name="notifications-circle" size={18} color={colors.success} />
        <Text style={[styles.text, { color: colors.success }]}>
          {variant === 'kitchen'
            ? isSw
              ? 'Arifa za jikoni (hata skrini ikifungwa) zimewashwa'
              : 'Kitchen background & lock-screen alerts active'
            : isSw
            ? 'Arifa za kivinjari zimewashwa'
            : 'Browser push alerts active'}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Ionicons name="notifications-outline" size={18} color={colors.primary} />
      <View style={styles.textCol}>
        <Text style={[styles.text, { color: colors.textPrimary }]}>
          {variant === 'kitchen'
            ? isSw
              ? 'Pata arifa za oda mpya hata skrini ikifungwa'
              : 'Get new-order alerts even when screen is locked'
            : isSw
            ? 'Washa arifa za oda kwenye simu yako'
            : 'Get instant order updates on your phone'}
        </Text>
        {permission === 'denied' && (
          <Text style={[styles.sub, { color: colors.danger }]}>
            {isSw
              ? 'Ruhusa ya arifa imezuiwa kwenye Chrome. Ruhusu kwenye mipangilio ya tovuti.'
              : 'Notifications are blocked in Chrome. Allow them in site settings.'}
          </Text>
        )}
      </View>
      <TouchableOpacity
        disabled={busy || permission === 'denied'}
        style={[
          styles.btn,
          { backgroundColor: permission === 'denied' ? colors.surfaceMuted : colors.primary },
        ]}
        onPress={() => void handleEnable()}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.onPrimary} />
        ) : (
          <Text style={[styles.btnText, { color: colors.onPrimary }]}>
            {isSw ? 'Washa arifa' : 'Turn on alerts'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexWrap: 'wrap',
  },
  textCol: { flex: 1, minWidth: 160, gap: 2 },
  text: { fontSize: 12.5, fontWeight: '700' },
  sub: { fontSize: 11.5, fontWeight: '600' },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnText: { fontSize: 12, fontWeight: '800' },
});
