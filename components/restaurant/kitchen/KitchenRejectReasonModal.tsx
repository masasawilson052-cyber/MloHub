import { useThemedStyles } from '../../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii, Shadows, Typography } from '../../../constants/theme';
import { Button } from '../../ui/Button';
import {
  CancellationReasonCode,
  STAFF_DECLINE_REASON_CODES,
} from '../../../utils/orderDeclineReasons';

export interface KitchenRejectReasonModalProps {
  visible: boolean;
  orderNumber: string;
  onClose: () => void;
  onConfirm: (code: CancellationReasonCode, note: string) => Promise<void> | void;
}

export const KitchenRejectReasonModal: React.FC<KitchenRejectReasonModalProps> = ({
  visible,
  orderNumber,
  onClose,
  onConfirm,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [selectedCode, setSelectedCode] = useState<CancellationReasonCode>('ITEM_SOLD_OUT');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!visible) return null;

  const handleConfirm = async () => {
    setError(null);
    if (selectedCode === 'OTHER' && note.trim().length < 3) {
      setError(t('staffDeclineNoteRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const label = t(`staffDecline${selectedCode}` as any);
      await onConfirm(selectedCode, selectedCode === 'OTHER' ? note.trim() : label);
      setNote('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {t('staffDeclineSelectTitle')} (#{orderNumber})
            </Text>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.list}>
              {STAFF_DECLINE_REASON_CODES.map((code) => {
                const active = selectedCode === code;
                return (
                  <TouchableOpacity
                    key={code}
                    style={[styles.optionRow, active ? styles.optionRowActive : null]}
                    onPress={() => {
                      setSelectedCode(code);
                      if (error) setError(null);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={active ? colors.danger : colors.textMuted}
                    />
                    <Text style={[styles.optionText, active ? styles.optionTextActive : null]}>
                      {t(`staffDecline${code}` as any)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {selectedCode === 'OTHER' && (
              <TextInput
                style={styles.noteInput}
                value={note}
                onChangeText={(v) => {
                  setNote(v);
                  if (error) setError(null);
                }}
                placeholder={t('staffDeclineNotePlaceholder')}
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={3}
              />
            )}

            {error && <Text style={styles.errorText}>{error}</Text>}
          </ScrollView>

          <View style={styles.footer}>
            <Button title={t('portalCancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={t('portalReject')}
              variant="danger"
              onPress={handleConfirm}
              loading={submitting}
              disabled={submitting}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15,23,42,0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.md,
    },
    sheet: {
      width: '100%',
      maxWidth: 440,
      maxHeight: '85%',
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      padding: Spacing.lg,
      ...Shadows.lg,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
    title: { ...Typography.H3, color: colors.text, flex: 1, marginRight: Spacing.sm },
    closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
    list: { gap: Spacing.xs, marginBottom: Spacing.md },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    optionRowActive: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
    optionText: { ...Typography.body, color: colors.text, flex: 1 },
    optionTextActive: { fontWeight: '700', color: colors.danger },
    noteInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      color: colors.text,
      minHeight: 72,
      textAlignVertical: 'top',
      marginBottom: Spacing.sm,
    },
    errorText: { ...Typography.caption, color: colors.danger, marginBottom: Spacing.sm },
    footer: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  });
