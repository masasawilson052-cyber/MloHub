import { Typography } from '../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { PwaService } from '../../services/pwa.service';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

interface PwaInstallBannerProps {
  mode?: 'customer' | 'kitchen';
}

export const PwaInstallBanner: React.FC<PwaInstallBannerProps> = ({ mode = 'customer' }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';
  const [, setTick] = useState(0);

  useEffect(() => {
    PwaService.init();
    return PwaService.subscribe(() => setTick((t) => t + 1));
  }, []);

  if (Platform.OS !== 'web') return null;

  const visible =
    mode === 'kitchen'
      ? PwaService.canPromptInstall()
      : PwaService.shouldShowCustomerInstallBanner();

  if (!visible) return null;

  const handleInstall = async () => {
    const accepted = await PwaService.promptInstall();
    if (accepted) {
      showToast({
        message: translate("common.pwaInstallBanner.mlohubInstalledOnYour", isSw ? 'sw' : 'en'),
        type: 'success',
      });
    }
  };

  return (
    <View style={[styles.bar, { backgroundColor: colors.card, borderColor: colors.primary }]}>
      <Icon
        name={resolveIconName(String(mode === 'kitchen' ? 'tablet-landscape-outline' : 'download-outline'))}
        size={18}
        color={colors.primary}
      />
      <Text style={[styles.text, { color: colors.textPrimary }]}>
        {mode === 'kitchen'
          ? translate("common.pwaInstallBanner.installForTheKitchen", isSw ? 'sw' : 'en')
          : translate("common.pwaInstallBanner.installMlohubForFaster", isSw ? 'sw' : 'en')}
      </Text>
      <TouchableOpacity
        style={[styles.btn, { backgroundColor: colors.primary }]}
        onPress={() => void handleInstall()}
      >
        <Text style={[styles.btnText, { color: colors.onPrimary }]}>
          {mode === 'kitchen'
            ? translate("common.pwaInstallBanner.installForKitchen", isSw ? 'sw' : 'en')
            : translate("common.pwaInstallBanner.installMlohub", isSw ? 'sw' : 'en')}
        </Text>
      </TouchableOpacity>
      {mode === 'customer' && (
        <TouchableOpacity accessibilityLabel="Close" onPress={() => PwaService.dismissInstallBanner()}>
          <Icon name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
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
  text: { flex: 1, minWidth: 160, fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  btn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  btnText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
