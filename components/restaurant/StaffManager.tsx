import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { RestaurantRole } from '../../types/auth';
import { Button } from '../ui/Button';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './staff/staffStyles';
import { translate } from '../../i18n/translate';

export interface StaffMember {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone?: string;
  role: RestaurantRole;
  isActive: boolean;
  joinedAt: string;
  invitationToken?: string;
}

export interface StaffManagerProps {
  staffList: StaffMember[];
  currentUserId: string;
  userRole?: RestaurantRole;
  onInviteStaff?: (email: string, role: RestaurantRole, fullName: string) => Promise<void>;
  onChangeRole: (membershipId: string, newRole: RestaurantRole) => Promise<void>;
  onDeactivateStaff: (membershipId: string) => Promise<void>;
  language?: 'en' | 'sw';
}

const ROLES: { role: RestaurantRole; label: string; desc: string }[] = [
  { role: 'OWNER', label: 'Owner', desc: 'Full permissions including finances and staff' },
  { role: 'MANAGER', label: 'Manager', desc: 'Operational control of orders, menu, reviews and settings' },
  { role: 'CHEF', label: 'Head Chef', desc: 'Access to incoming orders, kitchen queue and menu availability' },
  { role: 'STAFF', label: 'Service Staff', desc: 'Read-only order view and table reservation management' },
  { role: 'DELIVERY', label: 'Delivery Rider', desc: 'Sees assigned delivery orders, masked phone, pin and handoff code' },
];

export const StaffManager: React.FC<StaffManagerProps> = ({
  staffList,
  currentUserId,
  userRole = 'OWNER',
  onInviteStaff,
  onChangeRole,
  onDeactivateStaff,
  language = 'en',
}) => {
  const canManageOwnership = userRole === 'OWNER';
  const assignableRoles = canManageOwnership ? ROLES : ROLES.filter((r) => r.role !== 'OWNER');
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [inviteModalVisible, setInviteModalVisible] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<RestaurantRole>('STAFF');
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);

  // Role Edit Modal & Remove ConfirmSheet
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [selectedNewRole, setSelectedNewRole] = useState<RestaurantRole>('STAFF');
  const [isSubmittingRole, setIsSubmittingRole] = useState(false);
  const [pendingDeactivate, setPendingDeactivate] = useState<StaffMember | null>(null);

  const activeOwnersCount = staffList.filter((m) => m.role === 'OWNER' && m.isActive).length;

  const handleOpenEditRole = (member: StaffMember) => {
    setEditingMember(member);
    setSelectedNewRole(member.role);
  };

  const handleConfirmRoleChange = async () => {
    if (!editingMember) return;
    if (editingMember.role === 'OWNER' && selectedNewRole !== 'OWNER' && activeOwnersCount <= 1) {
      showToast({ message: t('portalStaffLastOwnerGuard'), type: 'warning' });
      return;
    }

    try {
      setIsSubmittingRole(true);
      await onChangeRole(editingMember.id, selectedNewRole);
      setEditingMember(null);
      showToast({ message: t('portalStaffRoleUpdated'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalErrorTitle'), type: 'error' });
    } finally {
      setIsSubmittingRole(false);
    }
  };

  const handleDeactivate = (member: StaffMember) => {
    if (member.role === 'OWNER' && activeOwnersCount <= 1) {
      showToast({ message: t('portalStaffLastOwnerGuard'), type: 'warning' });
      return;
    }
    setPendingDeactivate(member);
  };

  const handleConfirmInvite = async () => {
    if (!onInviteStaff) return;
    if (!inviteEmail.trim() || !inviteName.trim()) {
      showToast({
        message: translate("restaurant.staffManager.pleaseProvideStaffFull", language),
        type: 'warning',
      });
      return;
    }
    try {
      setIsSubmittingInvite(true);
      await onInviteStaff(inviteEmail.trim(), inviteRole, inviteName.trim());
      setInviteModalVisible(false);
      setInviteEmail('');
      setInviteName('');
      showToast({ message: t('portalStaffInvited'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalStaffInviteFailed'), type: 'error' });
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topRow}>
        <View>
          <Text style={styles.title}>{t('portalStaff')}</Text>
          <Text style={styles.sub}>
            {translate("restaurant.staffManager.manageTeamMembersAnd", language)}
          </Text>
        </View>

        {Boolean(onInviteStaff) && (
          <Button
            title={translate("restaurant.staffManager.inviteStaff", language)}
            onPress={() => setInviteModalVisible(true)}
            variant="primary"
            size="sm"
          />
        )}
      </View>

      {/* Staff List */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContainer}>
        {staffList.map((member) => (
          <View key={member.id} style={styles.memberCard}>
            <View style={styles.memberLeft}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{member.fullName.charAt(0).toUpperCase()}</Text>
              </View>

              <View style={styles.memberDetails}>
                <View style={styles.nameRow}>
                  <Text style={styles.memberName}>{member.fullName}</Text>
                  {member.userId === currentUserId && (
                    <View style={styles.youBadge}>
                      <Text style={styles.youBadgeText}>{translate("portal.ui.you")}</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.memberEmail}>{member.email}</Text>
                {member.phone && <Text style={styles.memberPhone}>{member.phone}</Text>}
              </View>
            </View>

            <View style={styles.memberRight}>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{member.role}</Text>
              </View>

              {(canManageOwnership || member.role !== 'OWNER') && (
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => handleOpenEditRole(member)}
                  >
                    <Text style={styles.actionBtnText}>{translate("portal.ui.changeRole")}</Text>
                  </TouchableOpacity>

                  {member.userId !== currentUserId && member.isActive && (
                    <TouchableOpacity
                      style={[styles.actionBtn, { borderColor: colors.danger }]}
                      onPress={() => handleDeactivate(member)}
                    >
                      <Text style={[styles.actionBtnText, { color: colors.danger }]}>{translate("portal.ui.deactivate")}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Invite Modal */}
      <Modal visible={inviteModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{translate("portal.ui.inviteTeamMember")}</Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setInviteModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{translate("portal.ui.fullName")}</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. Juma Hamisi"
                value={inviteName}
                onChangeText={setInviteName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{translate("portal.ui.emailAddress")}</Text>
              <TextInput
                style={styles.textInput}
                placeholder="juma.hamisi@mlohub.tz"
                value={inviteEmail}
                onChangeText={setInviteEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <Text style={styles.inputLabel}>{translate("portal.ui.selectPortalRole")}</Text>
            <View style={styles.rolesRadioList}>
              {assignableRoles.map((r) => (
                <TouchableOpacity
                  key={r.role}
                  style={[styles.roleOption, inviteRole === r.role && styles.roleOptionActive]}
                  onPress={() => setInviteRole(r.role)}
                >
                  <View style={[styles.radioDot, inviteRole === r.role && styles.radioDotActive]} />
                  <View style={styles.roleTextCol}>
                    <Text style={styles.roleTitle}>{r.label}</Text>
                    <Text style={styles.roleDesc}>{r.desc}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActionsRow}>
              <Button
                title="Cancel"
                onPress={() => setInviteModalVisible(false)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={isSubmittingInvite ? 'Inviting...' : 'Send Invite'}
                onPress={handleConfirmInvite}
                loading={isSubmittingInvite}
                variant="primary"
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Change Role Modal */}
      <Modal visible={Boolean(editingMember)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{translate("portal.ui.updateRoleFor")}{' '}{editingMember?.fullName}</Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setEditingMember(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.rolesRadioList}>
              {assignableRoles.map((r) => (
                <TouchableOpacity
                  key={r.role}
                  style={[styles.roleOption, selectedNewRole === r.role && styles.roleOptionActive]}
                  onPress={() => setSelectedNewRole(r.role)}
                >
                  <View style={[styles.radioDot, selectedNewRole === r.role && styles.radioDotActive]} />
                  <View style={styles.roleTextCol}>
                    <Text style={styles.roleTitle}>{r.label}</Text>
                    <Text style={styles.roleDesc}>{r.desc}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActionsRow}>
              <Button
                title="Cancel"
                onPress={() => setEditingMember(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={isSubmittingRole ? 'Updating...' : 'Save Role'}
                onPress={handleConfirmRoleChange}
                loading={isSubmittingRole}
                variant="primary"
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmSheet
        visible={Boolean(pendingDeactivate)}
        title={t('portalStaffRemoveTitle')}
        message={t('portalStaffRemoveMsg')}
        confirmLabel={t('portalConfirm')}
        cancelLabel={t('portalCancel')}
        confirmVariant="danger"
        onCancel={() => setPendingDeactivate(null)}
        onConfirm={() => {
          const target = pendingDeactivate;
          setPendingDeactivate(null);
          if (target) void onDeactivateStaff(target.id);
        }}
      />
    </View>
  );
};
