import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UserEntity, UserRole } from '../../db/types';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { translate } from '../../i18n/translate';

interface AdminUsersManagerProps {
  currentUserId?: string;
  currentUserRole?: UserRole | string;
  adminUsers: UserEntity[];
  onGrantAdmin: (email: string, fullName: string, role: UserRole.ADMIN | UserRole.SUPER_ADMIN) => Promise<void>;
  onRevokeAdmin: (userId: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const AdminUsersManager: React.FC<AdminUsersManagerProps> = ({
  currentUserId,
  currentUserRole,
  adminUsers,
  onGrantAdmin,
  onRevokeAdmin,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';
  const isSuperAdmin = currentUserRole === UserRole.SUPER_ADMIN || currentUserRole === 'SUPER_ADMIN';

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole.ADMIN | UserRole.SUPER_ADMIN>(UserRole.ADMIN);
  const [submitting, setSubmitting] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<UserEntity | null>(null);

  if (!isSuperAdmin) {
    return (
      <View style={[styles.restricted, { backgroundColor: colors.appBackground }]}>
        <Ionicons name="lock-closed-outline" size={48} color={colors.danger} />
        <Text style={[styles.restrictedTitle, { color: colors.textPrimary }]}>
          {translate("admin.adminUsersManager.superAdminAccessRequired", isSw ? 'sw' : 'en')}
        </Text>
      </View>
    );
  }

  const handleGrant = async () => {
    if (!inviteEmail.trim() || !inviteName.trim()) {
      showToast({
        message: translate("admin.adminUsersManager.pleaseEnterEmailAddress", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setSubmitting(true);
    try {
      await onGrantAdmin(inviteEmail.trim(), inviteName.trim(), selectedRole);
      showToast({
        message: translate("admin.adminUsersManager.adminAccessGrantedTo", isSw ? 'sw' : 'en', { v0: inviteName }),
        type: 'success',
      });
      setInviteEmail('');
      setInviteName('');
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const requestRevoke = (target: UserEntity) => {
    if (target.id === currentUserId) {
      showToast({
        message: translate("admin.adminUsersManager.youCannotRevokeYour", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    const superAdmins = adminUsers.filter((u) => u.role === UserRole.SUPER_ADMIN);
    if (target.role === UserRole.SUPER_ADMIN && superAdmins.length <= 1) {
      showToast({
        message: translate("admin.adminUsersManager.cannotRevokeTheSole", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setRevokeTarget(target);
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setSubmitting(true);
    try {
      await onRevokeAdmin(revokeTarget.id);
      showToast({
        message: translate("admin.adminUsersManager.accessRevokedFor", isSw ? 'sw' : 'en', { v0: revokeTarget.fullName }),
        type: 'success',
      });
      setRevokeTarget(null);
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.appBackground }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('adminTabAdminUsers')}</Text>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>
          {translate("admin.adminUsersManager.grantAdministratorAccess", isSw ? 'sw' : 'en')}
        </Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={inviteName}
          onChangeText={setInviteName}
          placeholder={translate("admin.adminUsersManager.fullName", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.inputPlaceholder}
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={inviteEmail}
          onChangeText={setInviteEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="admin@mlohub.co.tz"
          placeholderTextColor={colors.inputPlaceholder}
        />
        <View style={styles.chipRow}>
          {([UserRole.ADMIN, UserRole.SUPER_ADMIN] as const).map((r) => (
            <TouchableOpacity
              key={r}
              style={[styles.chip, { backgroundColor: selectedRole === r ? colors.primary : colors.surfaceInteractive, borderColor: colors.border }]}
              onPress={() => setSelectedRole(r)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: selectedRole === r ? colors.onPrimary : colors.textPrimary }}>{r}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity disabled={submitting} style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleGrant}>
          {submitting ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.btnText}>{translate("admin.adminUsersManager.grantAccess", isSw ? 'sw' : 'en')}</Text>}
        </TouchableOpacity>
      </View>

      {adminUsers.map((u) => (
        <View key={u.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.rowTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heading, { color: colors.textPrimary }]}>{u.fullName || u.email}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>{u.email} • {u.role}</Text>
            </View>
            {u.id !== currentUserId && (
              <TouchableOpacity onPress={() => requestRevoke(u)}>
                <Text style={{ color: colors.danger, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' }}>
                  {translate("admin.adminUsersManager.revoke", isSw ? 'sw' : 'en')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}

      <ConfirmSheet
        visible={Boolean(revokeTarget)}
        title={translate("admin.adminUsersManager.revokeAdminAccess", isSw ? 'sw' : 'en')}
        message={revokeTarget ? `${revokeTarget.fullName} (${revokeTarget.email})` : ''}
        confirmLabel={t('adminConfirm')}
        cancelLabel={t('adminCancel')}
        confirmVariant="danger"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void confirmRevoke()}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  restricted: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  restrictedTitle: { fontSize: Typography.heading.fontSize, fontWeight: '900', textAlign: 'center' },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  btn: { paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
