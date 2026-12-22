import { Typography } from '../../theme/typography';
import { formatTimeOnly } from '../../utils/format';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { PublicPlatformSwitches } from '../../types/platformSwitches';
import { translate } from '../../i18n/translate';
import { Icon, resolveIconName } from '../ui/Icon';

export const PlatformBanner: React.FC = () => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const [switches, setSwitches] = useState<PublicPlatformSwitches | null>(null);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      const data = await PlatformSwitchesRepository.getPublicSwitches();
      if (active) setSwitches(data);
    };
    poll();
    const timer = setInterval(poll, 25_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (!switches) return null;

  const hasBanner = switches.customerBanner.enabled;
  const isPaused = switches.ordersPaused || switches.maintenanceMode;
  if (!hasBanner && !isPaused) return null;

  const isSw = language === 'sw';
  const message = hasBanner
    ? isSw
      ? switches.customerBanner.textSw || switches.customerBanner.textEn
      : switches.customerBanner.textEn || switches.customerBanner.textSw
    : translate("common.platformBanner.newOrdersAreTemporarily", isSw ? 'sw' : 'en');

  const endsLabel =
    hasBanner && switches.customerBanner.endsAt
      ? formatTimeOnly(switches.customerBanner.endsAt, 'en')
      : null;

  const bg = isPaused ? colors.dangerSoft : colors.warningSoft;
  const border = isPaused ? colors.danger : colors.warning;
  const fg = isPaused ? colors.danger : colors.warning;

  return (
    <View
      style={[styles.banner, { backgroundColor: bg, borderColor: border }]}
      accessibilityRole="alert"
    >
      <Icon name={resolveIconName(String(isPaused ? 'pause-circle' : 'megaphone'))} size={18} color={fg} />
      <View style={styles.textCol}>
        <Text style={[styles.text, { color: colors.textPrimary }]}>{message}</Text>
        {endsLabel && (
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {translate("common.platformBanner.until", isSw ? 'sw' : 'en', { v0: endsLabel })}
          </Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  textCol: { flex: 1 },
  text: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', lineHeight: 18 },
  sub: { fontSize: Typography.caption.fontSize, marginTop: 2 },
});
