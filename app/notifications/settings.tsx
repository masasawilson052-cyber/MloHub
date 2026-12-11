import React, { useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { WebPushAlertButton } from '../../components/common/WebPushAlertButton';

export default function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const router = useRouter();
  const { language } = useLanguage();
  const { preferences, updatePreference } = useNotifications();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [savedToast, setSavedToast] = useState(false);

  const handleToggle = async (key: any, val: boolean) => {
    try {
      await updatePreference(key, val);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } catch (err) {
      console.warn('[NotificationSettings] handleToggle error:', err);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header */}
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>
            {language === 'sw' ? 'Mipangilio ya Taarifa' : 'Notification Preferences'}
          </Text>
          <Text style={styles.headerSub}>
            {language === 'sw' ? 'Chagua jinsi ya kupokea taarifa za oda zako' : 'Choose how you receive order updates'}
          </Text>
        </View>
      </View>

      {/* Toast */}
      {savedToast && (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText}>
            {language === 'sw' ? '✓ Mipangilio imehifadhiwa' : '✓ Preferences saved'}
          </Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.largeScreenContainer,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* SECTION 1: DELIVERY CHANNELS */}
        <Text style={styles.sectionHeader}>
          {language === 'sw' ? 'NJIA ZA TAARIFA' : 'NOTIFICATION CHANNELS'}
        </Text>
        <View style={{ marginBottom: 12, marginHorizontal: -16 }}>
          <WebPushAlertButton variant="customer" />
        </View>
        <View style={styles.groupCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {language === 'sw' ? 'Ujumbe Mfupi (SMS)' : 'SMS Messages'}
              </Text>
              <Text style={styles.settingSub}>
                {language === 'sw'
                  ? 'Taarifa za oda kwa njia ya SMS hata ukiwa nje ya mtandao'
                  : 'Receive SMS alerts for order confirmation, arrival, and ready times'}
              </Text>
            </View>
            <Switch
              value={preferences.smsEnabled}
              onValueChange={(val) => handleToggle('smsEnabled', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {language === 'sw' ? 'Taarifa za Simu (Push)' : 'Push Notifications'}
              </Text>
              <Text style={styles.settingSub}>
                {language === 'sw'
                  ? 'Pokea arifa za haraka kwenye skrini ya simu yako'
                  : 'Receive instant push updates when the food is out for delivery'}
              </Text>
            </View>
            <Switch
              value={preferences.pushEnabled}
              onValueChange={(val) => handleToggle('pushEnabled', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>
        </View>

        {/* SECTION 2: ORDER & DINING UPDATES */}
        <Text style={styles.sectionHeader}>
          {language === 'sw' ? 'AINA ZA TAARIFA' : 'NOTIFICATION CATEGORIES'}
        </Text>
        <View style={styles.groupCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {language === 'sw' ? 'Taarifa za Malipo' : 'Payment Confirmations'}
              </Text>
              <Text style={styles.settingSub}>
                {language === 'sw'
                  ? 'Uthibitisho wa malipo na marejesho ya fedha'
                  : 'Payment receipts and refund status notifications'}
              </Text>
            </View>
            <Switch
              value={preferences.paymentNotifications}
              onValueChange={(val) => handleToggle('paymentNotifications', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {language === 'sw' ? 'Taarifa za Meza' : 'Reservation Updates'}
              </Text>
              <Text style={styles.settingSub}>
                {language === 'sw'
                  ? 'Pokea taarifa mgahawa unapothibitisha nafasi yako'
                  : 'Table booking confirmations and reservation updates'}
              </Text>
            </View>
            <Switch
              value={preferences.reservationUpdates}
              onValueChange={(val) => handleToggle('reservationUpdates', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {language === 'sw' ? 'Punguzo na Matoleo' : 'Offers & Promotions'}
              </Text>
              <Text style={styles.settingSub}>
                {language === 'sw'
                  ? 'Pata punguzo maalum na chakula kipya kwenye mikahawa unayopenda'
                  : 'Deals, coupons, and newly added menus near you'}
              </Text>
            </View>
            <Switch
              value={preferences.offersPromotions}
              onValueChange={(val) => handleToggle('offersPromotions', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
      gap: Spacing.md,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      justifyContent: 'center',
      alignItems: 'center',
    },
    titleWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
    },
    headerSub: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    toastBanner: {
      backgroundColor: colors.successSoft,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      borderBottomWidth: 1,
      borderBottomColor: colors.success,
    },
    toastText: {
      color: colors.success,
      fontSize: 13,
      fontWeight: '600',
      textAlign: 'center',
    },
    scrollContent: {
      padding: Spacing.lg,
    },
    largeScreenContainer: {
      maxWidth: 720,
      alignSelf: 'center',
      width: '100%',
    },
    sectionHeader: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: Spacing.sm,
      marginTop: Spacing.md,
    },
    groupCard: {
      backgroundColor: colors.surface,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      paddingHorizontal: Spacing.md,
      marginBottom: Spacing.md,
      ...Shadows.sm,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    settingTextWrap: {
      flex: 1,
      marginRight: Spacing.md,
    },
    settingLabel: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
    },
    settingSub: {
      fontSize: 12,
      color: colors.textMuted,
      lineHeight: 16,
      marginTop: 2,
    },
  });
}
