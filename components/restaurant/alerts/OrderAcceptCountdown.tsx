import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatAlertDurationMmSs } from '../../../hooks/useNewOrderAlert';
import { Radii } from '../../../theme/radius';
import { translate } from '../../../i18n/translate';
import { computeOrderAcceptRemainingSeconds, serverNow } from '../../../utils/eatTime';

export { computeOrderAcceptRemainingSeconds };

export interface OrderAcceptCountdownProps {
  acceptByAt?: string;
  language: 'en' | 'sw';
}

export const OrderAcceptCountdown: React.FC<OrderAcceptCountdownProps> = ({
  acceptByAt,
  language,
}) => {
  const [nowMs, setNowMs] = useState(() => serverNow());

  useEffect(() => {
    if (!acceptByAt) return;
    setNowMs(serverNow());
    const id = setInterval(() => setNowMs(serverNow()), 1000);
    return () => clearInterval(id);
  }, [acceptByAt]);

  const remainingSec = computeOrderAcceptRemainingSeconds(acceptByAt, nowMs);
  if (remainingSec === null) return null;
  const isUrgent = remainingSec < 120; // Red under 2 minutes
  const timer = formatAlertDurationMmSs(remainingSec);
  const isSw = language === 'sw';

  const label =
    remainingSec === 0
      ? translate("restaurant.orderAcceptCountdown.acceptDeadlinePassed", isSw ? 'sw' : 'en')
      : translate("restaurant.orderAcceptCountdown.acceptWithin", isSw ? 'sw' : 'en', { v0: timer });

  return (
    <View
      style={[
        styles.pill,
        isUrgent ? styles.pillUrgent : styles.pillNormal,
      ]}
      accessibilityRole="timer"
      testID="order-accept-countdown"
    >
      <Ionicons
        name={isUrgent ? 'alarm' : 'time-outline'}
        size={15}
        color={isUrgent ? Colors.white : Colors.textPrimary}
      />
      <Text style={[styles.text, isUrgent ? styles.textUrgent : styles.textNormal]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.full,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexShrink: 0,
  },
  pillNormal: {
    backgroundColor: Colors.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pillUrgent: {
    backgroundColor: Colors.error,
    borderWidth: 1,
    borderColor: Colors.error,
  },
  text: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    minWidth: 0,
    flexShrink: 1,
  },
  textNormal: {
    color: Colors.textPrimary,
  },
  textUrgent: {
    color: Colors.white,
  },
});
