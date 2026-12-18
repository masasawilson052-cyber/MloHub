import React, { useCallback, useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ADMIN_STAFF_ROLES, UserEntity, UserRole } from '../../types/auth';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { formatDateTime } from '../../utils/format';
import {
  AdminStaffMember,
  AdminStaffRepository,
} from '../../repositories/adminStaff.repository';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Icon } from '../ui/Icon';
import { SectionHeader } from '../ui/SectionHeader';
import { Skeleton } from '../ui/Skeleton';
import { TextField } from '../ui/TextField';

interface AdminUsersManagerProps {
  currentUserId?: string;
  currentUserRole?: UserRole | string;
  adminUsers: UserEntity[];
  onGrantAdmin: (email: string, fullName: string, role: UserRole.ADMIN | UserRole.SUPER_ADMIN) => Promise<void>;
  onRevokeAdmin: (userId: string) => Promise<void>;
  language?: 'en' | 'sw';
}

function mapStaffError(err: unknown, t: (key: string) => string): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (msg.includes('SELF_ROLE_CHANGE_FORBIDDEN')) return t('admin.staff.selfRoleError');
  if (msg.includes('SELF_DEACTIVATE_FORBIDDEN')) return t('admin.staff.selfDeactivateError');
  if (msg.includes('LAST_SUPER_ADMIN_FORBIDDEN')) return t('admin.staff.lastSuperAdminError');
  if (msg.includes('SUPER_ADMIN_REQUIRED')) return t('admin.staff.superAdminOnlyError');
  return msg || t('adminActionFailed');
}

export const AdminUsersManager: React.FC<AdminUsersManagerProps> = ({
  currentUserId,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [staff, setStaff] = useState<AdminStaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRoles, setInviteRoles] = useState<UserRole[]>([UserRole.OPERATIONS]);
  const [inviteReason, setInviteReason] = useState('');

  const [editingMember, setEditingMember] = useState<AdminStaffMember | null>(null);
  const [editRoles, setEditRoles] = useState<UserRole[]>([]);
  const [statusTarget, setStatusTarget] = useState<AdminStaffMember | null>(null);

  const loadRoster = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await AdminStaffRepository.listStaff();
      setStaff(rows);
    } catch (e) {
      showToast({ message: mapStaffError(e, t), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const toggleRole = (list: UserRole[], role: UserRole): UserRole[] =>
    list.includes(role) ? list.filter((r) => r !== role) : [...list, role];

  const handleInvite = async () => {
    if (!inviteEmail.trim() || !inviteEmail.includes('@') || inviteRoles.length === 0) {
      showToast({ message: t('admin.staff.invalidInput'), type: 'error' });
      return;
    }
    setSubmitting(true);
    try {
      await AdminStaffRepository.inviteStaff({
        email: inviteEmail.trim(),
        fullName: inviteName.trim(),
        roles: inviteRoles,
        reason: inviteReason.trim() || undefined,
      });
      showToast({
        message: t('admin.staff.inviteSuccess', { email: inviteEmail.trim() }),
        type: 'success',
      });
      setInviteEmail('');
      setInviteName('');
      setInviteReason('');
      await loadRoster();
    } catch (e) {
      showToast({ message: mapStaffError(e, t), type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRoles = async () => {
    if (!editingMember || editRoles.length === 0) return;
    setSubmitting(true);
    try {
      await AdminStaffRepository.updateStaffRoles(editingMember.id, editRoles);
      showToast({
        message: t('admin.staff.rolesUpdated', { name: editingMember.full_name }),
        type: 'success',
      });
      setEditingMember(null);
      await loadRoster();
    } catch (e) {
      showToast({ message: mapStaffError(e, t), type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusTarget) return;
    const nextActive = statusTarget.status !== 'ACTIVE';
    setSubmitting(true);
    try {
      await AdminStaffRepository.setStaffActive(statusTarget.id, nextActive);
      showToast({
        message: t('admin.staff.statusUpdated', { name: statusTarget.full_name }),
        type: 'success',
      });
      setStatusTarget(null);
      await loadRoster();
    } catch (e) {
      showToast({ message: mapStaffError(e, t), type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.headerBlock}>
        <Text style={styles.title}>{t('admin.staff.title')}</Text>
        <Text style={styles.subtitle}>{t('admin.staff.subtitle')}</Text>
      </View>

      <Card style={styles.card}>
        <SectionHeader title={t('admin.staff.inviteSectionTitle')} />
        <View style={styles.formGrid}>
          <TextField
            label={t('admin.staff.emailLabel')}
            placeholder={t('admin.staff.emailPlaceholder')}
            value={inviteEmail}
            onChangeText={setInviteEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <TextField
            label={t('admin.staff.fullNameLabel')}
            placeholder={t('admin.staff.fullNamePlaceholder')}
            value={inviteName}
            onChangeText={setInviteName}
          />
          <TextField
            label={t('admin.staff.reasonLabel')}
            placeholder={t('admin.staff.reasonPlaceholder')}
            value={inviteReason}
            onChangeText={setInviteReason}
          />
        </View>
        <Text style={styles.fieldLabel}>{t('admin.staff.rolesLabel')}</Text>
        <View style={styles.chipWrap}>
          {ADMIN_STAFF_ROLES.map((role) => (
            <Chip
              key={role}
              label={t(`admin.staff.roles.${role}`)}
              selected={inviteRoles.includes(role)}
              onPress={() => setInviteRoles((prev) => toggleRole(prev, role))}
            />
          ))}
        </View>
        <Button
          title={t('admin.staff.inviteButton')}
          onPress={() => void handleInvite()}
          loading={submitting}
          disabled={submitting}
        />
      </Card>

      <Card style={styles.card}>
        <SectionHeader title={t('admin.staff.rosterTitle', { count: staff.length })} />
        {loading ? (
          <View style={styles.skeletonCol}>
            <Skeleton height={64} />
            <Skeleton height={64} />
          </View>
        ) : staff.length === 0 ? (
          <Text style={styles.emptyText}>{t('admin.staff.emptyRoster')}</Text>
        ) : (
          <View style={styles.rosterList}>
            {staff.map((member) => {
              const isSelf = member.id === currentUserId;
              const isActive = member.status === 'ACTIVE';
              const rolesList = Array.isArray(member.roles) && member.roles.length > 0 ? member.roles : [member.role];
              return (
                <View key={member.id} style={styles.memberRow}>
                  <View style={styles.memberMain}>
                    <View style={styles.memberNameRow}>
                      <Text style={styles.memberName}>{member.full_name}</Text>
                      <Badge
                        label={isActive ? t('admin.staff.statusActive') : t('admin.staff.statusSuspended')}
                        variant={isActive ? 'success' : 'error'}
                      />
                      <Badge
                        label={member.mfa_enabled ? t('admin.staff.mfaVerified') : t('admin.staff.mfaPending')}
                        variant={member.mfa_enabled ? 'info' : 'warning'}
                      />
                    </View>
                    <Text style={styles.memberEmail}>{member.email}</Text>
                    <Text style={styles.memberMeta}>
                      {member.last_sign_in_at
                        ? t('admin.staff.lastSignIn', {
                            time: formatDateTime(member.last_sign_in_at, language),
                          })
                        : t('admin.staff.neverSignedIn')}
                    </Text>
                    <View style={styles.chipWrap}>
                      {rolesList.map((r) => (
                        <Badge key={r} label={t(`admin.staff.roles.${r}`)} variant="neutral" />
                      ))}
                    </View>
                  </View>

                  {!isSelf && (
                    <View style={styles.memberActions}>
                      <Button
                        variant="secondary"
                        size="sm"
                        title={t('admin.staff.editRolesButton')}
                        onPress={() => {
                          setEditingMember(member);
                          setEditRoles(rolesList);
                        }}
                      />
                      <Button
                        variant={isActive ? 'destructive' : 'secondary'}
                        size="sm"
                        title={isActive ? t('admin.staff.deactivateButton') : t('admin.staff.reactivateButton')}
                        onPress={() => setStatusTarget(member)}
                      />
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </Card>

      <Modal
        visible={Boolean(editingMember)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingMember(null)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Icon name="shield" size={20} color={colors.primary} />
              <Text style={styles.modalTitle}>{editingMember?.full_name}</Text>
            </View>
            <View style={styles.chipWrap}>
              {ADMIN_STAFF_ROLES.map((role) => (
                <Chip
                  key={role}
                  label={t(`admin.staff.roles.${role}`)}
                  selected={editRoles.includes(role)}
                  onPress={() => setEditRoles((prev) => toggleRole(prev, role))}
                />
              ))}
            </View>
            <View style={styles.modalActions}>
              <Button
                variant="secondary"
                title={t('admin.staff.cancelButton')}
                onPress={() => setEditingMember(null)}
              />
              <Button
                title={t('admin.staff.saveRolesButton')}
                onPress={() => void handleSaveRoles()}
                loading={submitting}
                disabled={submitting || editRoles.length === 0}
              />
            </View>
          </Card>
        </View>
      </Modal>

      <ConfirmSheet
        visible={Boolean(statusTarget)}
        title={
          statusTarget?.status === 'ACTIVE'
            ? t('admin.staff.deactivateTitle')
            : t('admin.staff.reactivateTitle')
        }
        message={
          statusTarget?.status === 'ACTIVE'
            ? t('admin.staff.deactivateMessage', { name: statusTarget?.full_name || '' })
            : t('admin.staff.reactivateMessage', { name: statusTarget?.full_name || '' })
        }
        confirmLabel={
          statusTarget?.status === 'ACTIVE'
            ? t('admin.staff.deactivateButton')
            : t('admin.staff.reactivateButton')
        }
        confirmVariant={statusTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
        isLoading={submitting}
        onCancel={() => setStatusTarget(null)}
        onConfirm={() => void handleConfirmStatus()}
      />
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: 16, gap: 16, maxWidth: 960, width: '100%', alignSelf: 'center' },
    headerBlock: { gap: 4 },
    title: { fontSize: Typography.title.fontSize, fontWeight: '800', color: colors.textPrimary },
    subtitle: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary },
    card: { padding: 16, gap: 12 },
    formGrid: { gap: 10 },
    fieldLabel: { fontSize: Typography.label.fontSize, fontWeight: '700', color: colors.textPrimary },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    skeletonCol: { gap: 10 },
    emptyText: { color: colors.textMuted, fontSize: Typography.bodySmall.fontSize },
    rosterList: { gap: 12 },
    memberRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    memberMain: { flex: 1, minWidth: 240, gap: 6 },
    memberNameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    memberName: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary },
    memberEmail: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary },
    memberMeta: { fontSize: Typography.caption.fontSize, color: colors.textMuted },
    memberActions: { flexDirection: 'row', gap: 8 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    modalCard: { width: '100%', maxWidth: 460, padding: 20, gap: 16 },
    modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    modalTitle: { fontSize: Typography.heading.fontSize, fontWeight: '700', color: colors.textPrimary },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  });
