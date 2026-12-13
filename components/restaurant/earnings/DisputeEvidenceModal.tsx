import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { translate } from '../../../i18n/translate';

export interface DisputeEvidenceModalProps {
  visible: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: any;
  evidenceDescription: string;
  evidenceUrl: string;
  isSubmitting: boolean;
  onChangeDescription: (val: string) => void;
  onChangeUrl: (val: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export const DisputeEvidenceModal: React.FC<DisputeEvidenceModalProps> = ({
  visible,
  language,
  colors,
  styles,
  evidenceDescription,
  evidenceUrl,
  isSubmitting,
  onChangeDescription,
  onChangeUrl,
  onClose,
  onSubmit,
}) => {
  if (!visible) return null;

  return (
    <Modal visible={true} transparent={true} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {translate("restaurant.disputeEvidence.submitDisputeEvidence", language)}
            </Text>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.modalSub}>
            {translate("restaurant.disputeEvidence.provideFoodPreparationNotes", language)}
          </Text>

          <Text style={styles.inputLabel}>
            {translate("restaurant.disputeEvidence.explanationEvidenceDetails", language)}
          </Text>
          <TextInput
            style={styles.textArea}
            multiline
            numberOfLines={4}
            placeholder={
              translate("restaurant.disputeEvidence.detailHowTheOrder", language)
            }
            placeholderTextColor={colors.textMuted}
            value={evidenceDescription}
            onChangeText={onChangeDescription}
          />

          <Text style={styles.inputLabel}>
            {translate("restaurant.disputeEvidence.documentOrImageUrl", language)}
          </Text>
          <TextInput
            style={styles.textInput}
            placeholder="https://..."
            placeholderTextColor={colors.textMuted}
            value={evidenceUrl}
            onChangeText={onChangeUrl}
            autoCapitalize="none"
          />

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={isSubmitting}>
              <Text style={styles.cancelBtnText}>{translate("restaurant.branchManager.cancel", language)}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.confirmBtn} onPress={onSubmit} disabled={isSubmitting}>
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={styles.confirmBtnText}>
                  {translate("restaurant.disputeEvidence.submitEvidence", language)}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
