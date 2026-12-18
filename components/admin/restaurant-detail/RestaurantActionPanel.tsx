import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { RestaurantEntity } from '../../../types/entities';
import { translate } from '../../../i18n/translate';

interface RestaurantActionPanelProps {
  restaurant: RestaurantEntity;
  onSuspend: (restaurantId: string, reason: string) => Promise<void>;
  onReactivate: (restaurantId: string) => Promise<void>;
  onArchive?: (restaurantId: string, reason: string) => Promise<void>;
  onUnarchive?: (restaurantId: string) => Promise<void>;
  onDelete?: (restaurantId: string) => Promise<void>;
  onDone: () => void;
}

export const RestaurantActionPanel: React.FC<RestaurantActionPanelProps> = ({
  restaurant,
  onSuspend,
  onReactivate,
  onArchive,
  onUnarchive,
  onDelete,
  onDone,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmKind, setConfirmKind] = useState<'SUSPEND' | 'ARCHIVE' | 'DELETE' | null>(null);

  const isArchived = Boolean((restaurant as any).archivedAt || (restaurant as any).archived_at);
  const isSuspended = Boolean(restaurant.isSuspended || restaurant.verificationStatus === 'SUSPENDED');

  const runAction = async (fn: () => Promise<void>, successMsg: string) => {
    setBusy(true);
    try {
      await fn();
      showToast({ message: successMsg, type: 'success' });
      setReason('');
      setConfirmKind(null);
      onDone();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {translate("admin.restaurantAction.governanceActions", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={reason}
        onChangeText={setReason}
        placeholder={t('adminSwitchReasonPlaceholder')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      <View style={styles.btnRow}>
        {isSuspended ? (
          <TouchableOpacity
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.success }]}
            onPress={() =>
              runAction(
                () => onReactivate(restaurant.id),
                translate("admin.restaurantAction.restaurantReactivated", isSw ? 'sw' : 'en')
              )
            }
          >
            <Text style={styles.btnText}>{translate("admin.restaurantAction.reactivate", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.danger }]}
            onPress={() => {
              if (reason.trim().length < 4) {
                showToast({ message: t('adminReasonRequired'), type: 'error' });
                return;
              }
              setConfirmKind('SUSPEND');
            }}
          >
            <Text style={styles.btnText}>{translate("admin.restaurantAction.suspend", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        )}

        {onArchive && !isArchived && (
          <TouchableOpacity
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.warning }]}
            onPress={() => {
              if (reason.trim().length < 4) {
                showToast({ message: t('adminReasonRequired'), type: 'error' });
                return;
              }
              setConfirmKind('ARCHIVE');
            }}
          >
            <Text style={styles.btnText}>{translate("admin.restaurantAction.archive", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        )}

        {onUnarchive && isArchived && (
          <TouchableOpacity
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.primary }]}
            onPress={() =>
              runAction(
                () => onUnarchive(restaurant.id),
                translate("admin.restaurantAction.restaurantRestored", isSw ? 'sw' : 'en')
              )
            }
          >
            <Text style={styles.btnText}>{translate("admin.restaurantAction.restore", isSw ? 'sw' : 'en')}</Text>
          </TouchableOpacity>
        )}

        {onDelete && (
          <TouchableOpacity
            disabled={busy}
            style={[styles.btnOutline, { borderColor: colors.danger }]}
            onPress={() => setConfirmKind('DELETE')}
          >
            <Text style={{ color: colors.danger, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' }}>
              {translate("admin.restaurantAction.delete", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {busy && <ActivityIndicator color={colors.primary} />}

      <ConfirmSheet
        visible={confirmKind !== null}
        title={
          confirmKind === 'SUSPEND'
            ? translate("admin.restaurantAction.suspendRestaurant", isSw ? 'sw' : 'en')
            : confirmKind === 'ARCHIVE'
            ? translate("admin.restaurantAction.archiveRestaurant", isSw ? 'sw' : 'en')
            : translate("admin.restaurantAction.deleteRestaurant", isSw ? 'sw' : 'en')
        }
        message={`${restaurant.name}${reason.trim() ? ` — ${reason.trim()}` : ''}`}
        confirmLabel={t('adminConfirm')}
        cancelLabel={t('adminCancel')}
        confirmVariant="danger"
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          if (confirmKind === 'SUSPEND') {
            void runAction(
              () => onSuspend(restaurant.id, reason.trim()),
              translate("admin.restaurantAction.restaurantSuspended", isSw ? 'sw' : 'en')
            );
          } else if (confirmKind === 'ARCHIVE' && onArchive) {
            void runAction(
              () => onArchive(restaurant.id, reason.trim()),
              translate("admin.restaurantAction.restaurantArchived", isSw ? 'sw' : 'en')
            );
          } else if (confirmKind === 'DELETE' && onDelete) {
            void runAction(
              () => onDelete(restaurant.id),
              translate("admin.restaurantAction.restaurantDeleted", isSw ? 'sw' : 'en')
            );
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8 },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  btnOutline: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 1 },
});
