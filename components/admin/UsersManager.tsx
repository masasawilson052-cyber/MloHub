import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput } from 'react-native';
import { UserEntity, UserRole } from '../../types/auth';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Customer360Modal } from './three60/Customer360Modal';
import { translate } from '../../i18n/translate';

interface UsersManagerProps {
  users: UserEntity[];
  onToggleSuspendUser?: (userId: string, shouldSuspend: boolean, reason?: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const UsersManager: React.FC<UsersManagerProps> = ({ users, onToggleSuspendUser }) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmUser, setConfirmUser] = useState<{ user: UserEntity; suspend: boolean } | null>(null);
  const [three60UserId, setThree60UserId] = useState<string | null>(null);

  const filtered = users.filter((u) => {
    if (u.role === UserRole.ADMIN || u.role === UserRole.SUPER_ADMIN) return false;
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      String(u.fullName || '').toLowerCase().includes(q) ||
      String(u.email || '').toLowerCase().includes(q) ||
      String(u.phone || '').includes(q)
    );
  });

  const handleConfirm = async () => {
    if (!confirmUser || !onToggleSuspendUser) return;
    try {
      await onToggleSuspendUser(confirmUser.user.id, confirmUser.suspend);
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setConfirmUser(null);
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.appBackground }}>
      <FlatList
        data={filtered}
        keyExtractor={(u) => u.id}
        windowSize={10}
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        removeClippedSubviews
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{t('adminTabUsers')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary }]}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={translate("admin.usersManager.searchUserByName", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.inputPlaceholder}
            />
            <View style={styles.chipRow}>
              {(['ALL', UserRole.CUSTOMER, UserRole.RESTAURANT_OWNER] as const).map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.chip, { backgroundColor: roleFilter === r ? colors.primary : colors.card, borderColor: colors.border }]}
                  onPress={() => setRoleFilter(r)}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: roleFilter === r ? colors.onPrimary : colors.textPrimary }}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        }
        renderItem={({ item: u }) => {
          const isSuspended = (u as any).status === 'SUSPENDED' || Boolean((u as any).isSuspended);
          return (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: colors.textPrimary }}>{u.fullName || u.email}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>{u.email} • {u.role}</Text>
                </View>
                <TouchableOpacity onPress={() => setThree60UserId(u.id)}>
                  <Text style={{ color: colors.primary, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' }}>
                    {t('admin.three60.customer.viewBtn')}
                  </Text>
                </TouchableOpacity>
                {onToggleSuspendUser && (
                  <TouchableOpacity onPress={() => setConfirmUser({ user: u, suspend: !isSuspended })}>
                    <Text style={{ color: isSuspended ? colors.success : colors.danger, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' }}>
                      {isSuspended ? (translate("admin.usersManager.reactivate", isSw ? 'sw' : 'en')) : (translate("admin.restaurantAction.suspend", isSw ? 'sw' : 'en'))}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        }}
      />

      <ConfirmSheet
        visible={Boolean(confirmUser)}
        title={confirmUser?.suspend ? (translate("admin.usersManager.suspendUser", isSw ? 'sw' : 'en')) : (translate("admin.usersManager.reactivateUser", isSw ? 'sw' : 'en'))}
        message={confirmUser ? `${confirmUser.user.fullName || confirmUser.user.email}` : ''}
        confirmLabel={t('adminConfirm')}
        cancelLabel={t('adminCancel')}
        confirmVariant={confirmUser?.suspend ? 'danger' : 'primary'}
        onCancel={() => setConfirmUser(null)}
        onConfirm={() => void handleConfirm()}
      />
      <Customer360Modal
        visible={Boolean(three60UserId)}
        userId={three60UserId}
        onClose={() => setThree60UserId(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
