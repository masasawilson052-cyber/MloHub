import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatHonestTimeWindow } from '../../utils/orderDeclineReasons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { SupportContactInfo } from '../../types/platformSwitches';
import { SupportTicketModal } from '../common/SupportTicketModal';
import { translate } from '../../i18n/translate';
import { serverNow } from '../../utils/eatTime';
import { Icon, resolveIconName } from '../ui/Icon';

export interface ArrivalCardProps {
  order: Order;
  onOpenHelp?: (order: Order) => void;
}

export const ArrivalCard: React.FC<ArrivalCardProps> = ({ order, onOpenHelp }) => {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [, setTick] = useState(0);
  const [supportContact, setSupportContact] = useState<SupportContactInfo>({
    phone: '',
    whatsapp: '',
    email: '',
    hours: '',
  });
  const [ticketModalOpen, setTicketModalOpen] = useState(false);

  // Refresh countdown and late check every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((prev) => prev + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let mounted = true;
    PlatformSwitchesRepository.getPublicSwitches().then((sw) => {
      if (mounted && sw?.supportContact) setSupportContact(sw.supportContact);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const isTerminal =
    order.status === 'COMPLETED' ||
    order.status === 'CANCELLED' ||
    order.status === 'REJECTED';

  if (isTerminal) {
    return null;
  }

  const isPending = order.status === 'PENDING';
  const isDelivery = (order.fulfillmentType || 'Delivery') === 'Delivery';

  // 1. Pending confirmation state
  if (isPending) {
    return (
      <View style={styles.cardPending}>
        <View style={styles.headerRow}>
          <Icon name="clock" size={20} color={colors.primary} />
          <Text style={styles.titlePending}>
            {t('trackingWaitingForRestaurant')}
          </Text>
        </View>
      </View>
    );
  }

  // 2. Compute Target Promised Time & Running-Late condition
  const targetIso = order.promisedAt || order.estimatedReadyAt;
  const timeFormatted = formatDarTime(targetIso);

  const nowMs = serverNow();
  const targetMs = targetIso ? new Date(targetIso).getTime() : 0;
  const diffMinutes = targetMs > 0 ? Math.round((targetMs - nowMs) / 60000) : 0;

  // Running-late if now is past promised_at + 5 minutes
  const isLate = targetMs > 0 && nowMs > targetMs + 5 * 60 * 1000;

  const supportWhatsApp = supportContact.whatsapp;
  const supportPhone = supportContact.phone;
  const contactPhone = order.restaurantContactPhone;

  const handleCall = () => {
    if (contactPhone) {
      Linking.openURL(`tel:${contactPhone}`);
    }
  };

  const handleHelp = () => {
    if (supportWhatsApp) {
      const cleanPhone = supportWhatsApp.replace(/[^0-9]/g, '');
      const msg = encodeURIComponent(
        translate("customer.arrival.helloINeedHelp", language, { v0: order.orderNumber })
      );
      Linking.openURL(`https://wa.me/${cleanPhone}?text=${msg}`);
      return;
    }
    if (supportPhone) {
      Linking.openURL(`tel:${supportPhone.replace(/[^\d+]/g, '')}`);
      return;
    }
    setTicketModalOpen(true);
  };

  // 3. Late state banner (amber)
  if (isLate) {
    return (
      <View style={styles.cardLate}>
        <View style={styles.headerRow}>
          <View style={styles.lateIconCircle}>
            <Icon name="warning" size={18} color={colors.warning} />
          </View>
          <View style={styles.lateTextWrap}>
            <Text style={styles.lateTitle}>{t('trackingRunningLate')}</Text>
            {timeFormatted ? (
              <Text style={styles.lateSub}>
                {isDelivery ? t('trackingArrivesBy') : t('trackingReadyBy')} {timeFormatted}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.actionsRow}>
          {contactPhone ? (
            <TouchableOpacity style={styles.callBtn} onPress={handleCall} activeOpacity={0.8}>
              <Icon name="phone" size={15} color={colors.white} />
              <Text style={styles.callBtnText}>{t('trackingCallRestaurant')}</Text>
            </TouchableOpacity>
          ) : null}

          {onOpenHelp ? (
            <TouchableOpacity style={styles.helpBtn} onPress={() => onOpenHelp(order)} activeOpacity={0.8}>
              <Icon name="help" size={15} color={colors.textPrimary} />
              <Text style={styles.helpBtnText}>{t('trackingGetHelp') || (translate("customer.arrival.getHelp", language))}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.helpBtn} onPress={handleHelp} activeOpacity={0.8}>
              <Icon
                name={resolveIconName(String(supportWhatsApp ? 'logo-whatsapp' : supportPhone ? 'call-outline' : 'chatbubble-ellipses-outline'))}
                size={15}
                color={colors.textPrimary}
              />
              <Text style={styles.helpBtnText}>{t('trackingGetHelp') || (translate("customer.arrival.getHelp", language))}</Text>
            </TouchableOpacity>
          )}
        </View>
        <SupportTicketModal
          visible={ticketModalOpen}
          orderId={order.id}
          orderNumber={order.orderNumber}
          onClose={() => setTicketModalOpen(false)}
        />
      </View>
    );
  }

  // 4. Normal active tracking arrival state — honest 10-minute time window
  const headingLabel = isDelivery ? t('trackingArrivesBy') : t('trackingReadyBy');
  const honestWindow = formatHonestTimeWindow(order.estimatedReadyAt || order.promisedAt);
  const windowLabel = honestWindow
    ? (isDelivery ? t('arrivesBetweenWindow') : t('readyBetweenWindow'))
        .replace('{start}', honestWindow.start)
        .replace('{end}', honestWindow.end)
    : null;
  const relativeText =
    diffMinutes > 0
      ? t('trackingInMinutes').replace('{min}', String(diffMinutes))
      : diffMinutes === 0
      ? translate("customer.arrival.anyMoment", language)
      : '';

  return (
    <View style={styles.cardActive}>
      <View style={styles.arrivalRow}>
        <View style={styles.leftInfo}>
          <Text style={styles.headingText}>{windowLabel || headingLabel}</Text>
          <View style={styles.timeRow}>
            <Text style={styles.timeBig}>
              {honestWindow ? `${honestWindow.start}–${honestWindow.end}` : timeFormatted || '--:--'}
            </Text>
            {relativeText ? (
              <View style={styles.relativeBadge}>
                <Text style={styles.relativeText}>{relativeText}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.iconCircle}>
          <Icon
            name={resolveIconName(String(isDelivery ? 'bicycle' : 'bag-handle'))}
            size={24}
            color={colors.primary}
          />
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    cardPending: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      marginBottom: Spacing.md,
    },
    titlePending: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
      marginLeft: Spacing.sm,
      flex: 1,
    },
    cardActive: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      marginBottom: Spacing.md,
    },
    arrivalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    leftInfo: {
      flex: 1,
    },
    headingText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginTop: 2,
      gap: Spacing.xs,
    },
    timeBig: {
      ...Typography.H1,
      fontSize: Typography.title.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    relativeBadge: {
      backgroundColor: colors.primary + '15',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: Radii.sm,
      marginLeft: Spacing.xs,
    },
    relativeText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
    },
    iconCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primary + '15',
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardLate: {
      backgroundColor: colors.warning + '12',
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.warning + '40',
      marginBottom: Spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    lateIconCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.warning + '20',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.sm,
    },
    lateTextWrap: {
      flex: 1,
    },
    lateTitle: {
      ...Typography.H3,
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      color: colors.warning,
    },
    lateSub: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 1,
    },
    actionsRow: {
      flexDirection: 'row',
      marginTop: Spacing.md,
      gap: Spacing.sm,
    },
    callBtn: {
      flex: 1,
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingVertical: Spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    callBtnText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.white,
    },
    helpBtn: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: Spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    helpBtnText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
  });
