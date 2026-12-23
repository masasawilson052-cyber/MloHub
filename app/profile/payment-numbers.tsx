import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('profile');
import { AddPaymentNumberSheet } from '../../components/profile/AddPaymentNumberSheet';
import { PaymentNumberCard } from '../../components/profile/PaymentNumberCard';
import { Icon } from '../../components/ui/Icon';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import {
  MobileMoneyDbMethod,
  PaymentNumbersRepository,
  SavedPaymentNumber,
} from '../../repositories/paymentNumbers.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export default function PaymentNumbersScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [numbers, setNumbers] = useState<SavedPaymentNumber[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setNumbers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setNumbers(await PaymentNumbersRepository.list());
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (
    method: MobileMoneyDbMethod,
    msisdn: string,
    makeDefault: boolean
  ) => {
    if (numbers.length >= 5) {
      showToast({ message: t('profilePaymentLimitError'), type: 'error' });
      return;
    }
    setSaving(true);
    try {
      await PaymentNumbersRepository.add(method, msisdn, makeDefault);
      setSheetOpen(false);
      await load();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('MAX_5') || msg.includes('LIMIT')) {
        showToast({ message: t('profilePaymentLimitError'), type: 'error' });
      } else {
        showToast({ message: msg || t('discoveryLoadError'), type: 'error' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleMakeDefault = async (item: SavedPaymentNumber) => {
    await PaymentNumbersRepository.setDefault(item.id);
    await load();
  };

  const handleRemove = async (item: SavedPaymentNumber) => {
    try {
      await PaymentNumbersRepository.remove(item.id);
      setNumbers((prev) => prev.filter((n) => n.id !== item.id));
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('PAYMENT_PENDING_ON_NUMBER')) {
        showToast({ message: t('profilePaymentPendingError'), type: 'error' });
      } else {
        showToast({ message: msg || t('discoveryLoadError'), type: 'error' });
      }
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('profileBackLabel')}
        >
          <Icon name="back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {t('profilePaymentTitle')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.intro, { color: colors.textSecondary }]}>
          {t('profilePaymentIntro')}
        </Text>

        <TouchableOpacity
          onPress={() => {
            if (numbers.length >= 5) {
              showToast({ message: t('profilePaymentLimitError'), type: 'error' });
              return;
            }
            setSheetOpen(true);
          }}
          style={[styles.addBtn, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
        >
          <Icon name="add" size={18} color={colors.textInverse} />
          <Text style={[styles.addText, { color: colors.textInverse }]}>
            {t('profilePaymentAddBtn')}
          </Text>
        </TouchableOpacity>

        {loading ? (
          <View style={styles.list}>
            <Skeleton height={84} borderRadius={12} />
            <Skeleton height={84} borderRadius={12} />
          </View>
        ) : (
          <View style={styles.list}>
            {numbers.map((item) => (
              <PaymentNumberCard
                key={item.id}
                item={item}
                onMakeDefault={(n) => void handleMakeDefault(n)}
                onRemove={(n) => void handleRemove(n)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <AddPaymentNumberSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSave={handleSave}
        saving={saving}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  headerTitle: { ...Typography.heading },
  content: {
    padding: Spacing.md,
    gap: Spacing.md,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  intro: { ...Typography.body },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
  },
  addText: { ...Typography.label },
  list: { gap: Spacing.sm },
});
