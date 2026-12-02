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
              {language === 'sw' ? 'Wasilisha Ushahidi wa Mgogoro' : 'Submit Dispute Evidence'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.modalSub}>
            {language === 'sw'
              ? 'Eleza muktadha wa jikoni, risiti, au kumbukumbu za utayarishaji kutetea madai haya.'
              : 'Provide food preparation notes, photo references, or packaging verification to defend this claim.'}
          </Text>

          <Text style={styles.inputLabel}>
            {language === 'sw' ? 'Maelezo ya Ushahidi *' : 'Explanation & Evidence Details *'}
          </Text>
          <TextInput
            style={styles.textArea}
            multiline
            numberOfLines={4}
            placeholder={
              language === 'sw'
                ? 'Eleza jinsi chakula kilivyotayarishwa na kukabidhiwa kwa usahihi...'
                : 'Detail how the order was accurately fulfilled and handed over...'
            }
            placeholderTextColor={colors.textMuted}
            value={evidenceDescription}
            onChangeText={onChangeDescription}
          />

          <Text style={styles.inputLabel}>
            {language === 'sw' ? 'Kiungo cha Picha au Faili (Hiari)' : 'Document or Image URL (Optional)'}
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
              <Text style={styles.cancelBtnText}>{language === 'sw' ? 'Ghairi' : 'Cancel'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.confirmBtn} onPress={onSubmit} disabled={isSubmitting}>
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={styles.confirmBtnText}>
                  {language === 'sw' ? 'Wasilisha' : 'Submit Evidence'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
