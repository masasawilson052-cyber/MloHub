import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Radii } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { PublicPlatformSwitches } from '../../types/platformSwitches';
import { SupportTicketForm } from '../common/SupportTicketForm';
import { Button } from '../ui/Button';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

interface SupportModalProps {
  visible: boolean;
  onClose: () => void;
}

export const SupportModal: React.FC<SupportModalProps> = ({ visible, onClose }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { language } = useLanguage();
  const isSw = language === 'sw';
  const [switches, setSwitches] = useState<PublicPlatformSwitches | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showTicketForm, setShowTicketForm] = useState(false);

  useEffect(() => {
    let isMounted = true;
    if (visible) {
      setIsLoading(true);
      PlatformSwitchesRepository.getPublicSwitches(true)
        .then((res) => {
          if (isMounted) {
            setSwitches(res);
            setIsLoading(false);
          }
        })
        .catch(() => {
          if (isMounted) setIsLoading(false);
        });
    }
    return () => {
      isMounted = false;
    };
  }, [visible]);

  if (!visible) return null;

  const phone = (switches?.supportContact.phone || '').trim();
  const whatsapp = (switches?.supportContact.whatsapp || '').trim();
  const email = (switches?.supportContact.email || '').trim();
  const hours = (switches?.supportContact.hours || '').trim() || '07:00 - 23:00 EAT';
  const hasDirectContact = Boolean(phone || whatsapp);

  const handleCall = () => {
    if (!phone) return;
    Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);
  };

  const handleWhatsApp = () => {
    if (!whatsapp) return;
    const clean = whatsapp.replace(/[^0-9]/g, '');
    const msg = encodeURIComponent(translate("customer.support.helloMlohubINeed", isSw ? 'sw' : 'en'));
    Linking.openURL(`https://wa.me/${clean}?text=${msg}`);
  };

  const handleEmail = () => {
    if (!email) return;
    Linking.openURL(`mailto:${email}?subject=MloHub%20Customer%20Support`);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>
                {translate("customer.support.helpCustomerSupport", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={styles.subtitle}>
                {translate("customer.support.officialTanzaniaOperationsSupport", isSw ? 'sw' : 'en')}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            {isLoading ? (
              <View style={styles.center}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.cardSub}>
                  {translate("customer.support.loadingSupportDetails", isSw ? 'sw' : 'en')}
                </Text>
              </View>
            ) : (
              <>
                {Boolean(whatsapp) && (
                  <View style={styles.card}>
                    <View style={styles.iconCircle}>
                      <Ionicons name="logo-whatsapp" size={22} color={colors.success} />
                    </View>
                    <View style={styles.cardContent}>
                      <Text style={styles.cardTitle}>{translate("common.ui.whatsapp")}</Text>
                      <Text style={styles.cardVal}>{whatsapp}</Text>
                      <Text style={styles.cardSub}>{hours}</Text>
                    </View>
                    <TouchableOpacity onPress={handleWhatsApp} style={styles.actionBtn}>
                      <Text style={styles.actionBtnText}>{translate("customer.support.chat", isSw ? 'sw' : 'en')}</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {Boolean(phone) && (
                  <View style={styles.card}>
                    <View style={styles.iconCircle}>
                      <Ionicons name="call-outline" size={22} color={colors.primary} />
                    </View>
                    <View style={styles.cardContent}>
                      <Text style={styles.cardTitle}>
                        {translate("customer.support.telephoneDesk", isSw ? 'sw' : 'en')}
                      </Text>
                      <Text style={styles.cardVal}>{phone}</Text>
                      <Text style={styles.cardSub}>{hours}</Text>
                    </View>
                    <TouchableOpacity onPress={handleCall} style={styles.actionBtn}>
                      <Text style={styles.actionBtnText}>{translate("customer.support.call", isSw ? 'sw' : 'en')}</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {Boolean(email) && (
                  <View style={styles.card}>
                    <View style={[styles.iconCircle, { backgroundColor: colors.infoSoft }]}>
                      <Ionicons name="mail-outline" size={22} color={colors.info} />
                    </View>
                    <View style={styles.cardContent}>
                      <Text style={styles.cardTitle}>
                        {translate("customer.support.officialSupportEmail", isSw ? 'sw' : 'en')}
                      </Text>
                      <Text style={styles.cardVal}>{email}</Text>
                    </View>
                    <TouchableOpacity onPress={handleEmail} style={styles.actionBtn}>
                      <Text style={styles.actionBtnText}>{translate("common.ui.email")}</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {!hasDirectContact || showTicketForm ? (
                  <SupportTicketForm />
                ) : (
                  <TouchableOpacity
                    style={styles.messageToggle}
                    onPress={() => setShowTicketForm(true)}
                  >
                    <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.primary} />
                    <Text style={styles.messageToggleText}>
                      {translate("customer.support.sendUsAMessage", isSw ? 'sw' : 'en')}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}

            <Button
              title={translate("customer.orders.close", isSw ? 'sw' : 'en')}
              onPress={onClose}
              variant="outline"
              size="md"
              fullWidth={true}
              style={{ marginTop: Spacing.sm }}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      maxHeight: '88%',
      paddingBottom: 24,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: Spacing.lg,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    title: { fontSize: Typography.heading.fontSize, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, marginTop: 2 },
    closeBtn: { padding: 6 },
    scroll: { padding: Spacing.lg },
    center: { paddingVertical: 30, alignItems: 'center', gap: 8 },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.appBackground,
      borderRadius: Radii.md,
      padding: Spacing.md,
      marginBottom: Spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 12,
    },
    iconCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.successSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardContent: { flex: 1 },
    cardTitle: { fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.textSecondary, textTransform: 'uppercase' },
    cardVal: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary, marginVertical: 2 },
    cardSub: { fontSize: Typography.caption.fontSize, color: colors.textMuted },
    actionBtn: {
      backgroundColor: colors.primary,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: Radii.full,
    },
    actionBtnText: { color: colors.onPrimary, fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
    messageToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 12,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
      marginVertical: Spacing.sm,
    },
    messageToggleText: { color: colors.primary, fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  });
