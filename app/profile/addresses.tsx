import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('profile');
import { AddressCard } from '../../components/profile/AddressCard';
import { AddressForm, AddressFormValues } from '../../components/profile/AddressForm';
import { Icon } from '../../components/ui/Icon';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { CustomerAddressesRepository } from '../../repositories/customerAddresses.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { CustomerSavedAddress } from '../../types/domain';

export default function SavedAddressesScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [addresses, setAddresses] = useState<CustomerSavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CustomerSavedAddress | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) {
      setAddresses([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await CustomerAddressesRepository.list(user.id);
      setAddresses(list);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (values: AddressFormValues) => {
    if (!user?.id) return;
    setSaving(true);
    try {
      if (editing) {
        await CustomerAddressesRepository.update(editing.id, user.id, {
          label: values.label,
          streetAddress: values.streetAddress,
          deliveryInstructions: values.deliveryInstructions || undefined,
          latitude: values.latitude ?? undefined,
          longitude: values.longitude ?? undefined,
        });
      } else {
        await CustomerAddressesRepository.create({
          customerId: user.id,
          label: values.label,
          streetAddress: values.streetAddress,
          deliveryInstructions: values.deliveryInstructions || undefined,
          latitude: values.latitude ?? undefined,
          longitude: values.longitude ?? undefined,
          isDefault: addresses.length === 0,
        });
      }
      setEditing(null);
      setAdding(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleMakeDefault = async (addr: CustomerSavedAddress) => {
    if (!user?.id) return;
    await CustomerAddressesRepository.setDefault(addr.id, user.id);
    await load();
  };

  const handleDelete = async (addr: CustomerSavedAddress) => {
    if (!user?.id) return;
    setAddresses((prev) => prev.filter((a) => a.id !== addr.id));
    await CustomerAddressesRepository.delete(addr.id, user.id);
    showToast({
      message: t('profileAddressesDeletedUndo'),
      type: 'info',
      actionText: t('profileAddressesUndo'),
      onAction: () => {
        void CustomerAddressesRepository.create({
          customerId: user.id,
          label: addr.label,
          streetAddress: addr.streetAddress,
          deliveryInstructions: addr.deliveryInstructions ?? undefined,
          latitude: addr.latitude ?? undefined,
          longitude: addr.longitude ?? undefined,
          isDefault: addr.isDefault,
        }).then(() => load());
      },
    });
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
          {t('profileAddressesTitle')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {adding || editing ? (
          <AddressForm
            initial={editing}
            saving={saving}
            onSave={handleSave}
            onCancel={() => {
              setAdding(false);
              setEditing(null);
            }}
          />
        ) : (
          <>
            <TouchableOpacity
              onPress={() => setAdding(true)}
              style={[styles.addBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Icon name="add" size={18} color={colors.textInverse} />
              <Text style={[styles.addText, { color: colors.textInverse }]}>
                {t('profileAddressesAddCta')}
              </Text>
            </TouchableOpacity>

            {loading ? (
              <View style={styles.list}>
                <Skeleton height={96} borderRadius={12} />
                <Skeleton height={96} borderRadius={12} />
              </View>
            ) : (
              <View style={styles.list}>
                {addresses.map((addr) => (
                  <AddressCard
                    key={addr.id}
                    address={addr}
                    onEdit={setEditing}
                    onMakeDefault={(a) => void handleMakeDefault(a)}
                    onDelete={(a) => void handleDelete(a)}
                  />
                ))}
              </View>
            )}

            <Text style={[styles.footnote, { color: colors.textMuted }]}>
              {t('profileAddressesFootnote')}
            </Text>
          </>
        )}
      </ScrollView>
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
  footnote: { ...Typography.caption, lineHeight: 18 },
});
